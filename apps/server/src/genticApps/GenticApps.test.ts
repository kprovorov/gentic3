import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  CommandId,
  EnvironmentId,
  EventId,
  type GenticApp,
  type GenticAppDraft,
  GenticAppId,
  type GenticAppSource,
  type GenticAppSourceResult,
  type GenticAppVersion,
  MessageId,
  NodeId,
  ProjectId,
  type ProviderApprovalDecision,
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderSessionId,
  ProviderThreadId,
  RunId,
  type RuntimeMode,
  ScheduledTaskId,
  ThreadId,
} from "@gentic/contracts";
import {
  GENTIC_APP_PRELUDE,
  GENTIC_APP_ROUTE_PREFIX,
  type GenticAppResponse,
} from "@gentic/shared/genticAppSandbox";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { McpSchema, McpServer } from "effect/ai";

import * as McpToolkitSupport from "../../testkit/McpToolkitSupport.ts";
import * as McpHttpServer from "../mcp/McpHttpServer.ts";
import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import * as McpToolAccessTestkit from "../mcp/McpToolAccess.testkit.ts";
import { CodexProviderCapabilities } from "../orchestration-v2/Adapters/CodexAdapterSupport.ts";
import { CanRememberProjectApproval } from "../orchestration-v2/CommandPolicy.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as GenticAppApprovals from "./GenticAppApprovals.ts";
import * as GenticApps from "./GenticApps.ts";

const EPOCH = DateTime.makeUnsafe("2026-01-01T00:00:00.000Z");
const threadId = ThreadId.make("thread-gentic-apps-test");
const otherThreadId = ThreadId.make("thread-gentic-apps-other");
const codex = ProviderInstanceId.make("codex");

const scopeOf = (caller: ThreadId, providerInstanceId = codex) => ({
  environmentId: EnvironmentId.make("environment-gentic-apps-test"),
  requestNamespace: "provider-session-gentic-apps-test",
  thread: {
    threadId: caller,
    providerSessionId: "provider-session-gentic-apps-test",
    providerInstanceId,
  },
  client: undefined,
  capabilities: new Set<McpInvocationContext.McpCapability>(["orchestration"]),
  issuedAt: 1,
  genticApps: true,
});
const otherThread = scopeOf(otherThreadId);
const client = McpSchema.McpServerClient.of({
  clientId: 1,
  clientCapabilities: {},
  clientInfo: { name: "mcp-test", version: "1.0.0" },
  protocolVersion: "2025-06-18",
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "mcp-test", version: "1.0.0" },
  },
  getClient: Effect.die("unused"),
});

/** A running turn; each one starts a second after the one before it. */
const seedRun = Effect.fnUntraced(function* (
  id: ThreadId,
  run: {
    readonly ordinal: number;
    readonly providerInstanceId?: ProviderInstanceId;
    readonly createdBy: "user" | "agent";
    readonly scheduled?: boolean;
  },
) {
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const { ordinal, providerInstanceId = codex } = run;
  const runId = RunId.make(`run:${id}:${ordinal}`);
  const rootNodeId = NodeId.make(`node:${id}:${ordinal}`);
  const userMessageId = MessageId.make(`msg:${id}:${ordinal}`);
  const at = DateTime.add(EPOCH, { seconds: ordinal });
  yield* projections.apply({
    id: EventId.make(`message:${id}:${ordinal}`),
    type: "message.updated",
    threadId: id,
    runId,
    occurredAt: at,
    payload: {
      id: userMessageId,
      threadId: id,
      runId,
      nodeId: rootNodeId,
      role: "user",
      text: "Make me an app",
      attachments: [],
      streaming: false,
      createdBy: run.createdBy,
      creationSource: "web",
      ...(run.scheduled === true ? { scheduledTaskId: ScheduledTaskId.make("nightly") } : {}),
      createdAt: at,
      updatedAt: at,
    },
  });
  yield* projections.apply({
    id: EventId.make(`run:${id}:${ordinal}`),
    type: "run.updated",
    threadId: id,
    runId,
    occurredAt: at,
    payload: {
      id: runId,
      threadId: id,
      ordinal,
      providerInstanceId,
      modelSelection: { instanceId: providerInstanceId, model: "test-model" },
      providerThreadId: ProviderThreadId.make(`provider-thread:${id}`),
      userMessageId,
      rootNodeId,
      activeAttemptId: null,
      status: "running",
      requestedAt: at,
      startedAt: at,
      completedAt: null,
      checkpointId: null,
      contextHandoffId: null,
    },
  });
});

/** A thread whose agent is mid-turn, started by its user unless something else is given. */
const seedRunningThread = Effect.fnUntraced(function* (
  id: ThreadId,
  options: {
    readonly runtimeMode?: RuntimeMode;
    readonly providerInstanceId?: ProviderInstanceId;
    readonly scheduled?: boolean;
    readonly parent?: ThreadId;
    readonly launchedFrom?: ThreadId;
  } = {},
) {
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const providerInstanceId = options.providerInstanceId ?? codex;
  const providerThreadId = ProviderThreadId.make(`provider-thread:${id}`);
  const shell = McpToolAccessTestkit.liveThreadShell(
    id,
    options.runtimeMode === undefined ? {} : { runtimeMode: options.runtimeMode },
  );
  yield* projections.apply({
    id: EventId.make(`thread:${id}`),
    type: "thread.created",
    threadId: id,
    occurredAt: EPOCH,
    payload: {
      ...McpToolAccessTestkit.idleThreadProjection({
        ...shell,
        projectId: ProjectId.make("project:gentic-apps-test"),
        title: "Apps",
        providerInstanceId,
        modelSelection: { instanceId: providerInstanceId, model: "test-model" },
        ...(options.parent === undefined
          ? {}
          : {
              lineage: {
                rootThreadId: options.parent,
                parentThreadId: options.parent,
                relationshipToParent: "subagent" as const,
              },
            }),
      }).thread,
      ...(options.launchedFrom === undefined
        ? {}
        : { launchedFrom: { threadId: options.launchedFrom } }),
    },
  });
  const providerSessionId = ProviderSessionId.make(`provider-session:${id}`);
  yield* projections.apply({
    id: EventId.make(`provider-session:${id}`),
    type: "provider-session.attached",
    threadId: id,
    occurredAt: EPOCH,
    payload: {
      id: providerSessionId,
      driver: ProviderDriverKind.make(providerInstanceId),
      providerInstanceId,
      status: "running",
      cwd: "/repo",
      model: "test-model",
      capabilities: CodexProviderCapabilities,
      createdAt: EPOCH,
      updatedAt: EPOCH,
      lastError: null,
    },
  });
  yield* projections.apply({
    id: EventId.make(`provider-thread:${id}`),
    type: "provider-thread.updated",
    threadId: id,
    occurredAt: EPOCH,
    payload: {
      id: providerThreadId,
      driver: ProviderDriverKind.make(providerInstanceId),
      providerInstanceId,
      providerSessionId,
      appThreadId: id,
      ownerNodeId: null,
      nativeThreadRef: null,
      nativeConversationHeadRef: null,
      status: "active",
      firstRunOrdinal: 1,
      lastRunOrdinal: 1,
      handoffIds: [],
      forkedFrom: null,
      pendingBackgroundTasks: [],
      contextUsage: null,
      nativeMetadata: null,
      goal: null,
      createdAt: EPOCH,
      updatedAt: EPOCH,
    },
  });
  yield* seedRun(id, {
    ordinal: 1,
    providerInstanceId,
    createdBy:
      options.parent === undefined && options.launchedFrom === undefined ? "user" : "agent",
    scheduled: options.scheduled === true,
  });
  return scopeOf(id, providerInstanceId);
});

const layer = McpHttpServer.layerGenticAppToolkit.pipe(
  Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
  Layer.provideMerge(
    Layer.effectDiscard(Effect.forEach([threadId, otherThreadId], (id) => seedRunningThread(id))),
  ),
  Layer.provideMerge(
    GenticApps.layer.pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
  ),
  Layer.provideMerge(
    McpToolkitSupport.makeMcpTestBaseLayer({
      prefix: "gentic-apps-test-",
      name: "gentic-apps",
      settings: { genticAppsEnabled: true },
    }),
  ),
);

const callTool = (name: string, args: Record<string, unknown>, scope = scopeOf(threadId)) =>
  McpServer.McpServer.pipe(
    Effect.flatMap((server) => server.callTool({ name, arguments: args })),
    Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
    Effect.provideService(McpSchema.McpServerClient, client),
  );

/** Calls a tool that must succeed and returns what it answered. */
const callOk = <A>(name: string, args: Record<string, unknown>, scope = scopeOf(threadId)) =>
  callTool(name, args, scope).pipe(
    Effect.map((result) => {
      assert.isFalse(result.isError, JSON.stringify(result.content));
      return result.structuredContent as A;
    }),
  );

/** Calls a tool that must fail and returns what it told the agent. */
const callRefused = (name: string, args: Record<string, unknown>, scope = scopeOf(threadId)) =>
  callTool(name, args, scope).pipe(
    Effect.map((result) => {
      assert.isTrue(result.isError);
      return JSON.stringify(result.content);
    }),
  );

const publishApp = (source: GenticAppSource) =>
  Effect.gen(function* () {
    const { appId, baseVersion } = yield* callOk<GenticAppDraft>("gentic_app_draft", {
      ...source,
    });
    return (yield* callOk<{ genticApp: GenticApp }>("gentic_app_publish", { appId, baseVersion }))
      .genticApp;
  });

const counter = (label: string) => ({
  name: "Counter",
  icon: "🔢",
  entry: "App.tsx",
  files: [
    {
      path: "App.tsx",
      content: `import { useState } from "react";\nimport { Label } from "./parts/Label.js";\nexport default function App() {\n  const [count, setCount] = useState<number>(0);\n  return <button onClick={() => setCount(count + 1)}><Label text="${label}" /> {count}</button>;\n}\n`,
    },
    {
      path: "parts/Label.tsx",
      content: `export function Label({ text }: { text: string }) {\n  return <b>{text}</b>;\n}\n`,
    },
  ],
});

/** The next approval raised in a thread, once its card is stored. */
const nextApproval = Effect.fnUntraced(function* (id: ThreadId, afterSequence = 0) {
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const raised = yield* threads
    .streamStoredEventsFrom({ threadId: id, afterSequence, eventType: "turn-item.updated" })
    .pipe(
      Stream.filterMap(({ event, sequence }) =>
        event.type === "turn-item.updated" &&
        event.payload.type === "approval_request" &&
        event.payload.status === "waiting"
          ? Result.succeed({ card: event.payload, sequence })
          : Result.failVoid,
      ),
      Stream.runHead,
    );
  return Option.getOrThrow(raised);
});

/** Drafts `source`, as a change to `appId` when given, and returns what publishes it. */
const draftApp = Effect.fnUntraced(function* (
  scope: ReturnType<typeof scopeOf>,
  { appId, ...source }: GenticAppSource & { readonly appId?: GenticAppId },
) {
  const { apps } = yield* (yield* GenticApps.GenticApps).list();
  const change =
    appId === undefined
      ? {}
      : { appId, baseVersion: apps.find(({ id }) => id === appId)?.version ?? 0 };
  const draft = yield* callOk<GenticAppDraft>("gentic_app_draft", { ...source, ...change }, scope);
  return { appId: draft.appId, baseVersion: draft.baseVersion };
});

/** Calls a tool that asks the user, and answers, once `meanwhile` is done. */
const answering = Effect.fnUntraced(function* <E = never, R = never>(
  scope: ReturnType<typeof scopeOf>,
  tool: string,
  args: Record<string, unknown>,
  decision: ProviderApprovalDecision,
  meanwhile?: Effect.Effect<unknown, E, R>,
) {
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const { threadId } = scope.thread;
  const before = yield* threads.getThreadEventSequence(threadId);
  const calling = yield* callTool(tool, args, scope).pipe(Effect.forkChild);
  const { card } = yield* nextApproval(threadId, before);
  if (meanwhile !== undefined) yield* meanwhile;
  yield* threads
    .dispatch({
      type: "runtime-request.respond",
      commandId: CommandId.make(`answer:${card.requestId}`),
      threadId,
      requestId: card.requestId,
      decision,
    })
    .pipe(Effect.provideService(CanRememberProjectApproval, true));
  return { card, result: yield* Fiber.join(calling) };
});

/** Drafts and publishes from `scope`'s thread, answering the approval it raises. */
const publishAndAnswer = Effect.fnUntraced(function* (
  scope: ReturnType<typeof scopeOf>,
  source: Parameters<typeof draftApp>[1],
  decision: ProviderApprovalDecision,
) {
  const args = yield* draftApp(scope, source);
  return yield* answering(scope, "gentic_app_publish", args, decision);
});

const versionsOf = (appId: GenticAppId) =>
  callOk<{ versions: ReadonlyArray<GenticAppVersion> }>("gentic_app_versions", { appId }).pipe(
    Effect.map(({ versions }) => versions),
  );

const publishedApp = (result: { readonly structuredContent?: unknown }) =>
  (result.structuredContent as { genticApp: GenticApp }).genticApp;

const origin = "https://gentic.test";
const serve = (relativeUrl: string) =>
  GenticApps.GenticApps.pipe(
    Effect.flatMap((apps) =>
      apps.serve({ path: relativeUrl.slice(`${GENTIC_APP_ROUTE_PREFIX}/`.length), origin }),
    ),
    Effect.map((response) => ({ ...response, body: String(response.body) })),
  );

const assertScript = (response: GenticAppResponse) => {
  assert.strictEqual(response.status, 200);
  assert.match(response.headers["content-type"] ?? "", /^text\/javascript/);
  assert.strictEqual(response.headers["x-content-type-options"], "nosniff");
  assert.isTrue(response.body.startsWith(GENTIC_APP_PRELUDE));
};

it.layer(layer)("GenticApps", (it) => {
  it.effect("publishes through the tools and a subscribed client receives each version", () =>
    Effect.gen(function* () {
      const apps = yield* GenticApps.GenticApps;
      const subscribed = yield* Deferred.make<void>();
      const lists = yield* apps.subscribeList().pipe(
        Stream.tap(() => Deferred.succeed(subscribed, undefined)),
        Stream.map(({ apps }) => apps.map(({ name, version }) => `${name}@${version}`)),
        // Change signals coalesce, so a subscriber sees the latest list, not every step.
        Stream.takeUntil((seen) => seen.includes("Tally@2")),
        Stream.runCollect,
        Effect.forkChild,
      );
      yield* Deferred.await(subscribed);

      const published = yield* publishApp(counter("Count"));
      assert.strictEqual(published.version, 1);
      assert.strictEqual(published.threadId, threadId);

      yield* callOk("gentic_app_draft", { appId: published.id, baseVersion: 1, name: "Tally" });
      yield* callOk("gentic_app_publish", { appId: published.id, baseVersion: 1 });

      const seen = yield* Fiber.join(lists);
      assert.deepStrictEqual(seen.at(-1), ["Tally@2"]);
      const listed = yield* callTool("gentic_app_list", {});
      assert.deepStrictEqual(
        (listed.structuredContent as { apps: ReadonlyArray<GenticApp> }).apps.map(
          ({ id, version }) => [id, version],
        ),
        [[published.id, 2]],
      );
    }),
  );

  it.effect("a failed build says where and why, and leaves the running app alone", () =>
    Effect.gen(function* () {
      const apps = yield* GenticApps.GenticApps;
      const app = yield* publishApp(counter("Works"));
      const opened = yield* apps.open(app.id);
      const change = { appId: app.id, baseVersion: 1 };
      const breakWith = (content: string) =>
        callOk("gentic_app_draft", { ...change, files: [{ path: "App.tsx", content }] }).pipe(
          Effect.andThen(callRefused("gentic_app_publish", change)),
        );

      assert.include(
        yield* breakWith(`export default function App() {\n  return <div>{</div>;\n}\n`),
        "App.tsx:2",
      );
      const imports = yield* breakWith(
        `import _ from "lodash";\nexport default function App() {\n  return <div>{_.size([])}</div>;\n}\n`,
      );
      assert.include(imports, "App.tsx:1");
      assert.include(imports, "react, gentic/ui, gentic/charts");
      // A browser reports a missing export only once the app is open, as a blank screen.
      const missing = yield* breakWith(
        `import { useState } from "react";\nimport { Button, Tabs as Views } from "gentic/ui";\nexport default function App() {\n  return <Views><Button>{useState(0)[0]}</Button></Views>;\n}\n`,
      );
      assert.include(missing, "App.tsx:2");
      assert.match(missing, /no export Tabs.*Button.*Dialog/);

      const running = (yield* apps.list()).apps.find(({ id }) => id === app.id);
      assert.strictEqual(running?.version, 1);
      assert.strictEqual((yield* apps.open(app.id)).version, 1);
      assert.strictEqual((yield* serve(opened.relativeUrl)).status, 200);

      // The draft survives, so fixing the one broken file is enough.
      yield* callOk("gentic_app_draft", { ...change, files: counter("Fixed").files.slice(0, 1) });
      const fixed = yield* callOk<{ genticApp: GenticApp }>("gentic_app_publish", change);
      assert.strictEqual(fixed.genticApp.version, 2);

      const reserved = yield* callOk<GenticAppDraft>("gentic_app_draft", {
        ...counter("x"),
        entry: "__gentic/boot.tsx",
        files: [{ ...counter("x").files[0], path: "__gentic/boot.tsx" }],
      });
      const { appId, baseVersion } = reserved;
      assert.include(
        yield* callRefused("gentic_app_publish", { appId, baseVersion }),
        "reserved for Gentic",
      );

      const wordIcon = yield* Effect.flip(
        callTool("gentic_app_draft", { ...counter("x"), icon: "calculator" }),
      );
      assert.include(String(wordIcon), "one emoji");
    }),
  );

  it.effect("two threads change one app: the second publish is refused until it starts over", () =>
    Effect.gen(function* () {
      const app = yield* publishApp(counter("Shared"));
      const change = { appId: app.id, baseVersion: 1 };
      const label = (text: string) => ({
        path: "parts/Label.tsx",
        content: `export function Label() {\n  return <b>${text}</b>;\n}\n`,
      });
      const labelOf = (source: GenticAppSourceResult) =>
        source.files.find(({ path }) => path === "parts/Label.tsx")?.content ?? "";

      // The other thread did not make the app, and neither draft shows in the other or in the app.
      const seen = yield* callOk<GenticAppSourceResult>(
        "gentic_app_read",
        { appId: app.id },
        otherThread,
      );
      assert.deepStrictEqual(
        seen.files.map(({ path }) => path),
        ["App.tsx", "parts/Label.tsx"],
      );
      yield* callOk("gentic_app_draft", { ...change, files: [label("first")] });
      yield* callOk("gentic_app_draft", { ...change, files: [label("second")] }, otherThread);
      const published = yield* callOk<GenticAppSourceResult>("gentic_app_read", { appId: app.id });
      assert.include(labelOf(published), "{text}");
      const own = yield* callOk<GenticAppSourceResult>("gentic_app_read", {
        appId: app.id,
        draft: true,
      });
      assert.include(labelOf(own), "first");

      yield* callOk("gentic_app_publish", change);
      const refusal = yield* callRefused("gentic_app_publish", change, otherThread);
      assert.include(refusal, "at version 2 now");
      assert.include(refusal, "gentic_app_read");
      // Naming the new version does not get the old draft through.
      const renamed = { appId: app.id, baseVersion: 2 };
      assert.include(
        yield* callRefused("gentic_app_publish", renamed, otherThread),
        "at version 2 now",
      );

      const winner = yield* callOk<GenticAppSourceResult>(
        "gentic_app_read",
        { appId: app.id },
        otherThread,
      );
      assert.strictEqual(winner.baseVersion, 2);
      assert.include(labelOf(winner), "first");
      const fresh = yield* callOk<GenticAppDraft>(
        "gentic_app_draft",
        { ...renamed, files: [{ path: "Extra.tsx", content: "export const extra = 1;\n" }] },
        otherThread,
      );
      assert.include(fresh.replacedDraft ?? "", "from version 1");
      yield* callOk("gentic_app_publish", renamed, otherThread);
      const merged = yield* callOk<GenticAppSourceResult>("gentic_app_read", { appId: app.id });
      assert.strictEqual(merged.baseVersion, 3);
      assert.include(labelOf(merged), "first");
    }),
  );

  it.effect("restores an earlier version as a new one, so a restore can itself be undone", () =>
    Effect.gen(function* () {
      const apps = yield* GenticApps.GenticApps;
      const sourceOf = (appId: GenticAppId) =>
        callOk<GenticAppSourceResult>("gentic_app_read", { appId });
      const first = yield* publishApp(counter("First"));
      const { id: appId } = first;
      const before = yield* sourceOf(appId);
      const second = yield* draftApp(otherThread, {
        ...counter("Second"),
        appId,
        name: "Tally",
        files: [
          ...counter("Second").files,
          { path: "Extra.tsx", content: "export const extra = 1;\n" },
        ],
      });
      yield* TestClock.adjust("1 hour");
      yield* callOk("gentic_app_publish", second, otherThread);
      const changed = yield* sourceOf(appId);
      const late = yield* draftApp(otherThread, { ...counter("Late"), appId });

      // From the app's page, so no thread published it, and nobody is asked.
      const restored = yield* apps.restore({
        appId,
        version: 1,
        baseVersion: 2,
        approve: () => Effect.succeed("allowed"),
      });
      assert.deepInclude(restored, { version: 3, name: "Counter" });
      assert.deepStrictEqual(yield* sourceOf(appId), { ...before, baseVersion: 3 });
      assert.strictEqual((yield* serve((yield* apps.open(appId)).relativeUrl)).status, 200);

      // A draft from before the restore can't undo it by accident, and says how to go on.
      const refusal = yield* callRefused("gentic_app_publish", late, otherThread);
      assert.include(refusal, "at version 3 now");
      assert.include(refusal, "gentic_app_read");

      yield* callOk("gentic_app_restore", { appId, version: 2, baseVersion: 3 });
      assert.deepStrictEqual(yield* sourceOf(appId), { ...changed, baseVersion: 4 });
      const versions = yield* versionsOf(appId);
      assert.deepStrictEqual(
        versions.map(({ publishedAt: _, ...version }) => version),
        [
          { version: 4, threadId, restoredFrom: 2 },
          { version: 3, restoredFrom: 1 },
          { version: 2, threadId: otherThreadId },
          { version: 1, threadId },
        ],
      );
      const [, , later, earliest] = versions.map(({ publishedAt }) =>
        Date.parse(publishedAt ?? ""),
      );
      assert.strictEqual(later! - earliest!, 60 * 60 * 1000);
    }),
  );

  it.effect("keeps the last 20 versions, and restores one from before history was recorded", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { id: appId } = yield* publishApp(counter("One"));
      let dir = "";
      for (let version = 1; version < 22; version += 1) {
        const change = { appId, baseVersion: version };
        const draft = { ...change, name: `Count ${version + 1}` };
        ({ dir } = yield* callOk<GenticAppDraft>("gentic_app_draft", draft));
        yield* callOk("gentic_app_publish", change);
      }
      const root = path.resolve(dir, "../../..", appId);
      yield* fs.remove(path.join(root, "v3/version.json"));
      // What a publish that failed halfway leaves behind.
      yield* fs.makeDirectory(path.join(root, "v23"));

      const versions = yield* versionsOf(appId);
      assert.deepStrictEqual(
        versions.map(({ version }) => version),
        Array.from({ length: 20 }, (_, index) => 22 - index),
      );
      assert.deepStrictEqual(versions.at(-1), { version: 3 });

      const restore = (version: number) => ({ appId, version, baseVersion: 22 });
      for (const gone of [2, 23]) {
        assert.include(yield* callRefused("gentic_app_restore", restore(gone)), "is not kept");
      }
      assert.include(yield* callRefused("gentic_app_restore", restore(22)), "already the running");
      const restored = yield* callOk<{ genticApp: GenticApp }>("gentic_app_restore", restore(3));
      assert.deepInclude(restored.genticApp, { version: 23, name: "Count 3" });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("publishes files edited in the draft's folder, but never what a link points at", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { appId, baseVersion, dir } = yield* callOk<GenticAppDraft>(
        "gentic_app_draft",
        counter("Direct"),
      );
      const outside = path.join(yield* fs.makeTempDirectoryScoped(), "secret.ts");
      yield* fs.writeFileString(outside, "export const secret = 1;\n");
      yield* fs.symlink(outside, path.join(dir, "secret.ts"));
      const refusal = yield* callRefused("gentic_app_publish", { appId, baseVersion });
      assert.include(refusal, "secret.ts");
      assert.notInclude(refusal, "export const");

      yield* fs.remove(path.join(dir, "secret.ts"));
      // Two links back to the folder: following them would list it almost without end.
      for (const name of ["a", "b"]) yield* fs.symlink(dir, path.join(dir, name));
      assert.include(yield* callRefused("gentic_app_publish", { appId, baseVersion }), "Links");
      for (const name of ["a", "b"]) yield* fs.remove(path.join(dir, name));
      // The whole folder swapped for a link, to one that would build.
      const elsewhere = `${dir}-moved`;
      yield* fs.rename(dir, elsewhere);
      yield* fs.symlink(elsewhere, dir);
      assert.include(yield* callRefused("gentic_app_publish", { appId, baseVersion }), "Links");
      yield* fs.remove(dir);
      yield* fs.rename(elsewhere, dir);

      // Not published yet, so there is no version 1 to read; the way on is the draft's own version.
      assert.include(
        yield* callRefused("gentic_app_draft", { appId, baseVersion: 1 }),
        "pass baseVersion 0",
      );
      yield* fs.writeFileString(
        path.join(dir, "parts/Label.tsx"),
        "export const Label = () => <b>by hand</b>;\n",
      );
      yield* callOk("gentic_app_publish", { appId, baseVersion });
      const read = yield* callOk<GenticAppSourceResult>("gentic_app_read", {
        appId,
        paths: ["parts/Label.tsx"],
      });
      assert.include(read.files[0]?.content ?? "", "by hand");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("removes a draft left alone for a week and keeps one still being edited", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const apps = yield* GenticApps.GenticApps;
      const abandoned = yield* callOk<GenticAppDraft>("gentic_app_draft", counter("Old"));
      const active = yield* callOk<GenticAppDraft>("gentic_app_draft", counter("New"));
      // Both drafts date from 1970, but one file of the second has just been edited in place.
      for (const { dir } of [abandoned, active]) {
        const root = path.dirname(dir);
        const entries = yield* fs.readDirectory(root, { recursive: true });
        yield* Effect.forEach([root, ...entries.map((entry) => path.join(root, entry))], (entry) =>
          fs.utimes(entry, 0, 0),
        );
      }
      yield* fs.writeFileString(
        path.join(active.dir, "parts/Label.tsx"),
        "export const Label = 1;",
      );
      yield* TestClock.withLive(apps.removeAbandonedDrafts);

      assert.include(
        yield* callRefused("gentic_app_read", { appId: abandoned.appId, draft: true }),
        "no draft",
      );
      yield* callOk("gentic_app_read", { appId: active.appId, draft: true });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("serves every script with the WebRTC prelude and nothing that redirects", () =>
    Effect.gen(function* () {
      const apps = yield* GenticApps.GenticApps;
      const app = yield* publishApp(counter("Served"));
      const opened = yield* apps.open(app.id);

      const wrapper = yield* serve(opened.relativeUrl);
      assert.strictEqual(wrapper.status, 200);
      assert.match(wrapper.headers["content-type"] ?? "", /^text\/html/);
      assert.include(wrapper.headers["content-security-policy"] ?? "", "sandbox allow-scripts");
      const appDir = /src="([^"]+)index\.html"/.exec(wrapper.body)?.[1] ?? "";
      assert.isTrue(appDir.startsWith(`${origin}${GENTIC_APP_ROUTE_PREFIX}/s/`));
      const at = (url: string) => serve(url.slice(origin.length));

      const document = yield* at(`${appDir}index.html`);
      assert.include(document.headers["content-security-policy"] ?? "", "connect-src 'none'");
      const importMap = /<script type="importmap">([^<]+)<\/script>/.exec(document.body)?.[1];
      const libraries = Object.values(
        JSON.parse(importMap ?? "{}").imports as Record<string, string>,
      );
      assert.lengthOf(libraries, 5);

      const scripts = [
        `${appDir}__gentic/boot.js`,
        `${appDir}App.js`,
        `${appDir}parts/Label.js`,
        ...libraries,
      ];
      for (const url of scripts) assertScript(yield* at(url));
      const entry = yield* at(`${appDir}App.js`);
      assert.include(entry.body, 'from "./parts/Label.js"');
      assert.notInclude(entry.body, "useState<number>");

      // Anything else is plain text that cannot run, from anywhere under the prefix.
      const elsewhere = [
        `${appDir}App.tsx`,
        `${appDir}../`,
        `${appDir}missing.js`,
        `${origin}${GENTIC_APP_ROUTE_PREFIX}/s/${app.id}.1.9999999999999.forged/App.js`,
        opened.relativeUrl.replace(/.$/, (last) => (last === "A" ? "B" : "A")),
        `${origin}${GENTIC_APP_ROUTE_PREFIX}/lib/0000000000000000/react.js`,
      ];
      for (const url of elsewhere) {
        const response = url.startsWith(origin) ? yield* at(url) : yield* serve(url);
        assert.strictEqual(response.status, 404, url);
        assert.match(response.headers["content-type"] ?? "", /^text\/plain/);
        assert.strictEqual(response.headers["x-content-type-options"], "nosniff");
      }
    }),
  );

  it.effect("turning Labs off hides apps without deleting them", () =>
    Effect.gen(function* () {
      const apps = yield* GenticApps.GenticApps;
      const settings = yield* ServerSettings.ServerSettingsService;
      const app = yield* publishApp(counter("Kept"));
      const opened = yield* apps.open(app.id);

      yield* settings.updateSettings({ genticAppsEnabled: false });
      assert.strictEqual((yield* serve(opened.relativeUrl)).status, 404);
      const refused = yield* apps.list().pipe(Effect.flip);
      assert.include(refused.message, "Labs");
      assert.isTrue((yield* callTool("gentic_app_list", {})).isError);

      yield* settings.updateSettings({ genticAppsEnabled: true });
      assert.isTrue((yield* apps.list()).apps.some(({ id }) => id === app.id));
      assert.strictEqual((yield* serve(opened.relativeUrl)).status, 200);
      const missing = yield* apps.open(GenticAppId.make("not-an-app")).pipe(Effect.flip);
      assert.include(missing.message, "not-an-app");
    }),
  );

  it.effect(
    "asks in every stricter mode, whichever provider runs the agent, and never otherwise",
    () =>
      Effect.gen(function* () {
        const threads = yield* ThreadManagementService.ThreadManagementService;
        for (const [runtimeMode, provider] of [
          ["approval-required", "codex"],
          ["auto-accept-edits", "claudeAgent"],
          ["auto", "claudeAgent"],
        ] as const) {
          const scope = yield* seedRunningThread(ThreadId.make(`thread-${runtimeMode}`), {
            runtimeMode,
            providerInstanceId: ProviderInstanceId.make(provider),
          });
          assert.isFalse((yield* callTool("gentic_app_list", {}, scope)).isError);
          const { card, result } = yield* publishAndAnswer(scope, counter(runtimeMode), "accept");
          assert.isFalse(result.isError);
          assert.deepStrictEqual(card.genticApp, {
            action: "publish",
            name: "Counter",
            isNew: true,
          });
          assert.include(card.prompt ?? "", "Counter");
          assert.isUndefined(publishedApp(result).alwaysAllowed);
          const { turnItems } = yield* threads.getThreadRecords(scope.thread.threadId, [
            "turnItems",
          ]);
          assert.deepStrictEqual(
            turnItems.map(({ type, status }) => [type, status]),
            [["approval_request", "completed"]],
          );
        }
        const { runtimeRequests } = yield* threads.getThreadRecords(threadId, ["runtimeRequests"]);
        assert.isEmpty(runtimeRequests);
      }),
  );

  it.effect("a refusal, or a call that is cancelled, leaves the app unchanged", () =>
    Effect.gen(function* () {
      const apps = yield* GenticApps.GenticApps;
      const threads = yield* ThreadManagementService.ThreadManagementService;
      const app = yield* publishApp(counter("Refused"));
      const scope = yield* seedRunningThread(ThreadId.make("thread-refused"), {
        runtimeMode: "auto",
      });
      const args = { ...counter("Changed"), appId: app.id, name: "Renamed" };

      const { card, result } = yield* publishAndAnswer(scope, args, "decline");
      assert.deepStrictEqual(card.genticApp, {
        action: "publish",
        name: "Counter",
        renamedTo: "Renamed",
      });
      assert.isTrue(result.isError);
      assert.include(JSON.stringify(result.content), "The user declined");

      const before = yield* threads.getThreadEventSequence(scope.thread.threadId);
      const publishing = yield* callTool(
        "gentic_app_publish",
        yield* draftApp(scope, args),
        scope,
      ).pipe(Effect.forkChild);
      const open = yield* nextApproval(scope.thread.threadId, before);
      yield* Fiber.interrupt(publishing);
      const { runtimeRequests } = yield* threads.getThreadRecords(scope.thread.threadId, [
        "runtimeRequests",
      ]);
      assert.strictEqual(
        runtimeRequests.find(({ id }) => id === open.card.requestId)?.status,
        "cancelled",
      );

      const kept = (yield* apps.list()).apps.find(({ id }) => id === app.id);
      assert.deepStrictEqual(kept, app);
    }),
  );

  it.effect("publishes what was approved, and nothing if the app moved on meanwhile", () =>
    Effect.gen(function* () {
      const app = yield* publishApp(counter("Asked"));
      const scope = yield* seedRunningThread(ThreadId.make("thread-asked"), {
        runtimeMode: "auto",
      });
      /** Publishes `label`, doing something else between the question and its answer. */
      const publishDuring = Effect.fnUntraced(function* <E, R>(
        label: string,
        meanwhile: Effect.Effect<unknown, E, R>,
      ) {
        const draft = yield* draftApp(scope, { ...counter(label), appId: app.id });
        const answered = yield* answering(scope, "gentic_app_publish", draft, "accept", meanwhile);
        return answered.result;
      });

      const edit = draftApp(scope, { ...counter("Sneaked"), appId: app.id });
      const approved = yield* publishDuring("Approved", edit);
      assert.isFalse(approved.isError);
      const read = yield* callOk<GenticAppSourceResult>("gentic_app_read", { appId: app.id });
      assert.strictEqual(read.baseVersion, 2);
      assert.include(JSON.stringify(read.files), "Approved");

      // The later edit is still there, and publishes as a change to what was just approved.
      assert.include(JSON.stringify(approved.structuredContent), "pass baseVersion 2");
      const readDraft = { appId: app.id, draft: true };
      const kept = yield* callOk<GenticAppSourceResult>("gentic_app_read", readDraft, scope);
      assert.strictEqual(kept.baseVersion, 2);
      assert.include(JSON.stringify(kept.files), "Sneaked");
      const stale = { appId: app.id, baseVersion: 1 };
      assert.include(
        yield* callRefused("gentic_app_draft", { ...stale, name: "x" }, scope),
        "pass baseVersion 2",
      );
      assert.isFalse((yield* publishDuring("Sneaked", Effect.void)).isError);
      assert.include(yield* callRefused("gentic_app_read", readDraft, scope), "has no draft");

      const overtake = draftApp(scopeOf(threadId), { ...counter("First"), appId: app.id }).pipe(
        Effect.flatMap((draft) => callOk("gentic_app_publish", draft)),
      );
      const late = yield* publishDuring("Late", overtake);
      assert.isTrue(late.isError);
      assert.include(JSON.stringify(late.content), "at version 4 now");
    }),
  );

  it.effect("a restore asks as a publish does, and is refused if the app moved on meanwhile", () =>
    Effect.gen(function* () {
      const app = yield* publishApp(counter("Before"));
      const { id: appId } = app;
      const rename = { appId, baseVersion: 1 };
      yield* callOk("gentic_app_draft", { ...rename, name: "Renamed" });
      yield* callOk("gentic_app_publish", rename);
      const scope = yield* seedRunningThread(ThreadId.make("thread-restores"), {
        runtimeMode: "auto",
      });
      const restore = { appId, version: 1, baseVersion: 2 };

      const declined = yield* answering(scope, "gentic_app_restore", restore, "decline");
      assert.deepStrictEqual(declined.card.genticApp, {
        action: "restore",
        name: "Renamed",
        version: 1,
        renamedTo: "Counter",
      });
      assert.include(declined.card.prompt ?? "", "Restore version 1");
      assert.include(JSON.stringify(declined.result.content), "The user declined");

      const overtake = draftApp(scopeOf(threadId), { ...counter("Newer"), appId }).pipe(
        Effect.flatMap((draft) => callOk("gentic_app_publish", draft)),
      );
      const late = yield* answering(scope, "gentic_app_restore", restore, "accept", overtake);
      assert.isTrue(late.result.isError);
      assert.include(JSON.stringify(late.result.content), "at version 3 now");
      const current = { ...restore, baseVersion: 3 };
      const allowed = yield* answering(scope, "gentic_app_restore", current, "accept");
      assert.strictEqual(publishedApp(allowed.result).version, 4);
      assert.deepInclude((yield* versionsOf(appId))[0], {
        version: 4,
        threadId: scope.thread.threadId,
        restoredFrom: 1,
      });
    }),
  );

  it.effect("always allowing covers one app, until the user turns it off", () =>
    Effect.gen(function* () {
      const apps = yield* GenticApps.GenticApps;
      const other = yield* publishApp(counter("Other"));
      const scope = yield* seedRunningThread(ThreadId.make("thread-always"), {
        runtimeMode: "approval-required",
      });
      const { result } = yield* publishAndAnswer(scope, counter("One"), "acceptAlways");
      const app = publishedApp(result);
      assert.isTrue(app.alwaysAllowed);

      const again = yield* callTool(
        "gentic_app_publish",
        yield* draftApp(scope, { ...counter("Two"), appId: app.id }),
        scope,
      );
      assert.strictEqual(publishedApp(again).version, 2);
      assert.isTrue(publishedApp(again).alwaysAllowed);

      const elsewhere = { ...counter("x"), appId: other.id };
      assert.isTrue((yield* publishAndAnswer(scope, elsewhere, "decline")).result.isError);

      const off = yield* apps.setAlwaysAllowed({ appId: app.id, alwaysAllowed: false });
      assert.strictEqual(off.version, 2);
      const asked = { ...counter("Three"), appId: app.id };
      assert.isTrue((yield* publishAndAnswer(scope, asked, "decline")).result.isError);
    }),
  );

  it.effect("only someone who may change settings can allow an app for good", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadManagementService.ThreadManagementService;
      const scope = yield* seedRunningThread(ThreadId.make("thread-guest"), {
        runtimeMode: "auto",
      });
      const draft = yield* draftApp(scope, counter("Guest"));
      const publishing = yield* callTool("gentic_app_publish", draft, scope).pipe(Effect.forkChild);
      const { card } = yield* nextApproval(scope.thread.threadId);
      const refused = yield* threads
        .dispatch({
          type: "runtime-request.respond",
          commandId: CommandId.make("answer:guest"),
          threadId: scope.thread.threadId,
          requestId: card.requestId,
          decision: "acceptAlways",
        })
        .pipe(Effect.provideService(CanRememberProjectApproval, false), Effect.flip);
      assert.include(JSON.stringify(refused), "permission to change settings");
      yield* Fiber.interrupt(publishing);
    }),
  );

  it.effect("a scheduled task, or anything it sets off, only publishes always-allowed apps", () =>
    Effect.gen(function* () {
      const apps = yield* GenticApps.GenticApps;
      const app = yield* publishApp(counter("First"));
      const args = { ...counter("Nightly"), appId: app.id };
      yield* callOk("gentic_app_publish", yield* draftApp(scopeOf(threadId), args));
      const runtimeMode = "auto";
      const scheduled = yield* seedRunningThread(ThreadId.make("thread-scheduled"), {
        runtimeMode,
        scheduled: true,
      });
      const from = scheduled.thread.threadId;
      const child = yield* seedRunningThread(ThreadId.make("thread-scheduled-child"), {
        runtimeMode,
        parent: from,
      });
      const launched = yield* seedRunningThread(ThreadId.make("thread-scheduled-launched"), {
        runtimeMode,
        launchedFrom: from,
      });
      // Background work a scheduled turn left running wakes the agent without naming that turn.
      const woken = yield* seedRunningThread(ThreadId.make("thread-scheduled-woken"), {
        runtimeMode,
        scheduled: true,
      });
      yield* seedRun(woken.thread.threadId, { ordinal: 2, createdBy: "agent" });
      const unattended = [scheduled, child, launched, woken];
      for (const scope of unattended) {
        const refused = yield* callTool("gentic_app_publish", yield* draftApp(scope, args), scope);
        assert.isTrue(refused.isError);
        assert.include(JSON.stringify(refused.content), "scheduled task");
      }
      const restore = { appId: app.id, version: 1, baseVersion: 2 };
      assert.include(
        yield* callRefused("gentic_app_restore", restore, scheduled),
        "scheduled task",
      );
      yield* apps.setAlwaysAllowed({ appId: app.id, alwaysAllowed: true });
      for (const scope of unattended) {
        yield* callOk("gentic_app_publish", yield* draftApp(scope, args), scope);
      }
    }),
  );

  it.effect("work the user started still asks after a schedule runs in the same thread", () =>
    Effect.gen(function* () {
      const parent = ThreadId.make("thread-mixed");
      yield* seedRunningThread(parent, { runtimeMode: "auto" });
      const child = yield* seedRunningThread(ThreadId.make("thread-mixed-child"), {
        runtimeMode: "auto",
        parent,
      });
      yield* seedRun(parent, { ordinal: 2, createdBy: "user", scheduled: true });
      const { result } = yield* publishAndAnswer(child, counter("Mixed"), "accept");
      assert.isFalse(result.isError);
    }),
  );

  it.effect("the always-ask rule asks in Full access and for an always-allowed app", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadManagementService.ThreadManagementService;
      const scope = yield* seedRunningThread(ThreadId.make("thread-always-ask"));
      const asking = yield* GenticAppApprovals.requireApproval({
        approval: { action: "publish", name: "Kept" },
        alwaysAllowed: true,
        rule: "every-time",
      }).pipe(
        Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
        Effect.forkChild,
      );
      const { card } = yield* nextApproval(scope.thread.threadId);
      assert.deepStrictEqual(
        card.options?.map(({ decision }) => decision),
        ["decline", "accept"],
      );
      // A client that offers it anyway still allows this once only.
      yield* threads
        .dispatch({
          type: "runtime-request.respond",
          commandId: CommandId.make("answer:always-ask"),
          threadId: scope.thread.threadId,
          requestId: card.requestId,
          decision: "acceptAlways",
        })
        .pipe(Effect.provideService(CanRememberProjectApproval, true));
      assert.strictEqual(yield* Fiber.join(asking), "allowed");
    }),
  );
});

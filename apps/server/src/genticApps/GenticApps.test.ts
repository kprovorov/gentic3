import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  CommandId,
  EnvironmentId,
  EventId,
  type GenticApp,
  GenticAppId,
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
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";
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
  Layer.provideMerge(Layer.effectDiscard(seedRunningThread(threadId))),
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

/** Publishes from `scope`'s thread, answering the approval it raises. */
const publishAndAnswer = Effect.fnUntraced(function* (
  scope: ReturnType<typeof scopeOf>,
  args: Record<string, unknown>,
  decision: ProviderApprovalDecision,
) {
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const { threadId } = scope.thread;
  const before = yield* threads.getThreadEventSequence(threadId);
  const publishing = yield* callTool("gentic_app_publish", args, scope).pipe(Effect.forkChild);
  const { card } = yield* nextApproval(threadId, before);
  yield* threads
    .dispatch({
      type: "runtime-request.respond",
      commandId: CommandId.make(`answer:${card.requestId}`),
      threadId,
      requestId: card.requestId,
      decision,
    })
    .pipe(Effect.provideService(CanRememberProjectApproval, true));
  return { card, result: yield* Fiber.join(publishing) };
});

const publishedApp = (result: { readonly structuredContent?: unknown }) =>
  (result.structuredContent as { genticApp: GenticApp }).genticApp;

const allowed = () => Effect.succeed("allowed" as const);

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

      const first = yield* callTool("gentic_app_publish", counter("Count"));
      assert.isFalse(first.isError);
      const published = (first.structuredContent as { genticApp: GenticApp }).genticApp;
      assert.strictEqual(published.version, 1);
      assert.strictEqual(published.threadId, threadId);

      const second = yield* callTool("gentic_app_publish", {
        ...counter("Tally"),
        appId: published.id,
        name: "Tally",
      });
      assert.isFalse(second.isError);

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

  it.effect("refuses an app that does not build, saying where and why", () =>
    Effect.gen(function* () {
      const broken = yield* callTool("gentic_app_publish", {
        ...counter("x"),
        files: [
          {
            path: "App.tsx",
            content: `import _ from "lodash";\nimport "./theme.css";\nexport default function App() {\n  return <div>{</div>;\n}\n`,
          },
        ],
      });
      assert.isTrue(broken.isError);
      const message = JSON.stringify(broken.content);
      assert.include(message, "App.tsx:4");

      const imports = yield* callTool("gentic_app_publish", {
        ...counter("x"),
        files: [
          {
            path: "App.tsx",
            content: `import _ from "lodash";\nexport default function App() {\n  return <div>{_.size([])}</div>;\n}\n`,
          },
        ],
      });
      assert.isTrue(imports.isError);
      const importMessage = JSON.stringify(imports.content);
      assert.include(importMessage, "App.tsx:1");
      assert.include(importMessage, "react, gentic/ui, gentic/charts");

      // A browser reports a missing export only once the app is open, as a blank screen.
      const missing = yield* callTool("gentic_app_publish", {
        ...counter("x"),
        files: [
          {
            path: "App.tsx",
            content: `import { useState } from "react";\nimport { Button, Tabs as Views } from "gentic/ui";\nexport default function App() {\n  return <Views><Button>{useState(0)[0]}</Button></Views>;\n}\n`,
          },
        ],
      });
      assert.isTrue(missing.isError);
      const missingMessage = JSON.stringify(missing.content);
      assert.include(missingMessage, "App.tsx:2");
      assert.match(missingMessage, /no export Tabs.*Button.*Dialog/);

      const reserved = yield* callTool("gentic_app_publish", {
        ...counter("x"),
        entry: "__gentic/boot.tsx",
        files: [{ ...counter("x").files[0], path: "__gentic/boot.tsx" }],
      });
      assert.isTrue(reserved.isError);
      assert.include(JSON.stringify(reserved.content), "reserved for Gentic");

      const wordIcon = yield* Effect.flip(
        callTool("gentic_app_publish", { ...counter("x"), icon: "calculator" }),
      );
      assert.include(String(wordIcon), "one emoji");
    }),
  );

  it.effect("serves every script with the WebRTC prelude and nothing that redirects", () =>
    Effect.gen(function* () {
      const apps = yield* GenticApps.GenticApps;
      const app = yield* apps.publish({ source: counter("Served"), approve: allowed });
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
      const app = yield* apps.publish({ source: counter("Kept"), approve: allowed });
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
      const app = yield* apps.publish({ source: counter("Refused"), approve: allowed });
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
      const publishing = yield* callTool("gentic_app_publish", args, scope).pipe(Effect.forkChild);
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

  it.effect("always allowing covers one app, until the user turns it off", () =>
    Effect.gen(function* () {
      const apps = yield* GenticApps.GenticApps;
      const other = yield* apps.publish({ source: counter("Other"), approve: allowed });
      const scope = yield* seedRunningThread(ThreadId.make("thread-always"), {
        runtimeMode: "approval-required",
      });
      const { result } = yield* publishAndAnswer(scope, counter("One"), "acceptAlways");
      const app = publishedApp(result);
      assert.isTrue(app.alwaysAllowed);

      const again = yield* callTool(
        "gentic_app_publish",
        { ...counter("Two"), appId: app.id },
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
      const publishing = yield* callTool("gentic_app_publish", counter("Guest"), scope).pipe(
        Effect.forkChild,
      );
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
      const app = yield* apps.publish({ source: counter("Nightly"), approve: allowed });
      const args = { ...counter("Nightly"), appId: app.id };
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
        const refused = yield* callTool("gentic_app_publish", args, scope);
        assert.isTrue(refused.isError);
        assert.include(JSON.stringify(refused.content), "scheduled task");
      }
      yield* apps.setAlwaysAllowed({ appId: app.id, alwaysAllowed: true });
      for (const scope of unattended) {
        assert.isFalse((yield* callTool("gentic_app_publish", args, scope)).isError);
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

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  EnvironmentId,
  EventId,
  type GenticApp,
  GenticAppId,
  MessageId,
  ProjectId,
  ProviderInstanceId,
  RunId,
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
import * as Stream from "effect/Stream";
import { McpSchema, McpServer } from "effect/ai";

import * as McpToolkitSupport from "../../testkit/McpToolkitSupport.ts";
import * as McpHttpServer from "../mcp/McpHttpServer.ts";
import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import * as McpToolAccessTestkit from "../mcp/McpToolAccess.testkit.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as GenticApps from "./GenticApps.ts";

const EPOCH = DateTime.makeUnsafe("2026-01-01T00:00:00.000Z");
const threadId = ThreadId.make("thread-gentic-apps-test");
const codex = ProviderInstanceId.make("codex");

const scope = {
  environmentId: EnvironmentId.make("environment-gentic-apps-test"),
  requestNamespace: "provider-session-gentic-apps-test",
  thread: {
    threadId,
    providerSessionId: "provider-session-gentic-apps-test",
    providerInstanceId: codex,
  },
  client: undefined,
  capabilities: new Set<McpInvocationContext.McpCapability>(["orchestration"]),
  issuedAt: 1,
  genticApps: true,
};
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

const seedRunningThread = Effect.gen(function* () {
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const runId = RunId.make(`run:${threadId}`);
  yield* projections.apply({
    id: EventId.make(`thread:${threadId}`),
    type: "thread.created",
    threadId,
    occurredAt: EPOCH,
    payload: McpToolAccessTestkit.idleThreadProjection({
      ...McpToolAccessTestkit.liveThreadShell(threadId),
      projectId: ProjectId.make("project:gentic-apps-test"),
      title: "Apps",
    }).thread,
  });
  yield* projections.apply({
    id: EventId.make(`run:${threadId}`),
    type: "run.updated",
    threadId,
    runId,
    occurredAt: EPOCH,
    payload: {
      id: runId,
      threadId,
      ordinal: 1,
      providerInstanceId: codex,
      modelSelection: { instanceId: codex, model: "gpt-5" },
      providerThreadId: null,
      userMessageId: MessageId.make(`msg:${threadId}`),
      rootNodeId: null,
      activeAttemptId: null,
      status: "running",
      requestedAt: EPOCH,
      startedAt: EPOCH,
      completedAt: null,
      checkpointId: null,
      contextHandoffId: null,
    },
  });
});

const layer = McpHttpServer.layerGenticAppToolkit.pipe(
  Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
  Layer.provideMerge(Layer.effectDiscard(seedRunningThread)),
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

const callTool = (name: string, args: Record<string, unknown>) =>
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

const origin = "https://gentic.test";
const serve = (relativeUrl: string) =>
  GenticApps.GenticApps.pipe(
    Effect.flatMap((apps) =>
      apps.serve({ path: relativeUrl.slice(`${GENTIC_APP_ROUTE_PREFIX}/`.length), origin }),
    ),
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
      assert.include(importMessage, "react, react/jsx-runtime, react-dom/client");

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
      const app = yield* apps.publish({ source: counter("Served") });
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
      assert.lengthOf(libraries, 3);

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
      const app = yield* apps.publish({ source: counter("Kept") });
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
});

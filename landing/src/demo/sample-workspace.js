/*
 * Sample data and canned replies for the browser-only Wing demo.
 * Everything here is local, fictional, and shipped to the browser as plain
 * static text. No part of this file talks to a CLI, a provider, or a network.
 */
(function () {
  "use strict";

  const CATALOG_ID = "urn:tnia:a2ui:chat:1";

  const providers = {
    codex: {
      name: "Codex",
      models: [
        { id: "gpt-5-codex", name: "GPT-5 Codex" },
        { id: "gpt-5-mini", name: "GPT-5 mini" },
        { id: "gpt-5", name: "GPT-5" },
      ],
    },
    claude: {
      name: "Claude Code",
      models: [
        { id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5" },
        { id: "claude-opus-4-1", name: "Claude Opus 4.1" },
        { id: "claude-haiku-4-5", name: "Claude Haiku 4.5" },
      ],
    },
    antigravity: {
      name: "Antigravity",
      models: [
        { id: "gemini-3-pro", name: "Gemini 3 Pro" },
        { id: "gemini-3-flash", name: "Gemini 3 Flash" },
      ],
    },
    opencode: {
      name: "OpenCode",
      models: [
        { id: "qwen3-coder", name: "Qwen3 Coder" },
        { id: "kimi-k2", name: "Kimi K2" },
        { id: "opencode-default", name: "OpenCode default" },
      ],
    },
  };

  const folders = [
    { id: "launch", name: "Launch planning", parentId: null, icon: "spark" },
    { id: "platform", name: "Platform", parentId: null, icon: "code" },
  ];

  const sampleMemories = [
    { id: 1, key: "role", text: "Product engineer building local-first developer tools", kind: "core" },
    { id: 2, key: "ci_setup", text: "Prefers a pnpm monorepo with a warm dependency cache in CI", kind: "memory" },
    { id: 3, key: "answer_style", text: "Short answers with concrete examples", kind: "memory" },
  ];

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function modelsFor(provider) {
    const entry = providers[provider];
    return entry ? clone(entry.models) : [];
  }

  function path(key) {
    return { "@path": "/" + key };
  }

  function surface(surfaceId, components, dataModel) {
    const createSurface = { surfaceId: surfaceId, catalogId: CATALOG_ID };
    if (dataModel) createSurface.dataModel = dataModel;
    return [
      "```a2ui",
      JSON.stringify([
        { version: "1.0", createSurface: createSurface },
        { version: "1.0", updateComponents: { surfaceId: surfaceId, components: components } },
      ]),
      "```",
    ].join("\n");
  }

  function ciSurface(runs) {
    const minutes = {
      "@call": "multiply",
      args: {
        left: { "@call": "multiply", args: { left: path("runs"), right: 6 } },
        right: 30,
      },
    };
    const hours = {
      "@call": "divide",
      args: { left: minutes, right: 60 },
    };
    return surface(
      "ci-cache-savings",
      [
        { id: "runs", component: "Slider", label: "CI runs per day", min: 10, max: 120, step: 5, value: path("runs") },
        {
          id: "minutes",
          component: "Text",
          text: { "@call": "formatNumber", args: { label: "Minutes saved per month", value: minutes } },
        },
        {
          id: "hours",
          component: "Text",
          text: { "@call": "formatNumber", args: { label: "Hours saved per month", value: hours } },
        },
        { id: "root", component: "Column", children: ["runs", "minutes", "hours"] },
      ],
      { runs: runs },
    );
  }

  function ciReply(runs) {
    return [
      "A warm cache that saves **6 minutes per run** adds up quickly over a 30-day month. At **" + runs + " runs a day**, drag the slider below to compare another run rate:",
      "",
      ciSurface(runs),
      "",
      "Sample numbers only.",
    ].join("\n");
  }

  function postgresReply() {
    return [
      "A composite index helps when one query filters on the leading column and sorts or ranges on the next.",
      "",
      "```sql",
      "CREATE INDEX events_tenant_created_idx",
      "  ON events (tenant_id, created_at DESC);",
      "```",
      "",
      "That index fits a query like `WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 50`:",
      "",
      "- Keep equality columns first and the range or sort column last.",
      "- Skip it when the table is tiny or a selective single-column index already exists.",
      "- Compare plans with `EXPLAIN (ANALYZE, BUFFERS)` before and after.",
      "",
      "Sample notes for the browser demo.",
    ].join("\n");
  }

  function releaseReply(text) {
    if (/\b(rollback|revert|undo)\b/i.test(text)) {
      return [
        "For a rollback, keep it boring and reversible:",
        "",
        "1. Pin the last known-good build artifact and note its version.",
        "2. Pause new promotions and stop any in-flight migration.",
        "3. Redeploy the pinned artifact and verify health checks.",
        "4. Confirm the database schema stays backward compatible, then write a short follow-up.",
        "",
        "Sample steps for the browser demo.",
      ].join("\n");
    }
    if (/\b(smoke|checks?|tests?)\b/i.test(text) && !/\brelease\b/i.test(text)) {
      return [
        "A quick smoke pass after deployment:",
        "",
        "- Sign in and open an existing project.",
        "- Send one message and confirm the reply streams and saves.",
        "- Move a chat between projects, then reload and check it stuck.",
        "- Open Settings, switch the theme, and confirm the choice holds.",
        "",
        "Sample checks for the browser demo.",
      ].join("\n");
    }
    return [
      "A compact release checklist:",
      "",
      "1. Run the test suite and a clean production build.",
      "2. Check each packaging target and the minimum supported OS versions.",
      "3. Open a fresh workspace and verify sign-in, chat history, and project switching.",
      "4. Update the version number, changelog, and release notes.",
      "5. Tag the release and attach artifacts with checksums.",
      "6. Publish, then run a short smoke pass against the shipped build.",
      "",
      "Ask about smoke tests or rollback steps to expand those items. Sample checklist for the browser demo.",
    ].join("\n");
  }

  function trafficReply() {
    return [
      "A rough split for a documentation site over one week:",
      "",
      surface("traffic-mix", [
        {
          id: "root",
          component: "PieChart",
          title: "Weekly visits by source",
          points: [
            { label: "Search", value: 48 },
            { label: "Direct", value: 27 },
            { label: "Docs links", value: 17 },
            { label: "Social", value: 8 },
          ],
        },
      ]),
      "",
      "Search is the largest source in this sample. Replace the numbers with real analytics before using them.",
    ].join("\n");
  }

  function introReply() {
    return [
      "This is the Wing browser sample. Everything runs locally in this frame with a mock desktop bridge.",
      "",
      "Things to try:",
      "",
      "- Switch projects and chats in the sidebar, or press `Ctrl/⌘ K` to search chats.",
      "- Start a new chat and send a message to get a canned local reply.",
      "- Open **Settings** to change theme, accent, response style, or provider models.",
      "- Ask about **CI cache savings** to get a working slider.",
      "",
      "No CLI, credentials, or provider request is involved.",
    ].join("\n");
  }

  function fallbackReply(context) {
    const provider = providers[context.provider] ? providers[context.provider].name : "the selected provider";
    const modelLine = context.model ? " with model `" + context.model + "`" : "";
    return [
      "This is a local sample reply from the Wing demo bridge. Nothing was sent to a CLI or a model provider.",
      "",
      "In the desktop app, Wing would send that message to **" + provider + "**" + modelLine + " using the CLI sign-in already on your computer.",
      "",
      "Try asking about **CI cache savings**, **Postgres indexes**, **release checklists**, or **traffic mix** to see richer sample replies.",
    ].join("\n");
  }

  function extractRuns(text) {
    const match = text.match(/(\d{1,3})\s*(?:ci\s+)?runs?(?:\s*(?:per|\/)\s*day|\s+a day)?/i);
    if (!match) return 40;
    const parsed = Number(match[1]);
    if (!Number.isFinite(parsed)) return 40;
    return Math.min(120, Math.max(10, Math.round(parsed / 5) * 5));
  }

  function replyFor(message, context) {
    const text = String(message || "").trim();
    if (/(?:\bci\b|cache|caching|pipeline|savings|build minutes|runs?\s*(?:(?:per|\/)\s*)?(?:a\s+)?day)/i.test(text)) {
      return ciReply(extractRuns(text));
    }
    if (/(?:postgres|postgresql|database|\bindex(?:es)?\b|\bsql\b|query plan)/i.test(text)) {
      return postgresReply();
    }
    if (/(?:\brelease\b|\bchecklist\b|\bship\b|\bdeploy\b|\brollback\b|\bsmoke\b)/i.test(text)) {
      return releaseReply(text);
    }
    if (/(?:traffic|analytics|visits|pie chart|\bpie\b|traffic mix)/i.test(text)) {
      return trafficReply();
    }
    if (/\b(hi|hello|hey|help|what can you do|examples?)\b/i.test(text)) {
      return introReply();
    }
    return fallbackReply(context || {});
  }

  function createWorkspace(options) {
    const settings = options || {};
    const theme = settings.theme === "light" || settings.theme === "dark" || settings.theme === "system"
      ? settings.theme
      : "system";
    const connections = {};
    for (const id of Object.keys(providers)) {
      connections[id] = { model: null, models: modelsFor(id) };
    }
    return {
      folders: clone(folders),
      drafts: {},
      draftAttachments: {},
      paths: {},
      connections: connections,
      defaultProvider: "codex",
      view: {
        chatId: "ci-cache-savings",
        folderId: "launch",
        collapsedFolders: [],
        provider: "codex",
        sidebar: !settings.narrow,
        accent: "blue",
        theme: theme,
        autoMemory: true,
        responseStyle: "default",
      },
      chats: [
        {
          id: "ci-cache-savings",
          title: "CI cache savings",
          folderId: "launch",
          workingDirectory: null,
          provider: "codex",
          model: "gpt-5-codex",
          sessionId: null,
          messages: [
            { role: "user", text: "What would a warm CI cache save at 40 runs a day?" },
            { role: "assistant", text: ciReply(40) },
          ],
        },
        {
          id: "release-checklist",
          title: "Release checklist",
          folderId: "launch",
          workingDirectory: null,
          provider: "claude",
          model: "claude-sonnet-4-5",
          sessionId: null,
          messages: [
            { role: "user", text: "Draft a short release checklist for the desktop app." },
            { role: "assistant", text: releaseReply("release checklist") },
          ],
        },
        {
          id: "postgres-index-notes",
          title: "Postgres index notes",
          folderId: "platform",
          workingDirectory: null,
          provider: "opencode",
          model: "qwen3-coder",
          sessionId: null,
          messages: [
            { role: "user", text: "When does a composite index help a Postgres query?" },
            { role: "assistant", text: postgresReply() },
          ],
        },
        {
          id: "traffic-mix",
          title: "Traffic mix",
          folderId: "platform",
          workingDirectory: null,
          provider: "antigravity",
          model: "gemini-3-pro",
          sessionId: null,
          messages: [
            { role: "user", text: "Show a rough weekly traffic mix for the docs site." },
            { role: "assistant", text: trafficReply() },
          ],
        },
      ],
    };
  }

  window.__WING_SAMPLE__ = {
    catalogId: CATALOG_ID,
    providers: providers,
    modelsFor: modelsFor,
    sampleMemories: sampleMemories,
    createWorkspace: createWorkspace,
    replyFor: replyFor,
    ciReply: ciReply,
  };
})();

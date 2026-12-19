// Sample data for the preview. ?view=home|chat|empty|starting|nocli&theme=light
const params = new URLSearchParams(location.search);
const view = params.get("view") || "home";
const post = (msg) => window.postMessage(msg, "*");
const now = Date.now();
const H = 3600e3;

const state = {
  cli: view === "nocli" ? { state: "missing" } : { state: "ok", version: "0.6.41", command: "free-pi-cli.cmd" },
  signedIn: params.get("signedIn") !== "0",
  folders: [{ name: "free-pi", path: "E:\\laragon\\www\\free-pi" }, { name: "opencode-chat", path: "E:\\laragon\\www\\opencode-chat" }],
  folder: "E:\\laragon\\www\\free-pi",
  backend: view === "home" && params.get("backend") === "terminal" ? "terminal" : "native",
  chatActive: true,
  sessions: [
    { id: "a1", title: "Add OAuth login with GitHub to the Laravel app", modified: now - 0.2 * H, userMessages: 12, model: "particle", open: true },
    { id: "a2", title: "Fix failing PHPUnit tests in PaymentServiceTest", modified: now - 3 * H, userMessages: 4, model: "deepseek-v4.1-flash", open: false },
    { id: "a3", title: "Refactor webhook handler", modified: now - 26 * H, userMessages: 7, model: "glm-5.4", open: false },
    { id: "a4", title: "Explain the queue worker setup and how retries are configured across environments", modified: now - 80 * H, userMessages: 2, open: false },
    { id: "a5", title: "(empty session)", modified: now - 300 * H, userMessages: 0, open: false },
  ],
};

const models = [
  { provider: "free-pi", id: "particle", name: "Particle-1 · 🔥 Free Unlimited: limited time", reasoning: true },
  { provider: "free-pi", id: "deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash · Free", reasoning: true },
  { provider: "free-pi", id: "glm-5.4", name: "GLM 5.4", reasoning: true },
  { provider: "free-pi", id: "kimi-k3.1-pro", name: "Kimi K3.1 Pro · 4x", reasoning: true },
  { provider: "free-pi-defense", id: "abliterated-large-flash", name: "Abliterated Large Flash", reasoning: false },
];

const info = (over = {}) => ({
  phase: "ready",
  sessionId: "a1",
  sessionName: "Add OAuth login with GitHub",
  model: models[0],
  models,
  thinkingLevel: "medium",
  thinkingLevels: ["off", "minimal", "low", "medium", "high"],
  commands: [
    { name: "usage", description: "Show credits left today, refill time, and purchased credit." },
    { name: "buy-credits", description: "Buy more usage" },
    { name: "skill:ux-flow", description: "UX flow skill" },
  ],
  streaming: false,
  statuses: { "freepi-credits": "\u001b[2m4,000 free credits\u001b[22m" },
  widgets: {
    "freepi-ad": { lines: [" \u001b[2m\u001b]8;;https://example.com/ad\u001b\\AD ▚ Ship faster with Acme CI — Try free\u001b]8;;\u001b\\\u001b[22m"], placement: "belowEditor" },
  },
  stats: { tokens: 48210, contextPercent: 12 },
  ...over,
});

const history = [
  { role: "system", content: "" },
  { role: "user", content: [{ type: "text", text: "Add GitHub OAuth login to the app. Use Socialite and keep the existing email login." }] },
  {
    role: "assistant", model: "particle", stopReason: "toolUse",
    content: [
      { type: "thinking", thinking: "The user wants **Socialite**. I should check `composer.json` and the routes first." },
      { type: "text", text: "I'll check the current auth setup first." },
      { type: "toolCall", id: "t1", name: "read", arguments: { path: "routes/web.php" } },
      { type: "toolCall", id: "t2", name: "bash", arguments: { command: "composer show laravel/socialite" } },
    ],
  },
  { role: "toolResult", toolCallId: "t1", toolName: "read", content: [{ type: "text", text: "<?php\n\nRoute::get('/', fn () => view('welcome'));\nAuth::routes();" }], isError: false },
  { role: "toolResult", toolCallId: "t2", toolName: "bash", content: [{ type: "text", text: "Package laravel/socialite not found" }], isError: true },
  {
    role: "assistant", model: "particle", stopReason: "toolUse",
    content: [
      { type: "text", text: "Socialite is not installed. Adding the routes and controller:" },
      { type: "toolCall", id: "t3", name: "edit", arguments: { path: "routes/web.php", edits: [] } },
    ],
  },
  { role: "toolResult", toolCallId: "t3", toolName: "edit", content: [{ type: "text", text: "Edited routes/web.php" }], details: { patch: "@@ -3,2 +3,4 @@\n Route::get('/', fn () => view('welcome'));\n Auth::routes();\n+Route::get('/auth/github', [GithubController::class, 'redirect']);\n+Route::get('/auth/github/callback', [GithubController::class, 'callback']);" }, isError: false },
  {
    role: "assistant", model: "particle", stopReason: "stop",
    content: [
      { type: "text", text: "Done. Summary:\n\n1. Added two routes in `routes/web.php`\n2. Created `GithubController`\n\n```php\npublic function redirect()\n{\n    // Send the user to GitHub\n    return Socialite::driver('github')->redirect();\n}\n```\n\nRun `composer require laravel/socialite`, then set `GITHUB_CLIENT_ID` in `.env`. See the [Socialite docs](https://laravel.com/docs/socialite)." },
    ],
  },
];

window.__onSend = (m) => {
  if (m.type !== "ready") return;
  post({ type: "state", state });
  if (view === "home" || view === "nocli") return;
  post({ type: "chat:show" });
  if (view === "starting") {
    post({ type: "chat:info", info: info({ phase: "starting", sessionName: undefined, models: [], thinkingLevels: [], statuses: {}, widgets: {}, stats: undefined }) });
    return;
  }
  if (view === "closed") {
    post({ type: "chat:info", info: info({ phase: "closed", error: "Free Pi exited (code 1). Could not reach api.freepi.ai" }) });
    return;
  }
  if (view === "empty") {
    post({ type: "chat:info", info: info({ sessionName: undefined, stats: undefined, widgets: { "freepi-startup-notes": { lines: [" \u001b[2mCould not refresh the model list, so this is the last      ", " saved one. Prices may have changed.\u001b[22m        "] } } }) });
    post({ type: "chat:history", messages: [] });
    return;
  }
  post({ type: "chat:info", info: info({ streaming: view === "streaming" }) });
  post({ type: "chat:history", messages: history });
  if (view === "streaming") {
    post({ type: "chat:event", event: { type: "message_start", message: { role: "user", content: [{ type: "text", text: "Now add a test for the callback." }] } } });
    post({ type: "chat:event", event: { type: "message_end", message: { role: "user", content: [{ type: "text", text: "Now add a test for the callback." }] } } });
    post({ type: "chat:event", event: { type: "message_start", message: { role: "assistant", content: [], stopReason: "pending" } } });
    post({ type: "chat:event", event: { type: "message_update", assistantMessageEvent: { type: "thinking_start", contentIndex: 0 } } });
    post({ type: "chat:event", event: { type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "I need a feature test that mocks Socialite…" } } });
    post({ type: "chat:event", event: { type: "message_update", assistantMessageEvent: { type: "toolcall_start", contentIndex: 1, id: "t9", toolName: "bash" } } });
    post({ type: "chat:event", event: { type: "tool_execution_start", toolCallId: "t9", toolName: "bash", args: { command: "php artisan make:test GithubLoginTest" } } });
  }
  if (view === "question") {
    post({ type: "chat:dialog", dialog: { id: "q1", method: "select", title: "Which auth library should we use?\n  Socialite: official, first-party\n  Hybridauth: more providers", options: ["Socialite", "Hybridauth", "Something else (type it)", "Compare pros and cons", "Let the agent decide"], freeTextOption: "Something else (type it)", minorOptions: ["Compare pros and cons", "Let the agent decide"] } });
  }
  if (view === "open-question") {
    post({ type: "chat:dialog", dialog: { id: "q2", method: "input", title: "What should the GitHub callback URL be in production?", placeholder: "Type your answer" } });
  }
  if (view === "dialog") {
    post({ type: "chat:dialog", dialog: { id: "d1", method: "select", title: "Kimi K3.1 Pro uses premium credits, not the daily free credits (12,000 left). Use them?", options: ["Use credits once", "Always use credits", "Switch to a free model"] } });
  }
};

if (window.__sent.some((m) => m.type === "ready")) setTimeout(() => window.__onSend({ type: "ready" }), 0);

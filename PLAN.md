# Free Pi VS Code Extension — Plan

**Status (2026-12-19):** Phase 0 (scaffold) and Phase 1 (terminal host) shipped in v0.1.0; Phase 2a (experimental RPC bridge) in v0.2.0; Phase 2 (native chat UI on the bridge) in v0.3.0; Phase 3 polish (icon, syntax highlighting, fork/clone, release docs) in v0.4.0. Open: publishing to Open VSX / VS Marketplace, screenshots, a session tree view (pi RPC has get_tree but no navigate command).

**Phase 2a findings (free-pi-cli 0.6.41):** the loader-hook bridge works end to end (state, models, commands, prompt streaming, credit status). `installPiPatches()` patches InteractiveMode internals; the bridge absorbs those calls with an inert proxy. Credit guards (big turn, saved credits) use `ctx.ui.select`, so they work as RPC dialogs. Ads use `setWidget` component factories, which the bridge renders to text lines with OSC 8 links. Gravity impressions fire only when stdout is a TTY, so the bridge marks stdout as a TTY once RPC mode starts. Lost under RPC: free-pi's TUI-only handlers (`/login`, `/logout`, `/import`, `/bug`, model picker overlay, model persistence on switch); route those to the terminal backend.

Goal: a VS Code / VSCodium / Cursor / Windsurf extension for [Free Pi](https://freepi.ai) (`free-pi-cli`) with the same shape as `E:\laragon\www\opencode-chat` (sidebar chat webview, session list, file mentions, commit messages), exposing every Free Pi feature.

---

## 1. What Free Pi CLI actually is (research findings)

Inspected installed `free-pi-cli@0.6.32` (`%APPDATA%\npm\node_modules\free-pi-cli`) and upstream `github.com/dennisonbertram/free-pi-cli` (main = 0.6.41).

- **Wrapper around pi coding agent.** Depends on `@earendil-works/pi-coding-agent@1.2.0`, `pi-ai`, `pi-tui`, plus `@gravity-ai/api` (ads).
- **Bundled, hashed dist.** `dist/index.js` → `dist/main-<hash>.js` (~1.1 MB, ~27k lines). Source is a one-way mirror of a private monorepo.
- **TUI only.** `launchPi()` in `src/pi-launch.ts` always does `new InteractiveMode(runtime).run()`. CLI flags (`src/cli-args.ts`): `--session`, `--continue/-c`, `--resume`, `--new`, `--import [claude|codex]`, `--device-login`, `--redeem`, `--ref`, `--src`, `--model` (0.6.41), `logout`, `mcp <cmd>`, `--version`, `--help`. Any other flag → "unknown". **No `--mode rpc`, no `--print`, no JSON mode.**
- **pi itself has RPC.** `pi-coding-agent` exports `runRpcMode(runtime)` and `RpcClient`; protocol documented in `node_modules/@earendil-works/pi-coding-agent/docs/rpc.md`, `rpc-commands.md`, `rpc-extension-ui.md`, `json.md`. Free Pi just does not wire it.
- **Free Pi features are pi extensions** registered in `buildRuntimeOptions()`: provider (`free-pi`, `free-pi-defense`, OpenAI-compatible against `https://api.freepi.ai/v1` with JWT), ultrafast, fusion, ads, usage, buy, docs, web tools, image, artifact, sites, agent-drive, vision, svg, tweet, stack, choice (`ask_user`), video, error/upgrade notices, output limit, tool outcomes, tool guard, commands, compact fallback, header, todo, tool aliases, MCP, codemode, tool search, subagents, hive, herdr, remote, source question, guest login.
- **Pre-launch steps need a TTY:** consent screen, sign-in (browser or GitHub device code), project trust prompt. Non-TTY consent prints "first-run consent needs an interactive terminal … after that, non-interactive runs work."
- **Ads** are rendered through `ctx.ui.setWidget(id, componentFactory)` (banner + inline `belowEditor`). In pi RPC mode, `setWidget` only carries string lines and component factories are dropped, and `setFooter/setHeader/custom()` are no-ops. So a naive RPC switch silently removes ads.
- **Data on disk:** `~/.free-pi/agent/` → `auth.json`, `credentials.json`, `trust.json`, `mcp.json`, `models-store.json`, `sessions/--<cwd-slug>--/<iso>_<uuid>.jsonl` (pi session format, see `docs/session-format.md`). Separate from `~/.pi/agent`.
- **Self-updates in place** unless `FREEPI_NO_AUTO_UPDATE` is set.

### Full feature inventory to cover

**Free Pi slash commands:** `/usage`, `/buy-credits`, `/redeem`, `/gift`, `/invite`, `/referrals`, `/dashboard`, `/todos`, `/hive`, `/remote`, `/connect`, `/disconnect` (BYO keys), `/drive`, `/feedback`, `/whats-new`, `/update`, `/tools`, `/copy-code`, `/rename`, `/close-other-session`, `/reverse-engineer-anything`, `/tos`, `/privacy-policy`, `/help`, `/exit`, plus login/logout/import/bug handlers.

**pi built-in commands:** `/settings`, `/model`, `/thinking`, `/scoped-models`, `/login`, `/logout`, `/new`, `/resume`, `/name`, `/session`, `/tree`, `/fork`, `/clone`, `/compact`, `/import`, `/copy`, `/export`, `/share`, `/bug`, `/trust`, `/reload`, `/hotkeys`, `/changelog`, `/quit`.

**Agent tools to render:** `read`, `bash`, `edit`, `write`, `grep`, `find`, `ls`, `web_search`, `docs_lookup`, `generate_image`, `look_at_image`, `image_to_svg`, `create_artifact`, `create_website`, `manage_websites`, `create_video`, `resume_video`, `draft_tweet`, `freepi_stack`, `todo`, `ask_user`, `subagent`, `send_message`, `submit_plan`, `fusion_plan`, `agent_drive_get/list/save`, `free_pi_usage`, `free_pi_buy_credits`, `free_pi_docs`, MCP tools (+ `list_mcp_resources`, `read_mcp_resource`).

**Other:** model catalog with access tiers / `usage_x` multipliers / free label / defense section, Fusion, Ultrafast, thinking levels, steering + follow-up queue, abort, compaction, auto-retry, daily allowance meter, credits, bundled skills (`skills/`, `skills-gated/create-video`), MCP server management (`free-pi-cli mcp add|remove|list|login`), session import from Claude Code / Codex (/ opencode in 0.6.41), guest trial, referrals, remote/hive.

---

## 2. Integration options

| Option | Feature parity | Native chat UI | Ads shown correctly | Fragility | ToS risk |
|---|---|---|---|---|---|
| A. Terminal host (run real `free-pi-cli` TUI inside VS Code) | 100% day one | No (TUI) | Yes | Low | None |
| B. Upstream `--mode rpc` (ask Free Pi to add it) | ~100% | Yes | Yes, if they serialize ads | Low | None |
| C. Local RPC bridge shim (swap `InteractiveMode` for `runRpcMode` via Node ESM loader hook) | ~90% | Yes | Only if we re-serialize ad widgets ourselves | High (hashed bundle, self-update, internal hooks) | Medium — unofficial patching of their client |
| D. Re-implement on pi SDK + call `api.freepi.ai` directly | Low | Yes | No | Very high | High — bypasses ads/guards; **do not do** |

**Decision: A first, then C as an opt-in experimental backend. No upstream contact (B dropped for now).**

- Phase 1 ships option A plus VS Code-native extras around it. Users get every Free Pi feature immediately and ads render as Free Pi intends.
- Phase 2 builds the native chat webview (reusing opencode-chat's UI) against the pi RPC protocol, running on the experimental bridge (C) behind a setting that is off by default. Terminal backend stays the default.
- The RPC layer is written against pi's documented protocol, so if Free Pi ever ships `--mode rpc` on its own, the backend switches to it with no UI changes.
- Option D is excluded: it would strip ads and server-side guards, which is how Free Pi pays for the free models.

---

## 3. Architecture

```
free-pi-vscode/
  package.json                 # contributes views, commands, menus, settings
  esbuild.js                   # same pattern as opencode-chat (ext cjs + webview iife + tailwind)
  src/
    extension.ts               # activate/deactivate, command registration
    cli/
      FreePiLocator.ts         # find free-pi-cli: setting > PATH (.cmd/.ps1 on Windows) > npm prefix > npx fallback
      FreePiVersion.ts         # --version, min version check, update prompt
      FreePiPaths.ts           # ~/.free-pi/agent paths, session dir slug (same algorithm as getSessionDir)
      AuthState.ts             # read credentials.json presence/expiry only (never send or log token)
    terminal/
      FreePiTerminal.ts        # Phase 1 backend: vscode.Terminal running free-pi-cli in editor/panel
      TerminalBridge.ts        # sendText / bracketed paste for @file, selection, slash commands
    rpc/                       # Phase 2 backend
      RpcTransport.ts          # spawn, strict LF JSONL framing (no readline, U+2028 safe), id correlation
      RpcBackend.ts            # typed commands: prompt/steer/follow_up/abort/get_state/set_model/...
      ExtensionUiHost.ts       # extension_ui_request → VS Code QuickPick/InputBox/notify/status/widgets
      BridgeShim/              # option C only: loader hook + RpcBridgeMode (experimental)
    sessions/
      SessionStore.ts          # list/parse JSONL sessions per workspace folder, watch dir for changes
      SessionTreeProvider.ts   # optional native TreeView of sessions
    features/
      CommitMessage.ts         # SCM button
      Mentions.ts              # @file, selection, diagnostics, open editors
      DiffPreview.ts           # vscode.diff for edit/write tool calls
      StatusBar.ts             # model, allowance meter, tokens/cost, busy state
      McpManager.ts            # wraps `free-pi-cli mcp ...`
    webview/
      (see src/views/)         # webview host lives in src/views/ChatViewProvider.ts
      app.ts                   # ported from opencode-chat app.ts (vanilla TS + Tailwind + marked)
      renderers/               # one renderer per tool type (image, site, video, todo, ask_user, ...)
      styles.css
  tests/                       # node:test like opencode-chat
```

### Phase 1 data flow (terminal host)

```
Sidebar webview (launcher, sessions, usage)  ──►  extension host  ──►  vscode.Terminal("free-pi-cli --session <id>")
Editor context menu / @mention               ──►  TerminalBridge.sendText(bracketed paste)
~/.free-pi/agent/sessions/*.jsonl            ──►  SessionStore (fs watch) ──► session list
```

### Phase 2 data flow (RPC)

```
webview  ⇄ postMessage ⇄  ChatViewProvider  ⇄  RpcBackend  ⇄ stdin/stdout JSONL ⇄  free-pi-cli via RPC bridge
                                                   └─ ExtensionUiHost (select/confirm/input/notify/setStatus/setWidget/ads)
```

---

## 4. Phases and tasks

### Phase 0 — Scaffold (0.5 day)
- Copy opencode-chat tooling: `esbuild.js`, `tsconfig*.json`, `tailwind.config.js`, `postcss.config.js`, `release.js`, `.vscodeignore`, `.github/` workflows, test setup.
- New identity: name `free-pi-chat`, publisher `YasirArafat` (avoid implying it is official Free Pi), activity bar icon, settings prefix `freepi-chat.*`.
- Settings: `cliPath`, `launchLocation` (`editor` | `panel` | `sidebar-webview`), `defaultModel` (passes `--model` on ≥0.6.41), `autoContinue`, `disableAutoUpdate` (sets `FREEPI_NO_AUTO_UPDATE`), `deviceLogin`, `backend` (`terminal` | `rpc` | `rpc-experimental-bridge`), `enableJsonLogs`.

### Phase 1 — Terminal host MVP, full parity (3–4 days)
1. **Locator** (`FreePiLocator`): settings path → `where free-pi-cli` / `which` → `npm prefix -g` → offer `npm i -g free-pi-cli` or `npx -y free-pi-cli@latest`. Check Node ≥ 22.15 (zstd) and show the CLI's own error message if not.
2. **Terminal launch**: `vscode.window.createTerminal({ name: "Free Pi", shellPath, shellArgs, cwd: workspaceFolder, location: { viewColumn: Beside } , env })`. One terminal per session id; reuse when focused again.
3. **First run / auth**: if `credentials.json` is missing, launch plain `free-pi-cli` so the user sees consent + sign-in in the terminal (or `--device-login` when remote/SSH/Codespaces). Commands: `Free Pi: Sign In`, `Free Pi: Sign Out` (`free-pi-cli logout`), `Free Pi: Redeem Code` (`--redeem`).
4. **Sidebar webview**: New Chat, Continue Last (`--continue`), session list grouped Today / Yesterday / Earlier with search, read from `SessionStore`; click → `--session <id>`. Rename, delete, export (`.jsonl` copy, `/export` for HTML).
5. **SessionStore**: compute the cwd slug exactly like `getSessionDir()` (`--` + path with `/ \ :` → `-` + `--`), parse header + first user message + `name` entries, `fs.watch` for CLI-created sessions.
6. **Context injection** (`TerminalBridge`): explorer/editor context menu "Add to Free Pi" → inserts `@relative/path:Lstart-Lend` (or pasted selection) via bracketed paste so it lands in the pi editor without submitting. Also "Send diagnostics", "Explain selection", "Fix this problem" code action.
7. **Slash command palette**: VS Code QuickPick listing all Free Pi + pi commands above; selection is typed into the terminal.
8. **Import**: `Free Pi: Import Claude Code / Codex Session` → `--import claude|codex`.
9. **MCP manager**: tree/QuickPick over `free-pi-cli mcp list`, add/remove/login commands.
10. **Status bar**: Free Pi version, signed-in state, quick access menu.
11. **Commit message (best effort in Phase 1)**: SCM title button that opens a Free Pi terminal with a prepared prompt containing the staged diff. Full automatic insertion into the SCM box waits for Phase 2.

Exit criteria: every CLI feature usable from VS Code, ads visible, no orphan processes (terminal dispose kills tree), works on Windows (PowerShell execution-policy: call `free-pi-cli.cmd` / `npx.cmd`), macOS, Linux.

### Phase 2a — Experimental bridge (3–4 days, prerequisite for Phase 2)
- `node --import ./bridge/loader.mjs <free-pi>/dist/index.js` where the loader's `resolve` hook redirects `@earendil-works/pi-coding-agent` (when imported from free-pi's `dist/`) to a wrapper that re-exports the real module and replaces `InteractiveMode` with `RpcBridgeMode` (`run()` → `runRpcMode(runtime)`; tolerant proxy for the `install*(mode)` patches in `launchPi`).
- Wrap `ctx.ui.setWidget` so ad component factories are serialized into RPC records (`{method:"setWidget", widgetKey, ad:{creative, click_url, click_token}}`) and still display.
- Pin to tested free-pi versions (start: 0.6.41); force `FREEPI_NO_AUTO_UPDATE=1` for the bridge process; refuse unknown versions and fall back to the terminal backend.
- Consent, sign-in and project trust still happen once in the terminal backend; the bridge refuses to start until `credentials.json` and a trust decision exist.
- Setting `freepi-chat.backend = "rpc-experimental-bridge"`, off by default, labeled unofficial/experimental.

### Phase 2 — Native chat UI over RPC (6–9 days)
1. **RpcTransport**: spawn with `shell:false` on the bridge entry (`node --import <bridge>/loader.mjs <prefix>/free-pi-cli/dist/index.js`), strict LF framing, backpressure, stderr to output channel, kill tree on deactivate (reuse opencode-chat's cleanup logic).
2. **RpcBackend**: `prompt`, `steer`, `follow_up`, `abort`, `clear_queue`, `new_session`, `get_state`, `get_messages`, `set_model`, `cycle_model`, `get_available_models`, `set_thinking_level`, `get_available_thinking_levels`, `set_steering_mode`, `set_follow_up_mode`, `compact`, `set_auto_compaction`, `set_auto_retry`, `abort_retry`, `bash`, `abort_bash`, `get_session_stats`, `export_html`, `switch_session`, `fork`, `clone`, `get_fork_messages`, `get_entries`, `get_tree`, `get_last_assistant_text`, `set_session_name`, `get_commands`.
3. **Webview port** from opencode-chat `app.ts`: streaming markdown, reasoning fold, tool cards, abort, message search (Ctrl+F), copy, fork-from-message, effort → thinking level picker, model picker grouped free / premium / defense with `usage_x` badges, Fusion and Ultrafast entries.
4. **Tool renderers**: diff view for `edit`/`write` (click → `vscode.diff`), terminal-style output for `bash`, image grid for `generate_image`, SVG preview, site/artifact cards with open-in-browser, video job progress, tweet draft card, todo checklist panel, `ask_user` choice buttons, subagent cards, web search results with sources, MCP tool cards.
5. **ExtensionUiHost**: `select` → QuickPick or in-webview list, `confirm` → modal or inline buttons, `input`/`editor` → InputBox or inline textarea, `notify` → toast, `setStatus` → status bar items (allowance, model), `setWidget` → webview widget slots (above/below input), `setTitle` → view title, `set_editor_text` → prefill input.
6. **Ads**: render banner/inline ad widgets in the webview exactly as delivered (no hiding, no restyling that disguises them), clicks open `click_url` via `vscode.env.openExternal`, report render via the CLI's own callback. Required for ToS compliance.
7. **Usage / credits**: status bar allowance meter from `/usage` data, Buy Credits / Invite / Referrals / Dashboard / Redeem / Gift buttons that run the matching commands.
8. **Sessions**: list via `SessionStore`, switch via `switch_session`, tree view via `get_tree`, export HTML via `export_html`, share via `/share`.
9. **Attachments**: `@` file mention menu, image paste/drag (base64 images in `prompt`), current file chip, selection with line range.
10. **Commit message**: dedicated short-lived RPC process with a fixed prompt over the staged diff, result written to `repository.inputBox.value`, clipboard fallback.
11. **Fallback**: "Open in terminal" button on every session keeps Phase 1 available for anything RPC cannot do (custom TUI components).

### Phase 3 — Polish and release (2–3 days)
- README with screenshots, CHANGELOG, privacy notes (Free Pi may use sessions for training; we add no telemetry).
- Tests: locator, session slug + JSONL parsing, JSONL framing (U+2028, CRLF, partial chunks), RPC id correlation, extension UI mapping, webview logic.
- CI: lint, test, `vsce package`; publish to VS Marketplace + Open VSX (`release.js` from opencode-chat).
- Remote/WSL/SSH: `extensionKind: ["workspace", "ui"]`, device-code login when no local browser.

---

## 5. Reuse from opencode-chat

| opencode-chat file | Reuse |
|---|---|
| `esbuild.js`, tailwind/postcss, `release.js`, `.github/` | As is |
| `src/webview/app.ts`, `styles.css` | Port UI; replace opencode SDK event types with pi RPC events (`agent_start`, `message_update`, `tool_execution_*`, `turn_end`, …) |
| `src/OpenCodeViewProvider.ts` | Webview lifecycle, message relay, CSP, file mention handling |
| `src/OpenCodeCli.ts` | Binary detection (PATH / npm global / Windows `.cmd`), process tree cleanup; drop HTTP server/SDK parts |
| `src/ReasoningUtils.ts` | Reasoning/thinking display helpers |
| `src/JsonLogger.ts` | NDJSON debug logs of RPC traffic |
| Commit message + "Open in chat" commands | Same contributions |
| `AuthProxy.ts`, `OpenCodeV2.ts` | Not needed (no HTTP server) |

---

## 6. Risks

- **No RPC upstream.** Native UI depends on the fragile bridge (Phase 2a). Mitigation: terminal backend always works.
- **Ads / ToS.** Any client that hides or strips Free Pi ads, or calls `api.freepi.ai` directly, likely breaks their terms and could get accounts blocked. The plan keeps ads intact and never touches the API directly.
- **Self-update + hashed bundles** break the bridge between versions. Mitigation: version pin, auto-update off in bridge mode, fall back to terminal.
- **TTY-only flows** (consent, trust, sign-in) must run in a terminal at least once.
- **Custom TUI components** (`ui.custom`, footer/header, model picker overlay) have no RPC equivalent; replicate natively or fall back to terminal.
- **Credentials**: read only for presence; never log, display, or transmit the JWT from the extension.
- **Naming/branding**: do not use Free Pi logos or imply it is official without permission.

---

## 7. Decisions (2026-12-19)

1. Backend order: terminal host first; native RPC UI second, on the opt-in experimental bridge.
2. No upstream contact with Free Pi for now.
3. Publisher `YasirArafat`, same as opencode-chat. Working name `free-pi-chat` (display name must not imply it is official Free Pi).
4. Minimum `free-pi-cli` version: **0.6.41** (adds `--model`, `-c`). Locator rejects older versions and offers `npm i -g free-pi-cli@latest`. Local machine has 0.6.32 and needs upgrading before testing.

## 8. Rough estimate

Phase 0–1: ~4–5 days. Phase 2a bridge: ~3–4 days. Phase 2: ~6–9 days. Phase 3: ~2–3 days. Total ~3–4 weeks for one developer.

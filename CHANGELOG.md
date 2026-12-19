# Changelog

## 0.5.3

- Renamed to `free-pi` (extension id `YasirArafat.free-pi`). Commands, the activity-bar view and settings use the `free-pi.*` prefix now, so move any `freepi-chat.*` settings (e.g. `freepi-chat.backend` → `free-pi.backend`) over.

## 0.5.2

- Integration test suite that runs the extension inside a real VS Code (`npm run test:integration`): commands, CLI detection, sessions, terminal chat, mentions, MCP, and the native chat end to end with real Free Pi prompts (streaming, /name, tool calls, a question answered with a typed answer, fork, hand-off to the terminal) plus the bridge check. 18/18 pass on free-pi-cli 0.6.41.
- MCP: adding a project server in an untrusted folder now warns that Free Pi ignores it until the folder is trusted.

## 0.5.1

- Fix: "free-pi-cli is not installed" when it is installed. If a VS Code window's extension host has a broken stream decoder (seen as `StringDecoder is not a constructor`, which also breaks VS Code's built-in Git), running the CLI failed and was reported as missing. Process output is now read as raw bytes and decoded with TextDecoder, so detection and the native chat keep working.
- When the CLI is installed but cannot be run, the sidebar now says so, shows the error, and offers Reload window / Check again / Show log instead of "not installed".

## 0.5.0

- Redesigned sidebar: header with actions, full-width New chat, a "Current chat" card, a Sidebar chat / Terminal switch, search with icon, session rows with hover icons (rename, export, delete), an empty state.
- Chat: icon header with the current model, welcome screen with suggestions, auto-growing input with attach button, round send/stop buttons, model and thinking chips, "Free Pi is working…" indicator, scroll-to-latest button, context usage meter.
- Messages: Copy / commit actions only on the final answer of a turn (on hover), tool steps grouped tightly, collapsible "Thought process", tool cards with tool icons, spinners and status, clearer errors and notices.
- Free Pi's questions (ask_user and other prompts) now work in the sidebar chat: numbered option buttons (1-9 keys), an inline "type your own answer" field that answers "Something else" in one step, Compare / Let the agent decide / Skip links, open questions with a text field. Before this, the bridge made Free Pi skip questions (it saw no terminal) and the two-option side-by-side view came back cancelled.
- Dialogs close when Free Pi times them out or the run is stopped.
- Up/Down recalls earlier messages; images can be attached with the paperclip as well as pasted.
- Browser preview harness for UI work (`npm run preview`).

## 0.4.0

- Syntax highlighting in chat code blocks (JS/TS, Python, shell, PHP, Go, Rust, C-family, SQL, CSS, JSON, YAML, HTML/XML), following the editor theme.
- Native chat: "Fork from here" on your messages, /fork and /clone.
- Native chat: Free Pi's startup notes wrap to the sidebar and can be dismissed; ads cannot be dismissed.
- Marketplace icon, release, disclaimer and privacy notes.

## 0.3.0

- Native chat in the sidebar (experimental, `freepi-chat.backend: "native"`), running on the RPC bridge: streamed answers and thinking, tool cards (bash output, edit diffs, write previews, images), Free Pi dialogs (credit confirmations, ask_user) as buttons, credit status and ad widgets with working links, model and thinking pickers, steer while running, stop, compact, `/` command and `@` file autocomplete, pasted images, copy and "Use as commit message".
- Sessions, mentions, Fix with Free Pi, commit message and slash commands go to the native chat when it is on.
- Built-in commands mapped to RPC: /new, /compact, /name, /model, /thinking, /session, /copy, /export; terminal-only ones reopen the session in the terminal.

## 0.2.0

- Experimental RPC bridge (`dist/bridge/`): runs free-pi-cli with pi's RPC mode instead of its terminal UI, rendering ad and other widgets to text so they still reach the client. Tested with free-pi-cli 0.6.41 only.
- RPC client (`RpcProcess`) with strict JSONL framing, request/response correlation, UI dialog replies and process-tree shutdown.
- New command: Free Pi: Test Experimental RPC Bridge.

## 0.1.0

- Run `free-pi-cli` in an editor or panel terminal: new chat, continue last, resume any session.
- Session sidebar per workspace folder: search, Today / Yesterday / Earlier groups, rename, export, delete.
- Add file / selection to chat, "Fix with Free Pi" quick fix.
- Slash command picker with all Free Pi and pi commands.
- Import Claude Code / Codex / OpenCode sessions, redeem codes, sign in / out.
- MCP server manager (list, add, sign in, sign out, remove).
- Commit message button in Source Control.
- Status bar menu.

## 0.0.1

- Project scaffold: build, lint, test and release tooling.
- Sidebar view that detects `free-pi-cli`, enforces version 0.6.41 or newer, and offers install/update.

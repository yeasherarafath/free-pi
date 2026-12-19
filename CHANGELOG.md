# Changelog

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

# Changelog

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

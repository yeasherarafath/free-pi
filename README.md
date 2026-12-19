# Free Pi Chat (Unofficial)

An unofficial VS Code companion for [Free Pi](https://freepi.ai) (`free-pi-cli`), the free AI coding agent built on pi. Works in VS Code, VSCodium, Cursor, Windsurf and other compatible editors.

This extension is not made by or affiliated with Free Pi. It runs the `free-pi-cli` you install yourself, inside an editor terminal, so every Free Pi feature works exactly as in your terminal, and Free Pi's terms, sign-in, ads and daily allowance apply unchanged.

## Features

- **Chat in the editor** — start Free Pi in an editor tab beside your code (or the terminal panel), in the right workspace folder.
- **Session sidebar** — sessions for the current folder grouped Today / Yesterday / Earlier, with search; click to resume, plus rename, export (`.jsonl`) and delete (to trash). Sessions started from your own terminal show up too.
- **New chat / continue last** — `--new` and `--continue`, with an optional default model (`--model`).
- **Add context** — right-click a file in the explorer or editor, or a selection (`Ctrl+Alt+K`), to insert `@path` or `@path:10-20` into the chat.
- **Fix with Free Pi** — quick fix on any error or warning sends it to the chat.
- **Slash command picker** — every Free Pi and pi command (`/usage`, `/buy-credits`, `/model`, `/compact`, `/tree`, `/share`, `/drive`, `/hive`, `/remote`, …) from one list.
- **Import** — continue a Claude Code, Codex or OpenCode session (`--import`).
- **MCP servers** — list, add (command or URL, global or per project), sign in, sign out, remove.
- **Account** — sign in (browser or GitHub device code; device code is automatic in remote windows), sign out, redeem credit codes, usage, buy credits, invite.
- **Commit message** — Source Control button that asks Free Pi for a Conventional Commits message for your staged changes.
- **CLI check** — detects `free-pi-cli`, requires 0.6.41 or newer, and offers to install or update it.

## Requirements

- `free-pi-cli` 0.6.41 or newer: `npm install -g free-pi-cli@latest`
- Node.js 22.15 or newer (required by `free-pi-cli`)

The first run shows Free Pi's terms, a short guest trial and sign-in in the terminal.

## Settings

| Setting | Description |
|---|---|
| `freepi-chat.cliPath` | Path to `free-pi-cli` (or its `dist/index.js`). Empty = auto-detect. |
| `freepi-chat.terminalLocation` | `editor` (default) or `panel`. |
| `freepi-chat.defaultModel` | Model id passed as `--model` for new chats. |
| `freepi-chat.deviceLogin` | Sign in with a GitHub device code instead of the browser. |
| `freepi-chat.startupDelayMs` | Wait after starting Free Pi before typing a mention or prompt into it (default 5000). |

## How it works

`free-pi-cli` only has a terminal UI, so the extension starts it as `node <free-pi-cli>/dist/index.js …` in a VS Code terminal and reads sessions from `~/.free-pi/agent/sessions`. A native chat UI over pi's RPC protocol is planned; see `PLAN.md`.

## Development

```bash
npm install
npm run build     # extension + webview + Tailwind
npm run watch
npm run lint
npm test
npm run package   # .vsix
```

Press `F5` to launch an Extension Development Host.

## License

MIT

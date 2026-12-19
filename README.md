# Free Pi AI Chat for VS Code (Unofficial)

**Free Pi AI chat inside VS Code**: use [Free Pi](https://freepi.ai) (`free-pi-cli`), the free AI coding agent, from a sidebar chat or an editor terminal tab. Free models such as DeepSeek, Qwen, Kimi and GLM, with no API key to manage. Works in VS Code, VSCodium, Cursor, Windsurf and other compatible editors.

This extension is not made by or affiliated with Free Pi. It runs the `free-pi-cli` you install yourself (in an editor terminal, or experimentally behind the sidebar chat), so Free Pi features work as in your terminal, and Free Pi's terms, sign-in, ads and daily allowance apply unchanged.

## Screenshots

| Sidebar chat | Sessions |
|---|---|
| ![Chat with tool cards, diffs and code](media/screenshots/chat.png) | ![Session list](media/screenshots/sessions.png) |
| **New chat** | **Credit confirmation** |
| ![Empty chat with suggestions](media/screenshots/new-chat.png) | ![Free Pi asking before using premium credits](media/screenshots/credit-dialog.png) |

Screenshots use sample data; the ad line shows where Free Pi's own ads appear.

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
- **Native chat (experimental)** — chat with Free Pi directly in the sidebar: streaming answers, thinking, tool cards with diffs, model and thinking-level pickers, `/` and `@` autocomplete, pasted images, Free Pi's credit status and ad widgets, credit confirmations and Free Pi's questions as buttons (pick an option or type your own answer), "Use as commit message". Turn it on with the checkbox in the sidebar or `freepi-chat.backend: "native"`.
- **CLI check** — detects `free-pi-cli`, requires 0.6.41 or newer, and offers to install or update it.

## Requirements

- `free-pi-cli` 0.6.41 or newer: `npm install -g free-pi-cli@latest`
- Node.js 22.15 or newer (required by `free-pi-cli`)

The first run shows Free Pi's terms, a short guest trial and sign-in in the terminal.

## Settings

| Setting | Description |
|---|---|
| `freepi-chat.cliPath` | Path to `free-pi-cli` (or its `dist/index.js`). Empty = auto-detect. |
| `freepi-chat.backend` | `terminal` (default) or `native` (experimental sidebar chat). |
| `freepi-chat.terminalLocation` | `editor` (default) or `panel`. |
| `freepi-chat.defaultModel` | Model id passed as `--model` for new chats. |
| `freepi-chat.deviceLogin` | Sign in with a GitHub device code instead of the browser. |
| `freepi-chat.startupDelayMs` | Wait after starting Free Pi before typing a mention or prompt into it (default 5000). |

## How it works

`free-pi-cli` only has a terminal UI, so the extension starts it as `node <free-pi-cli>/dist/index.js …` in a VS Code terminal and reads sessions from `~/.free-pi/agent/sessions`.

### Experimental RPC bridge

A native chat UI needs pi's JSON RPC protocol, which `free-pi-cli` does not expose. `dist/bridge/` is an unofficial Node loader hook that starts `free-pi-cli` normally (same sign-in, provider, tools, ads and credit checks) but serves the session over pi's RPC mode instead of the terminal UI:

```bash
node --import ./dist/bridge/register.mjs <free-pi-cli>/dist/index.js --new
```

- Ads and other widgets are rendered to text lines (with their links) and sent to the client instead of being dropped.
- Credit confirmations ("use premium credits?") and Free Pi's `ask_user` questions arrive as RPC dialogs. The bridge marks stdin as interactive once Free Pi's own startup prompts are done, and removes `ui.custom()` so side-by-side choices fall back to plain option lists.
- Terminal-only commands (`/login`, `/logout`, `/import`, `/bug`, the model picker overlay) are not available over RPC; the extension keeps using the terminal for those.
- It patches `free-pi-cli` internals, so it runs only on tested versions (currently 0.6.41) and turns off Free Pi's self-update for that process.

Run **Free Pi: Test Experimental RPC Bridge** to check it on your machine (no prompt is sent, no credits are used).

### Native chat

With `freepi-chat.backend` set to `native`, New chat, Continue and clicking a session open the chat in the sidebar instead of a terminal. One Free Pi process serves the current folder and switches sessions in place. Sign in once in the terminal first (Free Pi's consent and sign-in need a terminal). `/login`, `/logout`, `/import`, `/tree`, `/fork` and a few other terminal-only commands offer to reopen the session in the terminal; the "open in terminal" button does the same at any time.

## Development

```bash
npm install
npm run build     # extension + webview + Tailwind
npm run watch
npm run lint
npm test                  # unit tests
npm run test:integration  # runs the extension in a real VS Code with your free-pi-cli (sends a few small prompts; FREEPI_IT_PROMPTS=0 skips them)
npm run package           # .vsix
```

Press `F5` to launch an Extension Development Host.

`npm run preview` serves the built webview with sample data at http://127.0.0.1:5178/preview/ (`?view=home|chat|empty|streaming|dialog|starting|closed|nocli`, `&theme=light`) for quick UI work in a browser.

## Release

```bash
npm run release            # patch bump, build, package to release/, commit, tag, push, GitHub release
npm run release -- minor   # or: major, beta, 1.2.3, --dry-run
```

Pushing a `v*` tag runs `.github/workflows/publish.yml`, which packages the extension and publishes it to Open VSX (needs the `OPEN_VSX_TOKEN` secret). VS Marketplace publishing is in the same workflow, commented out until a `VSCE_PAT` secret exists. `npm run icon` regenerates `media/icon.png`.

## Disclaimer

Free Pi Chat is an independent project. It is not made by, endorsed by or affiliated with Free Pi or the pi project. "Free Pi" and "pi" are used only to say what this extension works with. Free Pi's terms of service and privacy policy apply to everything you do through it: https://freepi.ai/terms and https://freepi.ai/privacy.

The experimental native chat relies on an unofficial bridge into `free-pi-cli` internals. It keeps Free Pi's sign-in, ads, credit checks and confirmations intact, but it can break when `free-pi-cli` updates, so it only runs on tested versions.

## Privacy

The extension collects no telemetry and talks to no server of its own. It runs your local `free-pi-cli`, which talks to Free Pi. It reads Free Pi's local session files to list your sessions and only checks that a sign-in token exists; it never reads, shows or sends the token.

## License

MIT

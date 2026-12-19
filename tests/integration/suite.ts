// Runs inside VS Code's extension host. Exercises the real extension against the real free-pi-cli.
// FREEPI_IT_PROMPTS=0 skips the steps that send prompts to Free Pi (they use a little free allowance).
import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { normalizeCwd, sessionDir } from "../../src/cli/FreePiPaths";
import type { FreePiApi } from "../../src/extension";
import { SessionStore } from "../../src/sessions/SessionStore";
import type { ToWebview } from "../../src/shared/protocol";

type Result = { name: string; ok: boolean; ms: number; error?: string; note?: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until<T>(what: string, probe: () => T | undefined | false, timeoutMs = 60000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = probe();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(200);
  }
}

export async function run(): Promise<void> {
  const results: Result[] = [];
  let note: string | undefined;
  const test = async (name: string, fn: () => Promise<void>) => {
    const start = Date.now();
    note = undefined;
    try {
      await fn();
      results.push({ name, ok: true, ms: Date.now() - start, note });
    } catch (err) {
      results.push({ name, ok: false, ms: Date.now() - start, error: (err as Error).stack ?? String(err) });
    }
  };
  const prompts = process.env.FREEPI_IT_PROMPTS !== "0";

  const ext = vscode.extensions.getExtension<FreePiApi>("YasirArafat.free-pi-chat");
  assert.ok(ext, "extension not found");
  const api = await ext.activate();
  const c = api.controller;
  const folder = vscode.workspace.workspaceFolders![0].uri.fsPath;
  const cwd = normalizeCwd(folder);
  const posts: ToWebview[] = [];
  c.chat.onDidPost((m) => posts.push(m));
  const config = vscode.workspace.getConfiguration("freepi-chat");
  const lastInfo = () => [...posts].reverse().find((p) => p.type === "chat:info") as Extract<ToWebview, { type: "chat:info" }> | undefined;
  const eventsSince = (n: number) => posts.slice(n).filter((p) => p.type === "chat:event").map((p) => (p as any).event);
  const settledSince = (n: number) => eventsSince(n).some((e) => e.type === "agent_settled");
  const lastAssistantText = (n: number) => {
    const ends = eventsSince(n).filter((e) => e.type === "message_end" && e.message?.role === "assistant");
    const content = ends[ends.length - 1]?.message?.content ?? [];
    return content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
  };

  // ---------- activation and CLI ----------

  await test("all contributed commands are registered", async () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ext.extensionPath, "package.json"), "utf8"));
    const all = new Set(await vscode.commands.getCommands(true));
    const missing = pkg.contributes.commands.map((x: { command: string }) => x.command).filter((id: string) => !all.has(id));
    assert.deepStrictEqual(missing, []);
    note = `${pkg.contributes.commands.length} commands`;
  });

  await test("free-pi-cli is detected and new enough", async () => {
    const status = await c.checkCli();
    assert.strictEqual(status.state, "ok", JSON.stringify(status));
    note = status.state === "ok" ? `v${status.version}` : undefined;
  });

  await test("sign-in state and workspace folder", async () => {
    const s = c.state();
    assert.strictEqual(s.signedIn, true, "not signed in to Free Pi");
    assert.strictEqual(s.folder, cwd);
    if (process.platform === "win32") assert.match(cwd, /^[A-Z]:/);
  });

  await test("sidebar view and status bar commands run", async () => {
    await vscode.commands.executeCommand("freepi-chat.focus");
    await vscode.commands.executeCommand("freepi-chat.refreshSessions");
  });

  // ---------- sessions ----------

  const store = new SessionStore();
  const fakeDir = sessionDir(cwd);
  const fakeId = "01a2fake-0000-7000-8000-integration01";
  const fakeFile = path.join(fakeDir, `2026-12-19T00-00-00-000Z_${fakeId}.jsonl`);

  await test("sessions: list, rename and parse a session file", async () => {
    fs.mkdirSync(fakeDir, { recursive: true });
    const lines = [
      { type: "session", version: 3, id: fakeId, timestamp: new Date().toISOString(), cwd },
      { type: "message", id: "aaaa0001", parentId: null, timestamp: new Date().toISOString(), message: { role: "user", content: [{ type: "text", text: "integration test question" }], timestamp: Date.now() } },
    ];
    fs.writeFileSync(fakeFile, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
    await c.refreshSessions();
    const listed = c.state().sessions.find((s) => s.id === fakeId);
    assert.ok(listed, "fake session not listed");
    assert.strictEqual(listed.title, "integration test question");
    await store.rename(fakeFile, "Renamed by test");
    await c.refreshSessions();
    assert.strictEqual(c.state().sessions.find((s) => s.id === fakeId)?.title, "Renamed by test");
    fs.rmSync(fakeFile);
    await c.refreshSessions();
    assert.ok(!c.state().sessions.some((s) => s.id === fakeId));
  });

  // ---------- terminal backend ----------

  await config.update("backend", "terminal", vscode.ConfigurationTarget.Global);

  await test("terminal: New chat starts free-pi-cli and it keeps running", async () => {
    const entry = await c.newChat(cwd);
    assert.ok(entry, "no terminal");
    const opts = entry.terminal.creationOptions as vscode.TerminalOptions;
    assert.ok(Array.isArray(opts.shellArgs) && opts.shellArgs.includes("--new"), JSON.stringify(opts.shellArgs));
    assert.ok(String(opts.shellArgs![0]).endsWith(path.join("dist", "index.js")));
    await sleep(8000);
    assert.strictEqual(entry.terminal.exitStatus, undefined, `free-pi-cli exited: ${JSON.stringify(entry.terminal.exitStatus)}`);
    entry.terminal.dispose();
  });

  await test("terminal: mentions and slash commands go to the running chat", async () => {
    const entry = await c.newChat(cwd);
    assert.ok(entry);
    await entry.ready;
    await vscode.commands.executeCommand("freepi-chat.addToChat", vscode.Uri.file(path.join(folder, "hello.txt")));
    await c.sendToChat("/usage", { execute: true, cwd });
    assert.strictEqual(entry.terminal.exitStatus, undefined);
    entry.terminal.dispose();
  });

  await test("MCP: free-pi-cli mcp list --json parses", async () => {
    const r = await c.runCli(["mcp", "list", "--json"], cwd);
    assert.ok(r);
    const data = JSON.parse(r.stdout);
    assert.ok(Array.isArray(data.servers));
    note = `${data.servers.length} server(s)`;
  });

  // ---------- native chat (RPC bridge) ----------

  await config.update("backend", "native", vscode.ConfigurationTarget.Global);

  await test("native: chat starts and loads models, thinking levels and commands", async () => {
    await c.newChat(cwd);
    const info = await until("ready", () => lastInfo()?.info.phase === "ready" && lastInfo()!.info, 120000);
    assert.ok(info.models.length > 3, "models");
    assert.ok(info.thinkingLevels.length > 0, "thinking levels");
    assert.ok(info.commands.some((x) => x.name === "usage"), "Free Pi commands");
    assert.ok(Object.keys(info.statuses).length > 0, "statuses");
    note = `${info.models.length} models, ${info.commands.length} commands, model ${info.model?.id}`;
  });

  await test("native: mention and Fix with Free Pi insert into the chat input", async () => {
    const n = posts.length;
    const file = vscode.Uri.file(path.join(folder, "hello.txt"));
    await vscode.commands.executeCommand("freepi-chat.addToChat", file);
    await vscode.commands.executeCommand("freepi-chat.fixDiagnostic", file, 0, "Something is wrong");
    const inserts = posts.slice(n).filter((p) => p.type === "chat:insert").map((p) => (p as any).text);
    assert.ok(inserts.includes("@hello.txt "), JSON.stringify(inserts));
    assert.ok(inserts.some((t) => t.startsWith("Fix this problem at @hello.txt:1: Something is wrong")), JSON.stringify(inserts));
  });

  await test("native: thinking level and model switch", async () => {
    const info = lastInfo()!.info;
    const level = info.thinkingLevels.find((l) => l !== info.thinkingLevel) ?? info.thinkingLevels[0];
    await c.chat.setThinking(level);
    assert.strictEqual(lastInfo()!.info.thinkingLevel, level);
    const original = info.model!;
    const other = info.models.find((m) => m.provider === original.provider && m.id !== original.id && /free/i.test(m.name));
    if (other) {
      await c.chat.setModel(other.provider, other.id);
      assert.strictEqual(lastInfo()!.info.model?.id, other.id);
      await c.chat.setModel(original.provider, original.id);
      assert.strictEqual(lastInfo()!.info.model?.id, original.id);
    }
    if (info.thinkingLevel) await c.chat.setThinking(info.thinkingLevel);
    note = other ? `switched to ${other.id} and back` : "no second free model";
  });

  if (prompts) {
    await test("native: prompt streams an answer", async () => {
      const n = posts.length;
      await c.chat.send("Reply with the single word: pong");
      await until("agent_settled", () => settledSince(n), 150000);
      const text = lastAssistantText(n);
      assert.match(text, /pong/i, text);
      assert.ok(eventsSince(n).some((e) => e.type === "message_update"), "no streaming updates");
    });

    await test("native: /name renames the session", async () => {
      await c.chat.send("/name Integration test");
      await until("session name", () => lastInfo()?.info.sessionName === "Integration test", 30000);
    });

    await test("native: tool call runs and reports its result", async () => {
      const n = posts.length;
      await c.chat.send("Use the read tool to read hello.txt, then reply with its exact content and nothing else.");
      await until("agent_settled", () => settledSince(n), 150000);
      const ends = eventsSince(n).filter((e) => e.type === "tool_execution_end");
      assert.ok(ends.some((e) => e.toolName === "read" && !e.isError), JSON.stringify(ends.map((e) => e.toolName)));
      assert.match(lastAssistantText(n), /hello from the integration test/i);
    });

    await test("native: Free Pi question answered with a typed custom answer", async () => {
      const n = posts.length;
      let answered = false;
      const sub = c.chat.onDidPost((m) => {
        if (m.type !== "chat:dialog" || answered) return;
        answered = true;
        if (m.dialog.method === "select" && m.dialog.freeTextOption) c.chat.respondDialog(m.dialog.id, { value: m.dialog.freeTextOption }, "Neither: use 3-space indentation");
        else if (m.dialog.method === "input") c.chat.respondDialog(m.dialog.id, { value: "Neither: use 3-space indentation" });
        else c.chat.respondDialog(m.dialog.id, { cancelled: true });
      });
      try {
        await c.chat.send(
          "Call the ask_user tool now: question 'Tabs or spaces?', two options: 'Tabs' (pros: ['smaller files'], cons: ['mixed rendering']) and 'Spaces' (pros: ['consistent look'], cons: ['more bytes']). Then reply with one line saying exactly what I chose.",
        );
        await until("agent_settled", () => settledSince(n), 180000);
      } finally {
        sub.dispose();
      }
      const toolEnd = eventsSince(n).find((e) => e.type === "tool_execution_end" && e.toolName === "ask_user");
      if (!toolEnd) {
        note = "model did not call ask_user (Free Pi experiment may be off)";
        return;
      }
      assert.ok(answered, "no question was shown");
      assert.strictEqual(toolEnd.result?.details?.outcome, "other", JSON.stringify(toolEnd.result?.details));
      assert.match(lastAssistantText(n), /3/);
    });

    await test("native: fork from the first message", async () => {
      const before = lastInfo()!.info.sessionId;
      const n = posts.length;
      await c.chat.forkFrom(0, "Reply with the single word: pong");
      await until("new session", () => lastInfo()!.info.sessionId !== before && lastInfo()!.info.sessionId, 30000);
      const insert = posts.slice(n).find((p) => p.type === "chat:insert" && (p as any).replace);
      assert.ok(insert && (insert as any).text === "Reply with the single word: pong", JSON.stringify(insert));
    });
  }

  await test("native: open this session in the terminal", async () => {
    const id = lastInfo()!.info.sessionId;
    const before = vscode.window.terminals.length;
    await c.chat.openInTerminal();
    assert.strictEqual(c.chat.active, false);
    await until("terminal", () => vscode.window.terminals.length > before, 10000);
    const t = vscode.window.terminals[vscode.window.terminals.length - 1];
    const args = (t.creationOptions as vscode.TerminalOptions).shellArgs as string[];
    if (id) assert.ok(args.includes("--session") && args.includes(id), JSON.stringify(args));
    await sleep(6000);
    assert.strictEqual(t.exitStatus, undefined, `resume exited: ${JSON.stringify(t.exitStatus)}`);
    t.dispose();
  });

  await test("experimental bridge check command", async () => {
    await vscode.commands.executeCommand("freepi-chat.testBridge");
  });

  // ---------- cleanup ----------

  await config.update("backend", undefined, vscode.ConfigurationTarget.Global);
  await c.chat.stop();
  for (const t of vscode.window.terminals) t.dispose();
  await sleep(1500);
  fs.rmSync(fakeDir, { recursive: true, force: true });

  if (process.env.FREEPI_TEST_RESULTS) fs.writeFileSync(process.env.FREEPI_TEST_RESULTS, JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.ok);
  if (failed.length) throw new Error(`${failed.length} integration test(s) failed`);
}

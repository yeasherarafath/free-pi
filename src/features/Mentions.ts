import * as path from "path";
import * as vscode from "vscode";
import type { FreePiController } from "../FreePiController";
import { formatMention } from "../terminal/launchArgs";

function relativeTo(cwd: string | undefined, file: string): string {
  if (!cwd) return file;
  const rel = path.relative(cwd, file);
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : file;
}

export function registerMentions(controller: FreePiController): vscode.Disposable[] {
  const addFiles = async (uri?: vscode.Uri, uris?: vscode.Uri[]) => {
    const targets = uris?.length ? uris : uri ? [uri] : vscode.window.activeTextEditor ? [vscode.window.activeTextEditor.document.uri] : [];
    const files = targets.filter((u) => u.scheme === "file");
    if (!files.length) return;
    const cwd = controller.cwdFor(files[0]);
    const text = files.map((u) => formatMention(relativeTo(cwd, u.fsPath))).join("");
    await controller.sendToChat(text, { execute: false, cwd });
  };

  const addSelection = async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.uri.scheme !== "file") return;
    const cwd = controller.cwdFor(editor.document.uri);
    const rel = relativeTo(cwd, editor.document.uri.fsPath);
    const text = editor.selections
      .map((s) => {
        const end = s.end.character === 0 && s.end.line > s.start.line ? s.end.line : s.end.line + 1;
        return formatMention(rel, { start: s.start.line + 1, end });
      })
      .join("");
    await controller.sendToChat(text, { execute: false, cwd });
  };

  const fixDiagnostic = async (uri: vscode.Uri, line: number, message: string) => {
    const cwd = controller.cwdFor(uri);
    const ref = formatMention(relativeTo(cwd, uri.fsPath), { start: line + 1, end: line + 1 }).trim();
    const text = `Fix this problem at ${ref}: ${message.replace(/\s+/g, " ").trim()}`;
    await controller.sendToChat(text, { execute: false, cwd });
  };

  const codeActions: vscode.CodeActionProvider = {
    provideCodeActions(document, _range, context) {
      if (document.uri.scheme !== "file") return [];
      return context.diagnostics.slice(0, 3).map((d) => {
        const action = new vscode.CodeAction(`Fix with Free Pi: ${d.message.split("\n")[0].slice(0, 60)}`, vscode.CodeActionKind.QuickFix);
        action.diagnostics = [d];
        action.command = {
          command: "freepi-chat.fixDiagnostic",
          title: "Fix with Free Pi",
          arguments: [document.uri, d.range.start.line, d.message],
        };
        return action;
      });
    },
  };

  return [
    vscode.commands.registerCommand("freepi-chat.addToChat", addFiles),
    vscode.commands.registerCommand("freepi-chat.addSelectionToChat", addSelection),
    vscode.commands.registerCommand("freepi-chat.fixDiagnostic", fixDiagnostic),
    vscode.languages.registerCodeActionsProvider({ scheme: "file" }, codeActions, {
      providedCodeActionKinds: [vscode.CodeActionKind.QuickFix],
    }),
  ];
}

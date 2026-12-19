import * as vscode from "vscode";
import { normalizeCwd } from "../cli/FreePiPaths";
import type { FreePiController } from "../FreePiController";

const PROMPT =
  "Write a Conventional Commits message (type(scope): summary, then an optional short body) for the staged changes " +
  "in this repository. Run `git diff --staged` to see them; if nothing is staged, use `git diff`. " +
  "Do not commit or change any files. Reply with only the commit message.";

// The SCM title menu passes the git SourceControl, whose rootUri is the repository folder.
export async function generateCommitMessage(controller: FreePiController, scm?: { rootUri?: vscode.Uri }): Promise<void> {
  const cwd = scm?.rootUri?.scheme === "file" ? normalizeCwd(scm.rootUri.fsPath) : controller.currentCwd();
  await controller.sendToChat(PROMPT, { execute: true, cwd });
}

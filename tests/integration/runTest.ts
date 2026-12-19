// Runs tests/integration/suite.ts inside a real VS Code (the installed one when found, otherwise a
// downloaded build) with a throwaway profile, an empty extensions dir and a temp workspace.
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { runTests } from "@vscode/test-electron";

function installedCode(): string | undefined {
  const candidates =
    process.platform === "win32"
      ? [path.join(process.env.LOCALAPPDATA ?? "", "Programs", "Microsoft VS Code", "Code.exe"), "C:\\Program Files\\Microsoft VS Code\\Code.exe"]
      : process.platform === "darwin"
        ? ["/Applications/Visual Studio Code.app/Contents/MacOS/Electron"]
        : ["/usr/share/code/code", "/usr/bin/code"];
  return process.env.VSCODE_EXECUTABLE ?? candidates.find((p) => fs.existsSync(p));
}

async function main(): Promise<void> {
  const root = path.resolve(__dirname, "..", "..");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "freepi-it-"));
  const workspace = path.join(tmp, "workspace");
  fs.mkdirSync(workspace);
  fs.writeFileSync(path.join(workspace, "hello.txt"), "hello from the integration test\n");
  const results = path.join(tmp, "results.json");

  try {
    await runTests({
      vscodeExecutablePath: installedCode(),
      extensionDevelopmentPath: root,
      extensionTestsPath: path.join(__dirname, "suite.js"),
      launchArgs: [workspace, "--user-data-dir", path.join(tmp, "user"), "--extensions-dir", path.join(tmp, "ext"), "--disable-workspace-trust", "--skip-welcome", "--skip-release-notes"],
      extensionTestsEnv: { FREEPI_TEST_RESULTS: results, FREEPI_CHOICE: process.env.FREEPI_CHOICE ?? "1", FREEPI_IT_PROMPTS: process.env.FREEPI_IT_PROMPTS ?? "1" },
    });
  } finally {
    if (fs.existsSync(results)) {
      const list: { name: string; ok: boolean; ms: number; error?: string; note?: string }[] = JSON.parse(fs.readFileSync(results, "utf8"));
      for (const r of list) console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name} (${r.ms} ms)${r.note ? ` — ${r.note}` : ""}${r.error ? `\n     ${r.error.split("\n").slice(0, 4).join("\n     ")}` : ""}`);
      console.log(`\n${list.filter((r) => r.ok).length}/${list.length} passed`);
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

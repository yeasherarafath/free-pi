import { execFile } from "child_process";

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface ExecOptions {
  cwd?: string;
  timeout?: number;
  env?: NodeJS.ProcessEnv;
}

const text = (data: unknown) => (Buffer.isBuffer(data) ? data.toString("utf8") : String(data ?? ""));

// Output is read as raw bytes (encoding "buffer") so no stream StringDecoder is involved: a broken
// string_decoder in a shared extension host then cannot make free-pi-cli look "not installed".
// Never rejects for a non-zero exit: callers such as `mcp list` print useful output and exit 1.
export function execFileResult(file: string, args: string[], opts: ExecOptions = {}): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { cwd: opts.cwd, timeout: opts.timeout ?? 15000, env: opts.env, windowsHide: true, maxBuffer: 16 * 1024 * 1024, encoding: "buffer" },
      (err, stdout, stderr) => {
        if (err && typeof (err as NodeJS.ErrnoException).code !== "number") {
          reject(err);
          return;
        }
        const code = err ? Number((err as NodeJS.ErrnoException).code) : 0;
        resolve({ code, stdout: text(stdout), stderr: text(stderr) });
      },
    );
  });
}

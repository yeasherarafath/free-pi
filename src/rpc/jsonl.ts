// Strict JSONL framing as pi's RPC docs require: split only on LF (never U+2028/U+2029), strip a trailing CR.
export class JsonlDecoder {
  private buffer = "";

  constructor(
    private readonly onRecord: (record: any) => void,
    private readonly onNoise: (line: string) => void = () => {},
  ) {}

  push(chunk: string): void {
    this.buffer += chunk;
    let index: number;
    while ((index = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, index).replace(/\r$/, "");
      this.buffer = this.buffer.slice(index + 1);
      this.emit(line);
    }
  }

  end(): void {
    if (this.buffer) this.emit(this.buffer.replace(/\r$/, ""));
    this.buffer = "";
  }

  private emit(line: string): void {
    if (!line.trim()) return;
    let record: unknown;
    try {
      record = JSON.parse(line);
    } catch {
      this.onNoise(line);
      return;
    }
    if (record && typeof record === "object") this.onRecord(record);
    else this.onNoise(line);
  }
}

export function encodeJsonl(record: unknown): string {
  return JSON.stringify(record) + "\n";
}

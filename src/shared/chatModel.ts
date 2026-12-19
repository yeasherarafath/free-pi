// Rebuilds the conversation from pi RPC session events (delta-only message_update records)
// and from get_messages history. Pure: shared by the webview and the tests.

export interface ToolRun {
  id: string;
  name: string;
  args: any;
  status: "pending" | "running" | "done" | "error";
  partial?: any;
  result?: any;
  durationMs?: number;
}

export interface ChatMessage {
  key: number;
  role: string;
  message: any;
  streaming: boolean;
}

const HIDDEN_ROLES = new Set(["system", "toolResult"]);

export class ChatModel {
  messages: ChatMessage[] = [];
  readonly tools = new Map<string, ToolRun>();
  private readonly owner = new Map<string, number>();
  private seq = 0;

  reset(history: any[] = []): void {
    this.messages = [];
    this.tools.clear();
    this.owner.clear();
    for (const message of history) this.add(message, false);
  }

  // Returns the keys of messages whose rendering changed.
  apply(event: any): number[] {
    switch (event?.type) {
      case "message_start":
        return this.add(event.message, true);
      case "message_update":
        return this.update(event.assistantMessageEvent);
      case "message_end":
        return this.end(event.message);
      case "tool_execution_start":
        return this.tool(event.toolCallId, event.toolName, { args: event.args, status: "running" });
      case "tool_execution_update":
        return this.tool(event.toolCallId, event.toolName, { args: event.args, partial: event.partialResult, status: "running" });
      case "tool_execution_end":
        return this.tool(event.toolCallId, event.toolName, {
          result: event.result,
          status: event.isError ? "error" : "done",
          durationMs: event.durationMs,
        });
      default:
        return [];
    }
  }

  visible(): ChatMessage[] {
    return this.messages.filter((m) => !HIDDEN_ROLES.has(m.role) && !(m.role === "custom" && m.message?.display === false));
  }

  private add(message: any, streaming: boolean): number[] {
    if (!message?.role) return [];
    if (message.role === "toolResult") {
      if (!streaming) return this.toolResult(message);
      return [];
    }
    const copy = { ...message, content: Array.isArray(message.content) ? message.content.map((b: any) => ({ ...b })) : message.content };
    const entry: ChatMessage = { key: ++this.seq, role: message.role, message: copy, streaming };
    this.messages.push(entry);
    if (Array.isArray(copy.content)) {
      for (const block of copy.content) if (block?.type === "toolCall" && block.id) this.registerCall(block.id, block.name, block.arguments, entry.key);
    }
    return [entry.key];
  }

  private current(): ChatMessage | undefined {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i];
      if (m.streaming && m.role === "assistant") return m;
    }
    return undefined;
  }

  private update(ev: any): number[] {
    const target = this.current();
    if (!target || !ev) return [];
    const content: any[] = Array.isArray(target.message.content) ? target.message.content : (target.message.content = []);
    const i = ev.contentIndex;
    switch (ev.type) {
      case "text_start":
        content[i] = { type: "text", text: "" };
        break;
      case "text_delta":
        content[i] ??= { type: "text", text: "" };
        content[i].text = (content[i].text ?? "") + ev.delta;
        break;
      case "text_end":
        content[i] = { ...(content[i] ?? {}), type: "text", text: typeof ev.content === "string" ? ev.content : content[i]?.text ?? "" };
        break;
      case "thinking_start":
        content[i] = { type: "thinking", thinking: "" };
        break;
      case "thinking_delta":
        content[i] ??= { type: "thinking", thinking: "" };
        content[i].thinking = (content[i].thinking ?? "") + ev.delta;
        break;
      case "thinking_end":
        content[i] = { ...(content[i] ?? {}), type: "thinking", thinking: typeof ev.content === "string" ? ev.content : content[i]?.thinking ?? "" };
        break;
      case "toolcall_start":
        content[i] = { type: "toolCall", id: ev.id, name: ev.toolName, arguments: {}, partialJson: "" };
        this.registerCall(ev.id, ev.toolName, {}, target.key);
        break;
      case "toolcall_delta":
        if (content[i]) content[i].partialJson = (content[i].partialJson ?? "") + ev.delta;
        break;
      case "toolcall_end":
        if (ev.toolCall) {
          content[i] = { ...ev.toolCall };
          this.registerCall(ev.toolCall.id, ev.toolCall.name, ev.toolCall.arguments, target.key);
        }
        break;
      default:
        return [];
    }
    return [target.key];
  }

  private end(message: any): number[] {
    if (!message?.role) return [];
    if (message.role === "toolResult") return this.toolResult(message);
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i];
      if (m.streaming && m.role === message.role) {
        m.message = message;
        m.streaming = false;
        if (Array.isArray(message.content)) {
          for (const block of message.content) if (block?.type === "toolCall" && block.id) this.registerCall(block.id, block.name, block.arguments, m.key);
        }
        return [m.key];
      }
    }
    return this.add(message, false);
  }

  private registerCall(id: string, name: string, args: any, key: number): void {
    this.owner.set(id, key);
    const run = this.tools.get(id);
    if (run) {
      run.name = name ?? run.name;
      if (args && Object.keys(args).length) run.args = args;
    } else {
      this.tools.set(id, { id, name, args: args ?? {}, status: "pending" });
    }
  }

  private toolResult(message: any): number[] {
    return this.tool(message.toolCallId, message.toolName, {
      result: { content: message.content, details: message.details },
      status: message.isError ? "error" : "done",
    });
  }

  private tool(id: string, name: string, patch: Partial<ToolRun>): number[] {
    if (!id) return [];
    const run = this.tools.get(id) ?? { id, name, args: {}, status: "pending" as const };
    Object.assign(run, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
    if (name) run.name = name;
    this.tools.set(id, run);
    const key = this.owner.get(id);
    return key === undefined ? [] : [key];
  }
}

export function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((b: any) => b?.type === "text" && typeof b.text === "string")
    .map((b: any) => b.text)
    .join("\n");
}

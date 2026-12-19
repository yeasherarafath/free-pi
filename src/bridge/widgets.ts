type AnyFn = (...args: any[]) => any;

// free-pi-cli patches many terminal-only internals of InteractiveMode (footer, editor, paste...).
// Anything the bridge does not implement resolves to an inert value that absorbs calls and property reads.
export function inert(): any {
  const fn = function () {};
  return new Proxy(fn, {
    get(_t, prop) {
      if (prop === "then") return undefined;
      if (prop === Symbol.toPrimitive) return (hint: string) => (hint === "string" ? "" : 0);
      if (typeof prop === "symbol") return undefined;
      return inert();
    },
    apply: () => inert(),
    construct: () => inert(),
  });
}

// pi's RPC mode drops widget component factories. Render them to text lines (ANSI and OSC 8 links kept)
// so ads and other widgets still reach the client. Rendering also fires the widget's "painted" callback.
export function wrapUiContext<T extends { setWidget: AnyFn; theme?: unknown }>(ui: T, width: number, log: (m: string) => void): T {
  return new Proxy(ui, {
    get(target, prop, receiver) {
      // Custom terminal components cannot be shown over RPC. Without custom(), free-pi-cli falls back to
      // select dialogs (ask_user side-by-side choices, the free-model offer) instead of reading "cancelled".
      if (prop === "custom") return undefined;
      if (prop !== "setWidget") return Reflect.get(target, prop, receiver);
      return (key: string, content: unknown, options?: unknown) => {
        if (typeof content !== "function") return target.setWidget(key, content, options);
        try {
          const component = (content as AnyFn)({ requestRender() {} }, target.theme);
          const lines: string[] = component?.render?.(width) ?? [];
          component?.dispose?.();
          return target.setWidget(key, lines, options);
        } catch (err) {
          log(`could not render widget ${key}: ${(err as Error).message}`);
          return undefined;
        }
      };
    },
  });
}

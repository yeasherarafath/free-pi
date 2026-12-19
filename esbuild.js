const esbuild = require("esbuild");
const path = require("path");
const { execSync } = require("child_process");

const args = process.argv.slice(2);
const isWatch = args.includes("--watch");

function buildTailwind() {
  console.log("Building Tailwind CSS...");
  execSync(
    `npx tailwindcss -i src/webview/styles.css -o dist/webview.css`,
    { stdio: "inherit" }
  );
  console.log("Tailwind CSS build complete: dist/webview.css");
}

async function build() {
  buildTailwind();

  const extConfig = {
    entryPoints: [path.resolve(__dirname, "src/extension.ts")],
    bundle: true,
    outfile: path.resolve(__dirname, "dist/extension.js"),
    external: ["vscode"],
    format: "cjs",
    platform: "node",
    sourcemap: true,
    minify: false,
  };

  const webviewConfig = {
    entryPoints: [path.resolve(__dirname, "src/webview/app.ts")],
    bundle: true,
    outfile: path.resolve(__dirname, "dist/webview.js"),
    format: "iife",
    platform: "browser",
    sourcemap: true,
    minify: false,
  };

  // Experimental RPC bridge: plain ESM files loaded by node --import, not by VS Code.
  const bridgeConfig = {
    entryPoints: ["register", "hooks", "mode"].map((n) => path.resolve(__dirname, `src/bridge/${n}.ts`)),
    bundle: true,
    outdir: path.resolve(__dirname, "dist/bridge"),
    outExtension: { ".js": ".mjs" },
    format: "esm",
    platform: "node",
    target: "node22",
    sourcemap: false,
    minify: false,
  };

  if (isWatch) {
    const extCtx = await esbuild.context(extConfig);
    const wvCtx = await esbuild.context(webviewConfig);
    const brCtx = await esbuild.context(bridgeConfig);
    await Promise.all([extCtx.watch(), wvCtx.watch(), brCtx.watch()]);
    console.log("Watching for changes...");
  } else {
    await Promise.all([
      esbuild.build(extConfig),
      esbuild.build(webviewConfig),
      esbuild.build(bridgeConfig),
    ]);
    console.log("Build complete: dist/extension.js + dist/webview.js + dist/bridge/");
  }
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});

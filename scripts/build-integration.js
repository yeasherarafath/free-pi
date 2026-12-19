// Bundles the integration tests into dist-test/integration (see tests/integration).
const esbuild = require("esbuild");
const path = require("path");
const root = path.join(__dirname, "..");
Promise.all([
  esbuild.build({
    entryPoints: [path.join(root, "tests/integration/runTest.ts")],
    bundle: true, platform: "node", format: "cjs", target: "node20",
    outfile: path.join(root, "dist-test/integration/runTest.js"),
    external: ["@vscode/test-electron"], logLevel: "warning",
  }),
  esbuild.build({
    entryPoints: [path.join(root, "tests/integration/suite.ts")],
    bundle: true, platform: "node", format: "cjs", target: "node20",
    outfile: path.join(root, "dist-test/integration/suite.js"),
    external: ["vscode"], logLevel: "warning",
  }),
]).catch((err) => {
  console.error(err);
  process.exit(1);
});

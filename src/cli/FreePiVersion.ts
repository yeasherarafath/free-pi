export const MIN_CLI_VERSION = "0.6.41";

export function parseVersion(output: string): string | null {
  const match = output.match(/(\d+)\.(\d+)\.(\d+)/);
  return match ? match[0] : null;
}

export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return Math.sign(diff);
  }
  return 0;
}

export function meetsMinimum(version: string, min: string = MIN_CLI_VERSION): boolean {
  return compareVersions(version, min) >= 0;
}

// The RPC bridge patches free-pi-cli internals, so it only runs on versions it was tested with.
export const BRIDGE_TESTED_VERSIONS = ["0.6.41"];

export function isBridgeTested(version: string): boolean {
  return BRIDGE_TESTED_VERSIONS.includes(version);
}

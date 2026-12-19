export type GroupLabel = "Today" | "Yesterday" | "Earlier";

export function groupByDay<T extends { modified: number }>(items: T[], now: Date = new Date()): { label: GroupLabel; items: T[] }[] {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const groups: Record<GroupLabel, T[]> = { Today: [], Yesterday: [], Earlier: [] };
  for (const item of items) {
    const label: GroupLabel = item.modified >= startOfToday ? "Today" : item.modified >= startOfYesterday ? "Yesterday" : "Earlier";
    groups[label].push(item);
  }
  return (["Today", "Yesterday", "Earlier"] as const)
    .filter((label) => groups[label].length)
    .map((label) => ({ label, items: groups[label] }));
}

export function relativeTime(ms: number, now: number = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(ms).toLocaleDateString();
}

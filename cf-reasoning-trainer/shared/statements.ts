// C8: the two Codeforces page kinds a captured statement may come from, and the problem each one names.
// Shared so the workspace and the server accept exactly the same pages.
export function capturedProblem(pageUrl: string): { contestId: number; index: string } | null {
  let url: URL; try { url = new URL(pageUrl); } catch { return null; }
  if (url.protocol !== "https:" || !["codeforces.com", "www.codeforces.com"].includes(url.hostname)) return null;
  const m = /^\/(?:problemset\/problem\/(\d{1,5})\/([A-Z][0-9]?)|contest\/(\d{1,5})\/problem\/([A-Z][0-9]?))\/?$/.exec(url.pathname);
  if (!m) return null;
  return { contestId: Number(m[1] ?? m[3]), index: m[2] ?? m[4] };
}

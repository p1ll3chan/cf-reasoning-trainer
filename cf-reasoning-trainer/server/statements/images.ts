// Statement images (S1 §2.8). Images reach the browser only through GET /api/cf-image, and that
// endpoint fetches only from this allowlist. Without it the endpoint would be an SSRF vector and an
// open image proxy, so treat this list as a security control.
export const IMAGE_HOSTS = new Set(["codeforces.com", "www.codeforces.com", "espresso.codeforces.com", "assets.codeforces.com", "userpic.codeforces.org"]);
export const IMAGE_LIMITS = { bytes: 3 * 1024 * 1024, redirects: 2, timeoutMs: 10_000 };

// Resolves a statement src ("/predownloaded/..", "//espresso...", "https://...") to an absolute
// allowlisted URL, or null. Rejects other schemes, other hosts, IP literals, ports and credentials.
export function allowedImageUrl(src: string): URL | null {
  let url: URL;
  try { url = new URL(src.trim(), "https://codeforces.com/"); } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (/^\d+(\.\d+){3}$/.test(host) || host.includes(":") || host.startsWith("[")) return null;
  if (!IMAGE_HOSTS.has(host)) return null;
  url.protocol = "https:";
  url.hash = "";
  return url;
}

export function imageProxyPath(src: string): string | null {
  const url = allowedImageUrl(src);
  return url ? `/api/cf-image?src=${encodeURIComponent(url.toString())}` : null;
}

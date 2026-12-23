// Reads the statement of the Codeforces problem page this tab shows: the .problemindexholder (or bare
// .problem-statement) HTML and nothing else. Pure: it takes a document-like root, so tests can run it.
// A Cloudflare check page has no statement, so it returns null there and the student finishes the check.
globalThis.cpteamExtract = function extract(root) {
  const LIMIT = 512 * 1024;
  const holder = root.querySelector("div.problemindexholder");
  const node = holder && holder.querySelector(".problem-statement") ? holder : root.querySelector(".problem-statement");
  if (!node) return { ok: false, reason: "no-statement" };
  const html = node.outerHTML;
  if (html.length > LIMIT) return { ok: false, reason: "too-large" };
  return { ok: true, html };
};

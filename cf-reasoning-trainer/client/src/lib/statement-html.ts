// S1: the one place statement HTML is sanitised and math is rendered. Order matters (§2.9):
// 1. sanitise the raw HTML with DOMPurify, 2. mount it, 3. run KaTeX over the mounted DOM.
// Running DOMPurify after KaTeX would strip its output; running KaTeX on unsanitised HTML would render
// untrusted markup. Never reorder these steps.
import DOMPurify from "dompurify";
import renderMathInElement from "katex/contrib/auto-render";

// Why each allowance exists:
// - ALLOWED_TAGS: the structural and inline tags Codeforces statements use (paragraphs, lists, tables
//   for small grids, sub/sup, code/pre for inline examples, img for figures). No forms, frames, SVG or
//   MathML: none occur in statements and all widen the attack surface.
// - class: kept so the statement CSS can style tex-span / tex-font-style-* (legacy italics and bold),
//   section-title, property-title and test-example-line*; everything else falls back to plain styles.
// - img src: only same-origin "/api/cf-image?src=..." (the server already rewrote every image to the
//   allowlisted proxy); any other src is removed by the hook below.
// - a href: only http(s); the server set target/rel.
const CONFIG = {
  ALLOWED_TAGS: ["p", "div", "span", "br", "b", "strong", "i", "em", "u", "s", "sub", "sup", "small", "code", "pre", "ul", "ol", "li", "center",
    "table", "thead", "tbody", "tr", "th", "td", "img", "a", "blockquote", "hr", "h1", "h2", "h3", "h4", "tt", "font"],
  ALLOWED_ATTR: ["class", "src", "alt", "title", "width", "height", "href", "target", "rel", "colspan", "rowspan", "align"],
  ALLOW_DATA_ATTR: false,
};
let hooked = false;
function hook() {
  if (hooked) return; hooked = true;
  DOMPurify.addHook("afterSanitizeAttributes", node => {
    const el = node as Element;
    if (el.tagName === "IMG") { const src = el.getAttribute("src") ?? ""; if (!src.startsWith("/api/cf-image?src=")) el.remove(); else el.setAttribute("loading", "lazy"); }
    if (el.tagName === "A") { const href = el.getAttribute("href") ?? ""; if (!/^https?:\/\//i.test(href)) el.removeAttribute("href"); else { el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener noreferrer"); } }
  });
}
export function sanitizeStatement(html: string): string { hook(); return DOMPurify.sanitize(html, CONFIG) as unknown as string; }

// Codeforces' own delimiters. Display ($$$$$$) is listed first so it is tried before inline ($$$) at
// the same position; otherwise $$$$$$x$$$$$$ would split into two empty inline spans. Legacy
// statements have no delimiters (plain <i> and entities) and pass through untouched.
export function renderStatementMath(el: HTMLElement) {
  renderMathInElement(el, {
    delimiters: [{ left: "$$$$$$", right: "$$$$$$", display: true }, { left: "$$$", right: "$$$", display: false }],
    throwOnError: false, ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code"],
  });
}

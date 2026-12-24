// Codeforces statement parser (S1). Pure: takes the HTML of a problemset page or a contest
// "problems" page and returns the parsed statements. No network calls in here, so every rule is
// tested against saved fixtures (tests/fixtures/codeforces).
import { parse, type HTMLElement, NodeType, type Node } from "node-html-parser";
import { imageProxyPath } from "./images";

export type Sample = { input: string; output: string; truncated: boolean };
export type ParsedStatement = {
  index: string; title: string; timeLimit: string; memoryLimit: string;
  statementHtml: string; inputSpecHtml: string; outputSpecHtml: string; noteHtml: string;
  samples: Sample[];
};
export class StatementParseError extends Error {}

const INDEX = /^[A-Z][0-9]?$/;
// <pre> must be parsed as elements (not raw text) so sample line divs and <br> are visible.
export const parseHtml = (html: string) => parse(html, { blockTextElements: { script: false, style: false, noscript: false } });

// Text of one sample <pre>, in the order the brief requires:
// 1. newer pages put each line in its own div.test-example-line, so join those with "\n"
//    (reading the pre's text directly would glue "3", "1 2 3" into "31 2 3");
// 2. older pages put raw text with <br> between lines;
// 3. normalise CRLF, drop the newline a browser ignores right after <pre>, drop one trailing
//    newline, and keep every other character (inner spaces, trailing spaces on a line) exactly.
export function sampleText(pre: HTMLElement): string {
  const lines = pre.querySelectorAll("div.test-example-line");
  let text: string;
  if (lines.length) text = lines.map(line => decode(line.textContent).replace(/\r?\n$/, "")).join("\n");
  else text = rawText(pre);
  text = text.replace(/\r\n?/g, "\n");
  if (text.startsWith("\n")) text = text.slice(1);
  if (text.endsWith("\n")) text = text.slice(0, -1);
  return text;
}
function rawText(node: Node): string {
  let out = "";
  for (const child of node.childNodes) {
    if (child.nodeType === NodeType.TEXT_NODE) out += decode(child.rawText);
    else if (child.nodeType === NodeType.ELEMENT_NODE) {
      const el = child as HTMLElement;
      out += el.tagName === "BR" ? "\n" : rawText(el);
    }
  }
  return out;
}
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
function decode(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") { const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : Number(name.slice(1)); return Number.isFinite(code) ? String.fromCodePoint(code) : whole; }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

// Codeforces prints "..." where a large sample was cut from the page; the full data is not in the HTML.
export function looksTruncated(text: string) {
  return /(^|\n)\s*(\.\.\.|…)\s*$/.test(text) || /\.\.\.\s*$/.test(text);
}

// Inner HTML of a section without its "Input"/"Output"/"Note" heading, with images pointed at
// the allowlisted proxy and anything executable removed (the client sanitises again).
function sectionHtml(el: HTMLElement | null, dropTitle: boolean): string {
  if (!el) return "";
  const copy = parseHtml(el.outerHTML).firstChild as HTMLElement;
  if (dropTitle) copy.querySelector(":scope > .section-title")?.remove();
  for (const bad of copy.querySelectorAll("script, style, iframe, object, embed, form, input, button, link, meta")) bad.remove();
  for (const node of copy.querySelectorAll("*")) for (const name of Object.keys(node.attributes)) if (/^on/i.test(name)) node.removeAttribute(name);
  for (const img of copy.querySelectorAll("img")) {
    const proxied = imageProxyPath(img.getAttribute("src") ?? "");
    if (proxied) { img.setAttribute("src", proxied); img.removeAttribute("srcset"); } else img.remove();
  }
  for (const a of copy.querySelectorAll("a")) {
    const href = a.getAttribute("href") ?? "";
    const absolute = href.startsWith("/") && !href.startsWith("//") ? `https://codeforces.com${href}` : href;
    if (/^https?:\/\//i.test(absolute)) { a.setAttribute("href", absolute); a.setAttribute("target", "_blank"); a.setAttribute("rel", "noopener noreferrer"); }
    else a.removeAttribute("href");
  }
  return copy.innerHTML.trim();
}

function propertyValue(el: HTMLElement | null) {
  if (!el) return "";
  const copy = parseHtml(el.outerHTML).firstChild as HTMLElement;
  copy.querySelector(".property-title")?.remove();
  return decode(copy.textContent).trim();
}

function parseOne(statement: HTMLElement, indexHint: string | null): ParsedStatement {
  const header = statement.querySelector(":scope > .header");
  // Title is "A. Watermelon"; the letter before the dot is the index on both page kinds.
  const rawTitle = decode(header?.querySelector(".title")?.textContent ?? "").trim();
  const match = /^([A-Z][0-9]?)\.\s*(.+)$/.exec(rawTitle);
  const index = indexHint && INDEX.test(indexHint) ? indexHint : match?.[1] ?? "";
  if (!rawTitle || !INDEX.test(index)) throw new StatementParseError("statement header did not match");
  // Statement body: the unclassed div right after the header (legend). Selecting by position keeps
  // it apart from the classed specification and sample sections below.
  const body = statement.childNodes.find((n): n is HTMLElement => n.nodeType === NodeType.ELEMENT_NODE && (n as HTMLElement).tagName === "DIV" && !(n as HTMLElement).getAttribute("class")) ?? null;
  // Input / output FORMAT. Never bare ".input"/".output": those are the sample blocks inside .sample-test.
  const inputSpec = statement.querySelector(":scope > .input-specification");
  const outputSpec = statement.querySelector(":scope > .output-specification");
  // Notes under the samples.
  const note = statement.querySelector(":scope > .note");
  // Samples: each .input pre / .output pre INSIDE .sample-test, paired in order.
  const inputs = statement.querySelectorAll(".sample-test .input pre");
  const outputs = statement.querySelectorAll(".sample-test .output pre");
  const samples: Sample[] = inputs.map((pre, i) => {
    const input = sampleText(pre), output = outputs[i] ? sampleText(outputs[i]) : "";
    return { input, output, truncated: looksTruncated(input) || looksTruncated(output) };
  });
  return {
    index, title: match?.[2]?.trim() ?? rawTitle,
    // Limits live in the header as "time limit per test" + value; strip the label.
    timeLimit: propertyValue(header?.querySelector(".time-limit") ?? null),
    memoryLimit: propertyValue(header?.querySelector(".memory-limit") ?? null),
    statementHtml: sectionHtml(body, false), inputSpecHtml: sectionHtml(inputSpec, true),
    outputSpecHtml: sectionHtml(outputSpec, true), noteHtml: sectionHtml(note, true), samples,
  };
}

// A helper capture is the page as the browser shows it, after Codeforces' MathJax ran: each formula is
// rendered spans (MathJax_Preview, the MathJax frame, assistive MathML) next to a <script type="math/tex">
// that still holds the TeX. Put the TeX back between Codeforces' own delimiters ($$$ inline, $$$$$$
// display) and drop the rendered copies, so the client renders it with KaTeX like a fetched page.
// Pages without math scripts (server fetches, or MathJax not run yet) are returned unchanged.
const MATHJAX_RENDERED = ".MathJax_Preview, .MathJax, .MathJax_Display, .MathJax_SVG, .MathJax_SVG_Display, .MathJax_CHTML, .MJX_Assistive_MathML, mjx-container";
const escapeText = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export function restoreCapturedMath(html: string): string {
  const root = parse(html, { blockTextElements: { script: true, style: false, noscript: false } });
  const scripts = root.querySelectorAll("script").filter(s => /^math\/tex/i.test(s.getAttribute("type") ?? ""));
  if (!scripts.length) return html;
  for (const el of root.querySelectorAll(MATHJAX_RENDERED)) el.remove();
  for (const script of scripts) {
    const tex = script.rawText.trim(), mark = /mode\s*=\s*display/i.test(script.getAttribute("type") ?? "") ? "$$$$$$" : "$$$";
    script.replaceWith(tex ? `${mark}${escapeText(tex)}${mark}` : "");
  }
  return root.toString();
}

// Every statement on the page. A contest page holds one .problemindexholder per problem (its
// problemindex attribute is the index); a problemset page holds a single .problem-statement.
export function parseStatements(html: string): ParsedStatement[] {
  const root = parseHtml(html);
  const holders = root.querySelectorAll("div.problemindexholder");
  const found = holders.length
    ? holders.map(h => ({ statement: h.querySelector(".problem-statement"), index: h.getAttribute("problemindex") ?? null }))
    : root.querySelectorAll(".problem-statement").map(statement => ({ statement, index: null }));
  const parsed = found.filter(f => f.statement).map(f => parseOne(f.statement!, f.index));
  if (!parsed.length) throw new StatementParseError("no .problem-statement on the page");
  return parsed;
}

// Pages that are a Cloudflare interstitial rather than Codeforces content.
export function isChallengePage(status: number, headers: { get(name: string): string | null }, body: string) {
  return status === 403 || headers.get("cf-mitigated") === "challenge" || /Just a moment\.\.\.|Attention Required!/i.test(body.slice(0, 20_000));
}

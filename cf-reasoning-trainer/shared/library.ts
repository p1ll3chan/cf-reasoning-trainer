import { z } from "zod";
import type { Resource } from "./resources";

// C10 club library: links a club's staff and leads share with its members. Files stay where they are (for example Google Drive).
export const LIBRARY_LIMITS = { links: 500, title: 120, url: 500, topic: 40, note: 300 } as const;
const L = LIBRARY_LIMITS;
const optional = (max: number, message: string) => z.string().trim().max(max, message).nullish().transform(v => v || null);

/** The saved form of a web address, or null for anything that isn't a plain http(s) link. */
export function webLink(raw: string): string | null {
  let url: URL; try { url = new URL(raw.trim()); } catch { return null; }
  // "https://drive.google.com@evil.example" opens evil.example, so links with a sign-in part are refused.
  return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.toString() : null;
}
export const linkSite = (url: string) => new URL(url).hostname.replace(/^www\./, "");

export const clubLinkInput = z.object({
  title: z.string().trim().min(1, "Enter a title").max(L.title, `Keep the title under ${L.title} characters`),
  url: z.string().max(2000, "That link is too long").transform((raw, ctx) => {
    const url = webLink(raw);
    if (!url || url.length > L.url) { ctx.addIssue({ code: "custom", message: url ? "That link is too long" : "Enter a full web link, starting with https://" }); return z.NEVER; }
    return url;
  }),
  topic: optional(L.topic, `Keep the topic under ${L.topic} characters`), note: optional(L.note, `Keep the note under ${L.note} characters`),
}).strict();
export type ClubLinkInput = z.output<typeof clubLinkInput>;

/** `addedBy` is null once that person has left the club. */
export type ClubLink = { id: number; title: string; url: string; topic: string | null; note: string | null; addedBy: string | null; createdAt: string };
export type ClubLibrary = { canEdit: boolean; links: ClubLink[] };

const topicKey = (topic: string | null) => topic?.toLowerCase() ?? "";
/** One entry per topic, however it was capitalised, in alphabetical order. */
export function libraryTopics(links: ClubLink[]): string[] {
  const topics = new Map<string, string>();
  for (const { topic } of links) if (topic && !topics.has(topicKey(topic))) topics.set(topicKey(topic), topic);
  return [...topics.values()].sort((a, b) => a.localeCompare(b));
}
export function filterLinks(links: ClubLink[], topic: string | null, search: string): ClubLink[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return links.filter(l => { const text = [l.title, l.topic, l.note, linkSite(l.url)].join(" ").toLowerCase();
    return (!topic || topicKey(l.topic) === topicKey(topic)) && words.every(w => text.includes(w)); });
}
/** Links about a focus topic first, otherwise in the library's own order (newest first). */
export function focusFirst(links: ClubLink[], focus: string[]): ClubLink[] {
  const wanted = new Set(focus.map(topicKey)), hit = (l: ClubLink) => wanted.has(topicKey(l.topic)) ? 0 : 1;
  return [...links].sort((a, b) => hit(a) - hit(b));
}
/** What saving a built-in suggestion puts in the library. Its topic is a focus topic when it covers one. */
export function suggestionLink(r: Resource, focus: string[] = []) {
  return { title: r.title, url: webLink(r.url)!, topic: r.topics.find(t => focus.includes(t)) ?? r.topics[0] ?? "", note: r.note };
}

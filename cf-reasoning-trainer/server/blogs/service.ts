// C12: the newest posts from the blogs in shared/blogs.ts that publish a feed. Only titles, dates, links and preview pictures are kept;
// reading happens on the author's site. A feed that fails or changes keeps the posts saved earlier.
import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { decode } from "../clubs/contest-feed";
import { BLOGS, BLOG_LIMITS, blogImagePath, type BlogFeed, type BlogPost } from "../../shared/blogs";
import { webLink } from "../../shared/library";

export type FeedPost = { title: string; url: string; publishedAt: Date; image: string | null };
const CDATA = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/;
const text = (xml: string | undefined) => { const raw = xml ?? "", cdata = CDATA.exec(raw); return decode(cdata ? cdata[1] : raw).replace(/\s+/g, " ").trim(); };
const tag = (xml: string, name: string) => new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(xml)?.[1];

// Our server downloads these pictures, so the addresses a feed gives are limited to known hosts: a feed must never be
// able to point it at an internal address. Treat this list as a security control.
const IMAGE_HOSTS = new Set(["substackcdn.com", "substack-post-media.s3.amazonaws.com", "images.unsplash.com", "blogger.googleusercontent.com", "mzhang2021.github.io"]);
const IMAGE_BYTES = 1_500_000;
/** The address of a picture about 640 px wide where its host can resize, or null when the host isn't allowed. */
export function thumbnailUrl(raw: string, postUrl: string): string | null {
  let url: URL; try { url = new URL(raw, postUrl); } catch { return null; }
  if (url.protocol !== "https:" || url.port || url.username || url.password || !IMAGE_HOSTS.has(url.hostname)) return null;
  const size = "w_640,c_limit,f_auto,q_auto:good";
  if (url.hostname === "images.unsplash.com") url.searchParams.set("w", "640");
  let href = url.toString();
  if (url.hostname === "substack-post-media.s3.amazonaws.com") href = `https://substackcdn.com/image/fetch/${size}/${encodeURIComponent(href)}`;
  else if (url.hostname === "substackcdn.com") href = href.replace(/(\/image\/fetch\/(?:\$s_![^/]*?!,)?)[^/]*\//, `$1${size}/`);
  else if (url.hostname === "blogger.googleusercontent.com") href = href.replace(/\/s72-[^/]*\//, "/w640/").replace(/=s72-[^/]*$/, "=w640");
  return href.length <= 1000 ? href : null;
}
/** The post's own picture: the one the feed names, else the first in its text. */
function pictureOf(chunk: string, postUrl: string): string | null {
  const named = /<enclosure\s[^>]*type=["']image\/[^>]*>/.exec(chunk)?.[0];
  const src = (named && /\surl=["']([^"']+)["']/.exec(named)?.[1]) || /<media:thumbnail\s[^>]*?url=["']([^"']+)["']/.exec(chunk)?.[1]
    || /<img\s[^>]*?src="([^"]+)"/.exec(chunk)?.[1] || /&lt;img\s(?:(?!&gt;)[\s\S])*?src=(?:"|&quot;|&#34;)([\s\S]*?)(?:"|&quot;|&#34;)/.exec(chunk)?.[1];
  return src ? thumbnailUrl(decode(src), postUrl) : null;
}

/** RSS 2.0 items or Atom entries, newest first. Throws when the answer isn't a feed we understand. */
export function parseFeed(xml: string): FeedPost[] {
  const posts = xml.split(/<(?:item|entry)(?=[\s>])/).slice(1).flatMap((chunk): FeedPost[] => {
    // Post bodies can hold their own <title> or <link>, so they are dropped first.
    const item = chunk.replace(/<(content:encoded|content|description|summary)(?:\s[^>]*)?>[\s\S]*?<\/\1>/g, "");
    const alternate = (item.match(/<link\s[^>]*>/g) ?? []).find(l => /rel=["']alternate["']/.test(l));
    const url = webLink((alternate ? decode(/href=["']([^"']*)["']/.exec(alternate)?.[1] ?? "") : text(tag(item, "link"))).replace(/^http:/, "https:"));
    const title = text(tag(item, "title")).slice(0, 200), publishedAt = new Date(text(tag(item, "pubDate") ?? tag(item, "published") ?? tag(item, "updated")));
    return url && url.length <= 500 && title && Number.isFinite(publishedAt.getTime()) ? [{ title, url, publishedAt, image: pictureOf(chunk, url) }] : [];
  });
  if (!posts.length) throw new Error("No posts found in the feed");
  const unique = [...new Map(posts.map(p => [p.url, p])).values()];
  return unique.sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime()).slice(0, BLOG_LIMITS.perSource);
}

export function createBlogService(pool: Pool, fetchImpl: typeof fetch = fetch) {
  const feeds = new Map(BLOGS.flatMap(b => b.feed ? [[b.id, b.feed] as const] : [])), ids = [...feeds.keys()];

  async function load(source: string) {
    const response = await fetchImpl(feeds.get(source)!, { redirect: "error", signal: AbortSignal.timeout(20_000), headers: { "User-Agent": "blog-reader/1.0" } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const posts = parseFeed(await response.text());
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("delete from blog_posts where source=$1", [source]);
      for (const p of posts) await client.query("insert into blog_posts(source,url,title,published_at,image_url,image_key) values($1,$2,$3,$4,$5,$6)",
        [source, p.url, p.title, p.publishedAt, p.image, p.image && createHash("sha256").update(p.image).digest("hex")]);
      await client.query("delete from blog_images i where not exists(select 1 from blog_posts p where p.image_key=i.key)");
      await client.query("update blog_sources set refreshed_at=now(),failing=false where source=$1", [source]);
      await client.query("commit");
    } catch (error) { await client.query("rollback").catch(() => undefined); throw error; }
    finally { client.release(); }
  }
  /** Reloads the feeds that are due: every 12 hours, or an hour after a failure. The upsert claims each one, so parallel visits don't repeat it. */
  async function refresh() {
    const { rows } = await pool.query<{ source: string }>(`insert into blog_sources(source) select unnest($1::text[]) on conflict (source) do update set attempted_at=now()
      where blog_sources.attempted_at < now() - case when blog_sources.failing then interval '1 hour' else interval '12 hours' end returning source`, [ids]);
    await Promise.all(rows.map(async ({ source }) => {
      try { await load(source); }
      catch (error) {
        console.error(JSON.stringify({ event: "blog_feed_failed", source, reason: (error as Error).message.slice(0, 200) }));
        await pool.query("update blog_sources set failing=true where source=$1", [source]).catch(() => undefined);
      }
    }));
  }
  async function list(): Promise<BlogFeed> {
    // Saved posts are shown at once while newer ones load. Only the very first visit waits, and not for long.
    const { rows: [state] } = await pool.query<{ empty: boolean }>("select not exists(select 1 from blog_posts) as empty");
    const refreshing = refresh().catch(() => undefined);
    if (state.empty) {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([refreshing, new Promise(resolve => { timer = setTimeout(resolve, 8000); })]);
      clearTimeout(timer);
    }
    const { rows } = await pool.query<Omit<BlogPost, "image"> & { imageKey: string | null }>(`select source,title,url,published_at as "publishedAt",image_key as "imageKey" from blog_posts where source=any($1::text[]) order by published_at desc,source,url`, [ids]);
    const { rows: sources } = await pool.query(`select source,refreshed_at as "refreshedAt",failing from blog_sources where source=any($1::text[]) order by source`, [ids]);
    return { posts: rows.map(({ imageKey, ...post }) => ({ ...post, image: imageKey && blogImagePath(imageKey) })), sources };
  }

  type Picture = { contentType: string; body: Buffer };
  const loading = new Map<string, Promise<Picture | null>>();
  async function download(key: string): Promise<Picture | null> {
    const { rows: [post] } = await pool.query<{ url: string }>("select image_url as url from blog_posts where image_key=$1 limit 1", [key]);
    if (!post) return null;
    try {
      const response = await fetchImpl(post.url, { redirect: "error", signal: AbortSignal.timeout(15_000), headers: { "User-Agent": "blog-reader/1.0", Accept: "image/webp,image/png,image/jpeg,image/gif;q=0.9" } });
      // Raster images only: an SVG can carry script.
      const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      if (!response.ok || !/^image\/(png|jpeg|gif|webp|avif)$/.test(contentType) || Number(response.headers.get("content-length") ?? 0) > IMAGE_BYTES) return null;
      const body = Buffer.from(await response.arrayBuffer());
      if (!body.length || body.length > IMAGE_BYTES) return null;
      await pool.query("insert into blog_images(key,content_type,body) values($1,$2,$3) on conflict do nothing", [key, contentType, body]);
      return { contentType, body };
    } catch { return null; }
  }
  /** A saved post's picture, downloaded the first time someone sees it. Only pictures of saved posts can be asked for. */
  async function image(key: string): Promise<Picture | null> {
    const { rows: [saved] } = await pool.query<Picture>(`select content_type as "contentType",body from blog_images where key=$1`, [key]);
    if (saved) return saved;
    const current = loading.get(key) ?? download(key).finally(() => loading.delete(key));
    loading.set(key, current);
    return current;
  }
  return { list, image };
}
export type BlogService = ReturnType<typeof createBlogService>;

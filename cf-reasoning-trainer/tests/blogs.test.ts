// C12 blogs: reading RSS and Atom, and keeping saved posts when a feed fails.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Browser, testApi, testDatabase } from "./helpers";
import { parseFeed, thumbnailUrl } from "../server/blogs/service";
import { BLOGS, postsFor, type BlogFeed, type BlogPost } from "../shared/blogs";
import type { CodeforcesClient } from "../server/codeforces/client";

const rss = (...items: Array<[string, string, string]>) => `<?xml version="1.0"?><rss version="2.0"><channel><title>Site</title><link>https://site.example/</link>${items.map(([title, link, date]) =>
  `<item><title>${title}</title><description><![CDATA[<title>Wrong</title>]]></description><link>${link}</link><pubDate>${date}</pubDate></item>`).join("")}</channel></rss>`;

test("feeds: RSS and Atom titles, links and dates, newest first; unsafe links and non-feeds are refused", () => {
  assert.deepEqual(parseFeed(rss(["Trees &amp; paths", "https://a.example/1", "Tue, 18 Jul 2023 00:00:00 +0000"], ["<![CDATA[I’m <b>new</b>]]>", "http://a.example/2", "Thu, 24 Dec 2026 16:30:54 GMT"],
    ["Bad", "javascript:alert(1)", "Thu, 24 Dec 2026 16:30:54 GMT"], ["No date", "https://a.example/3", "soon"])), [
    { title: "I’m new", url: "https://a.example/2", publishedAt: new Date("2026-12-24T16:30:54Z"), image: null },
    { title: "Trees & paths", url: "https://a.example/1", publishedAt: new Date("2023-07-18T00:00:00Z"), image: null }]);
  const atom = `<feed><title>Blog</title><entry><id>x</id><published>2026-07-10T18:02:06.231+02:00</published><title type='text'>A week</title><content type='html'>&lt;p&gt;&lt;img alt="" src="https://blogger.googleusercontent.com/img/a/AB=s72-c"/&gt;</content>
    <link rel='replies' href='https://b.example/comments'/><link rel='alternate' type='text/html' href='https://b.example/p?a=1&amp;b=2'/></entry></feed>`;
  assert.deepEqual(parseFeed(atom), [{ title: "A week", url: "https://b.example/p?a=1&b=2", publishedAt: new Date("2026-07-10T16:02:06.231Z"), image: "https://blogger.googleusercontent.com/img/a/AB=w640" }]);
  assert.throws(() => parseFeed("<html>Just a moment</html>"), /No posts/);
});

test("pictures: the feed's own picture at a small size, from known hosts only", () => {
  const post = "https://mzhang2021.github.io/cp-blog/x/", size = "w_640,c_limit,f_auto,q_auto:good";
  assert.equal(thumbnailUrl("/cp-blog/a.png", post), "https://mzhang2021.github.io/cp-blog/a.png");
  assert.equal(thumbnailUrl("https://substackcdn.com/image/fetch/$s_!Ab!,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fx%2Fy.png", post), `https://substackcdn.com/image/fetch/$s_!Ab!,${size}/https%3A%2F%2Fx%2Fy.png`);
  assert.equal(thumbnailUrl("https://substack-post-media.s3.amazonaws.com/public/a.png", post), `https://substackcdn.com/image/fetch/${size}/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fa.png`);
  assert.equal(thumbnailUrl("https://images.unsplash.com/p?w=1080&q=80", post), "https://images.unsplash.com/p?w=640&q=80");
  for (const bad of ["http://169.254.169.254/latest/meta-data", "https://localhost/x.png", "https://substackcdn.com.evil.example/x", "https://substackcdn.com:8443/x", "https://a@substackcdn.com/x", "data:image/png,x"]) assert.equal(thumbnailUrl(bad, post), null, bad);
});

test("the mixed list keeps only the newest few of each blog", () => {
  const post = (source: string, n: number): BlogPost => ({ source, title: `${source}${n}`, url: "", publishedAt: "", image: null });
  const posts = [1, 2, 3, 4, 5].map(n => post("daily", n)).concat(post("rare", 1));
  assert.deepEqual(postsFor(posts, null).map(p => p.title), ["daily1", "daily2", "daily3", "rare1"]);
  assert.equal(postsFor(posts, "daily").length, 5);
});

test("blogs page data: signed-in only, loaded once, and a failing feed keeps its saved posts", { timeout: 120_000 }, async () => {
  const db = await testDatabase(); const { pool } = db.database;
  let calls = 0, broken = false;
  const feedFetch = (async (input: string | URL | Request) => { calls++; const url = String(input);
    if (url.endsWith("good.png")) return new Response("PNG", { headers: { "Content-Type": "image/png" } });
    if (url.endsWith("bad.svg")) return new Response("<svg/>", { headers: { "Content-Type": "image/svg+xml" } });
    if (url.includes("jeremykun")) return new Response("nope", { status: 503 });
    if (broken && url.includes("algomaster")) return new Response("<html>changed</html>");
    return new Response(rss(["Post", `${new URL(url).origin}/post`, "Thu, 24 Dec 2026 16:30:54 GMT"])); }) as typeof fetch;
  const api = await testApi(db.config, db.database, {} as unknown as CodeforcesClient, undefined, undefined, feedFetch);
  try {
    assert.equal((await fetch(`${api.base}/api/blogs`)).status, 401);
    const student = new Browser(api.base, db.config.APP_ORIGIN); await student.register("student");
    const read = async () => (await student.request("GET", "/api/blogs")).data as BlogFeed;
    const feeds = BLOGS.filter(b => b.feed).length, failing = (d: BlogFeed) => d.sources.filter(s => s.failing).map(s => s.source);
    const first = await read(); assert.equal(first.posts.length, feeds - 1); assert.deepEqual(failing(first), ["jeremykun"]); assert.equal(calls, feeds);
    await read(); assert.equal(calls, feeds, "a second visit asks no site again");
    // Pictures: downloaded once, served without a session, never for an unknown key, and only real images.
    const add = async (n: number, url: string) => { const key = String(n).repeat(64); await pool.query("insert into blog_posts(source,url,title,published_at,image_url,image_key) values('petr',$1,'x',now(),$2,$3)", [`https://p.example/${n}`, url, key]); return `${api.base}/api/blogs/images/${key}`; };
    const good = await add(1, "https://substackcdn.com/good.png"), svg = await add(2, "https://substackcdn.com/bad.svg");
    calls = 0; const both = await Promise.all([fetch(good), fetch(good)]); const again = await fetch(good);
    assert.deepEqual([...both, again].map(r => [r.status, r.headers.get("content-type")]), Array(3).fill([200, "image/png"])); assert.equal(calls, 1);
    assert.equal(Buffer.from(await again.arrayBuffer()).toString(), "PNG"); assert.match(again.headers.get("cache-control") ?? "", /immutable/);
    assert.equal((await fetch(svg)).status, 404); assert.equal((await fetch(`${api.base}/api/blogs/images/${"3".repeat(64)}`)).status, 404); assert.equal((await fetch(`${api.base}/api/blogs/images/x`)).status, 404);
    assert.equal((await read()).posts.find(p => p.url === "https://p.example/1")?.image, new URL(good).pathname);
    await pool.query("delete from blog_posts where title='x'"); calls = feeds;
    broken = true; await pool.query("update blog_sources set attempted_at=now()-interval '13 hours' where source='algomaster'");
    for (let i = 0; i < 100 && failing(await read()).length < 2; i++) await new Promise(r => setTimeout(r, 30));
    const later = await read(); assert.deepEqual(failing(later), ["algomaster", "jeremykun"]); assert.equal(later.posts.length, feeds - 1); assert.equal(calls, feeds + 1);
    await pool.query("update blog_sources set attempted_at=now()-interval '13 hours' where source='petr'"); await read();
    for (let i = 0; i < 100 && (await pool.query("select 1 from blog_images")).rowCount; i++) await new Promise(r => setTimeout(r, 30));
    assert.equal((await pool.query("select 1 from blog_images")).rowCount, 0, "a picture no saved post uses is removed");
  } finally { await api.close(); await db.close(); }
});

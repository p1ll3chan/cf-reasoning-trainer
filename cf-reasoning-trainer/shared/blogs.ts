// C12: blogs and newsletters worth following for competitive programming and DSA. `feed` marks the ones that publish
// an RSS or Atom feed, whose newest titles the app lists. The rest publish none, so they are links only.
// Every address was checked to load on 2026-12-25.
export const BLOG_GROUPS = ["Weekly recaps and newsletters", "Algorithm and technique blogs", "Community hubs and lists"] as const;
export type Blog = { id: string; name: string; by: string; url: string; group: (typeof BLOG_GROUPS)[number]; about: string; feed?: string };

export const BLOGS: readonly Blog[] = [
  { id: "petr", name: "Algorithms Weekly", by: "Petr Mitrichev", url: "https://blog.mitrichev.ch/", group: BLOG_GROUPS[0], feed: "https://feeds.feedburner.com/PetrMitrichev",
    about: "Recaps of major contests, with a closer look at the most interesting problems." },
  { id: "cp-digest", name: "CP Digest", by: "TLE Eliminators", url: "https://www.tle-eliminators.com/cp-digest", group: BLOG_GROUPS[0],
    about: "Roadmaps, contest strategy and ICPC news, aimed at learners in India." },
  { id: "algomaster", name: "AlgoMaster Newsletter", by: "Ashish Pratap Singh", url: "https://blog.algomaster.io/", group: BLOG_GROUPS[0], feed: "https://blog.algomaster.io/feed",
    about: "Coding patterns, DSA and system design for interviews." },
  { id: "swe-weekly", name: "The Software Engineer Weekly", by: "Kevin Naughton Jr.", url: "https://www.thesweekly.com/", group: BLOG_GROUPS[0], feed: "https://www.thesweekly.com/feed",
    about: "Interview preparation and software engineering careers." },
  { id: "bytebytego", name: "ByteByteGo Newsletter", by: "ByteByteGo", url: "https://blog.bytebytego.com/", group: BLOG_GROUPS[0], feed: "https://blog.bytebytego.com/feed",
    about: "System design explained with diagrams. More for interviews than contests." },
  { id: "smax", name: "Yet Another Competitive Programming Blog", by: "smax", url: "https://mzhang2021.github.io/cp-blog/", group: BLOG_GROUPS[1], feed: "https://mzhang2021.github.io/cp-blog/feed.xml",
    about: "Detailed guides to advanced topics such as segment tree merging." },
  { id: "jeremykun", name: "Math ∩ Programming", by: "Jeremy Kun", url: "https://www.jeremykun.com/", group: BLOG_GROUPS[1], feed: "https://www.jeremykun.com/index.xml",
    about: "The mathematics behind algorithms, with working code." },
  { id: "cp-algorithms", name: "CP-Algorithms", by: "cp-algorithms.com contributors", url: "https://cp-algorithms.com/", group: BLOG_GROUPS[1], feed: "https://cp-algorithms.com/feed_rss_created.xml",
    about: "Reference articles with C++ code, first translated from e-maxx.ru. New articles are listed here." },
  { id: "cf-catalog", name: "Codeforces Catalog", by: "Codeforces community", url: "https://codeforces.com/catalog", group: BLOG_GROUPS[2],
    about: "Community tutorials sorted by topic." },
  { id: "cf-tutorials", name: "Good tutorials for competitive programming", by: "Codeforces community", url: "https://codeforces.com/blog/entry/57282", group: BLOG_GROUPS[2],
    about: "A long community list of tutorials, from C++ tricks to advanced graphs." },
  { id: "codechef", name: "CodeChef Blogs", by: "CodeChef", url: "https://www.codechef.com/blogs", group: BLOG_GROUPS[2],
    about: "DSA roadmaps, language guides and Olympiad preparation." },
];
export const blogById = new Map(BLOGS.map(b => [b.id, b]));

export const BLOG_LIMITS = { perSource: 10, mixed: 3 } as const;
export type BlogPost = { source: string; title: string; url: string; publishedAt: string; image: string | null };
export type BlogFeed = { posts: BlogPost[]; sources: Array<{ source: string; refreshedAt: string | null; failing: boolean }> };

/** `image` is an address on our own server, or null when the post has no picture. */
export const blogImagePath = (key: string) => `/api/blogs/images/${key}`;

/** One blog's posts, or the newest few from each so a daily newsletter can't crowd out the others. Expects newest first. */
export function postsFor(posts: BlogPost[], source: string | null): BlogPost[] {
  if (source) return posts.filter(p => p.source === source);
  const seen = new Map<string, number>();
  return posts.filter(p => { const n = seen.get(p.source) ?? 0; seen.set(p.source, n + 1); return n < BLOG_LIMITS.mixed; });
}

/** The post Home suggests: the newest from an algorithms blog in the last 60 days, otherwise the newest of all. Expects newest first. */
export function postToRead(posts: BlogPost[], now = Date.now()): BlogPost | undefined {
  const algorithms = (p: BlogPost) => p.source === "petr" || blogById.get(p.source)?.group === BLOG_GROUPS[1];
  return posts.find(p => algorithms(p) && now - Date.parse(p.publishedAt) < 60 * 86_400_000) ?? posts[0];
}

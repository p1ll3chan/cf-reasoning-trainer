import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { Cover } from "@/components/sheet-look";
import { shortDate } from "@/lib/clubs";
import { BLOGS, blogById, type BlogPost } from "@shared/blogs";

// The cover of a post without a picture, one look per blog so its posts are easy to spot.
const COLORS = ["pink", "sky", "amber", "violet"], PATTERNS = ["lambda", "grid", "dots", "waves"];
/** `wide` puts the picture beside the text from tablet size up. */
export function PostCard({ post, wide = false }: { post: BlogPost; wide?: boolean }) {
  const [broken, setBroken] = useState(false);
  const n = BLOGS.findIndex(b => b.id === post.source), name = blogById.get(post.source)?.name ?? "";
  const side = wide ? "sm:w-72 sm:shrink-0 sm:border-b-0 sm:border-r-[3px]" : "";
  return <a href={post.url} target="_blank" rel="noopener noreferrer" className={`press flex flex-col border-[3px] border-foreground bg-card shadow-hard focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-ring ${wide ? "sm:flex-row" : "h-full"}`}>
    {post.image && !broken ? <img src={post.image} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} className={`aspect-video w-full border-b-[3px] border-foreground bg-white object-cover ${side}`} />
      : <Cover look={{ color: COLORS[n % COLORS.length], wallpaper: PATTERNS[n % PATTERNS.length], sticker: "" }} className={`flex aspect-video items-end p-3 ${side}`}><span aria-hidden="true" className="min-w-0 break-words font-display text-2xl font-extrabold uppercase leading-none text-[#111111]">{name}</span></Cover>}
    <span className="flex min-w-0 flex-1 flex-col gap-2 p-3"><span className={`line-clamp-3 break-words font-semibold leading-snug ${wide ? "sm:text-xl" : ""}`}>{post.title}</span>
      <span className="mt-auto font-mono text-xs text-muted-foreground">{name} · {shortDate(post.publishedAt)}<ExternalLink className="ml-1 inline h-3 w-3" aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></span></span></a>;
}

// /blogs (C12): newest posts from CP and DSA blogs, and where to read more. Every link opens the author's own site.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { PostCard } from "@/components/post-card";
import { PageHeading } from "@/components/page-state";
import { Skeleton } from "@/components/ui/skeleton";
import { getJson } from "@/lib/clubs";
import { BLOGS, BLOG_GROUPS, blogById, postsFor, type BlogFeed } from "@shared/blogs";

function OutLink({ href, children }: { href: string; children: string }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 min-w-0 items-center font-semibold text-primary underline-offset-4 hover:underline">
    <span className="min-w-0 break-words">{children}<ExternalLink className="ml-1 inline h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></span></a>;
}

function LatestPosts() {
  const data = useQuery({ queryKey: ["/api/blogs"], queryFn: ({ signal }) => getJson<BlogFeed>("/api/blogs", signal),
    // Some feeds may still be loading on the very first visit.
    refetchInterval: q => q.state.data?.sources.some(s => !s.refreshedAt && !s.failing) ? 3000 : false });
  const [picked, setPicked] = useState<string | null>(null);
  if (data.isLoading) return <Skeleton className="h-80" />;
  if (!data.data) return <p role="alert">Couldn't load the latest posts. <button type="button" className="min-h-11 text-primary underline" onClick={() => void data.refetch()}>Try again</button></p>;
  const { posts, sources } = data.data, withPosts = BLOGS.filter(b => posts.some(p => p.source === b.id));
  const source = withPosts.some(b => b.id === picked) ? picked : null, failing = sources.filter(s => s.failing).map(s => blogById.get(s.source)?.name);
  return <div className="space-y-4">
    {withPosts.length > 0 && <div role="group" aria-label="Blog" className="flex flex-wrap gap-2">{[null, ...withPosts].map(b => { const on = source === (b?.id ?? null);
      return <button key={b?.id ?? ""} type="button" aria-pressed={on} onClick={() => setPicked(b?.id ?? null)} className={`min-h-11 border-2 border-foreground px-3 text-xs font-bold uppercase ${on ? "bg-foreground text-background" : "bg-background"}`}>{b?.name ?? "All"}</button>; })}</div>}
    {failing.length > 0 && <p role="status" className="border-[3px] border-foreground bg-highlight px-4 py-2 text-sm text-[#111111]">Couldn't check for new posts from {failing.join(", ")} just now. We'll try again on our own.</p>}
    {posts.length === 0 ? <p className="border-2 border-dashed border-foreground bg-card p-6 text-muted-foreground">No posts loaded yet. You can still open each blog below.</p>
      : <ol className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{postsFor(posts, source).map(p => <li key={`${p.source} ${p.url}`} className="min-w-0"><PostCard post={p} /></li>)}</ol>}
  </div>;
}

export default function BlogsPage() {
  return <div className="space-y-10">
    <PageHeading eyebrow="read, then practise" title="Blogs" description="Contest recaps, algorithm guides and interview newsletters. Links open on the authors' own sites." />
    <section aria-labelledby="latest-posts" className="space-y-3"><h2 id="latest-posts" className="text-2xl">Latest posts</h2><LatestPosts /></section>
    {BLOG_GROUPS.map((group, i) => <section key={group} aria-labelledby={`blogs-${i}`} className="space-y-3"><h2 id={`blogs-${i}`} className="text-2xl">{group}</h2>
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{BLOGS.filter(b => b.group === group).map(b => <li key={b.id} className="min-w-0 border-[3px] border-foreground bg-card p-4 shadow-hard">
        <OutLink href={b.url}>{b.name}</OutLink><p className="font-mono text-xs text-muted-foreground">{b.by}</p><p className="mt-1.5 text-sm">{b.about}</p></li>)}</ul></section>)}
  </div>;
}

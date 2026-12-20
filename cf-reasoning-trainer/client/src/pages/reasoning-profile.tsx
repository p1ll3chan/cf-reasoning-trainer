// U4 Profile: where the student is right now, from their own Codeforces history (charts, not paragraphs).
import { Link } from "wouter";
import { BrainCircuit } from "lucide-react";
import { PageHeading, StateCard } from "@/components/page-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Bars, Donut, Legend, Meters, Stat } from "@/components/charts";
import { useAuth } from "@/hooks/use-auth";
import { useAnalytics, VERDICT_LABEL } from "@/lib/practice";
import { rankOf, useSkillProfile } from "@/lib/player";
import { useCfProfile } from "@/lib/codeforces";

const VERDICT_COLORS: Record<string, string> = { OK: "#4ADE80", WRONG_ANSWER: "#F87171", TIME_LIMIT_EXCEEDED: "#FBBF24", RUNTIME_ERROR: "#C4B5FD", COMPILATION_ERROR: "#A3A3A3", MEMORY_LIMIT_EXCEEDED: "#FB923C" };

function Panel({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return <section aria-label={title} className={`min-w-0 space-y-4 border-[3px] border-foreground bg-card p-5 shadow-hard ${className}`}>
    <h2 className="font-mono text-xs font-bold uppercase tracking-wide text-muted-foreground">{title}</h2>{children}</section>;
}

export default function ReasoningProfile() {
  const { user } = useAuth();
  const cf = useCfProfile(user!.id);
  const analytics = useAnalytics(user!.id);
  const skill = useSkillProfile(user!.id);
  const a = analytics.data;
  const rank = rankOf(a?.rating);

  return <div className="space-y-6">
    <PageHeading eyebrow="Where you are now" title="Reasoning Profile" description="Your real Codeforces record: what you solve, where you slip, and which topics hold you back." />
    {cf.data !== null && analytics.isLoading && <div className="grid gap-4 sm:grid-cols-4">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-24" />)}</div>}
    {analytics.isError && <p role="alert">Couldn't load your profile. <button type="button" className="text-primary" onClick={() => void analytics.refetch()}>Retry</button></p>}
    {(cf.data === null || a === null) && <StateCard icon={<BrainCircuit className="h-5 w-5" />} title="No reasoning profile yet" description="Connect your Codeforces handle and your profile fills in from your public history.">
      <Link href="/dashboard" className="text-sm font-semibold text-primary">Connect on the dashboard</Link></StateCard>}
    {a && <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat value={a.rating ?? "—"} label={rank.name} tone={rank.color} />
        <Stat value={a.solvedTotal} label="problems solved" />
        <Stat value={a.last30.solved} label="solved, last 30 days" />
        <Stat value={`${a.last30.activeDays}/30`} label="active days" />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="How your submissions end">
          {(() => { const total = a.verdicts.reduce((s, v) => s + v.n, 0); const top = a.verdicts.slice(0, 5);
            const rest = a.verdicts.slice(5).reduce((s, v) => s + v.n, 0);
            const parts = [...top.map(v => ({ label: VERDICT_LABEL[v.verdict] ?? v.verdict.toLowerCase().replace(/_/g, " "), value: v.n, color: VERDICT_COLORS[v.verdict] })), ...(rest ? [{ label: "Other", value: rest, color: "#E5E5E5" }] : [])];
            const ok = a.verdicts.find(v => v.verdict === "OK")?.n ?? 0;
            return total ? <div className="flex flex-wrap items-center gap-5"><Donut parts={parts} label={`${Math.round((ok / total) * 100)}% of ${total} submissions accepted`}
              center={<><span className="font-mono text-2xl font-bold">{Math.round((ok / total) * 100)}%</span><span className="font-mono text-[10px] uppercase">accepted</span></>} />
              <div className="min-w-40 flex-1"><Legend parts={parts.map(p => ({ ...p, value: p.value }))} /></div></div> : <p className="text-sm text-muted-foreground">No submissions yet.</p>; })()}
        </Panel>
        <Panel title="Solved by difficulty" className="lg:col-span-2">
          {a.bands.length ? <Bars data={a.bands.map(b => ({ label: String(b.band), value: b.solved, title: `${b.band}: ${b.solved} solved` }))} every={a.bands.length > 14 ? 2 : 1}
            label={`Solved problems by rating: ${a.bands.map(b => `${b.band} ${b.solved}`).join(", ")}`} color="#7DD3FC" />
            : <p className="text-sm text-muted-foreground">No rated problems solved yet.</p>}
          {a.rating !== null && <p className="font-mono text-xs text-muted-foreground">Your stretch zone is about {Math.floor(a.rating / 100) * 100 + 100}–{Math.floor(a.rating / 100) * 100 + 300}.</p>}
        </Panel>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Topic skill (model estimate)">
          {skill.isLoading ? <Skeleton className="h-40" /> : !skill.data?.weakest.length ? <p className="text-sm text-muted-foreground">Solve a few problems on different topics to see your topic skills.</p>
            : (() => { const all = (skill.data as unknown as { tags: Array<{ tag: string; skill: number; attempts: number; evidence: string }> }).tags ?? skill.data.weakest;
              const shown = [...all].sort((x, y) => x.skill - y.skill).slice(0, 10); const max = Math.max(...shown.map(t => t.skill)) + 100;
              return <><Meters label="Topic skills, weakest first" rows={shown.map(t => ({ label: t.tag, value: t.skill - (skill.data!.overall - 400), max: max - (skill.data!.overall - 400),
                text: `${t.skill}${t.evidence === "estimated" ? " est." : ` · ${t.attempts}`}`, color: t.skill < skill.data!.overall ? "#F87171" : "#4ADE80" }))} />
                <p className="font-mono text-xs text-muted-foreground">Red is below your overall {skill.data.overall}. Focus there first.</p></>; })()}
        </Panel>
        <Panel title="Topics you've tried">
          {a.tags.length ? <Meters label="Solve rate by topic" rows={a.tags.slice(0, 10).map(t => ({ label: t.tag, value: t.solved, max: t.tried, text: `${t.solved}/${t.tried} solved`, color: "hsl(var(--primary))" }))} />
            : <p className="text-sm text-muted-foreground">No topics yet.</p>}
        </Panel>
      </div>
    </>}
    <p className="text-sm"><Link href="/progress" className="font-semibold text-primary">See your progress and projection</Link> · <Link href="/knowledge-coverage" className="text-primary">Catalog and analysis coverage</Link></p>
  </div>;
}

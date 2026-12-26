// S1 problem statement viewer: title, limits, statement, input/output format, notes, samples with copy
// buttons, and a distinct state for each way retrieval can fail. Signed-in pages only.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Check, Copy, ExternalLink, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { renderStatementMath, sanitizeStatement } from "@/lib/statement-html";
import { Link } from "wouter";
import { useStatementHelper } from "@/lib/statement-helper";

export type StatementSample = { input: string; output: string; truncated: boolean };
export type Statement = { contestId: number; index: string; title: string; timeLimit: string; memoryLimit: string; statementHtml: string; inputSpecHtml: string;
  outputSpecHtml: string; noteHtml: string; samples: StatementSample[]; rating: number | null; tags: string[]; sourceUrl: string; retrievedAt: string; cached: boolean; source?: "codeforces" | "capture" };
type Failure = { code: "NOT_FOUND" | "BLOCKED" | "UPSTREAM_TIMEOUT" | "UPSTREAM_ERROR" | "PARSE_FAILED" | "OTHER"; message: string };
class StatementFetchError extends Error { constructor(public failure: Failure) { super(failure.message); } }

export function useStatement(contestId: number | null, index: string | null) {
  return useQuery<Statement, StatementFetchError>({
    queryKey: ["/api/problems", contestId, index], enabled: !!contestId && !!index, staleTime: Infinity, retry: false,
    // A blocked fetch costs three Codeforces requests; only Try again (or a new page) asks again.
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/problems/${contestId}/${index}`, { credentials: "include", signal });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new StatementFetchError({ code: body.code ?? "OTHER", message: body.message ?? "Couldn't load the statement." });
      return body as Statement;
    },
  });
}

// Sanitise -> mount -> math, in that order (see lib/statement-html.ts).
function Html({ html, className = "" }: { html: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const clean = sanitizeStatement(html);
  useLayoutEffect(() => { if (ref.current) renderStatementMath(ref.current); }, [clean]);
  return <div ref={ref} className={`cf-statement ${className}`} dangerouslySetInnerHTML={{ __html: clean }} />;
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(false), 1500); return () => clearTimeout(t); }, [done]);
  return <button type="button" aria-label={`Copy ${label}`} onClick={() => void navigator.clipboard.writeText(text).then(() => setDone(true))}
    className="inline-flex items-center gap-1 border-2 border-foreground bg-card px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase hover:bg-highlight">
    {done ? <Check className="h-3 w-3" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}{done ? "Copied" : "Copy"}</button>;
}

function Section({ title, html }: { title: string; html: string }) {
  if (!html.trim()) return null;
  return <section className="space-y-2"><h3 className="font-mono text-xs font-bold uppercase tracking-wide">{title}</h3><Html html={html} /></section>;
}

const FAILURE_COPY: Record<Failure["code"], { title: string; retry: boolean }> = {
  BLOCKED: { title: "Codeforces is blocking this server right now", retry: true },
  NOT_FOUND: { title: "No such problem on Codeforces", retry: false },
  PARSE_FAILED: { title: "Codeforces changed its page layout", retry: false },
  UPSTREAM_TIMEOUT: { title: "Codeforces didn't answer in time", retry: true },
  UPSTREAM_ERROR: { title: "Codeforces returned an error", retry: true },
  OTHER: { title: "Couldn't load the statement", retry: true },
};

// onUnavailable: the statement failed to load (not NOT_FOUND), so the workspace can ask for the samples by hand.
export function ProblemStatement({ contestId, index, fallbackUrl, onSamples, onUnavailable }: { contestId: number; index: string; fallbackUrl: string;
  onSamples?: (samples: StatementSample[]) => void; onUnavailable?: (unavailable: boolean) => void }) {
  const q = useStatement(contestId, index);
  const delivered = useRef<string | null>(null);
  useEffect(() => {
    const key = `${contestId}${index}`;
    if (q.data && onSamples && delivered.current !== key) { delivered.current = key; onSamples(q.data.samples); }
  }, [q.data, onSamples, contestId, index]);
  const failedCode = q.isError ? (q.error?.failure.code ?? "OTHER") : null;
  const helper = useStatementHelper(contestId, index, failedCode !== null && failedCode !== "NOT_FOUND");
  useEffect(() => { onUnavailable?.(failedCode !== null && failedCode !== "NOT_FOUND"); }, [failedCode, onUnavailable]);
  if (q.isLoading) return <div className="space-y-3" aria-busy="true" aria-label="Loading the statement"><Skeleton className="h-6 w-2/3" /><Skeleton className="h-4 w-1/3" /><Skeleton className="h-40" /><Skeleton className="h-24" /></div>;
  if (q.isError || !q.data) {
    const failure = q.error?.failure ?? { code: "OTHER" as const, message: "Couldn't load the statement." };
    const copy = FAILURE_COPY[failure.code];
    return <div role="alert" className="space-y-3 border-[3px] border-dashed border-foreground bg-background p-4">
      <p className="flex items-center gap-2 font-display text-lg font-extrabold uppercase"><AlertTriangle className="h-5 w-5" aria-hidden="true" />{copy.title}</p>
      <p className="text-sm">{failure.message}</p>
      {helper.status === "saving" && <p role="status" className="text-sm font-semibold">Saving the statement from Codeforces…</p>}
      {helper.status === "error" && <p role="alert" className="text-sm font-semibold text-destructive">{helper.message}</p>}
      {failure.code !== "NOT_FOUND" && (helper.installed
        ? <p className="text-sm">The helper opens it on Codeforces and brings the statement back here. Only you see that copy.</p>
        : <p className="text-sm">The <Link href="/statement-helper" className="font-semibold underline underline-offset-4">statement helper</Link> browser extension can bring it here for you.</p>)}
      {failure.code !== "NOT_FOUND" && onUnavailable && !helper.installed && <p className="text-sm">You can still practise here: on Codeforces, press <strong>Copy</strong> beside each sample's input and output, and paste them under <strong>Samples and results</strong>.</p>}
      <div className="flex flex-wrap gap-2">
        {failure.code !== "NOT_FOUND" && (helper.installed
          ? <a href={`${fallbackUrl}#cpteam`} target="_blank" rel="noopener noreferrer" className="press inline-flex min-h-11 items-center gap-2 border-[3px] border-foreground bg-primary px-4 text-sm font-bold uppercase shadow-hard">
              Get the statement with the helper<ExternalLink className="h-4 w-4" aria-hidden="true" /></a>
          : <a href={fallbackUrl} target="_blank" rel="noopener noreferrer" className="press inline-flex min-h-11 items-center gap-2 border-[3px] border-foreground bg-primary px-4 text-sm font-bold uppercase shadow-hard">
              Open on Codeforces<ExternalLink className="h-4 w-4" aria-hidden="true" /></a>)}
        {copy.retry && <Button variant="outline" className="min-h-11" onClick={() => void q.refetch()} disabled={q.isFetching}><RefreshCw className="mr-1 h-4 w-4" aria-hidden="true" />{q.isFetching ? "Trying…" : "Try again"}</Button>}
      </div>
    </div>;
  }
  const s = q.data;
  return <article className="space-y-5" aria-label={`Statement of ${s.contestId}${s.index}`}>
    <header className="space-y-1">
      <h2 className="break-words font-display text-2xl font-extrabold uppercase leading-tight">{s.index}. {s.title}</h2>
      <p className="font-mono text-xs">time {s.timeLimit} · memory {s.memoryLimit}</p>
      {s.source === "capture" && <p className="text-xs text-muted-foreground">Brought in by your statement helper on {new Date(s.retrievedAt).toLocaleDateString()}. Only you see this copy. <a className="underline" href={s.sourceUrl} target="_blank" rel="noopener noreferrer">Original on Codeforces</a></p>}
    </header>
    <Html html={s.statementHtml} />
    <Section title="Input" html={s.inputSpecHtml} />
    <Section title="Output" html={s.outputSpecHtml} />
    {s.samples.length > 0 && <section className="space-y-3" aria-label="Examples">
      <h3 className="font-mono text-xs font-bold uppercase tracking-wide">{s.samples.length === 1 ? "Example" : "Examples"}</h3>
      {s.samples.map((x, i) => <div key={i} className="border-2 border-foreground">
        <p className="border-b-2 border-foreground bg-foreground px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-background">Example {i + 1}</p>
        {x.truncated && <p className="flex items-center gap-1 border-b-2 border-foreground bg-highlight px-2 py-1 text-xs"><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          This sample is cut short on Codeforces, so it isn't used for test runs. <a className="underline" href={s.sourceUrl} target="_blank" rel="noopener noreferrer">See the original</a></p>}
        <div className="grid sm:grid-cols-2">
          {(["input", "output"] as const).map(f => <div key={f} className={`min-w-0 ${f === "output" ? "border-t-2 border-foreground sm:border-l-2 sm:border-t-0" : ""}`}>
            <div className="flex items-center justify-between px-2 py-1"><span className="font-mono text-[10px] font-bold uppercase">{f}</span><CopyButton text={x[f]} label={`example ${i + 1} ${f}`} /></div>
            <pre className="max-h-64 overflow-auto bg-background px-2 pb-2 font-mono text-xs" style={{ whiteSpace: "pre" }}>{x[f]}</pre></div>)}
        </div>
      </div>)}
    </section>}
    <Section title="Note" html={s.noteHtml} />
    <p className="font-mono text-[10px] text-muted-foreground">Statement by the problem authors, from <a className="underline" href={s.sourceUrl} target="_blank" rel="noopener noreferrer">Codeforces</a>. For your practice only.</p>
  </article>;
}

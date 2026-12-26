// U2 practice workspace: problem card, timers, coach, C++ editor with sample runs, and Markdown notes on one screen.
// S1: the statement is shown in-site (signed-in only) with its samples feeding the runner; code runs in
// the sandbox (D47). Desktop: resizable split, statement/notes/coach left and the editor right. Phones: tabs.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Bot, Check, ExternalLink, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TrainingAssignmentCard } from "@/components/training-assignment";
import { apiRequest } from "@/lib/queryClient";
import { useWorkspace, VERDICT_LABEL, type RunResult } from "@/lib/practice";
import { AskCoach } from "@/components/coach-requests";
import { renderMarkdown, NOTES_TEMPLATE } from "@/lib/markdown";
import type { TrainingAssignment } from "@/lib/training";
import { ProblemStatement, type StatementSample } from "@/components/problem-statement";

const STARTER = `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int t = 1;
    // cin >> t;
    while (t--) {

    }
}
`;

function Pane({ title, icon, children, actions, className = "", bodyClassName = "" }: { title: string; icon?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string; bodyClassName?: string }) {
  return <section aria-label={title} className={`flex min-w-0 flex-col border-[3px] border-foreground bg-card shadow-hard ${className}`}>
    <header className="flex items-center gap-2 ink-panel border-b-[3px] border-foreground bg-foreground px-3 py-2 text-background">
      {icon}<h2 className="flex-1 font-mono text-xs font-bold uppercase tracking-wide">{title}</h2>{actions}</header>
    <div className={`min-h-0 flex-1 p-3 ${bodyClassName}`}>{children}</div>
  </section>;
}

function useAutosave(problemKey: string, field: "source" | "notes", value: string, ready: boolean) {
  const client = useQueryClient();
  const [state, setState] = useState<"saved" | "saving" | "error">("saved");
  const first = useRef(true);
  useEffect(() => {
    if (!ready) return;
    if (first.current) { first.current = false; return; }
    setState("saving");
    const t = setTimeout(() => {
      apiRequest("PUT", `/api/practice/problems/${encodeURIComponent(problemKey)}`, { [field]: value })
        .then(() => { setState("saved"); client.setQueryData(["/api/practice/problems", problemKey], (old: object | undefined) => old && { ...old, [field]: value }); })
        .catch(() => setState("error"));
    }, 1200);
    return () => clearTimeout(t);
  }, [value, ready, problemKey, field, client]);
  return state;
}

function SaveState({ state }: { state: "saved" | "saving" | "error" }) {
  return <span className={`font-mono text-[10px] uppercase ${state === "error" ? "text-[#FCA5A5]" : "text-background/70"}`} aria-live="polite">
    {state === "saving" ? "saving…" : state === "error" ? "not saved" : "saved"}</span>;
}

function CodeEditor({ value, onChange, onRun }: { value: string; onChange: (v: string) => void; onRun: () => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => value.split("\n").length, [value]);
  function key(e: KeyboardEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget;
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); onRun(); return; }
    if (e.key === "Tab" && !e.shiftKey) {
      e.preventDefault();
      const { selectionStart: s, selectionEnd: end } = el;
      const next = value.slice(0, s) + "    " + value.slice(end);
      onChange(next);
      requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = s + 4; });
    } else if (e.key === "Enter") {
      // Keep the current line's indentation, plus one level after an opening brace.
      const s = el.selectionStart, lineStart = value.lastIndexOf("\n", s - 1) + 1;
      const indent = /^\s*/.exec(value.slice(lineStart, s))![0] + (value[s - 1] === "{" ? "    " : "");
      e.preventDefault();
      onChange(value.slice(0, s) + "\n" + indent + value.slice(el.selectionEnd));
      requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = s + 1 + indent.length; });
    }
  }
  return <div className="flex h-[26rem] overflow-hidden border-2 border-foreground bg-[#111111] font-mono text-[13px] leading-5 text-[#F4F4F0] lg:h-[max(26rem,60vh)]">
    <div ref={gutter} aria-hidden="true" className="select-none overflow-hidden bg-[#1c1c1c] px-2 py-2 text-right text-[#737373]">
      {Array.from({ length: lines }, (_, i) => <div key={i}>{i + 1}</div>)}</div>
    <textarea ref={area} value={value} onChange={e => onChange(e.target.value)} onKeyDown={key} spellCheck={false} autoCapitalize="off" autoCorrect="off"
      onScroll={e => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop; }} aria-label="C++ code editor. Ctrl+Enter runs the samples."
      className="min-w-0 flex-1 resize-none whitespace-pre bg-transparent p-2 outline-none [tab-size:4] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary" wrap="off" />
  </div>;
}

function Notes({ problemKey, initial }: { problemKey: string; initial: string }) {
  const [text, setText] = useState(initial);
  const [mode, setMode] = useState<"write" | "preview">("write");
  const state = useAutosave(problemKey, "notes", text, true);
  const html = useMemo(() => renderMarkdown(text), [text]);
  return <Pane title="Notes" icon={<BookOpen className="h-4 w-4" aria-hidden="true" />} className="h-full"
    actions={<><SaveState state={state} />
      <div role="tablist" aria-label="Notes view" className="ml-2 flex border-2 border-background">
        {(["write", "preview"] as const).map(m => <button key={m} role="tab" type="button" aria-selected={mode === m} onClick={() => setMode(m)}
          className={`px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${mode === m ? "bg-background text-foreground" : ""}`}>{m}</button>)}</div></>}>
    {mode === "write"
      ? <textarea value={text} onChange={e => setText(e.target.value)} placeholder={NOTES_TEMPLATE} aria-label="Notes in Markdown"
          className="h-[26rem] w-full resize-none border-2 border-foreground bg-background p-2 font-mono text-[13px] leading-5 outline-none focus-visible:ring-2 focus-visible:ring-primary lg:h-[max(26rem,60vh)]" />
      : <div className="prose prose-sm dark:prose-invert dark:prose-code:text-[#111111] h-[26rem] max-w-none overflow-y-auto border-2 border-foreground bg-background p-3 lg:h-[max(26rem,60vh)] prose-code:bg-highlight prose-code:px-1 prose-code:before:content-none prose-code:after:content-none prose-pre:bg-[#111111]"
          dangerouslySetInnerHTML={{ __html: html || "<p><em>Nothing written yet.</em></p>" }} />}
    {!text && mode === "write" && <button type="button" className="mt-2 text-xs text-primary" onClick={() => setText(NOTES_TEMPLATE)}>Start from a template</button>}
  </Pane>;
}

function RunPanel({ result, error, empty }: { result: RunResult | undefined; error: Error | null; empty: boolean }) {
  if (empty && !result) return <p className="text-sm text-muted-foreground">Add a sample input and its expected output, then run. Ctrl+Enter works from the editor.</p>;
  if (error) return <p role="alert" className="text-sm font-semibold text-destructive">{error.message}</p>;
  if (!result) return <p className="text-sm text-muted-foreground">Paste the samples from the statement, then run. Ctrl+Enter works from the editor.</p>;
  if (result.status === "unavailable") return <p role="status" className="text-sm">The code runner isn't available on this server ({result.reason}). Your code is still saved.</p>;
  const ok = result.verdict === "accepted";
  return <div role="status" className="space-y-2">
    <p className={`inline-block border-2 border-foreground px-2 py-0.5 font-mono text-sm font-bold ${ok ? "bg-success" : "on-color bg-[#F87171]"}`}>
      {VERDICT_LABEL[result.verdict] ?? result.verdict} · {result.passed}/{result.total} samples</p>
    <ul className="flex flex-wrap gap-1.5">{result.tests.map(t => <li key={t.index} className={`border-2 border-foreground px-1.5 font-mono text-[11px] ${t.verdict === "accepted" ? "bg-success" : "on-color bg-[#FCA5A5]"}`}>
      #{t.index + 1} {VERDICT_LABEL[t.verdict] ?? t.verdict} · {t.wallMs} ms</li>)}</ul>
    {result.diagnostics && <pre className="max-h-40 overflow-auto border-2 border-foreground bg-[#111111] p-2 font-mono text-[11px] text-[#F4F4F0]">{result.diagnostics}</pre>}
    {ok && <p className="text-sm">Samples pass. Submit on Codeforces to get the real verdict; it shows up here after the next sync.</p>}
  </div>;
}

const SPLIT_KEY = "workspace-split";
type LeftTab = "statement" | "notes" | "coach";
type MobileTab = "problem" | "code" | "notes" | "coach";

// Desktop split between the left tabs and the editor, dragged or moved with the arrow keys; persisted.
function useSplit() {
  const [split, setSplit] = useState(() => { const v = Number(localStorage.getItem(SPLIT_KEY)); return v >= 25 && v <= 75 ? v : 50; });
  useEffect(() => { localStorage.setItem(SPLIT_KEY, String(Math.round(split))); }, [split]);
  return [split, (v: number) => setSplit(Math.min(75, Math.max(25, v)))] as const;
}

export function PracticeWorkspace({ problemKey, assignment, userId, serverNow }: { problemKey: string; assignment?: TrainingAssignment; userId?: number; serverNow?: string }) {
  const ws = useWorkspace(problemKey);
  const [source, setSource] = useState<string | null>(null);
  const [samples, setSamples] = useState<Array<{ input: string; output: string }> | null>(null);
  const [fromStatement, setFromStatement] = useState<StatementSample[]>([]);
  const [statementDown, setStatementDown] = useState(false);
  const [leftTab, setLeftTab] = useState<LeftTab>("statement");
  const [mobileTab, setMobileTab] = useState<MobileTab>("problem");
  const [split, setSplit] = useSplit();
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => { setSource(null); setSamples(null); setFromStatement([]); setStatementDown(false); }, [problemKey]);
  useEffect(() => { if (ws.data && source === null) { setSource(ws.data.source || STARTER); setSamples(ws.data.samples.length ? ws.data.samples : [{ input: "", output: "" }]); } }, [ws.data, source]);
  const codeState = useAutosave(problemKey, "source", source ?? "", source !== null);
  const run = useMutation({ mutationFn: async () => (await apiRequest("POST", `/api/practice/problems/${encodeURIComponent(problemKey)}/run`,
    { source, samples: (samples ?? []).filter(s => s.input.trim() || s.output.trim()) })).json() as Promise<RunResult> });
  // Statement samples fill the runner when the student has none of their own. Truncated ones never do.
  const usable = fromStatement.filter(s => !s.truncated).slice(0, 10).map(s => ({ input: s.input, output: s.output }));
  const onSamples = useCallback((list: StatementSample[]) => {
    setFromStatement(list);
    const clean = list.filter(s => !s.truncated).slice(0, 10).map(s => ({ input: s.input, output: s.output }));
    setSamples(current => current && current.every(s => !s.input.trim() && !s.output.trim()) && clean.length ? clean : current);
  }, []);

  if (ws.isLoading || source === null || samples === null) return ws.isError
    ? <p role="alert">Couldn't open this problem. <Button variant="outline" onClick={() => void ws.refetch()}>Retry</Button></p>
    : <Skeleton className="h-[36rem]" />;
  const p = ws.data!.problem;
  const url = p.url ?? `https://codeforces.com/problemset/problem/${p.contestId}/${p.index}`;
  const truncated = fromStatement.filter(s => s.truncated).length;
  // Run needs at least one sample with text; with none, the button waits instead of sending a request that can only fail.
  const filled = samples.filter(s => s.input.trim() || s.output.trim()).length;
  const runIfReady = () => { if (filled > 0 && !run.isPending) run.mutate(); };
  const show = (mobile: MobileTab, left?: LeftTab) => `${mobileTab === mobile ? "block" : "hidden"} ${left ? (leftTab === left ? "lg:block" : "lg:hidden") : "lg:block"}`;
  const drag = (event: React.PointerEvent) => {
    const box = grid.current?.getBoundingClientRect(); if (!box) return;
    const move = (e: PointerEvent) => setSplit(((e.clientX - box.left) / box.width) * 100);
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); event.preventDefault();
  };
  const tabButton = (active: boolean) => `min-h-11 flex-1 border-2 border-foreground px-3 font-mono text-xs font-bold uppercase ${active ? "bg-primary shadow-hard" : "bg-card"}`;

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-3 border-[3px] border-foreground bg-card px-4 py-3 shadow-hard">
      <div className="min-w-[14rem] flex-1">
        <p className="font-mono text-xs text-muted-foreground">{p.contestId}{p.index}{p.rating ? ` · ${p.rating}` : ""}</p>
        <h2 className="break-words font-display text-xl leading-tight font-extrabold uppercase">{p.name}</h2>
        <div className="mt-1 flex flex-wrap gap-1.5">{p.tags.filter(t => t !== "*special").map(t => <span key={t} className="border-2 border-foreground bg-highlight px-1.5 font-mono text-[10px] font-bold uppercase">{t}</span>)}</div>
      </div>
      {ws.data!.solved && <span className="inline-flex items-center gap-1 border-2 border-foreground bg-success px-2 py-1 font-mono text-xs font-bold"><Check className="h-3.5 w-3.5" aria-hidden="true" />SOLVED ON CF</span>}
      <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 px-2 text-sm font-semibold underline underline-offset-4">Codeforces<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /></a>
      <a href={`https://codeforces.com/problemset/submit/${p.contestId}/${p.index}`} target="_blank" rel="noopener noreferrer" className="press inline-flex min-h-11 items-center border-[3px] border-foreground bg-primary px-4 text-sm font-bold uppercase shadow-hard">Submit</a>
    </div>

    <div role="tablist" aria-label="Workspace" className="flex gap-2 lg:hidden">
      {(["problem", "code", "notes", "coach"] as const).map(tab => <button key={tab} role="tab" type="button" aria-selected={mobileTab === tab} onClick={() => setMobileTab(tab)} className={tabButton(mobileTab === tab)}>{tab}</button>)}
    </div>

    <div ref={grid} className="grid gap-4 lg:[grid-template-columns:var(--ws-left)_14px_var(--ws-right)] lg:gap-0" style={{ ["--ws-left" as string]: `minmax(0,${split}fr)`, ["--ws-right" as string]: `minmax(0,${100 - split}fr)` }}>
        <div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-4 lg:self-start">
          <div role="tablist" aria-label="Problem side" className="hidden gap-2 lg:flex">
            {(["statement", "notes", "coach"] as const).map(tab => <button key={tab} role="tab" type="button" aria-selected={leftTab === tab} onClick={() => setLeftTab(tab)} className={tabButton(leftTab === tab)}>{tab}</button>)}
          </div>
          <div className={show("problem", "statement")}>
            <Pane title="Statement" icon={<BookOpen className="h-4 w-4" aria-hidden="true" />} className="lg:max-h-[calc(100vh-9rem)]" bodyClassName="lg:flex lg:flex-col">
              {/* The pane only has a max height, so the scroller must be a shrinking flex item: a percentage height would not resolve. */}
              <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto"><ProblemStatement contestId={p.contestId} index={p.index} fallbackUrl={url} onSamples={onSamples} onUnavailable={setStatementDown} /></div>
            </Pane>
          </div>
          <div className={show("notes", "notes")}><Notes problemKey={problemKey} initial={ws.data!.notes} /></div>
          <div className={show("coach", "coach")}>
            <Pane title="Ask your coach" icon={<Bot className="h-4 w-4" aria-hidden="true" />}><AskCoach problemKey={problemKey} /></Pane>
          </div>
        </div>
        <div role="separator" aria-orientation="vertical" aria-label="Resize the statement and editor" aria-valuemin={25} aria-valuemax={75} aria-valuenow={Math.round(split)} tabIndex={0}
          onPointerDown={drag} onKeyDown={e => { if (e.key === "ArrowLeft") setSplit(split - 5); if (e.key === "ArrowRight") setSplit(split + 5); }}
          className="group hidden cursor-col-resize items-stretch justify-center focus-visible:outline-none lg:flex">
          <span className="my-2 w-1.5 bg-foreground/20 group-hover:bg-primary group-focus-visible:bg-primary" aria-hidden="true" /></div>
        <div className={`${show("code")} min-w-0 space-y-4`}>
          {assignment && userId && serverNow && <TrainingAssignmentCard assignment={assignment} userId={userId} serverNow={serverNow} />}
          <Pane title="C++17" actions={<><SaveState state={codeState} />
            <button type="button" onClick={runIfReady} disabled={run.isPending || filled === 0} title={filled === 0 ? "Add a sample first" : undefined} className="ml-2 inline-flex items-center gap-1 border-2 border-background bg-primary px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-foreground disabled:opacity-60">
              <Play className="h-3 w-3" aria-hidden="true" />{run.isPending ? "Running…" : "Run samples"}</button></>}>
            <CodeEditor value={source} onChange={setSource} onRun={runIfReady} />
          </Pane>
          <Pane title="Samples and results">
            <div className="space-y-3">
              {statementDown && <div role="status" className="space-y-1 border-[3px] border-foreground bg-highlight p-3 text-sm">
                <p className="font-bold">The statement didn't load here, so add its samples by hand.</p>
                <p>On <a href={url} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">Codeforces<ExternalLink className="ml-0.5 inline h-3 w-3" aria-hidden="true" /></a>, press Copy beside a sample's input and paste it into Input 1, then do the same for its output.</p>
              </div>}
              {usable.length > 0 && <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-primary" onClick={() => setSamples(usable)}>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />Use the {usable.length} statement sample{usable.length === 1 ? "" : "s"}</button>}
              {truncated > 0 && <p className="text-xs">{truncated} statement sample{truncated === 1 ? " is" : "s are"} cut short on Codeforces and left out of test runs.</p>}
              {samples.map((s, i) => <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                {(["input", "output"] as const).map(f => <label key={f} className="space-y-1"><span className="font-mono text-[10px] font-bold uppercase">{f === "input" ? `Input ${i + 1}` : `Expected output ${i + 1}`}</span>
                  <textarea aria-label={f === "input" ? `Input ${i + 1}` : `Expected output ${i + 1}`} value={s[f]} onChange={e => setSamples(list => list!.map((x, j) => j === i ? { ...x, [f]: e.target.value } : x))} rows={3}
                    className="w-full resize-y border-2 border-foreground bg-background p-1.5 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary" /></label>)}
                <button type="button" aria-label={`Remove sample ${i + 1}`} className="self-end p-2 disabled:opacity-30" disabled={samples.length === 1}
                  onClick={() => setSamples(list => list!.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
              </div>)}
              {samples.length < 10 && <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-primary" onClick={() => setSamples(list => [...list!, { input: "", output: "" }])}>
                <Plus className="h-4 w-4" aria-hidden="true" />Add a sample</button>}
              <div className="border-t-2 border-foreground pt-3"><RunPanel result={run.data} error={run.error as Error | null} empty={filled === 0} /></div>
            </div>
          </Pane>
        </div>
    </div>
  </div>;
}

// /sheets (C3): upload a problem sheet, see your sheets and the club sheets shared with you, and your
// own consistency view (D41: never shown to anyone else). Styling follows DESIGN.md.
import { useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet } from "lucide-react";
import { PageHeading, StateCard } from "@/components/page-state";
import { useIsFaculty } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getJson, minutesAgo, send, type MyClub } from "@/lib/clubs";
import { ClubPicker } from "@/components/club-picker";
import { readSheetFile, refreshSheets, sheetTitleFromFile, type Consistency, type SheetSummary, type SheetTemplateSummary, type UploadResult } from "@/lib/sheets";
import { Cover, StylePicker } from "@/components/sheet-look";
import { Donut } from "@/components/charts";
import { SHEET_LIMITS, type SheetRowInput } from "@shared/sheets";

export function ProgressBar({ done, total, label }: { done: number; total: number; label: string }) {
  const percent = total ? Math.round((done / total) * 100) : 0;
  return <div className="space-y-1" role="img" aria-label={`${label}: ${done} of ${total} done`}>
    <div className="h-3 border-2 border-foreground bg-card"><div className="h-full bg-success" style={{ width: `${percent}%` }} /></div>
    <p className="font-mono text-xs text-muted-foreground">{done}/{total} done</p>
  </div>;
}

function UploadCard() {
  const faculty = useIsFaculty();
  const client = useQueryClient(); const [, navigate] = useLocation();
  const [rows, setRows] = useState<SheetRowInput[] | null>(null);
  const [fileName, setFileName] = useState(""); const [title, setTitle] = useState("");
  const [readError, setReadError] = useState<string | null>(null); const [reading, setReading] = useState(false);
  const clubs = useQuery({ queryKey: ["/api/clubs"], queryFn: ({ signal }) => getJson<MyClub[]>("/api/clubs", signal) });
  const staffClubs = clubs.data?.filter(c => c.role !== "student") ?? [];
  // A faculty upload goes to every club they run unless they untick one; anyone else's stays private until they choose.
  const [picked, setPicked] = useState<number[] | null>(null);
  const clubIds = picked ?? (faculty ? staffClubs.map(c => c.id) : []);
  const [result, setResult] = useState<UploadResult | null>(null);
  const upload = useMutation({ mutationFn: () => send<UploadResult>("POST", "/api/sheets", { title, sourceName: fileName, rows, clubIds }),
    onSuccess: async data => { setResult(data); await refreshSheets(client); if (!data.skipped.length) navigate(`/sheets/${data.id}`); } });
  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; setRows(null); setResult(null); setReadError(null); upload.reset();
    if (!file) return;
    setReading(true);
    try {
      const parsed = await readSheetFile(file);
      if (!parsed.length) throw new Error("No rows found in the first sheet of that file.");
      if (parsed.length > SHEET_LIMITS.rows) throw new Error(`That file has ${parsed.length} rows; a sheet can have at most ${SHEET_LIMITS.rows}.`);
      setRows(parsed); setFileName(file.name.slice(0, 200)); setTitle(sheetTitleFromFile(file.name));
    } catch (error) { setReadError(error instanceof Error ? error.message : "Couldn't read that file."); }
    finally { setReading(false); }
  }
  function submit(event: FormEvent) { event.preventDefault(); if (rows && title.trim()) upload.mutate(); }
  return <Card><CardHeader><CardTitle>Upload a sheet</CardTitle>
    <CardDescription>An .xlsx, .xls, .ods or .csv with one problem per row: a link column (or titles that are links), optional title and notes. {faculty ? "Codeforces problems are tracked from each student's submissions; they tick off the rest." : "Codeforces problems are tracked from your submissions; anything else you tick off yourself."} The file is read in your browser.</CardDescription></CardHeader>
    <CardContent><form onSubmit={submit} className="space-y-4">
      <div className="space-y-1.5"><Label htmlFor="sheet-file">Spreadsheet</Label>
        <Input id="sheet-file" type="file" accept=".xlsx,.xls,.ods,.csv,text/csv" onChange={e => void choose(e)} aria-describedby="sheet-file-help" />
        <p id="sheet-file-help" className="text-xs text-muted-foreground">Up to {SHEET_LIMITS.rows} rows. Links must start with http or https.</p></div>
      {reading && <p role="status" className="club-sub">reading the file…</p>}
      {readError && <p role="alert" className="text-sm font-semibold text-destructive">{readError}</p>}
      {rows && <>
        <p className="font-mono text-sm">{rows.length} rows found in {fileName}</p>
        <div className="space-y-1.5"><Label htmlFor="sheet-title">Sheet name</Label>
          <Input id="sheet-title" value={title} onChange={e => setTitle(e.target.value)} maxLength={SHEET_LIMITS.sheetTitle} required /></div>
        {staffClubs.length > 0 && <ClubPicker clubs={staffClubs} value={clubIds} onChange={setPicked} disabled={upload.isPending} />}
        {clubs.isError && <p role="alert" className="text-sm text-destructive">Couldn't load your clubs, so this sheet will be private. You can share it later from its page.</p>}
        <Button type="submit" disabled={upload.isPending || clubs.isLoading || !title.trim()}>{upload.isPending ? "Uploading…" : "Create sheet"}</Button>
      </>}
      {upload.isError && <p role="alert" className="text-sm font-semibold text-destructive">{(upload.error as Error).message}</p>}
      {result && result.skipped.length > 0 && <div role="status" className="space-y-2 border-2 border-dashed border-foreground bg-background p-3 text-sm">
        <p><b>Added {result.added} {result.added === 1 ? "problem" : "problems"}.</b> Skipped {result.skipped.length} {result.skipped.length === 1 ? "row" : "rows"}:</p>
        <ul className="max-h-40 space-y-0.5 overflow-auto font-mono text-xs">{result.skipped.map(s => <li key={s.row}>row {s.row}: {s.reason}</li>)}</ul>
        <Link href={`/sheets/${result.id}`} className="text-primary">Open the sheet</Link>
      </div>}
    </form></CardContent></Card>;
}

function heatClass(count: number) {
  return count === 0 ? "bg-card" : count === 1 ? "bg-success/40" : count <= 3 ? "bg-success/70" : "bg-success";
}

function ConsistencyCard() {
  const data = useQuery({ queryKey: ["/api/sheets/consistency"], queryFn: ({ signal }) => getJson<Consistency>("/api/sheets/consistency", signal) });
  if (data.isLoading) return <Skeleton className="h-64" />;
  if (data.isError || !data.data) return <p role="alert">Couldn't load your consistency. <button type="button" className="text-primary" onClick={() => void data.refetch()}>Try again</button></p>;
  const c = data.data; const maxWeek = Math.max(1, ...c.weeks.map(w => w.solved + w.ticks));
  // The heatmap is drawn in columns of 7 days, oldest week first.
  const columns = Array.from({ length: Math.ceil(c.heatmap.length / 7) }, (_, i) => c.heatmap.slice(i * 7, i * 7 + 7));
  return <Card><CardHeader><CardTitle>Your consistency</CardTitle>
    <CardDescription>A practice day has a new accepted Codeforces problem or a sheet tick-off. Only you can see this.</CardDescription></CardHeader>
    <CardContent className="space-y-6">
      <div className="flex flex-wrap gap-4">
        <div className="border-[3px] border-foreground bg-highlight px-4 py-3 shadow-hard"><p className="font-mono text-xs font-bold uppercase">Streak</p><p className="font-mono text-3xl font-bold">{c.streak}d</p></div>
        <div className="border-[3px] border-foreground bg-card px-4 py-3"><p className="font-mono text-xs font-bold uppercase">Practice days</p><p className="font-mono text-3xl font-bold">{c.practiceDays}</p><p className="text-xs text-muted-foreground">last 26 weeks</p></div>
      </div>
      <div className="space-y-2"><p className="font-mono text-xs font-bold uppercase text-muted-foreground">Problems per week, last 12</p>
        <div className="flex h-28 items-end gap-1.5" role="img" aria-label={`Weekly totals: ${c.weeks.map(w => w.solved + w.ticks).join(", ")}`}>
          {c.weeks.map(w => <div key={w.end} className="flex flex-1 flex-col items-center gap-1">
            <span className="font-mono text-[10px]">{w.solved + w.ticks}</span>
            <div className="w-full border-2 border-foreground bg-primary" style={{ height: `${Math.max(4, ((w.solved + w.ticks) / maxWeek) * 80)}px` }} title={`${w.start} to ${w.end}`} /></div>)}
        </div></div>
      <div className="space-y-2"><p className="font-mono text-xs font-bold uppercase text-muted-foreground">Last 26 weeks</p>
        <div className="flex gap-[3px] overflow-x-auto pb-1" role="img" aria-label={`${c.practiceDays} practice days in the last 26 weeks`}>
          {columns.map((week, i) => <div key={i} className="flex flex-col gap-[3px]">{week.map(d =>
            <span key={d.day} className={`block h-3 w-3 border border-foreground ${heatClass(d.count)}`} title={`${d.day}: ${d.count}`} />)}</div>)}
        </div>
        <p className="font-mono text-xs text-muted-foreground">days in {c.timeZone}{c.timeZoneFromGoal ? "" : " (set a time zone in Training Settings)"}
          {c.lastSyncedAt ? ` · Codeforces synced ${minutesAgo(c.lastSyncedAt)}` : " · no Codeforces handle synced yet"}</p></div>
    </CardContent></Card>;
}

function SheetCard({ s }: { s: SheetSummary }) {
  const faculty = useIsFaculty();
  const [styling, setStyling] = useState(false);
  const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
  if (styling) return <li><StylePicker sheetId={s.id} look={s} onDone={() => setStyling(false)} /></li>;
  return <li className="group flex flex-col border-[3px] border-foreground bg-card shadow-hard transition-transform hover:-translate-y-0.5">
    <Link href={`/sheets/${s.id}`} className="flex flex-1 flex-col">
      <Cover look={s} className="h-24" />
      <div className="flex flex-1 items-center gap-3 p-3">
        {!faculty && <Donut size={64} parts={[{ label: "done", value: s.done, color: "#4ADE80" }, { label: "left", value: Math.max(0, s.total - s.done), color: "hsl(var(--card))" }]}
          label={`${s.title}: ${s.done} of ${s.total} done`} center={<span className="font-mono text-xs font-bold">{pct}%</span>} />}
        <span className="min-w-0 flex-1"><span className="block font-display text-lg font-extrabold uppercase leading-tight">{s.title}</span>
          <span className="block font-mono text-[11px] text-muted-foreground">{faculty ? `${s.total} problems` : `${s.done}/${s.total} done`}</span>
          <span className="mt-1 flex flex-wrap gap-1">{s.clubs.length ? s.clubs.map(c => <Badge key={c.id} variant="outline" className="max-w-full break-words">{c.name}</Badge>) : <Badge variant="outline">Private</Badge>}{!s.mine && <span className="text-xs text-muted-foreground">by {s.ownerName}</span>}</span></span>
      </div></Link>
    {s.mine && <button type="button" onClick={() => setStyling(true)} className="border-t-2 border-foreground px-3 py-1.5 text-left font-mono text-[11px] font-bold uppercase hover:bg-highlight">Change look</button>}
  </li>;
}

function Library({ owned }: { owned: string[] }) {
  const faculty = useIsFaculty();
  const client = useQueryClient(); const [, navigate] = useLocation();
  const templates = useQuery({ queryKey: ["/api/sheets/templates"], staleTime: Infinity, queryFn: ({ signal }) => getJson<SheetTemplateSummary[]>("/api/sheets/templates", signal) });
  const add = useMutation({ mutationFn: (id: string) => send<{ id: number }>("POST", `/api/sheets/templates/${id}`), onSuccess: async r => { await refreshSheets(client); navigate(`/sheets/${r.id}`); } });
  return <section aria-labelledby="library" className="space-y-3">
    <h2 id="library" className="text-2xl">Famous sheets</h2>
    <p className="text-sm text-muted-foreground">Add a well-known list to your sheets. {faculty ? "Then share it with a club from the sheet's page." : "Links open on the original site; you tick them off as you go."}</p>
    {templates.isLoading ? <Skeleton className="h-40" /> : <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{templates.data?.map(t => {
      const has = owned.includes(t.title);
      return <li key={t.id} className="flex flex-col border-[3px] border-foreground bg-card shadow-hard">
        <Cover look={t} className="h-20" />
        <div className="flex flex-1 flex-col gap-2 p-3"><p className="font-display text-lg font-extrabold uppercase leading-tight">{t.title}</p>
          <p className="text-sm">{t.description}</p>
          <p className="font-mono text-[11px] text-muted-foreground">{t.count} problems · by <a href={t.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">{t.by}</a></p>
          <Button size="sm" className="mt-auto" disabled={add.isPending || has} onClick={() => add.mutate(t.id)}>{has ? "In your sheets" : add.isPending && add.variables === t.id ? "Adding…" : "Add to my sheets"}</Button></div></li>; })}</ul>}
    {add.isError && <p role="alert" className="text-sm text-destructive">{(add.error as Error).message}</p>}
  </section>;
}

export default function SheetsPage() {
  const faculty = useIsFaculty();
  const sheets = useQuery({ queryKey: ["/api/sheets"], queryFn: ({ signal }) => getJson<SheetSummary[]>("/api/sheets", signal) });
  const mine = sheets.data?.filter(s => s.mine) ?? [], shared = sheets.data?.filter(s => !s.mine) ?? [];
  const gallery = (items: SheetSummary[]) => <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{items.map(s => <SheetCard key={s.id} s={s} />)}</ul>;
  return <div className="space-y-10">
    <PageHeading eyebrow="problem sheets" title="Sheets" description={faculty ? "Upload a problem list and every club you tag gets it. Open a club to see each student's progress." : "Your problem lists as a gallery. Give each one its own colour, wallpaper and sticker."} />
    <section aria-labelledby="my-sheets" className="space-y-3"><h2 id="my-sheets" className="text-2xl">My sheets</h2>
      {sheets.isLoading ? <Skeleton className="h-40" /> : sheets.isError ? <p role="alert">Couldn't load your sheets.</p>
        : mine.length ? gallery(mine) : <StateCard icon={<FileSpreadsheet className="h-5 w-5" />} title="No sheets yet" description={faculty ? "Add a famous sheet below or upload a spreadsheet for your clubs." : "Add a famous sheet below, upload a spreadsheet, or build a focus set in Settings."} />}</section>
    {shared.length > 0 && <section aria-labelledby="club-sheets" className="space-y-3"><h2 id="club-sheets" className="text-2xl">From your clubs</h2>{gallery(shared)}</section>}
    {faculty && <div className="max-w-3xl"><UploadCard /></div>}
    <Library owned={mine.map(s => s.title)} />
    {!faculty && <div className="grid gap-8 lg:grid-cols-2 [&>*]:min-w-0"><UploadCard /><ConsistencyCard /></div>}
  </div>;
}

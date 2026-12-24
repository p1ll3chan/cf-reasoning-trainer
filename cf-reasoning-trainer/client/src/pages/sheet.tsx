// /sheets/:id (C3): one sheet's items with the viewer's own progress. The owner can rename, share with a
// club they're staff of, or delete it (D39, D42). Items are fixed after upload.
import { useState, type FormEvent } from "react";
import { Link, useLocation, useParams } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useIsFaculty } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { getJson, refreshClubs, send, type MyClub } from "@/lib/clubs";
import { refreshSheets, type SheetDetail, type SheetItem } from "@/lib/sheets";
import { ProgressBar } from "@/pages/sheets";
import { Cover } from "@/components/sheet-look";
import { Donut } from "@/components/charts";
import { SHEET_LIMITS } from "@shared/sheets";

function ItemRow({ sheetId, item }: { sheetId: number; item: SheetItem }) {
  const faculty = useIsFaculty(); // Faculty share sheets; ticks and the workspace are for the people solving them.
  const client = useQueryClient();
  const toggle = useMutation({ mutationFn: (checked: boolean) => send(checked ? "PUT" : "DELETE", `/api/sheets/${sheetId}/items/${item.id}/check`),
    onSuccess: () => refreshSheets(client) });
  const auto = item.done && !item.checked;
  return <li className="flex gap-3 px-4 py-3">
    {!faculty && <label className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-start justify-center pt-1" title={auto ? "Solved on Codeforces" : undefined}>
      <input type="checkbox" className="h-5 w-5 accent-[hsl(var(--success))]" checked={item.done} disabled={toggle.isPending || auto}
        onChange={e => toggle.mutate(e.target.checked)} aria-label={`${item.done ? "Done" : "Not done"}: ${item.title}`} /></label>}
    <div className="min-w-0 flex-1 space-y-1">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <a href={item.url} target="_blank" rel="noreferrer noopener" className="font-semibold text-primary">{item.problemName ?? item.title}</a>
        {item.rating && <span className="font-mono text-sm">{item.rating}</span>}
        {!faculty && !item.codeforces && <Badge variant="outline">tick off yourself</Badge>}
        {!faculty && auto && <Badge variant="success">solved on CF</Badge>}
        {!faculty && item.codeforces && (() => { const m = /codeforces\.com\/(?:problemset\/problem|contest)\/(\d+)(?:\/problem)?\/([A-Za-z][0-9]?)/.exec(item.url);
          return m ? <Link href={`/practice/${encodeURIComponent(`c:${m[1]}:${m[2].toUpperCase()}`)}`} className="font-mono text-xs underline">workspace</Link> : null; })()}
      </div>
      {item.tags.length > 0 && <p className="font-mono text-xs text-muted-foreground">{item.tags.join(" · ")}</p>}
      {item.note && <p className="text-sm text-muted-foreground">{item.note}</p>}
      {toggle.isError && <p role="alert" className="text-sm text-destructive">{(toggle.error as Error).message}</p>}
    </div>
  </li>;
}

function OwnerTools({ sheet }: { sheet: SheetDetail }) {
  const client = useQueryClient(); const [, navigate] = useLocation();
  const [title, setTitle] = useState(sheet.title); const [deleting, setDeleting] = useState(false);
  const clubs = useQuery({ queryKey: ["/api/clubs"], queryFn: ({ signal }) => getJson<MyClub[]>("/api/clubs", signal) });
  const staffClubs = clubs.data?.filter(c => c.role !== "student") ?? [];
  const rename = useMutation({ mutationFn: () => send("PATCH", `/api/sheets/${sheet.id}`, { title }), onSuccess: () => refreshSheets(client) });
  const share = useMutation({ mutationFn: (clubId: number | null) => send("POST", `/api/sheets/${sheet.id}/share`, { clubId }),
    onSuccess: async () => { await refreshSheets(client); await refreshClubs(client); } });
  const remove = useMutation({ mutationFn: () => send("DELETE", `/api/sheets/${sheet.id}`), onSuccess: async () => { await refreshSheets(client); navigate("/sheets"); } });
  return <section aria-labelledby="owner-heading" className="space-y-4 border-[3px] border-foreground bg-card p-4 shadow-hard">
    <h2 id="owner-heading" className="text-xl">Manage</h2>
    <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={(e: FormEvent) => { e.preventDefault(); if (title.trim()) rename.mutate(); }}>
      <div className="flex-1 space-y-1.5"><Label htmlFor="rename">Sheet name</Label><Input id="rename" value={title} maxLength={SHEET_LIMITS.sheetTitle} onChange={e => setTitle(e.target.value)} /></div>
      <Button type="submit" variant="outline" disabled={rename.isPending || !title.trim() || title === sheet.title}>Rename</Button></form>
    <div className="space-y-1.5"><Label htmlFor="share">Share with a club</Label>
      <Select value={sheet.clubId ? String(sheet.clubId) : "none"} onValueChange={v => share.mutate(v === "none" ? null : Number(v))} disabled={share.isPending}>
        <SelectTrigger id="share"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="none">Not shared (private)</SelectItem>
          {staffClubs.map(c => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}</SelectContent></Select>
      <p className="text-xs text-muted-foreground">Members of the club see this sheet and their own progress. Mentors and owners see each student's progress on it.
        {!staffClubs.length && " You can share only with clubs where you're a mentor or owner."}</p>
      {share.isError && <p role="alert" className="text-sm text-destructive">{(share.error as Error).message}</p>}</div>
    <Button variant="destructive" onClick={() => setDeleting(true)}>Delete sheet</Button>
    <AlertDialog open={deleting} onOpenChange={setDeleting}><AlertDialogContent>
      <AlertDialogTitle>Delete {sheet.title}?</AlertDialogTitle>
      <AlertDialogDescription>This removes the sheet and everyone's tick-offs on it{sheet.clubName ? `, including students in ${sheet.clubName}` : ""}. Codeforces submissions aren't affected. This can't be undone.</AlertDialogDescription>
      {remove.isError && <p role="alert" className="text-sm text-destructive">{(remove.error as Error).message}</p>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><AlertDialogCancel>Cancel</AlertDialogCancel>
        <AlertDialogAction className="bg-destructive" onClick={e => { e.preventDefault(); remove.mutate(); }}>Delete</AlertDialogAction></div>
    </AlertDialogContent></AlertDialog>
  </section>;
}

export default function SheetPage() {
  const faculty = useIsFaculty();
  const { id } = useParams<{ id: string }>(); const sheetId = Number(id);
  const sheet = useQuery({ queryKey: [`/api/sheets/${sheetId}`], queryFn: ({ signal }) => getJson<SheetDetail>(`/api/sheets/${sheetId}`, signal), enabled: Number.isInteger(sheetId) });
  if (sheet.isLoading) return <div className="space-y-4"><Skeleton className="h-12 w-72" /><Skeleton className="h-64" /></div>;
  if (sheet.isError || !sheet.data) return <div className="space-y-3"><p role="alert">This sheet isn't available. It may be private, deleted, or no longer shared with your club.</p><Link href="/sheets" className="text-primary">Back to sheets</Link></div>;
  const s = sheet.data; const done = s.items.filter(i => i.done).length;
  return <div className="space-y-8">
    <header className="overflow-hidden border-[3px] border-foreground bg-card shadow-hard-lg">
      <Cover look={{ color: s.color ?? "paper", wallpaper: s.wallpaper ?? "none", sticker: s.sticker ?? "" }} className="px-5 pb-6 pt-4">
        <p className="text-sm"><Link href="/sheets" className="font-mono text-xs uppercase underline">Back to sheets</Link></p>
        <h1 className="page-title mt-3 max-w-[80%]">{s.title}</h1>
      </Cover>
      <div className="flex flex-wrap items-center gap-5 p-5">
        {!faculty && <Donut size={96} parts={[{ label: "done", value: done, color: "#4ADE80" }, { label: "left", value: Math.max(0, s.items.length - done), color: "hsl(var(--card))" }]}
          label={`Your progress: ${done} of ${s.items.length} done`} center={<span className="font-mono text-lg font-bold">{s.items.length ? Math.round((done / s.items.length) * 100) : 0}%</span>} />}
        <div className="min-w-0 flex-1 space-y-2"><p className="club-sub">{s.items.length} problems · {s.clubName ? `shared with ${s.clubName}` : "private"}{s.mine ? "" : ` · by ${s.ownerName}`}</p>
          {!faculty && <div className="max-w-md"><ProgressBar done={done} total={s.items.length} label="Your progress" /></div>}
          {s.sourceName && <p className="truncate font-mono text-[11px] text-muted-foreground">from {s.sourceName}</p>}</div>
      </div></header>
    <div className={s.mine ? "grid gap-8 lg:grid-cols-[1fr_20rem] lg:items-start" : "max-w-4xl"}>
      <ol className="divide-y-2 divide-foreground border-[3px] border-foreground bg-card shadow-hard">{s.items.map(item => <ItemRow key={item.id} sheetId={s.id} item={item} />)}</ol>
      {s.mine && <OwnerTools sheet={s} />}
    </div>
  </div>;
}

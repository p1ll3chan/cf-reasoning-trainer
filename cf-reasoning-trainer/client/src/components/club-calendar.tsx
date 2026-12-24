// C9 club calendar: a month of contests from four sites with the club's own meetings and events.
// Everyone in the club reads it; owners, mentors and club leads add, edit and delete the club's entries.
import { useMemo, useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, ChevronLeft, ChevronRight, ExternalLink, MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { getJson, send } from "@/lib/clubs";
import { browserTimeZone } from "@/lib/player";
import { dayKey, itemDays, monthGrid } from "@/lib/calendar";
import { CONTEST_SOURCES, KIND_LABEL, googleCalendarUrl, type CalendarItem, type CalendarKind, type ClubCalendar, type EventKind } from "@shared/calendar";

const SHORT: Record<CalendarKind, string> = { codeforces: "CF", atcoder: "AC", codechef: "CC", leetcode: "LC", "club-contest": "Club", meeting: "Meet", event: "Event" };
const FILTERS = [...CONTEST_SOURCES, "club"] as const;
type Filter = (typeof FILTERS)[number];
const filterOf = (kind: CalendarKind): Filter => (CONTEST_SOURCES as readonly string[]).includes(kind) ? kind as Filter : "club";
const HIDDEN_KEY = "club-calendar-hidden";
const readHidden = (): Filter[] => { try { const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]"); return Array.isArray(v) ? FILTERS.filter(f => v.includes(f)) : []; } catch { return []; } };

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const longDay = (day: Date) => day.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });
function span(item: CalendarItem) {
  const end = new Date(item.endsAt);
  return `${time(item.startsAt)} – ${dayKey(new Date(item.startsAt)) === dayKey(end) ? "" : `${end.toLocaleDateString([], { day: "numeric", month: "short" })}, `}${time(item.endsAt)}`;
}
const linkClass = "inline-flex min-h-11 items-center gap-1.5 border-2 border-foreground bg-background px-3 text-xs font-bold uppercase hover:bg-muted";

function Tag({ kind }: { kind: CalendarKind }) {
  return <span className={`inline-block border-2 border-foreground px-1.5 font-mono text-[11px] font-bold uppercase ${filterOf(kind) === "club" ? "bg-foreground text-background" : "bg-background"}`}>{KIND_LABEL[kind]}</span>;
}

type Draft = { id: number | null; kind: EventKind; title: string; start: string; end: string; location: string; link: string; details: string };
const local = (d: Date) => `${dayKey(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const newDraft = (day: Date): Draft => { const at = (hour: number) => local(new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour)); return { id: null, kind: "meeting", title: "", start: at(18), end: at(19), location: "", link: "", details: "" }; };
const editDraft = (i: CalendarItem): Draft => ({ id: i.eventId, kind: i.kind as EventKind, title: i.title, start: local(new Date(i.startsAt)), end: local(new Date(i.endsAt)), location: i.location ?? "", link: i.url ?? "", details: i.details ?? "" });

function EventForm({ url, initial, onDone, onCancel }: { url: string; initial: Draft; onDone: (start: Date) => void; onCancel: () => void }) {
  const [d, setD] = useState(initial); const client = useQueryClient();
  const set = (patch: Partial<Draft>) => setD({ ...d, ...patch });
  // Moving the start keeps the length, so the end never has to be fixed by hand.
  const moveStart = (start: string) => { const shift = Date.parse(d.end) - Date.parse(d.start), next = Date.parse(start); set({ start, ...(Number.isFinite(shift + next) && shift > 0 ? { end: local(new Date(next + shift)) } : {}) }); };
  const save = useMutation({ mutationFn: () => send(d.id ? "PUT" : "POST", d.id ? `${url}/${d.id}` : url, { kind: d.kind, title: d.title, startsAt: new Date(d.start).toISOString(), endsAt: new Date(d.end).toISOString(), location: d.location, link: d.link, details: d.details }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: [url] }); onDone(new Date(d.start)); } });
  return <form aria-label={d.id ? "Edit event" : "New event"} className="space-y-3.5 border-[3px] border-foreground bg-card p-4 shadow-hard" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
    <h3 className="font-display text-xl font-extrabold uppercase">{d.id ? "Edit event" : "New event"}</h3>
    <fieldset className="flex flex-wrap gap-4"><legend className="sr-only">Type</legend>{(["meeting", "event"] as const).map(k =>
      <label key={k} className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="radio" name="event-kind" className="h-5 w-5 accent-[hsl(var(--primary))]" checked={d.kind === k} onChange={() => set({ kind: k })} />{KIND_LABEL[k]}</label>)}</fieldset>
    <div className="space-y-1"><Label htmlFor="ev-title">Title</Label><Input id="ev-title" autoFocus required maxLength={120} value={d.title} onChange={e => set({ title: e.target.value })} placeholder="Weekly club meetup" /></div>
    <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-1">
      <div className="space-y-1"><Label htmlFor="ev-start">Starts</Label><Input id="ev-start" type="datetime-local" required value={d.start} onChange={e => moveStart(e.target.value)} /></div>
      <div className="space-y-1"><Label htmlFor="ev-end">Ends</Label><Input id="ev-end" type="datetime-local" required min={d.start} value={d.end} onChange={e => set({ end: e.target.value })} /></div></div>
    <div className="space-y-1"><Label htmlFor="ev-place">Place (optional)</Label><Input id="ev-place" maxLength={200} value={d.location} onChange={e => set({ location: e.target.value })} placeholder="Lab 3" /></div>
    <div className="space-y-1"><Label htmlFor="ev-link">Link (optional)</Label><Input id="ev-link" type="url" maxLength={500} value={d.link} onChange={e => set({ link: e.target.value })} placeholder="https://meet.google.com/…" /></div>
    <div className="space-y-1"><Label htmlFor="ev-details">Details (optional)</Label><Textarea id="ev-details" rows={3} maxLength={1000} value={d.details} onChange={e => set({ details: e.target.value })} /></div>
    {save.isError && <p role="alert" className="text-sm text-destructive">{(save.error as Error).message}</p>}
    <div className="flex flex-wrap gap-2"><Button type="submit" className="min-h-11" disabled={save.isPending || !d.title.trim() || !d.start || !d.end}>{save.isPending ? "Saving…" : d.id ? "Save changes" : "Add to calendar"}</Button>
      <Button type="button" variant="outline" className="min-h-11" onClick={onCancel}>Cancel</Button></div>
  </form>;
}

function Entry({ item, showDay, canEdit, onEdit, onDelete, openContests }: { item: CalendarItem; showDay?: boolean; canEdit: boolean; onEdit: () => void; onDelete: () => void; openContests: () => void }) {
  return <li className="space-y-2 px-4 py-3">
    <div className="flex flex-wrap items-center gap-2"><Tag kind={item.kind} /><span className="font-mono text-xs">{showDay ? `${new Date(item.startsAt).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })} · ` : ""}{span(item)}</span></div>
    <p className="break-words font-semibold">{item.title}</p>
    {item.location && <p className="flex items-start gap-1.5 text-sm"><MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{item.location}</span></p>}
    {item.details && <p className="whitespace-pre-wrap break-words text-sm">{item.details}</p>}
    <div className="flex flex-wrap gap-2">
      <a className={linkClass} href={googleCalendarUrl(item)} target="_blank" rel="noopener noreferrer" aria-label={`Add ${item.title} to Google Calendar (opens in a new tab)`}><CalendarPlus className="h-4 w-4" aria-hidden="true" />Add to Google</a>
      {item.url && <a className={linkClass} href={item.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${item.title} (opens in a new tab)`}><ExternalLink className="h-4 w-4" aria-hidden="true" />{item.eventId ? "Open link" : "Open"}</a>}
      {item.kind === "club-contest" && <button type="button" className={linkClass} onClick={openContests}>See contest</button>}
      {canEdit && item.eventId && <>
        <button type="button" className={linkClass} onClick={onEdit} aria-label={`Edit ${item.title}`}><Pencil className="h-4 w-4" aria-hidden="true" />Edit</button>
        <button type="button" className={linkClass} onClick={onDelete} aria-label={`Delete ${item.title}`}><Trash2 className="h-4 w-4" aria-hidden="true" />Delete</button></>}
    </div></li>;
}

export function ClubCalendarTab({ clubId, openContests }: { clubId: number; openContests: () => void }) {
  const url = `/api/clubs/${clubId}/calendar`, client = useQueryClient();
  const [selected, setSelected] = useState(() => new Date()), [month, setMonth] = useState(() => new Date());
  const [draft, setDraft] = useState<Draft | null>(null), [deleting, setDeleting] = useState<CalendarItem | null>(null);
  const [hidden, setHidden] = useState(readHidden);
  const days = useMemo(() => monthGrid(month), [month]);
  const from = days[0].toISOString(), to = new Date(days[41].getFullYear(), days[41].getMonth(), days[41].getDate() + 1).toISOString();
  const data = useQuery<ClubCalendar>({ queryKey: [url, from], placeholderData: keepPreviousData, queryFn: ({ signal }) => getJson<ClubCalendar>(`${url}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, signal),
    // Contests may still be loading on a club's first visit.
    refetchInterval: q => q.state.data?.sources.some(s => !s.refreshedAt && !s.failing) ? 3000 : 5 * 60_000 });
  const remove = useMutation({ mutationFn: (id: number) => send("DELETE", `${url}/${id}`), onSuccess: async () => { setDeleting(null); await client.invalidateQueries({ queryKey: [url] }); } });
  const items = useMemo(() => (data.data?.items ?? []).filter(i => !hidden.includes(filterOf(i.kind))), [data.data, hidden]);
  const byDay = useMemo(() => { const map = new Map<string, CalendarItem[]>(); for (const i of items) for (const day of itemDays(i)) map.set(day, [...(map.get(day) ?? []), i]); return map; }, [items]);
  const today = dayKey(new Date()), chosen = dayKey(selected), chosenItems = byDay.get(chosen) ?? [];
  const upcoming = items.filter(i => Date.parse(i.endsAt) > Date.now() && !chosenItems.includes(i)).slice(0, 6);
  const failing = (data.data?.sources ?? []).filter(s => s.failing), canEdit = !!data.data?.canEdit;
  const show = (day: Date) => { setSelected(day); if (day.getMonth() !== month.getMonth() || day.getFullYear() !== month.getFullYear()) setMonth(day); };
  const turn = (by: number) => { const first = new Date(month.getFullYear(), month.getMonth() + by, 1), now = new Date(); setMonth(first); setSelected(first.getMonth() === now.getMonth() && first.getFullYear() === now.getFullYear() ? now : first); };
  const toggle = (f: Filter) => { const next = hidden.includes(f) ? hidden.filter(x => x !== f) : [...hidden, f]; setHidden(next); try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(next)); } catch { /* the choice just isn't remembered */ } };
  const list = (entries: CalendarItem[], showDay = false) => <ul className="divide-y-2 divide-foreground">{entries.map(i => <Entry key={i.id} item={i} showDay={showDay} canEdit={canEdit} openContests={openContests} onEdit={() => setDraft(editDraft(i))} onDelete={() => { remove.reset(); setDeleting(i); }} />)}</ul>;

  if (data.isLoading) return <Skeleton className="h-[32rem]" />;
  if (!data.data) return <p role="alert">Couldn't load the calendar. <button type="button" className="min-h-11 text-primary underline" onClick={() => void data.refetch()}>Try again</button></p>;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" size="icon" className="h-11 w-11" aria-label="Previous month" onClick={() => turn(-1)}><ChevronLeft className="h-5 w-5" aria-hidden="true" /></Button>
      <h2 aria-live="polite" className="min-w-0 font-display text-2xl font-extrabold uppercase">{month.toLocaleDateString([], { month: "long", year: "numeric" })}</h2>
      <Button variant="outline" size="icon" className="h-11 w-11" aria-label="Next month" onClick={() => turn(1)}><ChevronRight className="h-5 w-5" aria-hidden="true" /></Button>
      <Button variant="outline" className="min-h-11" onClick={() => show(new Date())}>Today</Button>
      {canEdit && <Button className="min-h-11 sm:ml-auto" onClick={() => setDraft(newDraft(selected))}><Plus className="mr-1 h-4 w-4" aria-hidden="true" />Add event</Button>}
    </div>
    <div role="group" aria-label="Show on the calendar" className="flex flex-wrap gap-2">{FILTERS.map(f => { const on = !hidden.includes(f);
      return <button key={f} type="button" aria-pressed={on} onClick={() => toggle(f)} className={`min-h-11 border-2 border-foreground px-3 text-xs font-bold uppercase ${on ? "bg-foreground text-background" : "bg-background text-muted-foreground line-through"}`}>{f === "club" ? "Club" : KIND_LABEL[f]}</button>; })}</div>
    {failing.length > 0 && <p role="status" className="border-[3px] border-foreground bg-highlight px-4 py-2 text-sm text-[#111111]">{failing.map(s => KIND_LABEL[s.source]).join(" and ")} couldn't be updated just now, so {failing.length > 1 ? "their" : "its"} contests may be missing or out of date. We'll try again on our own.</p>}
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <div className="border-[3px] border-foreground bg-card shadow-hard">
        <div className="grid grid-cols-7 border-b-[3px] border-foreground" aria-hidden="true">{days.slice(0, 7).map(d => <span key={d.getDay()} className="py-2 text-center font-mono text-[11px] font-bold uppercase">{d.toLocaleDateString([], { weekday: "short" })}</span>)}</div>
        <div className="grid grid-cols-7">{days.map((day, n) => { const key = dayKey(day), events = byDay.get(key) ?? [], inMonth = day.getMonth() === month.getMonth();
          return <button key={key} type="button" onClick={() => show(day)} aria-pressed={key === chosen} aria-current={key === today ? "date" : undefined}
            aria-label={`${longDay(day)}, ${events.length === 0 ? "nothing planned" : events.length === 1 ? "1 event" : `${events.length} events`}`}
            className={`flex min-h-14 min-w-0 flex-col gap-1 p-1 text-left md:min-h-28 md:p-1.5 ${n % 7 ? "border-l-2" : ""} ${n > 6 ? "border-t-2" : ""} border-foreground/30 ${key === chosen ? "outline outline-[3px] -outline-offset-[3px] outline-primary" : ""} ${inMonth ? "" : "bg-muted"}`}>
            <span className={`w-fit px-1 font-mono text-xs font-bold ${key === today ? "bg-highlight text-[#111111]" : inMonth ? "" : "text-muted-foreground"}`}>{day.getDate()}</span>
            {events.length > 0 && <span className="w-fit border-2 border-foreground px-1 font-mono text-[11px] font-bold md:hidden">{events.length}</span>}
            {events.slice(0, 3).map(i => <span key={i.id} className={`hidden w-full truncate border-2 border-foreground px-1 text-[11px] leading-5 md:block ${filterOf(i.kind) === "club" ? "bg-foreground text-background" : "bg-background"}`}><b className="font-mono">{SHORT[i.kind]}</b> {dayKey(new Date(i.startsAt)) === key ? `${time(i.startsAt)} ` : ""}{i.title}</span>)}
            {events.length > 3 && <span className="hidden font-mono text-[11px] md:block">+{events.length - 3} more</span>}
          </button>; })}</div>
      </div>
      <div className="min-w-0 space-y-6">
        {draft && <EventForm key={`${draft.id}:${draft.start}`} url={url} initial={draft} onCancel={() => setDraft(null)} onDone={start => { setDraft(null); show(start); }} />}
        <section aria-label={longDay(selected)} className="border-[3px] border-foreground bg-card shadow-hard">
          <h3 className="border-b-[3px] border-foreground px-4 py-2 font-mono text-xs font-bold uppercase">{longDay(selected)}</h3>
          {chosenItems.length ? list(chosenItems) : <p className="px-4 py-3 text-sm text-muted-foreground">Nothing planned this day.</p>}</section>
        {upcoming.length > 0 && <section aria-label="Coming up" className="border-[3px] border-foreground bg-card shadow-hard">
          <h3 className="border-b-[3px] border-foreground px-4 py-2 font-mono text-xs font-bold uppercase">Coming up</h3>{list(upcoming, true)}</section>}
      </div>
    </div>
    <p className="font-mono text-[11px] text-muted-foreground">Times are in {browserTimeZone().replace(/_/g, " ")}. Google Calendar gets a copy: if a time changes here, update it there too.</p>
    <AlertDialog open={!!deleting} onOpenChange={open => { if (!open) setDeleting(null); }}><AlertDialogContent>
      <AlertDialogTitle>Delete this event?</AlertDialogTitle><AlertDialogDescription>"{deleting?.title}" will be removed from the calendar for everyone in the club. This can't be undone.</AlertDialogDescription>
      {remove.isError && <p role="alert" className="text-sm text-destructive">{(remove.error as Error).message}</p>}
      <div className="flex flex-wrap justify-end gap-2"><AlertDialogCancel>Keep it</AlertDialogCancel>
        <AlertDialogAction disabled={remove.isPending} onClick={e => { e.preventDefault(); if (deleting?.eventId) remove.mutate(deleting.eventId); }}>{remove.isPending ? "Deleting…" : "Delete event"}</AlertDialogAction></div>
    </AlertDialogContent></AlertDialog>
  </div>;
}

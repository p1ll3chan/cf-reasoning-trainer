// U7 settings: focus topics (planner preference plus a generated focus set) and appearance.
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Monitor, Moon, Palette, Sun, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { send } from "@/lib/clubs";
import { useAppearance, useFocus } from "@/lib/practice";
import { ACCENTS, MODES, WALLPAPERS, type Accent, type Appearance, type Mode, type Wallpaper } from "@shared/practice";
import { TRAINING_RATING_RANGE } from "@shared/ratings";

export function FocusCard({ hasGoal, rating, target }: { hasGoal: boolean; rating: number | null; target: number | null }) {
  const client = useQueryClient(); const [, navigate] = useLocation();
  const focus = useFocus();
  const [tags, setTags] = useState<string[] | null>(null);
  const low0 = Math.max(TRAINING_RATING_RANGE[0], Math.floor((rating ?? TRAINING_RATING_RANGE[0]) / 100) * 100);
  const [range, setRange] = useState({ low: low0, high: Math.max(low0, target ?? low0 + 300) });
  const [count, setCount] = useState(50);
  useEffect(() => { if (focus.data && tags === null) setTags(focus.data.tags); }, [focus.data, tags]);
  const save = useMutation({ mutationFn: () => send("PUT", "/api/practice/focus", { tags }), onSuccess: () => client.invalidateQueries({ queryKey: ["/api/practice/focus"] }) });
  const build = useMutation({ mutationFn: () => send<{ id: number; count: number }>("POST", "/api/practice/focus-sets", { tags: (tags ?? []).slice(0, 4), count, low: range.low, high: range.high }),
    onSuccess: async r => { await client.invalidateQueries({ queryKey: ["/api/sheets"] }); navigate(`/sheets/${r.id}`); } });
  const toggle = (tag: string) => setTags(list => (list ?? []).includes(tag) ? list!.filter(t => t !== tag) : [...(list ?? []), tag].slice(0, 8));
  return <Card><CardHeader><CardTitle className="flex items-center gap-2"><Target className="h-5 w-5" aria-hidden="true" />Focus topics</CardTitle>
    <CardDescription>Pick the topics you want more of. Daily plans prefer them, and you can turn them into a problem set at your target level.</CardDescription></CardHeader>
    <CardContent className="space-y-5">
      {focus.isLoading || tags === null ? <Skeleton className="h-24" /> : <>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Topics">{focus.data!.available.map(t => { const on = tags.includes(t.tag);
          return <button key={t.tag} type="button" aria-pressed={on} onClick={() => toggle(t.tag)}
            className={`press min-h-10 border-2 border-foreground px-3 text-sm font-semibold ${on ? "bg-primary shadow-hard" : "bg-card"}`}>{t.tag}</button>; })}</div>
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={!hasGoal || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save focus topics"}</Button>
          {!hasGoal && <span className="text-sm text-muted-foreground">Set your goal below first.</span>}
          {save.isSuccess && <span role="status" className="text-sm">Saved. Tomorrow's plan leans toward {tags.length ? tags.join(", ") : "all topics"}.</span>}
          {save.isError && <span role="alert" className="text-sm text-destructive">{(save.error as Error).message}</span>}
        </div>
        <div className="space-y-3 border-[3px] border-foreground bg-highlight p-4">
          <p className="font-display text-lg font-extrabold uppercase">Build a focus set</p>
          <p className="text-sm">{tags.length ? `${count} unsolved ${tags.slice(0, 4).join(" + ")} problems from ${range.low} to ${range.high}, easiest first, as a new sheet.` : "Pick at least one topic above."}</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-sm font-semibold">From <span className="font-mono">{range.low}</span>
              <input type="range" className="w-full" min={TRAINING_RATING_RANGE[0]} max={TRAINING_RATING_RANGE[1]} step={100} value={range.low} onChange={e => setRange(r => ({ low: Number(e.target.value), high: Math.max(Number(e.target.value), r.high) }))} /></label>
            <label className="space-y-1 text-sm font-semibold">To <span className="font-mono">{range.high}</span>
              <input type="range" className="w-full" min={TRAINING_RATING_RANGE[0]} max={TRAINING_RATING_RANGE[1]} step={100} value={range.high} onChange={e => setRange(r => ({ high: Number(e.target.value), low: Math.min(Number(e.target.value), r.low) }))} /></label>
            <div className="space-y-1 text-sm font-semibold">Problems<div className="flex gap-1.5">{[30, 50, 60, 100].map(n => <button key={n} type="button" aria-pressed={count === n} onClick={() => setCount(n)}
              className={`min-h-9 flex-1 border-2 border-foreground font-mono text-xs ${count === n ? "bg-primary" : "bg-card"}`}>{n}</button>)}</div></div>
          </div>
          <Button disabled={!tags.length || build.isPending} onClick={() => build.mutate()}>{build.isPending ? "Building…" : "Create focus set"}</Button>
          {build.isError && <p role="alert" className="text-sm text-destructive">{(build.error as Error).message}</p>}
        </div>
      </>}
    </CardContent></Card>;
}

const MODE_LOOK: Record<Mode, { label: string; icon: typeof Sun }> = { light: { label: "Light", icon: Sun }, dark: { label: "Dark", icon: Moon }, system: { label: "Same as device", icon: Monitor } };

export function AppearanceCard() {
  const client = useQueryClient();
  const current = useAppearance(true);
  const save = useMutation({ mutationFn: (value: Appearance) => send<Appearance>("PUT", "/api/practice/appearance", value),
    onMutate: value => { client.setQueryData(["/api/practice/appearance"], value); } });
  const a = current.data;
  return <Card><CardHeader><CardTitle className="flex items-center gap-2"><Palette className="h-5 w-5" aria-hidden="true" />Appearance</CardTitle>
    <CardDescription>Light or dark, your accent colour and background, on every page you see. Only you see your choice.</CardDescription></CardHeader>
    <CardContent className="space-y-5">
      {!a ? <Skeleton className="h-24" /> : <>
        <fieldset><legend className="mb-2 font-mono text-xs font-bold uppercase">Mode</legend>
          <div className="flex flex-wrap gap-2">{MODES.map(mode => { const { label, icon: Icon } = MODE_LOOK[mode]; return <button key={mode} type="button" aria-pressed={a.mode === mode} onClick={() => save.mutate({ ...a, mode })}
            className={`press flex min-h-11 items-center gap-2 border-2 border-foreground px-3 text-sm font-semibold ${a.mode === mode ? "bg-primary shadow-hard" : "bg-background"}`}><Icon className="h-4 w-4" aria-hidden="true" />{label}</button>; })}</div></fieldset>
        <fieldset><legend className="mb-2 font-mono text-xs font-bold uppercase">Accent</legend>
          <div className="flex flex-wrap gap-2">{(Object.keys(ACCENTS) as Accent[]).map(name => <button key={name} type="button" aria-pressed={a.accent === name} onClick={() => save.mutate({ ...a, accent: name })}
            className={`on-color press flex min-h-11 items-center gap-2 border-2 border-foreground px-3 text-sm font-semibold ${a.accent === name ? "shadow-hard" : ""}`} style={{ background: `hsl(${ACCENTS[name]})` }}>{name}</button>)}</div></fieldset>
        <fieldset><legend className="mb-2 font-mono text-xs font-bold uppercase">Background</legend>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">{WALLPAPERS.map((w: Wallpaper) => <button key={w} type="button" aria-pressed={a.wallpaper === w} onClick={() => save.mutate({ ...a, wallpaper: w })}
            className={`h-16 border-2 border-foreground bg-background font-mono text-[11px] font-bold uppercase ${w !== "none" ? `wp-${w}` : ""} ${a.wallpaper === w ? "ring-2 ring-foreground ring-offset-2" : ""}`}>{w}</button>)}</div></fieldset>
        {save.isError && <p role="alert" className="text-sm text-destructive">{(save.error as Error).message}</p>}
      </>}
    </CardContent></Card>;
}

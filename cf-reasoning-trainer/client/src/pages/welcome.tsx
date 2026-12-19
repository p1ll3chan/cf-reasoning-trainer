// /welcome (U1 D52): three skippable steps from sign-up to the first plan, so the student reaches the
// "Welcome, <handle>" dashboard in about a minute. Reuses the existing sync, goal and plan APIs.
import { useState, type FormEvent } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest } from "@/lib/queryClient";
import { browserTimeZone, rankOf } from "@/lib/player";
import { BRAND } from "@shared/brand";
import { TRAINING_RATING_RANGE } from "@shared/ratings";
import type { CfProfile } from "@/lib/codeforces";

const DAY = 86_400_000;
const isoIn = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
const clampRating = (n: number) => Math.max(TRAINING_RATING_RANGE[0], Math.min(TRAINING_RATING_RANGE[1], Math.round(n / 100) * 100));

function Choice<T extends string | number>({ label, value, current, onPick }: { label: string; value: T; current: T; onPick: (v: T) => void }) {
  const on = value === current;
  return <button type="button" aria-pressed={on} onClick={() => onPick(value)}
    className={`press min-h-11 border-[3px] border-foreground px-4 font-mono text-sm font-bold ${on ? "bg-primary shadow-hard" : "bg-card"}`}>{label}</button>;
}

export default function WelcomePage() {
  const client = useQueryClient(); const [, navigate] = useLocation();
  const [step, setStep] = useState(1);
  const [handle, setHandle] = useState("");
  const [profile, setProfile] = useState<CfProfile | null>(null);
  const base = profile?.rating ?? TRAINING_RATING_RANGE[0];
  const [gain, setGain] = useState(200); const [days, setDays] = useState(90); const [minutes, setMinutes] = useState(60);
  const refresh = () => client.invalidateQueries({ predicate: q => typeof q.queryKey[0] === "string" && /^\/api\/(codeforces|training)/.test(q.queryKey[0]) });
  const sync = useMutation({ mutationFn: async () => (await apiRequest("POST", "/api/codeforces/sync", { handle: handle.trim() })).json() as Promise<CfProfile>,
    onSuccess: async data => { setProfile(data); await refresh(); } });
  const goal = useMutation({ mutationFn: () => apiRequest("PUT", "/api/training/goal", { targetRating: clampRating(base + gain), deadline: isoIn(days), dailyMinutes: minutes,
    trainingDays: [0, 1, 2, 3, 4, 5, 6], intensity: "standard", focus: "balanced", progression: "adaptive", timeZone: browserTimeZone() }), onSuccess: async () => { await refresh(); setStep(3); } });
  const plan = useMutation({ mutationFn: () => apiRequest("POST", "/api/training/plan"), onSuccess: async () => { await refresh(); navigate("/dashboard"); } });
  const rank = rankOf(profile?.rating);

  return <div className="hero-ink flex min-h-screen items-start justify-center px-4 py-10 sm:items-center">
    <main className="w-full max-w-xl space-y-6 border-[3px] border-background bg-card p-6 text-foreground shadow-[8px_8px_0_hsl(var(--primary))] sm:p-8">
      <div className="flex items-center justify-between"><p className="bg-foreground px-2 py-0.5 font-display text-sm font-extrabold uppercase text-background">{BRAND.name}</p>
        <p className="font-mono text-sm font-bold" aria-live="polite">{step}/3</p></div>
      <div className="flex gap-1.5" aria-hidden="true">{[1, 2, 3].map(n => <span key={n} className={`h-2 flex-1 border-2 border-foreground ${n <= step ? "bg-primary" : "bg-card"}`} />)}</div>

      {step === 1 && <section aria-labelledby="w1" className="space-y-4">
        <h1 id="w1" className="text-3xl">Connect your Codeforces handle</h1>
        <p className="text-muted-foreground">Only your public handle. We read your rating and solved problems from Codeforces; we never ask for your password.</p>
        <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={(e: FormEvent) => { e.preventDefault(); if (handle.trim()) sync.mutate(); }}>
          <div className="flex-1 space-y-1.5"><Label htmlFor="w-handle">Codeforces handle</Label>
            <Input id="w-handle" value={handle} onChange={e => { setHandle(e.target.value); setProfile(null); sync.reset(); }} placeholder="tourist" autoComplete="off" className="font-mono" autoFocus /></div>
          <Button type="submit" disabled={!handle.trim() || sync.isPending}>{sync.isPending ? "Importing…" : "Import"}</Button>
        </form>
        {sync.isPending && <p role="status" className="club-sub">importing your history from codeforces. you can carry on while it finishes.</p>}
        {sync.isError && <p role="alert" className="text-sm font-semibold text-destructive">{(sync.error as Error).message}. Check the spelling, or skip and add it later in Settings.</p>}
        {profile && <div className="border-[3px] border-foreground bg-background p-4">
          <p className="text-xl font-extrabold" style={{ color: rank.color }}>{profile.handle}</p>
          <p className="font-mono text-sm">{rank.name}{profile.rating !== null ? ` · ${profile.rating}` : " · your first contest gives you a rating"} · {profile.submissionCount} submissions</p></div>}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button type="button" className="min-h-11 text-sm underline underline-offset-4" onClick={() => setStep(2)}>Skip for now</button>
          <Button onClick={() => setStep(2)} disabled={!profile && !sync.isPending}>{sync.isPending ? "Continue while it imports" : "Next"}</Button></div>
      </section>}

      {step === 2 && <section aria-labelledby="w2" className="space-y-5">
        <h1 id="w2" className="text-3xl">Set your target</h1>
        <div className="space-y-2"><p className="font-semibold">Target rating <span className="font-mono">{clampRating(base + gain)}</span></p>
          <div className="flex flex-wrap gap-2">{[100, 200, 300, 400].map(g => <Choice key={g} label={`+${g}`} value={g} current={gain} onPick={setGain} />)}</div>
          <p className="text-xs text-muted-foreground">From {profile?.rating ?? `${TRAINING_RATING_RANGE[0]} (unrated start)`}. You can change it any time.</p></div>
        <div className="space-y-2"><p className="font-semibold">By</p>
          <div className="flex flex-wrap gap-2">{[30, 60, 90].map(d => <Choice key={d} label={`${d} days`} value={d} current={days} onPick={setDays} />)}</div></div>
        <div className="space-y-2"><p className="font-semibold">Time per day</p>
          <div className="flex flex-wrap gap-2">{[30, 60, 90, 120].map(m => <Choice key={m} label={`${m} min`} value={m} current={minutes} onPick={setMinutes} />)}</div></div>
        {goal.isError && <p role="alert" className="text-sm font-semibold text-destructive">{(goal.error as Error).message}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button type="button" className="min-h-11 text-sm underline underline-offset-4" onClick={() => setStep(3)}>Skip for now</button>
          <Button onClick={() => goal.mutate()} disabled={goal.isPending}>{goal.isPending ? "Saving…" : "Save target"}</Button></div>
      </section>}

      {step === 3 && <section aria-labelledby="w3" className="space-y-4">
        <h1 id="w3" className="text-3xl">Your first plan</h1>
        {profile || sync.isSuccess
          ? <p className="text-muted-foreground">We'll pick today's problems for your level and the minutes you chose. Each one says why it was picked.</p>
          : <p className="text-muted-foreground">A daily plan needs your Codeforces handle. You can add it on the dashboard whenever you're ready.</p>}
        {plan.isError && <p role="alert" className="text-sm font-semibold text-destructive">{(plan.error as Error).message}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <Link href="/dashboard" className="min-h-11 py-2 text-sm underline underline-offset-4">Go to the dashboard</Link>
          {(profile || sync.isSuccess) && <Button onClick={() => plan.mutate()} disabled={plan.isPending}>{plan.isPending ? "Building…" : "Build today's plan"}</Button>}</div>
      </section>}
    </main>
  </div>;
}

// "Try it with your handle" on the front page: a visitor's own odds for the next few targets, before signing up.
import { useState, type FormEvent } from "react";
import { Link } from "wouter";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { send } from "@/lib/clubs";
import { oddsText } from "@/lib/goal-odds";
import { tryoutInput, type Tryout } from "@shared/tryout";

/** Pure, so it can be tested without a server. */
export function TryoutResult({ result: r }: { result: Tryout }) {
  if (r.status !== "ok") return <p className="text-lg"><strong className="break-all">{r.handle}</strong> {r.status === "unrated" ? "has no rated contest yet. After the first one, we can compare it with people at the same level." : "hasn't entered a rated contest in six months, so there's nothing recent to compare."}</p>;
  return <div className="space-y-3">
    <p className="text-lg"><strong className="break-all">{r.handle}</strong> is rated <strong className="font-mono">{r.rating}</strong>. Here's how often people like that reached the next targets.</p>
    <table className="w-full border-[3px] border-foreground bg-card text-left">
      <thead><tr className="border-b-[3px] border-foreground font-mono text-xs uppercase"><th scope="col" className="p-2.5 sm:px-4">Target</th><th scope="col" className="p-2.5 sm:px-4">In 3 months</th><th scope="col" className="p-2.5 sm:px-4">In 6 months</th></tr></thead>
      <tbody>{r.targets.map(t => <tr key={t.target} className="border-b-2 border-foreground last:border-b-0"><th scope="row" className="p-2.5 font-mono text-xl font-bold sm:px-4">{t.target}</th>
        {t.chances.map((c, i) => <td key={i} className="p-2.5 text-sm sm:px-4 sm:text-base">{oddsText(c)}</td>)}</tr>)}</tbody></table>
    <p className="text-sm">Based on past contests. It doesn't know how much you practise, and it isn't a promise.</p>
  </div>;
}

export function TryHandle({ signedIn }: { signedIn: boolean }) {
  const [handle, setHandle] = useState(""), [problem, setProblem] = useState<string | null>(null);
  const look = useMutation({ mutationFn: (name: string) => send<Tryout>("POST", "/api/tryout", { handle: name }) });
  const submit = (e: FormEvent) => { e.preventDefault(); const input = tryoutInput.safeParse({ handle }); setProblem(input.success ? null : input.error.issues[0].message); if (input.success) look.mutate(input.data.handle); };
  const error = problem ?? (look.isError ? (look.error as Error).message : null);
  return <section aria-labelledby="try-title" className="border-b-[3px] border-foreground bg-highlight text-[#111111]">
    <div className="mx-auto grid max-w-[1100px] items-start gap-8 px-4 py-14 lg:grid-cols-[1fr_1.2fr]">
      <div className="space-y-4"><h2 id="try-title" className="text-3xl sm:text-4xl">Try it with your handle</h2>
        <p className="text-lg">See how often people like you reached your next target. No account needed.</p>
        <form onSubmit={submit} className="space-y-2" noValidate><label htmlFor="try-handle" className="text-sm font-semibold">Codeforces handle</label>
          <div className="flex flex-col gap-3 sm:flex-row"><Input id="try-handle" value={handle} onChange={e => setHandle(e.target.value)} maxLength={32} placeholder="tourist" autoComplete="off" autoCapitalize="none" spellCheck={false} className="min-h-12 bg-card font-mono" aria-invalid={!!error} aria-describedby="try-note" />
            <Button type="submit" className="min-h-12 shrink-0" disabled={look.isPending}>{look.isPending ? "Checking…" : "Show my odds"}</Button></div>
          {error && !look.isPending && <p role="alert" className="font-semibold">{error}</p>}
          <p id="try-note" className="text-sm">We only look up your public rating, and we don't save it.</p></form></div>
      <div aria-live="polite" className="min-w-0">{look.isPending ? <p className="text-lg">Asking Codeforces. This can take a few seconds.</p> : look.data ? <div className="space-y-4"><TryoutResult result={look.data} />
        {!signedIn && <Link href="/auth?mode=register" className="inline-flex min-h-11 items-center font-bold underline decoration-2 underline-offset-4">Sign up to track this and get daily problems</Link>}</div> : null}</div>
    </div>
  </section>;
}

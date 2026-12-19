// The public front page (U1 D49, D50). Persuade surface rules are in DESIGN.md "Public site":
// one primary action, real proof only, objections answered in the FAQ.
import { useEffect } from "react";
import { Link } from "wouter";
import SiteLayout, { usePageTitle } from "@/components/site-layout";
import { useAuth } from "@/hooks/use-auth";
import { BRAND } from "@shared/brand";

export const FAQ = [
  { q: "Does it need my Codeforces password?", a: "No. You only enter your public Codeforces handle. We read your public rating and submissions from the Codeforces API, the same data anyone can see on your profile." },
  { q: "Who can see my data?", a: "You do. If you join a club, its mentors see your rating, recent submissions, assignments and progress on club sheets. Your notes, training timer, personal sheets and streak stay private. You can see exactly who has access on the \"Who can see my data\" page." },
  { q: "Does it judge my code?", a: "Your verdict comes from Codeforces: you submit there as usual, and solved problems update here after a sync. We never copy Codeforces problem statements." },
  { q: "What does it cost?", a: "Free for students and clubs during the beta. No card needed." },
  { q: "I'm a beginner. Is this for me?", a: "Yes. Daily problems start from your rating (or 800 if you're unrated) and move with you. The plan is built around the time you actually have each day." },
] as const;

function DemoToday() {
  // A faithful, static rendering of the Today's training card with demo data (no live data, no requests).
  return <div aria-label="Example of a daily problem card" className="space-y-3 border-[3px] border-foreground bg-card p-5 text-foreground shadow-hard-lg">
    <div className="flex flex-wrap items-center gap-2"><span className="border-2 border-foreground bg-card px-2 py-0.5 font-mono text-[11px] font-bold uppercase">Priority 1</span>
      <span className="border-2 border-foreground bg-highlight px-2 py-0.5 font-mono text-[11px] font-bold uppercase">Growth</span>
      <span className="font-mono text-sm">1857B · 1100</span></div>
    <p className="font-display text-2xl font-extrabold uppercase leading-tight">Maximum Rounding</p>
    <p className="border-2 border-dashed border-foreground bg-background p-2.5 text-sm"><b>Why this problem:</b> <span className="font-mono text-[13px]">greedy skill 1040 (from 9 attempts) vs problem 1100: 41% Codeforces-scale chance</span></p>
    <div className="grid grid-cols-3 gap-2 border-2 border-foreground p-3 text-center">
      {[["Thinking", "00:12:40"], ["Paused", "00:00:00"], ["Implementing", "00:00:00"]].map(([label, time]) =>
        <div key={label}><span className="text-xs text-muted-foreground">{label}</span><p className="font-mono text-lg font-bold">{time}</p></div>)}
    </div>
  </div>;
}

export default function LandingPage() {
  const { user } = useAuth();
  usePageTitle(`${BRAND.name}: ${BRAND.tagline}`);
  useEffect(() => {
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.text = JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage",
      mainEntity: FAQ.map(f => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) });
    document.head.appendChild(script);
    return () => { script.remove(); };
  }, []);
  const primary = user
    ? <Link href="/dashboard" className="press inline-flex min-h-12 items-center justify-center border-[3px] border-background bg-primary px-6 text-sm font-bold uppercase tracking-[0.03em] text-foreground shadow-[4px_4px_0_hsl(var(--background))]">Open your dashboard</Link>
    : <Link href="/auth?mode=register&next=%2Fclubs" className="press inline-flex min-h-12 items-center justify-center border-[3px] border-background bg-primary px-6 text-sm font-bold uppercase tracking-[0.03em] text-foreground shadow-[4px_4px_0_hsl(var(--background))]">Start a club</Link>;
  return <SiteLayout>
    <section aria-labelledby="hero-title" className="hero-ink border-b-[3px] border-foreground">
      <div className="mx-auto grid max-w-[1100px] items-center gap-10 px-4 py-16 sm:py-20 lg:grid-cols-[1.1fr_1fr]">
        <div className="space-y-6">
          <p className="sticker-settle inline-block -rotate-[1.5deg] bg-primary px-3 py-1 font-display text-sm font-extrabold uppercase text-foreground shadow-[4px_4px_0_hsl(var(--background))]">{BRAND.name}</p>
          <h1 id="hero-title" className="text-[2.5rem] leading-[1.02] sm:text-6xl lg:text-[4.25rem]">Run your school's competitive programming club</h1>
          <p className="max-w-xl text-lg opacity-90">Daily Codeforces practice picked for each member, mentor assignments, sheets and streaks in one place.</p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">{primary}
            {!user && <Link href="/auth?mode=register&next=%2Fclubs" className="inline-flex min-h-12 items-center font-bold underline decoration-primary decoration-2 underline-offset-4">Join with an invite code</Link>}</div>
          <p className="font-mono text-sm opacity-70">// free during the beta · no card · your Codeforces password is never asked</p>
        </div>
        <div className="text-foreground"><DemoToday /></div>
      </div>
    </section>

    <section aria-labelledby="day-title" className="mx-auto max-w-[1100px] px-4 py-16">
      <h2 id="day-title" className="text-3xl sm:text-4xl">How a day looks</h2>
      <ol className="mt-8 grid gap-6 md:grid-cols-3">
        {[["Open today's plan", "Three problems sized to the minutes you set, each with the reason it was picked."],
          ["Think, then code", "A timer separates thinking from implementing, so you see where your time really goes."],
          ["Solve on Codeforces", "Submit there as usual. Your progress, streak and weak topics update after a sync."]].map(([title, body], i) =>
          <li key={title} className="flex gap-4"><span className="font-mono text-3xl font-bold text-primary [-webkit-text-stroke:1px_hsl(var(--foreground))]">{i + 1}</span>
            <div><h3 className="text-xl">{title}</h3><p className="mt-1 text-muted-foreground">{body}</p></div></li>)}
      </ol>
    </section>

    <section aria-labelledby="who-title" className="border-y-[3px] border-foreground bg-card">
      <div className="mx-auto grid max-w-[1100px] gap-10 px-4 py-16 md:grid-cols-2">
        <h2 id="who-title" className="sr-only">Who it's for</h2>
        <div className="space-y-4"><p className="inline-block border-2 border-foreground bg-role-student px-2 py-0.5 font-mono text-xs font-bold uppercase">For students</p>
          <ul className="space-y-3 text-lg">
            <li><b>A daily plan at your level.</b> Problems in your stretch zone, weighted toward your weakest topics.</li>
            <li><b>Sheets that track themselves.</b> Upload any Excel list; Codeforces problems tick off when you solve them.</li>
            <li><b>A streak worth keeping.</b> See your practice days, weekly counts and topic skills grow.</li>
          </ul></div>
        <div className="space-y-4"><p className="inline-block border-2 border-foreground bg-role-mentor px-2 py-0.5 font-mono text-xs font-bold uppercase">For mentors and club owners</p>
          <ul className="space-y-3 text-lg">
            <li><b>Invite with one code.</b> Students join your club; roles keep owners, mentors and students apart.</li>
            <li><b>Assign and follow up.</b> Assign problems with due dates and talk in a thread on each one.</li>
            <li><b>See who needs help.</b> Each student's rating, recent work and sheet progress, only while they're in your club.</li>
          </ul></div>
      </div>
    </section>

    <section aria-labelledby="proof-title" className="mx-auto max-w-[1100px] px-4 py-16">
      <h2 id="proof-title" className="text-3xl sm:text-4xl">Picks you can check</h2>
      <div className="mt-6 grid items-center gap-8 md:grid-cols-[auto_1fr]">
        <div className="border-[3px] border-foreground bg-highlight px-6 py-5 shadow-hard"><p className="font-mono text-5xl font-bold">0.80</p><p className="font-mono text-xs font-bold uppercase">AUC vs 0.74 for rating alone</p></div>
        <p className="max-w-2xl text-lg">Our skill model was tested on 7.7 million public Codeforces attempts from 15,000 players, on attempts it never saw. It predicts which problems you'll solve better than your rating does, and every daily pick says why it was chosen. <a href={`${BRAND.sourceUrl}/blob/main/cf-reasoning-trainer/docs/SKILL_MODEL_EVAL.md`} target="_blank" rel="noreferrer noopener" className="text-primary">Read the evaluation</a></p>
      </div>
    </section>

    <section aria-labelledby="faq-title" className="border-t-[3px] border-foreground bg-card">
      <div className="mx-auto max-w-[1100px] px-4 py-16">
        <h2 id="faq-title" className="text-3xl sm:text-4xl">Questions</h2>
        <dl className="mt-8 grid gap-x-10 gap-y-6 md:grid-cols-2">
          {FAQ.map(f => <div key={f.q} className="space-y-1"><dt className="font-bold">{f.q}</dt><dd className="text-muted-foreground">{f.a}</dd></div>)}
        </dl>
      </div>
    </section>

    <section aria-labelledby="close-title" className="hero-ink border-t-[3px] border-foreground">
      <div className="mx-auto flex max-w-[1100px] flex-col items-start gap-5 px-4 py-14 sm:flex-row sm:items-center sm:justify-between">
        <h2 id="close-title" className="text-3xl sm:text-4xl">Bring your club's practice into one place</h2>
        {primary}
      </div>
    </section>
  </SiteLayout>;
}

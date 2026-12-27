// The public front page (U1 D49, D50). Persuade surface rules are in DESIGN.md "Public site":
// one primary action, real proof only, objections answered in the FAQ.
import { useEffect } from "react";
import { Link } from "wouter";
import SiteLayout, { usePageTitle } from "@/components/site-layout";
import { Flame } from "lucide-react";
import { Shield } from "@/components/league";
import { TrackAnswer } from "@/components/progress-track";
import { ProductTour } from "@/components/product-tour";
import { TryHandle } from "@/components/try-handle";
import { useAuth } from "@/hooks/use-auth";
import { BRAND } from "@shared/brand";
import { CLUB_LIMITS } from "@shared/clubs";
import { rankFor, statsScore } from "@shared/leagues";

export const FAQ = [
  { q: "Does it need my Codeforces password?", a: "No. You only enter your public Codeforces handle. We read your public rating and submissions from the Codeforces API, the same data anyone can see on your profile." },
  { q: "Who can see my data?", a: "You do. If you join a club, its mentors see your rating, recent submissions, assignments and progress on club sheets. Your notes, training timer, personal sheets and target stay private. Other members see your league and streak only if you join the club leaderboard. You can see exactly who has access on the \"Who can see my data\" page." },
  { q: "Does it judge my code?", a: "Your verdict comes from Codeforces: you submit there as usual, and solved problems update here after a sync. An optional browser helper can show a statement you opened beside your editor, visible only to you." },
  { q: "What does it cost?", a: "Free for students and clubs during the beta. No card needed." },
  { q: "Can several clubs use it?", a: `Yes. Every club has its own members, sheets, calendar and leaderboard, and can't see another club's. A club holds up to ${CLUB_LIMITS.members} members, and one faculty account can own ${CLUB_LIMITS.ownedClubs} clubs.` },
  { q: "Will it get me to my target rating?", a: "It can't promise that. It shows how often similar Codeforces users reached the same target in the same time, and whether your own odds are improving." },
  { q: "I'm a beginner. Is this for me?", a: "Yes. Daily problems start from your rating (or 800 if you're unrated) and move with you. The plan is built around the time you actually have each day." },
] as const;

function DemoToday() {
  // A faithful, static rendering of the Today's training card with demo data (no live data, no requests).
  return <div aria-label="Example of a daily problem card" className="space-y-3 border-[3px] border-foreground bg-card p-5 text-foreground shadow-hard-lg">
    <div className="flex flex-wrap items-center gap-2"><span className="border-2 border-foreground bg-card px-2 py-0.5 font-mono text-[11px] font-bold uppercase">Priority 1</span>
      <span className="border-2 border-foreground bg-highlight px-2 py-0.5 font-mono text-[11px] font-bold uppercase">Growth</span>
      <span className="font-mono text-sm">1857B · 1100</span></div>
    <p className="font-display text-2xl font-extrabold uppercase leading-tight">Maximum Rounding</p>
    <div className="grid grid-cols-3 gap-2 border-2 border-foreground p-3 text-center">
      {[["Thinking", "00:12:40"], ["Paused", "00:00:00"], ["Implementing", "00:00:00"]].map(([label, time]) =>
        <div key={label}><span className="text-xs text-muted-foreground">{label}</span><p className="font-mono text-lg font-bold">{time}</p></div>)}
    </div>
  </div>;
}

// The real panels with sample people, so the page shows the product as it is.
const SAMPLE_BOARD = [{ name: "Asha", activeDays30: 27, streak: 24, tags30: 21 }, { name: "Ben", activeDays30: 20, streak: 9, tags30: 12 }, { name: "Chitra", activeDays30: 11, streak: 6, tags30: 8 }];
function DemoBoard() {
  return <figure className="space-y-2"><ol aria-label="Example leaderboard" className="border-[3px] border-foreground bg-card shadow-hard-lg">{SAMPLE_BOARD.map((p, i) => { const rank = rankFor(statsScore(p))!;
    return <li key={p.name} className={`flex items-center gap-3 p-3 ${i ? "border-t-2 border-foreground" : ""}`}><span className="w-5 text-center font-display text-xl font-extrabold">{i + 1}</span><Shield league={rank.league} division={rank.division} />
      <span className="min-w-0 flex-1"><strong className="block">{p.name}</strong><span className="font-mono text-xs"><b className="uppercase">{rank.label}</b> · {p.activeDays30}/30 days</span></span>
      <span className="flex items-center gap-1 font-mono text-sm font-bold"><Flame className="h-4 w-4 text-[#F97316]" aria-hidden="true" />{p.streak}<span className="sr-only"> day streak</span></span></li>; })}</ol>
    <figcaption className="font-mono text-xs text-muted-foreground">Sample members</figcaption></figure>;
}
function DemoTrack() {
  const deadline = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);
  return <figure className="space-y-2"><TrackAnswer sample track={{ target: 1400, deadline, odds: { status: "ok", rating: 1290, target: 1400, chance: 0.4, days: 90, capped: false },
    start: { chance: 0.3, rating: 1240, at: deadline }, days: { planned: 0, kept: 0, extra: 0, since: deadline }, contests30: 0, closer: null, later: null }} />
    <figcaption className="font-mono text-xs text-muted-foreground">Sample student</figcaption></figure>;
}

// Phone screenshots of a made-up club, taken from the app itself.
const SHOTS = [
  ["home", "Home: today's problems, your streak and the next contests", "Home screen: a welcome with the student's rating and streak, a button to start today's first problem, the pixel crew and today's problem list."],
  ["club", "Your club: news, who's online, chat and the leaderboard", "Club screen: an announcement about a practice contest on Saturday, then the members who are online."],
  ["progress-dark", "Progress, in dark mode", "Progress screen in dark mode: the target is possible but a stretch, and about 3 in 10 similar users reached it."],
] as const;

const CLUB_TOOLS = [
  ["Announcements", "Post a notice at the top of the club page. Every member sees it in the app."],
  ["Who's online", "Members can choose to show the club when they're around for a race or a chat."],
  ["Calendar", "Club sessions next to upcoming Codeforces, AtCoder and other online contests."],
  ["Contests", "Build a club round from Codeforces problems and watch the standings."],
  ["Blitz", "Two members race on a problem neither has tried."],
  ["Assignments", "Set problems with due dates and discuss each one in its own thread."],
  ["Sheets", "Upload any Excel list. Codeforces problems tick off as members solve them."],
  ["Library", "Keep the club's notes, links and videos in one shelf."],
  ["Ask the coach", "Students send questions; coaches get them in a weekly digest."],
  ["Chat and blogs", "Talk as a club, and read new algorithm posts from well-known blogs."],
] as const;
const ROLES = [
  { name: "Student", tone: "bg-role-student", line: "Practise with a plan, not a problem list.", points: [
    ["Plan and workspace", "Daily problems, code, samples and notes in one place."],
    ["Profile and progress", "Weak topics, target odds and a private streak."],
    ["Sheets and focus sets", "Ready-made, uploaded or built from your topics."],
    ["Club life", "Assignments, contests, blitz races, leagues and chat."],
    ["Ask the coach", "Send a question from any problem."]] },
  { name: "Club lead", tone: "bg-primary", line: "A student the mentors trust to run the day.", points: [
    ["Weekly activity", "Who practised, how many they solved and what they finished."],
    ["Announcements", "Post news that every member sees."],
    ["Calendar", "Add sessions and events."],
    ["Library", "Share notes, slides and videos."],
    ["Still a student", "Keeps their own plan, profile and league."]] },
  { name: "Mentor", tone: "bg-role-mentor", line: "Know who needs you before the contest does.", points: [
    ["Clubs today", "Who practised, who went quiet and who asked for help."],
    ["Student profiles", "Rating history, topics, submissions and sheet progress."],
    ["Assignments and sheets", "Set work with due dates and share lists with a club."],
    ["Contests and requests", "Build club rounds and answer questions in the app."],
    ["Study picks", "Books and practice sets matched to a student's weak topics."]] },
] as const;
const DEPENDABLE = [
  ["Every club kept apart", `Its own members, sheets, calendar, chat and leaderboard. Up to ${CLUB_LIMITS.members} members a club, and ${CLUB_LIMITS.ownedClubs} clubs for each faculty account.`],
  ["Access checked every time", "The server checks a person's role on each club request. When a student leaves, mentors stop seeing their data."],
  ["Tested before release", "Automated tests must pass before a new version goes live."],
  ["Safe code runs", "Sample runs happen in a sandbox with no network and strict limits."],
  ["No setup for your IT team", "It runs in the browser. Students add a public handle, never a Codeforces password."],
  ["Privacy built in", "Targets, notes, daily plans and personal sheets are never shown to the club."],
] as const;
const SETUP = [
  ["Create the club", "A faculty account takes a minute. Name the club and you have its space."],
  ["Share one code", "Post the invite code in your group chat. Mentors get a code of their own."],
  ["Members connect Codeforces", "Each student adds a public handle. Their history comes in, and practice starts that day."],
] as const;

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
    : <Link href="/faculty/auth?mode=register&next=%2Fclubs" className="press inline-flex min-h-12 items-center justify-center border-[3px] border-background bg-primary px-6 text-sm font-bold uppercase tracking-[0.03em] text-foreground shadow-[4px_4px_0_hsl(var(--background))]">Start a club</Link>;
  return <SiteLayout>
    <section aria-labelledby="hero-title" className="hero-ink border-b-[3px] border-foreground">
      <div className="mx-auto grid max-w-[1100px] items-center gap-10 px-4 py-16 sm:py-20 lg:grid-cols-[1.1fr_1fr]">
        <div className="space-y-6">
          <p className="sticker-settle inline-block -rotate-[1.5deg] bg-primary px-3 py-1 font-display text-sm font-extrabold uppercase text-foreground shadow-[4px_4px_0_hsl(var(--background))]">{BRAND.name}</p>
          <h1 id="hero-title" className="text-[2.5rem] leading-[1.02] sm:text-6xl lg:text-[4.25rem]">Run your school's competitive programming club</h1>
          <p className="max-w-xl text-lg opacity-90">A personal Codeforces plan for every student, tools for club leads and mentors, and one place for contests, sheets and progress.</p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">{primary}
            {!user && <Link href="/auth?mode=register&next=%2Fclubs" className="inline-flex min-h-12 items-center font-bold underline decoration-primary decoration-2 underline-offset-4">Join with an invite code</Link>}</div>
          <p className="font-mono text-sm opacity-70">// free during the beta · no card · your Codeforces password is never asked</p>
        </div>
        <div className="text-foreground"><DemoToday /></div>
      </div>
    </section>

    <TryHandle signedIn={!!user} />

    <section aria-labelledby="day-title" className="mx-auto max-w-[1100px] px-4 py-16">
      <h2 id="day-title" className="text-3xl sm:text-4xl">How a day looks</h2>
      <ol className="mt-8 grid gap-6 md:grid-cols-3">
        {[["Open today's plan", "Problems at your level, sized to the minutes you have."],
          ["Think, then code", "A timer separates thinking from implementing, so you see where your time really goes."],
          ["Solve on Codeforces", "Submit there as usual. Your progress, league and weak topics update after a sync."]].map(([title, body], i) =>
          <li key={title} className="flex gap-4"><span className="font-mono text-3xl font-bold text-primary [-webkit-text-stroke:1px_hsl(var(--foreground))]">{i + 1}</span>
            <div><h3 className="text-xl">{title}</h3><p className="mt-1 text-muted-foreground">{body}</p></div></li>)}
      </ol>
    </section>

    <section aria-labelledby="tour-title" className="border-t-[3px] border-foreground bg-card">
      <div className="mx-auto max-w-[1100px] px-4 py-16">
        <h2 id="tour-title" className="text-3xl sm:text-4xl">Everything built around you</h2>
        <p className="mt-3 max-w-2xl text-lg">Your own history decides what you see: your data, your plan, your topics and your goal.</p>
        <ProductTour />
      </div>
    </section>

    <section aria-labelledby="look-title" className="border-t-[3px] border-foreground">
      <div className="mx-auto max-w-[1100px] px-4 py-16">
        <h2 id="look-title" className="text-3xl sm:text-4xl">On your laptop or your phone</h2>
        <p className="mt-3 max-w-xl text-lg">Nothing to install. Open it in a browser and choose light or dark mode, your accent colour and a background.</p>
        <ul tabIndex={0} aria-label="Screenshots" className="mt-8 flex snap-x gap-6 overflow-x-auto pb-3 pr-2 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-ring md:grid md:grid-cols-3 md:gap-10">{SHOTS.map(([file, caption, alt]) =>
          <li key={file} className="w-64 shrink-0 snap-start md:w-auto"><figure className="space-y-3">
            <img src={`/shots/${file}.webp`} alt={alt} width={780} height={1560} loading="lazy" decoding="async" className="h-auto w-full border-[3px] border-foreground shadow-hard" />
            <figcaption className="font-semibold">{caption}</figcaption></figure></li>)}</ul>
        <p className="mt-4 font-mono text-xs text-muted-foreground">Screenshots of a made-up club</p>
      </div>
    </section>

    <section aria-labelledby="motivate-title" className="border-t-[3px] border-foreground bg-card">
      <h2 id="motivate-title" className="sr-only">Reasons to keep practising</h2>
      <div className="mx-auto max-w-[1100px] space-y-16 px-4 py-16">
        <div className="grid items-center gap-8 lg:grid-cols-2"><div className="space-y-3"><h3 className="text-3xl sm:text-4xl">Leagues for showing up, not for rating</h3>
          <p className="max-w-xl text-lg">Climb from Bronze to Champion by practising often, keeping a streak and trying new topics. A beginner who practises every day can outrank the club's strongest coder.</p>
          <p className="text-muted-foreground">Members choose whether to appear on the leaderboard.</p></div><DemoBoard /></div>
        <div className="grid items-center gap-8 lg:grid-cols-2"><div className="space-y-3 lg:order-2"><h3 className="text-3xl sm:text-4xl">Know if you're on track</h3>
          <p className="max-w-xl text-lg">Set a target rating and a date. See how often people like you reached it, whether your odds are improving, and which topics to work on next.</p>
          <p className="text-muted-foreground">Fitted on five years of public contest results, then tested on people it had never seen. Only you see yours.</p></div><DemoTrack /></div>
      </div>
    </section>

    <section aria-labelledby="who-title" className="border-y-[3px] border-foreground bg-card">
      <div className="mx-auto max-w-[1100px] px-4 py-16">
        <h2 id="who-title" className="text-3xl sm:text-4xl">Made for each role</h2>
        <p className="mt-3 max-w-2xl text-lg">Students, club leads and mentors each get their own tools, and see only what their role needs.</p>
        <div className="mt-8 grid gap-10 md:grid-cols-3 md:gap-8">{ROLES.map(r => <div key={r.name} className="space-y-4">
          <h3 className={`inline-block border-2 border-foreground px-2 py-0.5 font-mono text-sm font-bold uppercase text-[#111111] ${r.tone}`}>{r.name}</h3>
          <p className="text-lg font-semibold">{r.line}</p>
          <ul className="border-t-2 border-foreground">{r.points.map(([title, body]) => <li key={title} className="border-b-2 border-foreground py-3"><b>{title}.</b> {body}</li>)}</ul></div>)}</div>
        <figure className="mt-12 space-y-3 pr-2"><img src="/shots/tour-lead.webp" width={1400} height={781} loading="lazy" decoding="async" className="h-auto w-full border-[3px] border-foreground shadow-hard-lg"
          alt="A club lead's club page: a button to post an announcement, and club activity showing 5 of 5 members practised this week, 41 problems solved, and each member's practice days." />
          <figcaption className="font-mono text-xs text-muted-foreground">What a club lead sees: who's practising, without ratings, handles or submissions. Made-up club.</figcaption></figure>
      </div>
    </section>

    <section aria-labelledby="tools-title" className="mx-auto max-w-[1100px] px-4 py-16">
      <h2 id="tools-title" className="text-3xl sm:text-4xl">Everything in the club</h2>
      <dl className="mt-8 grid border-t-2 border-foreground md:grid-cols-2 md:gap-x-10">{CLUB_TOOLS.map(([name, text]) =>
        <div key={name} className="grid gap-1 border-b-2 border-foreground py-4 sm:grid-cols-[11.5rem_1fr]"><dt className="font-display text-lg font-extrabold uppercase leading-tight">{name}</dt><dd>{text}</dd></div>)}</dl>
    </section>

    <section aria-labelledby="setup-title" className="border-y-[3px] border-foreground bg-highlight text-[#111111]">
      <div className="mx-auto max-w-[1100px] px-4 py-16">
        <h2 id="setup-title" className="text-3xl sm:text-4xl">Any club can start today</h2>
        <ol className="mt-8 grid gap-6 md:grid-cols-3">{SETUP.map(([title, body], i) => <li key={title} className="border-t-[3px] border-[#111111] pt-3"><span className="font-mono text-sm font-bold">Step {i + 1}</span><h3 className="text-xl">{title}</h3><p className="mt-1">{body}</p></li>)}</ol>
        <p className="mt-8 max-w-2xl text-lg"><b>Grow when you need to.</b> Start with one club and add more for new batches, departments or training camps. Students can belong to several.</p>
      </div>
    </section>

    <section aria-labelledby="solid-title" className="border-b-[3px] border-foreground bg-card">
      <div className="mx-auto max-w-[1100px] px-4 py-16">
        <h2 id="solid-title" className="text-3xl sm:text-4xl">Ready for one club or many</h2>
        <p className="mt-3 max-w-2xl text-lg">Live today, with a separate space for every club.</p>
        <dl className="mt-8 grid border-t-2 border-foreground md:grid-cols-2 md:gap-x-10">{DEPENDABLE.map(([name, text]) =>
          <div key={name} className="space-y-1 border-b-2 border-foreground py-4"><dt className="font-display text-lg font-extrabold uppercase leading-tight">{name}</dt><dd>{text}</dd></div>)}</dl>
      </div>
    </section>

    <section aria-labelledby="proof-title" className="mx-auto max-w-[1100px] px-4 py-16">
      <h2 id="proof-title" className="text-3xl sm:text-4xl">Numbers you can check</h2>
      <div className="mt-6 grid items-center gap-8 md:grid-cols-[auto_1fr]">
        <div className="border-[3px] border-foreground bg-highlight px-6 py-5 shadow-hard"><p className="font-mono text-5xl font-bold">0.80</p><p className="font-mono text-xs font-bold uppercase">AUC vs 0.74 for rating alone</p></div>
        <p className="max-w-2xl text-lg">Our skill model was tested on 7.7 million public Codeforces attempts from 15,000 players, on attempts it never saw. For problems people chose to submit, it predicts who solves them better than rating alone. We use it to order your weak topics. In contests your rating is the better guide, so difficulty starts from there.</p>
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

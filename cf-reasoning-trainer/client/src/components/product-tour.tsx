// "Everything built around you" on the front page: one tab per part of the student side, each with a real screenshot
// of a made-up member. The pictures load only when their tab opens.
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Stop = { id: string; tab: string; title: string; text: string; points: string[]; height: number; alt: string };
export const TOUR: readonly Stop[] = [
  { id: "you", tab: "Your data", title: "A home page about you", text: "Connect your public Codeforces handle and Home fills in from your own history.",
    points: ["Rating trend and distance to your target", "The three topics to focus on now", "Streak, league, badges and wins this month", "Contest problems you tried but didn't solve"], height: 957,
    alt: "Home cards for one student: rating 1184 with its trend, focus topics dp, binary search and number theory, a 31-day streak, the Crown II league with badges, problems to finish, the last 7 days and wins this month." },
  { id: "plan", tab: "Daily plan", title: "Problems picked, day planned", text: "Each day's problems are chosen from your rating, target, weak topics and free minutes.",
    points: ["Growth, speed and weak-topic problems", "Adjust today when your time changes", "A timer that separates thinking from coding", "Statement, C++ editor and sample runner on one page"], height: 957,
    alt: "Today's training: 90 minutes available, two planned problems marked growth and speed, and the first problem's statement beside its thinking timer." },
  { id: "profile", tab: "Reasoning Profile", title: "See how you really solve", text: "Your submissions, turned into charts you can act on.",
    points: ["How your submissions end: accepted, wrong answer, time limit", "Problems solved at each difficulty, and your stretch zone", "Topics ranked weakest first", "Solve rate for each topic you've tried"], height: 957,
    alt: "Reasoning Profile: 59 problems solved, 30 of 30 active days, 78% of submissions accepted, a bar chart of problems solved by difficulty, and topics to work on." },
  { id: "progress", tab: "Progress", title: "Know where you're heading", text: "See your odds of reaching the target, then what to do about it.",
    points: ["How often similar players reached the same target in time", "A likely rating range for the next 90 days, under 1900", "Ten problems on any weak topic: easier, stretch or hard", "Rating history and a private practice journal"], height: 957,
    alt: "Progress: 30 of 30 planned days practised, buttons to get 10 problems on each weak topic, and a rating chart with the target line and a likely range from 1080 to 1390." },
  { id: "goal", tab: "Goal", title: "Your goal, your week", text: "Set it once. Every daily plan follows it.",
    points: ["Target rating, target date and minutes per day", "The days of the week you train", "Light, standard or intense", "Focus on growth, speed, weak topics or a balance"], height: 957,
    alt: "Rating goal and weekly plan: target 1300 by 15 April 2027, 90 minutes a day, odds of about 3 in 10, training days, intensity, focus and difficulty progression." },
  { id: "focus", tab: "Focus", title: "Choose what to get good at", text: "Pick topics and your daily plans lean towards them.",
    points: ["Up to eight focus topics", "Build a set of 30 to 100 unsolved problems", "Choose the rating range, easiest first", "Saved as a sheet you can track"], height: 957,
    alt: "Focus topics with dp, binary search and graphs chosen, and a builder for a set of 50 unsolved problems from 1100 to 1300." },
  { id: "sheets", tab: "Sheets", title: "Famous sheets, tracked for you", text: "Start from a ready-made list or upload your own.",
    points: ["Eight ready-made sheets, including Striver A2Z, NeetCode 150 and AtCoder Typical 90", "Upload Excel or CSV lists of up to 500 problems", "Codeforces problems tick themselves off after a sync", "A streak tracker, weekly chart and 26-week heatmap"], height: 957,
    alt: "Sheets gallery: Striver's SDE Sheet, AtCoder Typical 90, NeetCode 150, Blind 75 and Striver's A2Z sheet at 64 of 414 done, each with its own colour and sticker." },
  { id: "blogs", tab: "Blogs", title: "Good reading, one page", text: "New posts from competitive programming and algorithm blogs, with links to the authors' own sites.",
    points: ["Weekly contest recaps and newsletters", "Algorithm and technique guides", "Community tutorial lists"], height: 806,
    alt: "Blogs page: Algorithms Weekly, CP Digest, AlgoMaster and other newsletters, then algorithm blogs such as CP-Algorithms." },
  { id: "look", tab: "Appearance", title: "Make it yours", text: "Your look follows your account to every device.",
    points: ["Light, dark or same as your device", "Six accent colours", "Six backgrounds, from plain to waves", "A colour, wallpaper and sticker for each sheet"], height: 957,
    alt: "One Home page shown in three looks side by side: light with sky blue, dark with green and dark with violet." },
];

export function ProductTour() {
  return <Tabs defaultValue={TOUR[0].id} className="mt-8">
    <TabsList aria-label="Parts of the app">{TOUR.map(s => <TabsTrigger key={s.id} value={s.id}>{s.tab}</TabsTrigger>)}</TabsList>
    {TOUR.map(s => <TabsContent key={s.id} value={s.id} className="mt-8 grid items-start gap-8 data-[state=inactive]:hidden lg:grid-cols-[19rem_minmax(0,1fr)]">
      <div className="space-y-4"><h3 className="text-2xl sm:text-3xl">{s.title}</h3><p className="text-lg">{s.text}</p>
        <ul className="border-t-2 border-foreground">{s.points.map(p => <li key={p} className="border-b-2 border-foreground py-2.5">{p}</li>)}</ul></div>
      <figure className="space-y-3 pr-2"><img src={`/shots/tour-${s.id}.webp`} alt={s.alt} width={1400} height={s.height} loading="lazy" decoding="async" className="h-auto w-full border-[3px] border-foreground shadow-hard-lg" />
        <figcaption className="font-mono text-xs text-muted-foreground">Real screen, made-up member</figcaption></figure>
    </TabsContent>)}
  </Tabs>;
}

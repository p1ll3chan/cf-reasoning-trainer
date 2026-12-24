// /clubs: my clubs, join with a code (D23 consent), create a club; /clubs/sharing: who can see my data (D31).
import { useState, type FormEvent } from "react";
import { useAuth } from "@/hooks/use-auth";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { getJson, refreshClubs, roleLabel, send, type MyClub, type Sharing } from "@/lib/clubs";
import { ArrowRight } from "lucide-react";
import { Cover } from "@/components/sheet-look";
import { clubPath, type ClubSectionId } from "@/lib/navigation";
import { CLUB_LIMITS } from "@shared/clubs";

type Preview = { role?: "student" | "mentor"; clubId: number; clubName: string; mentorCount: number; alreadyMember: boolean };

function JoinForm({ faculty }: { faculty: boolean }) {
  const client = useQueryClient(); const [, navigate] = useLocation();
  const [code, setCode] = useState(""); const [preview, setPreview] = useState<Preview | null>(null);
  const check = useMutation({ mutationFn: () => send<Preview>("POST", "/api/clubs/join/preview", { code }), onSuccess: setPreview });
  const join = useMutation({ mutationFn: () => send<{ clubId: number }>("POST", "/api/clubs/join", { code }),
    onSuccess: async ({ clubId }) => { await refreshClubs(client); navigate(`/clubs/${clubId}`); } });
  const error = (check.error ?? join.error) as Error | null;
  function submit(event: FormEvent) { event.preventDefault(); if (code.trim()) check.mutate(); }
  return <section aria-labelledby="join-heading" className="space-y-3 border-[3px] border-foreground bg-card p-4 shadow-hard sm:p-5">
    <h2 id="join-heading" className="text-base font-semibold">Join with a code</h2>
    <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <div className="flex-1 space-y-1"><Label htmlFor="invite-code">{faculty ? "Mentor code from the club owner" : "Invite code from your club"}</Label>
        <Input id="invite-code" value={code} onChange={e => { setCode(e.target.value); setPreview(null); }} autoComplete="off" maxLength={40}
          placeholder="ABCD-EFGH-JKMN" aria-describedby={error ? "join-error" : undefined} className="font-mono uppercase" /></div>
      <Button type="submit" disabled={!code.trim() || check.isPending}>{check.isPending ? "Checking…" : "Continue"}</Button>
    </form>
    {error && <p id="join-error" role="alert" className="text-sm text-destructive">{error.message}</p>}
    <AlertDialog open={!!preview} onOpenChange={open => { if (!open) setPreview(null); }}>
      <AlertDialogContent>
        <AlertDialogTitle>Join {preview?.clubName}?</AlertDialogTitle>
        <AlertDialogDescription asChild><div className="space-y-2">
          {preview?.alreadyMember ? <p>You're already in this club.</p> : preview?.role === "mentor" ? <>
            <p>You'll join as a mentor. You'll see each student's Codeforces rating, submissions, club assignments and progress on club sheets.</p>
            <p>Students' daily plans, skill numbers, journals and practice streaks stay private to them.</p></> : <>
            <p>Joining shares your Codeforces rating, rating history, recent submissions and your progress on club sheets with its {preview?.mentorCount} {preview?.mentorCount === 1 ? "mentor" : "mentors"}.</p>
            <p>Club leads (students the mentors choose) see only your weekly practice days, solves, sheet ticks and finished assignments.</p>
            <p>Your journal notes, training timer, personal sheets and practice streak stay private.</p></>}
        </div></AlertDialogDescription>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction className="bg-primary text-primary-foreground hover:bg-primary/90" onClick={() => preview?.alreadyMember ? navigate(`/clubs/${preview.clubId}`) : join.mutate()}>
            {preview?.alreadyMember ? "Open club" : "Join club"}</AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}

function CreateForm({ ownedCount }: { ownedCount: number }) {
  const client = useQueryClient(); const [, navigate] = useLocation(); const [name, setName] = useState("");
  const create = useMutation({ mutationFn: () => send<{ id: number }>("POST", "/api/clubs", { name }),
    onSuccess: async ({ id }) => { await refreshClubs(client); navigate(`/clubs/${id}`); } });
  const atLimit = ownedCount >= CLUB_LIMITS.ownedClubs;
  return <section aria-labelledby="create-heading" className="space-y-3 border-[3px] border-foreground bg-card p-4 shadow-hard sm:p-5">
    <h2 id="create-heading" className="text-base font-semibold">Start a club</h2>
    <form onSubmit={e => { e.preventDefault(); if (name.trim()) create.mutate(); }} className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <div className="flex-1 space-y-1"><Label htmlFor="club-name">Club name</Label>
        <Input id="club-name" value={name} onChange={e => setName(e.target.value)} maxLength={80} disabled={atLimit} /></div>
      <Button type="submit" variant="outline" disabled={atLimit || !name.trim() || create.isPending}>Create club</Button>
    </form>
    {atLimit && <p className="text-sm text-muted-foreground">You own {CLUB_LIMITS.ownedClubs} clubs, the most allowed.</p>}
    {create.isError && <p role="alert" className="text-sm text-destructive">{(create.error as Error).message}</p>}
  </section>;
}

// Each club keeps one cover, picked from its id, so it is easy to spot in the list.
const COVERS = [["pink", "lambda"], ["sky", "grid"], ["amber", "dots"], ["violet", "waves"], ["green", "stripes"]];
const initials = (name: string) => { const words = name.trim().split(/\s+/); return (words.length > 1 ? words.slice(0, 2).map(w => [...w][0]) : [...words[0]].slice(0, 2)).join(""); };
/** `wide`: the only club, so the cover sits beside the text and the card fills the row. */
function ClubCard({ club, wide }: { club: MyClub; wide: boolean }) {
  const [color, wallpaper] = COVERS[club.id % COVERS.length], staff = club.role !== "student";
  const shortcuts: Array<[ClubSectionId, string]> = staff ? [["students", "Students"], ["assignments", "Assignments"], ["requests", "Requests"]] : [["mine", "Assignments"], ["contests", "Contests"], ["calendar", "Calendar"]];
  return <li className={`relative flex min-w-0 flex-col border-[3px] border-foreground bg-card shadow-hard-lg ${wide ? "md:flex-row" : ""}`}>
    <Cover look={{ color, wallpaper, sticker: "" }} className={`flex h-32 shrink-0 items-center justify-center ${wide ? "md:h-auto md:min-h-52 md:w-72 md:border-b-0 md:border-r-[3px]" : ""}`}>
      <span aria-hidden="true" className="flex h-20 min-w-20 items-center justify-center border-[3px] border-foreground bg-card px-2 font-display text-4xl font-extrabold uppercase shadow-hard">{initials(club.name)}</span></Cover>
    <div className="flex min-w-0 flex-1 flex-col gap-3 p-4 sm:p-5">
      {/* The link covers the whole card; the shortcuts sit above it. */}
      <h3 className="break-words font-display text-2xl font-extrabold uppercase leading-tight"><Link href={clubPath(club.id)} className="after:absolute after:inset-0 hover:underline hover:decoration-primary hover:decoration-4 hover:underline-offset-4 focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-[3px] focus-visible:after:outline-offset-4 focus-visible:after:outline-ring">{club.name}</Link></h3>
      <p className="flex flex-wrap items-center gap-2 font-mono text-xs"><Badge variant={club.role}>{roleLabel[club.role]}</Badge>{club.lead && <Badge variant="outline">Club lead</Badge>}<span>{club.memberCount} {club.memberCount === 1 ? "member" : "members"}</span></p>
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">{shortcuts.map(([id, label]) => <Link key={id} href={clubPath(club.id, id)} aria-label={`${label}, ${club.name}`}
        className="relative inline-flex min-h-11 items-center border-2 border-foreground bg-background px-3 text-xs font-bold uppercase hover:bg-accent focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-ring">{label}</Link>)}
        <ArrowRight className="ml-auto h-6 w-6" aria-hidden="true" /></div>
    </div></li>;
}

export default function ClubsPage() {
  const { user } = useAuth();
  const faculty = user?.accountType === "faculty";
  const clubs = useQuery({ queryKey: ["/api/clubs"], queryFn: ({ signal }) => getJson<MyClub[]>("/api/clubs", signal) });
  const owned = clubs.data?.filter(c => c.role === "owner").length ?? 0;
  return <div className="space-y-8">
    <header className="space-y-4"><h1 className="page-title">{faculty ? "Manage clubs" : "Clubs"}</h1>
      <p className="club-sub">{faculty ? "clubs you run or mentor" : "your school or college club"}</p>{!faculty && <p className="text-muted-foreground">Practice with your school or college club. <Link href="/clubs/sharing" className="text-primary underline-offset-4 hover:underline">Who can see my data</Link></p>}</header>
    <section aria-labelledby="mine-heading" className="space-y-3">
      <h2 id="mine-heading" className="text-base font-semibold">My clubs</h2>
      {clubs.isLoading ? <Skeleton className="h-52" />
        : clubs.isError ? <p role="alert">Couldn't load your clubs. <button type="button" className="text-primary underline-offset-4 hover:underline" onClick={() => void clubs.refetch()}>Try again</button></p>
        : !clubs.data?.length ? <p className="border-2 border-dashed border-foreground bg-card p-6 text-muted-foreground">{faculty ? "No clubs yet. Start one below, or join with a mentor code from a club owner." : "You're not in a club yet. Join with the code from your club."}</p>
        : <ul className={`grid gap-6 ${clubs.data.length > 1 ? "sm:grid-cols-2 xl:grid-cols-3" : ""}`}>{clubs.data.map(club => <ClubCard key={club.id} club={club} wide={clubs.data.length === 1} />)}</ul>}
    </section>
    <JoinForm faculty={faculty} />
    {/* C7 D59: clubs are created from faculty accounts. */}
    {faculty ? <CreateForm ownedCount={owned} />
      : <p className="text-sm text-muted-foreground">Clubs are started by faculty. <Link href="/faculty/auth" className="text-primary underline-offset-4 hover:underline">Faculty sign in</Link></p>}
  </div>;
}

export function SharingPage() {
  const client = useQueryClient();
  const sharing = useQuery({ queryKey: ["/api/clubs/sharing"], queryFn: ({ signal }) => getJson<Sharing>("/api/clubs/sharing", signal) });
  const [leaving, setLeaving] = useState<{ id: number; name: string } | null>(null);
  const leave = useMutation({ mutationFn: (id: number) => send("POST", `/api/clubs/${id}/leave`), onSuccess: () => { setLeaving(null); return refreshClubs(client); } });
  return <div className="space-y-8">
    <header className="space-y-4"><h1 className="page-title">Who can see my data</h1>
      <p className="text-muted-foreground"><Link href="/clubs" className="text-primary underline-offset-4 hover:underline">Back to clubs</Link></p></header>
    <div className="grid gap-6 sm:grid-cols-2">
      <section aria-labelledby="shared-heading" className="space-y-2"><h2 id="shared-heading" className="font-semibold">Shared with your club mentors</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm"><li>Codeforces rating</li><li>Rating history</li><li>Recent submissions</li><li>Your club assignments and comments</li><li>Your progress on sheets shared with the club</li></ul>
        <h2 className="pt-3 font-semibold">Shared with your club leads</h2>
        <p className="text-sm">Club leads are students your mentors choose. They see only how many days you practised this week, problems solved this week, sheet ticks and how many assignments you finished. Not your rating, handle or submissions.</p></section>
      <section aria-labelledby="private-heading" className="space-y-2"><h2 id="private-heading" className="font-semibold">Never shared</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm"><li>Journal notes</li><li>Training timer</li><li>Daily plan</li><li>Personal sheets and practice streak</li></ul></section>
    </div>
    <section aria-labelledby="clubs-heading" className="space-y-3"><h2 id="clubs-heading" className="font-semibold">Your clubs</h2>
      {sharing.isLoading ? <Skeleton className="h-20" /> : sharing.isError ? <p role="alert">Couldn't load your clubs. Try again.</p>
        : !sharing.data?.clubs.length ? <p className="text-muted-foreground">Nothing is shared. You're not in any club.</p>
        : <ul className="divide-y-2 divide-foreground border-[3px] border-foreground bg-card shadow-hard">{sharing.data.clubs.map(club => <li key={club.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div><p className="font-medium">{club.name} <Badge variant={club.role} className="ml-1">{roleLabel[club.role]}</Badge></p>
              <p className="text-sm text-muted-foreground">{club.role === "student"
                ? club.staff.length ? `Seen by ${club.staff.map(s => `${s.name} (@${s.username})`).join(", ")}` : "No mentors yet."
                : "As staff, your own data isn't shared with this club."}</p></div>
            <Button variant="outline" className="min-h-11" onClick={() => setLeaving(club)}>Leave club</Button></li>)}</ul>}
    </section>
    <AlertDialog open={!!leaving} onOpenChange={open => { if (!open) setLeaving(null); }}>
      <AlertDialogContent>
        <AlertDialogTitle>Leave {leaving?.name}?</AlertDialogTitle>
        <AlertDialogDescription>Its mentors stop seeing your Codeforces data. Your assignments and comments stay hidden in the club, and come back if you rejoin.</AlertDialogDescription>
        {leave.isError && <p role="alert" className="text-sm text-destructive">{(leave.error as Error).message}</p>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={e => { e.preventDefault(); if (leaving) leave.mutate(leaving.id); }}>Leave club</AlertDialogAction></div>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}

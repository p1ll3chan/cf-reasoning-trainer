import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { ArrowLeft, BrainCircuit, CalendarDays, ChartNoAxesCombined, ClipboardCheck, ClipboardList, FileSpreadsheet, GraduationCap, Home, Inbox, LayoutDashboard, Library, LogOut, Menu, MessageCircle, Newspaper, Settings2, Ticket, Trophy, Users, X, Zap, type LucideIcon } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { getJson, type ClubDetail, type Sharing } from "@/lib/clubs";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { clubOf, clubPath, clubSections, currentSection, facultyNavigation, isWidePage, navigation, type ClubSectionId } from "@/lib/navigation";
import { useCfProfile } from "@/lib/codeforces";
import { rankOf } from "@/lib/player";
import { useApplyAppearance } from "@/lib/appearance";
import { BRAND } from "@shared/brand";
import { useCoachNotifications } from "@/components/coach-requests";
import { useUnreadAnnouncements } from "@/components/announcements";

const icons = { dashboard: LayoutDashboard, today: CalendarDays, reasoning: BrainCircuit, clubs: Users, sheets: FileSpreadsheet, blogs: Newspaper, progress: ChartNoAxesCombined, settings: Settings2 };
const sectionIcons: Record<ClubSectionId, LucideIcon> = { home: Home, calendar: CalendarDays, blitz: Zap, contests: Trophy, mine: ClipboardCheck, students: GraduationCap, assignments: ClipboardList,
  requests: Inbox, ask: MessageCircle, sheets: FileSpreadsheet, library: Library, members: Users, invites: Ticket };

export default function Layout({ children }: { children: ReactNode }) {
  const { user, logoutMutation } = useAuth();
  // The account label must always be true (D21): once a student is in a club, mentors see their data.
  const sharing = useQuery({ queryKey: ["/api/clubs/sharing"], queryFn: ({ signal }) => getJson<Sharing>("/api/clubs/sharing", signal), enabled: !!user });
  const shared = sharing.data?.sharesData ? sharing.data.sharedWithMentors : 0;
  const wallpaper = useApplyAppearance();
  const coachNotes = useCoachNotifications(!!user);
  const unread = useUnreadAnnouncements(!!user).data ?? [];
  const clubBadge = (coachNotes.data?.coachDigest ?? 0) + (coachNotes.data?.newReplies ?? 0) + unread.length;
  const faculty = user?.accountType === "faculty";
  const cf = useCfProfile(user!.id, !faculty);
  const rank = rankOf(cf.data?.rating);
  const items = faculty ? facultyNavigation : navigation;
  const [location] = useLocation();
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  // Desktop only: fold the sidebar into an icon rail for focus. Remembered per browser.
  const [collapsed, setCollapsed] = useState(() => typeof window !== "undefined" && window.localStorage.getItem("sidebar-collapsed") === "1");
  const toggleCollapsed = () => setCollapsed(c => { window.localStorage.setItem("sidebar-collapsed", c ? "0" : "1"); return !c; });
  const fold = (cls: string) => collapsed ? cls : ""; // classes applied only while folded (all md:-prefixed, so phones are unaffected)

  // Inside a club, its sections take the place of the general pages. A club that can't be opened keeps the general menu.
  const inside = clubOf(location); const search = useSearch();
  const club = useQuery({ queryKey: [`/api/clubs/${inside?.id}`], queryFn: ({ signal }) => getJson<ClubDetail>(`/api/clubs/${inside!.id}`, signal), enabled: !!inside });
  const clubId = inside && (club.data || !club.isError) ? inside.id : null;
  const sections = club.data ? clubSections(club.data.role, faculty) : [];
  const section = inside?.student ? "students" : club.data && currentSection(search, sections).id;

  useEffect(() => { setIsMobileOpen(false); }, [location, search]);
  useEffect(() => {
    if (!isMobileOpen) return;
    const onEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setIsMobileOpen(false); };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [isMobileOpen]);

  // On a short screen the menu scrolls, so keep the open page's link in view.
  const nav = useRef<HTMLElement>(null);
  useEffect(() => { nav.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" }); }, [location, section]);
  const brand = <Link href="/" className="inline-block bg-foreground px-3 py-1.5 font-display text-lg font-extrabold uppercase leading-none text-background shadow-[4px_4px_0_hsl(var(--primary))]">{BRAND.name}</Link>;
  const navItem = ({ href, label, icon: Icon, active = false, badge = 0 }: { href: string; label: string; icon: LucideIcon; active?: boolean; badge?: number }) =>
    <Link key={href} href={href} aria-current={active ? "page" : undefined} onClick={() => setIsMobileOpen(false)}
      title={collapsed ? label : undefined} aria-label={collapsed ? `${label}${badge > 0 ? `, ${badge} new` : ""}` : undefined}
      className={`relative flex min-h-11 shrink-0 items-center gap-3 border-2 ${fold("md:justify-center md:px-0")} border-foreground px-3 py-2 text-[13px] font-bold uppercase tracking-[0.03em] focus-visible:outline focus-visible:outline-[3px] focus-visible:-outline-offset-2 focus-visible:outline-ring ${active ? "bg-primary shadow-hard" : "bg-card hover:bg-accent"}`}>
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /><span className={fold("md:sr-only")}>{label}</span>
      {badge > 0 && <span className={`ml-auto border-2 ${fold("md:absolute md:-right-1 md:-top-2 md:ml-0")} border-foreground bg-primary px-1.5 font-mono text-[10px]`}
        aria-label={`${badge} new`}>{badge}</span>}
    </Link>;

  return <div className="min-h-screen bg-background text-foreground md:flex">
    <header className="sticky top-0 z-50 flex h-16 items-center justify-between border-b-[3px] border-foreground bg-card px-4 md:hidden">
      <Link href="/dashboard" className="bg-foreground px-2.5 py-1 font-display text-sm font-extrabold uppercase text-background" aria-label={`${BRAND.name} dashboard`}>
        {BRAND.name}
      </Link>
      <Button variant="ghost" size="icon" aria-label={isMobileOpen ? "Close navigation" : "Open navigation"} aria-expanded={isMobileOpen} aria-controls="primary-navigation" onClick={() => setIsMobileOpen(open => !open)}>
        {isMobileOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
      </Button>
    </header>

    {isMobileOpen && <button type="button" className="fixed inset-0 top-16 z-30 bg-foreground/30 md:hidden" aria-label="Close navigation" onClick={() => setIsMobileOpen(false)} />}
    <aside id="primary-navigation" className={`fixed inset-y-0 top-16 left-0 z-40 flex w-72 flex-col border-r-[3px] border-foreground bg-card px-4 py-6 transition-[transform,width] md:sticky ${fold("md:w-[4.75rem] md:px-3")} md:top-0 md:h-screen md:translate-x-0 md:visible ${isMobileOpen ? "visible translate-x-0" : "invisible -translate-x-full"}`} aria-label="Primary navigation">
      <div className={`${clubId ? "mb-3" : "mb-6"} hidden items-center gap-3 md:flex ${collapsed ? "justify-center" : "justify-start"}`}>
        <button type="button" onClick={toggleCollapsed} aria-expanded={!collapsed} aria-controls="primary-navigation" title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} className="flex h-11 w-11 items-center justify-center border-2 border-foreground bg-card shadow-hard hover:bg-accent focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-ring">
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
        {clubId && !collapsed && brand}
      </div>
      {!clubId && <div className={`mb-6 hidden space-y-2 md:block ${fold("md:hidden")}`}>
        {brand}
        {faculty ? <p className="pt-2"><span className="inline-block border-2 border-foreground bg-highlight px-2 py-0.5 font-mono text-[11px] font-bold uppercase">Faculty workspace</span></p>
          : cf.data ? <p className="pt-2"><span className="block text-lg font-extrabold" style={{ color: rank.color }}>{cf.data.handle}</span>
          <span className="font-mono text-xs text-muted-foreground">{rank.name}{cf.data.rating !== null ? ` · ${cf.data.rating}` : ""}</span></p>
          : <p className="club-sub">practice and club training</p>}
      </div>}
      <nav ref={nav} className={`-mx-1 flex min-h-0 flex-1 flex-col ${clubId ? "gap-1.5" : "gap-2"} overflow-y-auto px-1 pb-2 pt-2 ${collapsed ? "[scrollbar-width:none]" : "[scrollbar-width:thin]"}`} aria-label={clubId ? "Club areas" : faculty ? "Faculty areas" : "Training areas"}>
        {clubId ? <>
          {navItem({ href: "/clubs", label: "All clubs", icon: ArrowLeft })}
          <p className={`break-words px-1 pb-0.5 pt-2 font-display text-base font-extrabold uppercase leading-tight ${fold("md:sr-only")}`}>{club.data?.name ?? "Loading club…"}</p>
          {club.data ? sections.map(s => navItem({ href: clubPath(clubId, s.id), label: s.label, icon: sectionIcons[s.id], active: s.id === section,
            badge: s.id === "home" ? unread.filter(a => a.clubId === clubId).length : s.id === "requests" ? coachNotes.data?.coachDigest : s.id === "ask" ? coachNotes.data?.newReplies : 0 }))
            : [0, 1, 2, 3].map(n => <Skeleton key={n} className="h-11 shrink-0" />)}
        </> : items.map(item => navItem({ href: item.href, label: item.label, icon: icons[item.icon], active: location === item.href, badge: item.icon === "clubs" ? clubBadge : 0 }))}
      </nav>
      <div className="border-t-2 border-foreground pt-5">
        <div className={`mb-4 flex min-w-0 items-center gap-3 px-2 ${fold("md:justify-center md:px-0")}`} title={collapsed ? user?.name : undefined}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center border-2 border-foreground bg-highlight font-mono text-xs font-bold" aria-hidden="true">{user?.username?.slice(0, 2).toUpperCase()}</span>
          <div className={`min-w-0 ${fold("md:hidden")}`}><p className="truncate text-sm font-medium">{user?.name}</p>{faculty ? <p className="truncate text-xs text-muted-foreground">Faculty mentor</p> : sharing.data?.sharesData ? <Link href="/clubs/sharing" className="block truncate text-xs text-primary underline-offset-4 hover:underline">Shared with {shared} {shared === 1 ? "mentor" : "mentors"}</Link>
            : <p className="truncate text-xs text-muted-foreground">Private account</p>}</div>
        </div>
        <Button variant="outline" className={`w-full justify-start ${fold("md:justify-center md:px-0")}`} onClick={() => logoutMutation.mutate()} disabled={logoutMutation.isPending}
          title={collapsed ? "Sign out" : undefined}>
          <LogOut className="h-4 w-4" aria-hidden="true" /><span className={fold("md:sr-only")}>{logoutMutation.isPending ? "Signing out…" : "Sign out"}</span>
        </Button>
      </div>
    </aside>

    <main id="main-content" className={`min-w-0 flex-1 ${wallpaper}`}><div className={`mx-auto px-4 ${isWidePage(location) ? "max-w-[120rem] py-6 sm:px-6" : "max-w-6xl space-y-10 py-8 sm:px-6 sm:py-10 lg:px-10"}`}>{children}</div></main>
  </div>;
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import App from "../client/src/App";
import { queryClient } from "../client/src/lib/queryClient";
import { clubOf, clubPath, clubSections, currentSection, facultyNavigation, isWidePage, navigation } from "../client/src/lib/navigation";
import { afterAuth, isStudentPage, safeNext, signInPath } from "../client/src/lib/workspace";

const testUser = { id: 9271, username: "synthetic_user", name: "Synthetic User" };
function renderRoute(path: string, signedIn: boolean, coverage?: unknown, accountType: "student" | "faculty" = "student") {
  queryClient.clear();
  queryClient.setQueryData(["/api/user"], signedIn ? { ...testUser, accountType } : null);
  if (signedIn) queryClient.setQueryData(["/api/codeforces/profile", testUser.id], null);
  if (signedIn) queryClient.setQueryData(["/api/training/overview", testUser.id], { serverNow: "2026-10-13T00:00:00Z", goal: null, profile: null, today: null, progress: null });
  if (signedIn && coverage) queryClient.setQueryData(["/api/reasoning/coverage", testUser.id], coverage);
  const hook = (): [string, (to: string) => void] => [path, () => {}];
  return renderToStaticMarkup(createElement(Router, { hook, children: createElement(App) }));
}

test("all eight primary routes render their real empty state and the same accessible navigation", () => {
  const headings = new Map([
    ["/dashboard", "Welcome, <span class=\"normal-case\">Synthetic User</span>"],
    ["/today", "Today&#x27;s Training"],
    ["/reasoning", "Reasoning Profile"],
    ["/clubs", "Clubs"],
    ["/sheets", "Sheets"],
    ["/blogs", "Blogs"],
    ["/progress", "Where you stand on your target"],
    ["/settings", "Training Settings"],
  ]);
  assert.equal(navigation.length, 8);
  for (const item of navigation) {
    const html = renderRoute(item.href, true);
    assert.ok(html.includes(headings.get(item.href)!), `${item.href} page did not render`);
    assert.match(html, /aria-label="Training areas"/);
    assert.ok(new RegExp(`<a(?=[^>]*href="${item.href}")(?=[^>]*aria-current="page")`).test(html), `${item.href} is not marked active`);
    for (const destination of navigation) assert.match(html, new RegExp(`href="${destination.href}"`));
    // Clubs are in scope since the 2026-12-12 pivot (D5); Kanban and leaderboards stay excluded (AGENTS.md).
    assert.doesNotMatch(html, /href="\/(?:kanban|leaderboard)(?:\/|\")/i);
  }
  assert.match(renderRoute("/today", true), /Set a rating goal first/);
  assert.match(renderRoute("/reasoning", true), /No reasoning profile yet/);
  assert.match(renderRoute("/reasoning", true), /href="\/knowledge-coverage"/);
  assert.match(renderRoute("/progress", true), /No imported Codeforces history/);
  for (const tab of ["Overview", "History", "Journal"]) assert.match(renderRoute("/progress", true), new RegExp(`role="tab"[^>]*>${tab}<`));
  assert.match(renderRoute("/settings", true), /Training goal not set/);
  assert.match(renderRoute("/clubs", true), /Join with a code/);
  assert.match(renderRoute("/clubs", true), /Private account/, "no club, so the account label stays private (D21)");
  assert.match(renderRoute("/sheets", true), /Upload a sheet/);
  assert.match(renderRoute("/sheets", true), /The file is read in your browser/, "D37: uploads are parsed client-side");
});

test("shared coverage view is protected and renders persisted values or a clear empty state", () => {
  const empty = { cataloged: 0, eligible: 0, unrated: 0, lastCatalogSync: null, catalogError: null,
    authorizedStatements: 0, completedAnalysis: 0,
    stages: { awaitingStatement: 0, ready: 0, queued: 0, analyzing: 0, needsReview: 0, verified: 0, failed: 0, blocked: 0 } };
  assert.match(renderRoute("/knowledge-coverage", true, empty), /No catalog metadata yet/);
  const populated = { ...empty, cataloged: 10, eligible: 4, unrated: 2, authorizedStatements: 1,
    lastCatalogSync: "2026-10-15T12:00:00Z", stages: { ...empty.stages, awaitingStatement: 3, verified: 1 } };
  const html = renderRoute("/knowledge-coverage", true, populated);
  assert.match(html, /Reasoning knowledge coverage/);
  assert.match(html, /Eligible rated 1200–2000/);
  assert.match(html, />4<\/p>/);
  assert.doesNotMatch(renderRoute("/knowledge-coverage", false), /Reasoning knowledge coverage/);
});

test("private pages do not render for signed-out users; auth page does not show sign-in to signed-in users", () => {
  for (const item of navigation) {
    const html = renderRoute(item.href, false);
    assert.doesNotMatch(html, /Synthetic User|Private practice journal|Training goal not set|Training overview/);
  }
  assert.doesNotMatch(renderRoute("/auth", true), /Sign In/);
});

test("public site: front page, About, Contact, Privacy and Terms render for visitors with one primary action (U1 D49, D53)", () => {
  const home = renderRoute("/", false);
  assert.match(home, /Run your school&#x27;s competitive programming club/);
  assert.match(home, /href="\/faculty\/auth\?mode=register&amp;next=%2Fclubs"[^>]*>Start a club/);
  assert.match(home, /Free for students and clubs during the beta/, "D50 cost answer");
  assert.match(home, /Leagues for showing up, not for rating/); assert.match(home, /Any club can start today/); assert.match(home, /up to 200 members/);
  assert.match(home, /aria-label="Are you on track"/, "the real panel with sample data"); assert.match(home, /Sample student/);
  assert.doesNotMatch(home, /every daily pick says why/, "the live planner gives no reason for a pick");
  assert.doesNotMatch(home, /aria-label="Training areas"/, "the public site has its own header, not the app sidebar");
  assert.match(renderRoute("/", true), /Open dashboard/, "signed-in visitors see the front page with a way in (D53)");
  assert.match(renderRoute("/about", false), /How it works with Codeforces/);
  assert.match(renderRoute("/contact", false), /Send message/);
  assert.match(renderRoute("/privacy", false), /bcrypt hash of your password/);
  assert.match(renderRoute("/terms", false), /not affiliated with Codeforces/);
  for (const path of ["/", "/about", "/contact", "/privacy", "/terms"]) assert.doesNotMatch(renderRoute(path, false), /reach \d{3,4} in|guarantee(s|d)? (a|your) rating/i, "D55: no rating promises");
});

test("removed product paths render the not-found page with no legacy navigation", () => {
  // /clubs (D5) and /sheets (C3) are real pages since the club pivot.
  for (const path of ["/kanban", "/mentors", "/leaderboard", "/contest-hosting"]) {
    const html = renderRoute(path, true);
    assert.match(html, /Page not found/);
    assert.doesNotMatch(html, /aria-label="Training areas"/);
  }
});

test("faculty never see the Codeforces, target or practice pages (D59, D64)", () => {
  const faculty = (path: string) => renderRoute(path, true, undefined, "faculty");
  const studentOnly = /Codeforces handle|Target rating|rating goal|Set your target|Your consistency|Who can see my data/i;
  for (const item of facultyNavigation) {
    const html = faculty(item.href);
    assert.match(html, /aria-label="Faculty areas"/, `${item.href} did not render`);
    assert.doesNotMatch(html, studentOnly, `${item.href} shows student setup`);
    for (const page of ["/today", "/reasoning", "/progress"]) assert.ok(!html.includes(`href="${page}"`), `${item.href} links to ${page}`);
  }
  assert.match(faculty("/settings"), /Account Settings/);
  for (const page of ["/welcome", "/today", "/reasoning", "/knowledge-coverage", "/progress", "/statement-helper", "/practice/c:4:A", "/clubs/sharing"]) {
    assert.ok(isStudentPage(page), page);
    assert.doesNotMatch(faculty(page), /<h1/, `${page} must redirect faculty, not render`);
  }
  // Students keep all of it.
  assert.match(renderRoute("/settings", true), /Codeforces handle/);
  assert.match(renderRoute("/welcome", true), /Connect your Codeforces handle/);
  assert.match(renderRoute("/sheets", true), /Sheets/);
});

test("each account type has its own sign-in page, and lands in its own workspace", () => {
  assert.match(renderRoute("/auth", false), /Student login/);
  assert.match(renderRoute("/faculty/auth", false), /Faculty login/);
  for (const page of ["/auth", "/faculty/auth"]) assert.match(renderRoute(page, false), /aria-label="Account type"/);
  assert.match(renderRoute("/faculty/auth", true), /a student account/, "a signed-in student is told why, not sent to the student dashboard");
  assert.match(renderRoute("/auth", true, undefined, "faculty"), /a faculty account/);
  // Sign-up opens that type's own first step; sign-in ignores a page meant for the other type.
  assert.equal(afterAuth("faculty", "/settings", true), "/clubs");
  assert.equal(afterAuth("student", null, true), "/welcome");
  assert.equal(afterAuth("faculty", "/welcome", false), "/dashboard");
  assert.equal(afterAuth("faculty", "/practice/c:4:A?x=1", false), "/dashboard");
  assert.equal(afterAuth("faculty", "/clubs/3", false), "/clubs/3");
  assert.equal(afterAuth("student", "/today", false), "/today");
  assert.equal(signInPath("/settings", "faculty"), "/faculty/auth?next=%2Fsettings", "signing out returns faculty to the faculty page");
  assert.equal(signInPath("/clubs/3", null), "/auth?next=%2Fclubs%2F3");
  assert.equal(signInPath("/clubs/3/students/9", "student"), "/faculty/auth?next=%2Fclubs%2F3%2Fstudents%2F9");
  assert.equal(signInPath("/today", "faculty"), "/auth?next=%2Ftoday");
  assert.deepEqual(["//evil.test", "/\\evil.test", "https://evil.test", "", "/clubs"].map(safeNext), [null, null, null, null, "/clubs"]);
});

test("inside a club the sidebar lists that club's sections for the member's role", () => {
  const ids = (role: "owner" | "mentor" | "student", faculty: boolean) => clubSections(role, faculty).map(s => s.id).join(" ");
  assert.equal(ids("owner", true), "home calendar contests students assignments requests sheets library members invites");
  assert.equal(ids("mentor", true), "home calendar contests students assignments requests sheets library");
  assert.equal(ids("mentor", false), "home calendar blitz contests students assignments requests sheets library");
  assert.equal(ids("student", false), "home calendar blitz contests mine ask sheets library");
  assert.equal(currentSection("tab=library", clubSections("student", false)).id, "library");
  assert.equal(currentSection("tab=members", clubSections("student", false)).id, "home", "a section the member can't open falls back to the club home");
  assert.deepEqual([clubPath(7), clubPath(7, "contests")], ["/clubs/7", "/clubs/7?tab=contests"]);
  assert.deepEqual([clubOf("/clubs/7"), clubOf("/clubs/7/students/3"), clubOf("/clubs"), clubOf("/clubs/sharing")], [{ id: 7, student: false }, { id: 7, student: true }, null, null]);

  const render = (path: string, search: string, role: string) => {
    queryClient.clear();
    queryClient.setQueryData(["/api/user"], { ...testUser, accountType: role === "owner" ? "faculty" : "student" });
    queryClient.setQueryData(["/api/codeforces/profile", testUser.id], null);
    queryClient.setQueryData(["/api/clubs/7"], { id: 7, name: "Test Club", role, lead: false, memberCount: 3, studentCount: 1, ownerCount: 1, limits: { ownedClubs: 5, members: 200, activeCodes: 5 } });
    const hook = (): [string, (to: string) => void] => [path, () => {}];
    return renderToStaticMarkup(createElement(Router, { hook, ssrSearch: search, children: createElement(App) }));
  };
  const active = (html: string, href: string) => new RegExp(`<a(?=[^>]*href="${href.replace("?", "\\?")}")(?=[^>]*aria-current="page")`).test(html);
  const home = render("/clubs/7", "", "owner");
  assert.match(home, /aria-label="Club areas"/); assert.match(home, /href="\/clubs"[^>]*>.*?All clubs/); assert.ok(active(home, "/clubs/7")); assert.match(home, /Leave club/);
  assert.doesNotMatch(home, /href="\/settings"|role="tablist"/, "general pages and tabs are not repeated");
  const contests = render("/clubs/7", "tab=contests", "student");
  assert.ok(active(contests, "/clubs/7?tab=contests")); assert.match(contests, /<h1[^>]*>Contests<\/h1>/); assert.doesNotMatch(contests, /Leave club|tab=members/);
  assert.ok(active(render("/clubs/7/students/3", "", "owner"), "/clubs/7?tab=students"));
  assert.match(render("/clubs", "", "student"), /aria-label="Training areas"/);
});

test("the problem pages use the full window, and clubs are cards with shortcuts", () => {
  assert.deepEqual(["/today", "/practice/c:4:A", "/dashboard", "/progress"].map(isWidePage), [true, true, false, false]);
  const html = (role: string) => { queryClient.clear(); queryClient.setQueryData(["/api/user"], { ...testUser, accountType: role === "owner" ? "faculty" : "student" });
    queryClient.setQueryData(["/api/codeforces/profile", testUser.id], null);
    queryClient.setQueryData(["/api/clubs"], [{ id: 7, name: "Test Club", role, lead: false, memberCount: 1 }]);
    const hook = (): [string, (to: string) => void] => ["/clubs", () => {}];
    return renderToStaticMarkup(createElement(Router, { hook, children: createElement(App) })); };
  const student = html("student"), owner = html("owner");
  assert.match(student, /href="\/clubs\/7"[^>]*>Test Club</); assert.match(student, />1 member</); assert.match(student, /aria-label="Assignments, Test Club"/);
  assert.match(student, /tab=mine/); assert.doesNotMatch(student, /tab=requests/); assert.match(owner, /tab=requests/);
});

test("student Home shows today's problems, contests with a register link, unfinished problems, news and one post", () => {
  const html = (p: string, data: Record<string, unknown>) => { queryClient.clear(); queryClient.setQueryData(["/api/user"], { ...testUser, accountType: "student" });
    for (const [key, value] of Object.entries(data)) queryClient.setQueryData(JSON.parse(key), value);
    const hook = (): [string, (to: string) => void] => [p, () => {}]; return renderToStaticMarkup(createElement(Router, { hook, children: createElement(App) })); };
  const soon = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const contest = { id: "codeforces:1", kind: "codeforces", title: "Round 1", startsAt: soon(5), endsAt: soon(7), url: "https://codeforces.com/contests/1", clubId: null, clubName: null };
  const feed = { contests: [contest, { ...contest, id: "club-contest:1", kind: "club-contest", title: "Friday race", url: null, clubId: 7, clubName: "Test Club" }], contestsLoading: false, practice: { activeDays30: 15, streak: 7, tags30: 4 },
    unfinished: [{ problemKey: "c:50:B", name: "Left over", rating: 1200, contest: "Round 50", triedAt: soon(-9), tries: 2 }], week: { solved: 5, days: 3, minutes: 40 }, previousWeek: { solved: 2, days: 3, minutes: 60 },
    news: [{ id: "link:1", kind: "link", clubId: 7, clubName: "Test Club", title: "Graph notes", at: soon(-3) }], wins: [{ kind: "rating", rating: 1010, contest: "Round 49", at: soon(-30) }] };
  const profile = { handle: "sam", rating: 1000, maxRating: 1010, historyComplete: true, lastSyncedAt: soon(-1), lastError: null, ratingHistory: [] };
  const page = html("/dashboard", { [JSON.stringify(["/api/home", zone])]: feed, [JSON.stringify(["/api/codeforces/profile", testUser.id])]: profile,
    '["/api/clubs"]': [{ id: 7, name: "Test Club", role: "student", lead: false, memberCount: 3 }],
    '["/api/blogs"]': { posts: [{ source: "cp-digest", title: "A post", url: "https://example.com/post", publishedAt: soon(-9), image: null }], sources: [] },
    [JSON.stringify(["/api/training/overview", testUser.id])]: { serverNow: soon(0), goal: { targetRating: 1400, deadline: "2099-01-01", dailyMinutes: 60, trainingDays: [0, 1, 2, 3, 4, 5, 6] }, profile: null, progress: null,
      today: { day: "2026-12-25", capacityMinutes: 60, generated: true, assignments: [{ id: 1, name: "First one", rating: 1000, plannedMinutes: 30, status: "completed", outcome: "solved" }, { id: 2, name: "Second one", rating: 1100, plannedMinutes: 30, status: "pending" }] } } });
  assert.match(page, /1 of 2 done/); assert.match(page, /First one/);
  assert.match(page, /href="https:\/\/codeforces\.com\/contests\/1"[^>]*aria-label="Register for Round 1/); assert.match(page, /href="\/clubs\/7\?tab=contests"/);
  assert.match(page, /href="\/practice\/c%3A50%3AB"/); assert.match(page, /3 more/); assert.match(page, /20 fewer/); assert.match(page, /href="\/clubs\/7\?tab=library"/); assert.match(page, /New best rating: 1010/); assert.match(page, /A post/);
  assert.match(page, />Gold II</); assert.match(page, /Week streak/); assert.match(page, /to Gold I</);
});

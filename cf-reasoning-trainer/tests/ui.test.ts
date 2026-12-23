import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import App from "../client/src/App";
import { queryClient } from "../client/src/lib/queryClient";
import { navigation } from "../client/src/lib/navigation";

const testUser = { id: 9271, username: "synthetic_user", name: "Synthetic User" };
function renderRoute(path: string, signedIn: boolean, coverage?: unknown) {
  queryClient.clear();
  queryClient.setQueryData(["/api/user"], signedIn ? testUser : null);
  if (signedIn) queryClient.setQueryData(["/api/codeforces/profile", testUser.id], null);
  if (signedIn) queryClient.setQueryData(["/api/training/overview", testUser.id], { serverNow: "2026-10-13T00:00:00Z", goal: null, profile: null, today: null, progress: null });
  if (signedIn && coverage) queryClient.setQueryData(["/api/reasoning/coverage", testUser.id], coverage);
  const hook = (): [string, (to: string) => void] => [path, () => {}];
  return renderToStaticMarkup(createElement(Router, { hook, children: createElement(App) }));
}

test("all seven primary routes render their real empty state and the same accessible navigation", () => {
  const headings = new Map([
    ["/dashboard", "Welcome, <span class=\"normal-case\">Synthetic User</span>"],
    ["/today", "Today&#x27;s Training"],
    ["/reasoning", "Reasoning Profile"],
    ["/clubs", "Clubs"],
    ["/sheets", "Sheets"],
    ["/progress", "Progress and History"],
    ["/settings", "Training Settings"],
  ]);
  assert.equal(navigation.length, 7);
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

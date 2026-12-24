// Leagues and badges on the club leaderboard, and the student's own league on Home.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Browser, testApi, testDatabase } from "./helpers";
import { BADGES, LEAGUES, earnedBadges, nextBadge, rankFor, statsScore, topBadges } from "../shared/leagues";

const stats = (activeDays30: number, streak: number, tags30: number) => ({ activeDays30, streak, tags30 });

test("leagues: nothing without practice, then a step up for every threshold, with Champion on top", () => {
  assert.equal(rankFor(0), null);
  assert.deepEqual([1, 79, 80, 159, 160, 449, 450, 549, 550, 5000].map(s => rankFor(s)!.label), ["Bronze III", "Bronze I", "Silver III", "Silver I", "Gold III", "Diamond I", "Crown III", "Crown I", "Champion", "Champion"]);
  const labels: string[] = [];
  for (let score = 1; score <= 600; score++) { const r = rankFor(score)!;
    if (labels.at(-1) !== r.label) labels.push(r.label);
    assert.ok(r.progress >= 0 && r.progress <= 1);
    if (r.next) { assert.ok(r.next.at > score); assert.equal(rankFor(r.next.at)!.label, r.next.label); } }
  assert.equal(labels.length, 6 * 3 + 1); assert.equal(new Set(labels).size, labels.length, "a higher score is never a lower league");
  assert.equal(rankFor(550)!.next, null);
  // One practice day is enough to enter; daily practice for a month with a broad mix reaches Crown.
  assert.equal(rankFor(statsScore(stats(1, 1, 0)))!.league.id, "bronze"); assert.equal(rankFor(statsScore(stats(30, 30, 12)))!.league.id, "crown");
});

test("badges: earned at the goal, one per kind in a row, and the closest one next", () => {
  assert.deepEqual(earnedBadges(stats(14, 6, 9)), []);
  assert.deepEqual(earnedBadges(stats(15, 7, 10)).map(b => b.id), ["streak-7", "regular", "explorer"]);
  assert.deepEqual(topBadges(stats(30, 120, 25)).map(b => b.id), ["streak-100", "always", "all-rounder"]);
  assert.deepEqual([nextBadge(stats(3, 6, 2))?.id, nextBadge(stats(3, 6, 2))?.have], ["streak-7", 6]);
  assert.equal(nextBadge(stats(30, 200, 40)), null);
  assert.equal(new Set(BADGES.map(b => b.id)).size, BADGES.length);
  const roles = ["#EC4899", "#FBBF24", "#4ADE80"];
  assert.ok(LEAGUES.every(l => !roles.includes(l.color)) && new Set(LEAGUES.map(l => l.color)).size === LEAGUES.length, "role colours stay reserved");
});

test("the board and Home agree, and a student off the board stays off it", { timeout: 120_000 }, async () => {
  const db = await testDatabase(); const { pool } = db.database; const api = await testApi(db.config, db.database);
  const person = async (type: "student" | "faculty" = "student") => { const b = new Browser(api.base, db.config.APP_ORIGIN); const { response } = await b.register(type); return { b, id: response.data.user.id as number }; };
  try {
    const owner = await person("faculty"), asha = await person(), ben = await person();
    const club = (await owner.b.request("POST", "/api/clubs", { name: "League Club" })).data.id;
    const { code } = (await owner.b.request("POST", `/api/clubs/${club}/invites`, {})).data;
    for (const p of [asha, ben]) { await p.b.request("POST", "/api/clubs/join", { code });
      const sheet = (await p.b.request("POST", "/api/sheets", { title: "S", sourceName: "x.csv", clubIds: [], rows: [1, 2, 3].map(n => ({ row: n, link: `https://example.com/${n}` })) })).data.id;
      await pool.query("insert into sheet_item_checks(item_id,user_id,checked_at) select id,$2,now()-(position-1)*interval '1 day' from sheet_items where sheet_id=$1", [sheet, p.id]); }
    await asha.b.request("PUT", `/api/clubs/${club}/world/leaderboard/me`, { on: true });
    const board = (await owner.b.request("GET", `/api/clubs/${club}/world/leaderboard`)).data;
    assert.deepEqual(board.rows.map((r: { userId: number }) => r.userId), [asha.id]);
    assert.ok(!JSON.stringify(board).includes("rating"));
    const mine = (await asha.b.request("GET", "/api/home?tz=UTC")).data.practice;
    assert.deepEqual(mine, { activeDays30: 3, streak: 3, tags30: 0 }); assert.equal(statsScore(mine), board.rows[0].score); assert.equal(rankFor(board.rows[0].score)!.label, "Bronze II");
    assert.deepEqual((await ben.b.request("GET", "/api/home?tz=UTC")).data.practice, mine, "Ben sees a league of his own without joining the board");
  } finally { await api.close(); await db.close(); }
});

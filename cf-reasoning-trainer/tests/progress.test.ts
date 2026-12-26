// The Progress page's on-track answer: its groups, the odds since the target was set, planned days, and privacy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Browser, testApi, testDatabase } from "./helpers";
import { TrackAnswer } from "../client/src/components/progress-track";
import { oddsText } from "../client/src/lib/goal-odds";
import { trackStatus, type GoalTrack } from "../shared/progress";

const ok = (chance: number) => ({ status: "ok" as const, rating: 1200, target: 1400, chance, days: 90, capped: false });
const track = (over: Partial<GoalTrack>): GoalTrack => ({ target: 1400, deadline: "2027-03-01", odds: ok(0.4), start: null, days: { planned: 4, kept: 3, extra: 0, since: "2026-12-01" }, contests30: 1, closer: null, later: null, ...over });
const html = (t: GoalTrack) => renderToStaticMarkup(createElement(TrackAnswer, { track: t, sample: true }));

test("the group always agrees with the words beside it", () => {
  assert.deepEqual([0.9, 0.5, 0.45, 0.44, 0.2, 0.15, 0.14, 0].map(c => trackStatus(ok(c))), ["on_track", "on_track", "on_track", "stretch", "stretch", "stretch", "unlikely", "unlikely"]);
  assert.equal(oddsText(0.45), "About 5 in 10"); assert.equal(oddsText(0.44), "About 4 in 10"); assert.equal(oddsText(0.15), "About 2 in 10");
  assert.deepEqual((["unrated", "inactive", "reached", "past", "too_far"] as const).map(status => trackStatus({ status })), ["unknown", "unknown", "reached", "past", "too_far"]);
});

test("the answer shows the change since the target was set, and other goals only when it is unlikely", () => {
  const rising = html(track({ start: { chance: 0.3, rating: 1150, at: "2026-11-01T00:00:00Z" } }));
  assert.match(rising, /Possible, but a stretch/); assert.match(rising, /About 3 in 10 when you set this goal, about 4 in 10 now/); assert.match(rising, /isn&#x27;t a promise/);
  assert.match(html(track({ start: { chance: 0.42, rating: 1190, at: "2026-11-01T00:00:00Z" } })), /and the same now/);
  const closer = { target: 1250, chance: 0.6 };
  assert.doesNotMatch(html(track({ closer })), /1250/); assert.match(html(track({ odds: ok(0.1), closer })), /1250<\/strong> by the same date: about 6 in 10/);
  assert.match(html(track({ odds: { status: "unrated" } })), /After your first rated contest/);
});

test("goal track: own data only, odds since the target was set, and planned days", { timeout: 120_000 }, async t => {
  const db = await testDatabase(); const { pool } = db.database; const api = await testApi(db.config, db.database);
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const goal = (targetRating: number, days: number, dailyMinutes = 60) => ({ targetRating, deadline: day(days), dailyMinutes, trainingDays: [0, 1, 2, 3, 4, 5, 6], intensity: "standard", focus: "balanced", progression: "adaptive", timeZone: "UTC" });
  try {
    const b = new Browser(api.base, db.config.APP_ORIGIN), { response } = await b.register("student"), id = response.data.user.id as number;
    const read = async () => (await b.request("GET", "/api/training/track")).data as GoalTrack;
    assert.equal(await read(), null, "no goal yet");
    const { rows: [profile] } = await pool.query("insert into user_cf_profiles(user_id,handle,handle_lower,active,rating) values($1,'track','track',true,1250) returning id", [id]);
    for (let i = 0; i < 8; i++) await pool.query(`insert into user_cf_rating_changes(profile_id,contest_id,contest_name,rank,old_rating,new_rating,rating_update_at) values($1,$2,'R',1,0,$3,now()-($4::int*interval '1 day'))`, [profile.id, 100 + i, 1110 + i * 20, 82 - i * 11]);
    assert.equal((await b.request("PUT", "/api/training/goal", goal(1400, 90))).status, 200);
    const fresh = await read();
    assert.equal(fresh.odds.status, "ok"); assert.equal(fresh.start, null, "nothing to compare in the first week"); assert.equal(fresh.contests30, 3);

    await t.test("the comparison uses only contests from before the target was set, and survives other edits", async () => {
      await pool.query("update training_goals set target_set_at=now()-interval '40 days' where user_id=$1", [id]);
      const later = await read();
      assert.equal(later.start!.rating, 1170); assert.ok(later.start!.chance !== (later.odds as { chance: number }).chance);
      await b.request("PUT", "/api/training/goal", goal(1400, 90, 45));
      assert.deepEqual((await read()).start, later.start, "changing the minutes keeps the date");
      await b.request("PUT", "/api/training/goal", goal(1450, 90));
      assert.equal((await read()).start, null, "a new target starts again");
    });
    await t.test("planned days: practice counts once a day, breaks aren't planned, today is not missed yet", async () => {
      await b.request("PUT", "/api/training/goal", goal(1400, 90));
      await pool.query("update training_goals set target_set_at=$2::timestamptz where user_id=$1", [id, `${day(-4)}T01:00:00Z`]);
      await pool.query("insert into training_day_overrides(user_id,day,minutes,kind) values($1,$2,0,'break')", [id, day(-3)]);
      const sheet = (await b.request("POST", "/api/sheets", { title: "S", sourceName: "x.csv", clubIds: [], rows: [1, 2, 3].map(n => ({ row: n, link: `https://example.com/${n}` })) })).data.id;
      // Two ticks two days ago, one on the break day.
      await pool.query("insert into sheet_item_checks(item_id,user_id,checked_at) select id,$2,(case when position=3 then $3 else $4 end)::timestamptz from sheet_items where sheet_id=$1", [sheet, id, `${day(-3)}T02:00:00Z`, `${day(-2)}T02:00:00Z`]);
      assert.deepEqual((await read()).days, { planned: 3, kept: 1, extra: 1, since: day(-4) });
    });
    await t.test("an unlikely target comes with goals that at least half of similar users reached", async () => {
      await b.request("PUT", "/api/training/goal", goal(1900, 40));
      const far = await read(); assert.equal(trackStatus(far.odds), "unlikely");
      if (far.closer) { assert.ok(far.closer.target < 1900 && far.closer.target > 1250 && far.closer.chance >= 0.45); }
      const near = (await b.request("GET", `/api/training/goal-odds?target=1300&deadline=${day(40)}`)).data;
      assert.equal(!!far.closer, near.chance >= 0.45, "a suggestion exists exactly when the nearest step is likely enough");
    });
    assert.equal((await new Browser(api.base, db.config.APP_ORIGIN).request("GET", "/api/training/track")).status, 401);
    const other = new Browser(api.base, db.config.APP_ORIGIN); await other.register("student");
    assert.equal((await other.request("GET", `/api/training/track?userId=${id}`)).data, null, "no way to read someone else's");
  } finally { await api.close(); await db.close(); }
});

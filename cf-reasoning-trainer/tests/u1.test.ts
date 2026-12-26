// U1 server additions: the caller's topic skills (D48), the public contact form (D54) and the
// consistency time zone fallback (outside voice F17).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Browser, testApi, testDatabase } from "./helpers";

test("U1: skill profile, contact form and consistency time zone", { timeout: 180_000 }, async t => {
  const fixture = await testDatabase(); const { pool } = fixture.database;
  const api = await testApi(fixture.config, fixture.database);
  const signedIn = async () => { const b = new Browser(api.base, fixture.config.APP_ORIGIN); const { response } = await b.register(); return { b, id: response.data.user.id as number }; };
  try {
    await t.test("skill: null without a handle, then the weakest topics with their evidence, whatever the recommender", async () => {
      const { b, id } = await signedIn();
      assert.equal((await b.request("GET", "/api/training/skill")).data, null);
      await pool.query(`insert into cf_problems(key,contest_id,problem_index,name,type,rating,in_problemset,url,tags) values
        ('c:10:A',10,'A','A','PROGRAMMING',900,true,'https://codeforces.com/problemset/problem/10/A','{dp}'),
        ('c:10:B',10,'B','B','PROGRAMMING',900,true,'https://codeforces.com/problemset/problem/10/B','{dp,implementation}'),
        ('c:10:C',10,'C','C','PROGRAMMING',900,true,'https://codeforces.com/problemset/problem/10/C','{dp}'),
        ('c:10:D',10,'D','D','PROGRAMMING',900,true,'https://codeforces.com/problemset/problem/10/D','{math}')`);
      const { rows: [profile] } = await pool.query(`insert into user_cf_profiles(user_id,handle,handle_lower,active,rating) values($1,'sam','sam',true,1000) returning id`, [id]);
      let sid = 1;
      for (const [key, verdict] of [["c:10:A", "WRONG_ANSWER"], ["c:10:B", "WRONG_ANSWER"], ["c:10:C", "WRONG_ANSWER"], ["c:10:D", "OK"]])
        await pool.query(`insert into user_cf_submissions(profile_id,submission_id,problem_key,contest_id,problem_contest_id,problem_index,problem_name,problem_rating,problem_type,created_at,participant_type,verdict,language,testset,passed_test_count,time_consumed_millis,memory_consumed_bytes)
          values($1,$2,$3,10,10,'A','x',900,'PROGRAMMING',now()-($5::int * interval '1 day'),'PRACTICE',$4,'C++17','TESTS',1,15,1024)`, [profile.id, sid, key, verdict, sid++]);
      const skill = (await b.request("GET", "/api/training/skill")).data;
      assert.equal(skill.rating, 1000);
      assert.equal(skill.attempts, 4);
      assert.equal(skill.weakest[0].tag, "dp", "three failed dp attempts make dp the weakest");
      assert.equal(skill.weakest[0].evidence, "own");
      assert(skill.weakest.every((w: { tag: string }) => w.tag !== "implementation"), "broad tags are never a focus suggestion");
      assert(skill.weakest[0].skill < skill.rating && skill.weakest[0].skill > skill.rating - 50, "topic levels stay near the rating");
      assert.equal(skill.tags[0].tag, "dp"); assert.equal("overall" in skill, false, "the untrustworthy personal total isn't sent");
      const anon = new Browser(api.base, fixture.config.APP_ORIGIN);
      assert.equal((await anon.request("GET", "/api/training/skill")).status, 401);
    });

    await t.test("goal odds: the caller's own recent rating only, with a reason when there is no estimate", async () => {
      const { b, id } = await signedIn();
      const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
      const odds = async (target: number, days: number) => (await b.request("GET", `/api/training/goal-odds?target=${target}&deadline=${day(days)}`)).data;
      assert.deepEqual(await odds(1400, 90), { status: "unrated" });
      const { rows: [profile] } = await pool.query(`insert into user_cf_profiles(user_id,handle,handle_lower,active,rating) values($1,'odds','odds',true,1250) returning id`, [id]);
      const contest = (n: number, rating: number, ago: number) => pool.query(`insert into user_cf_rating_changes(profile_id,contest_id,contest_name,rank,old_rating,new_rating,rating_update_at)
        values($1,$2,'R',1,0,$3,now()-($4::int * interval '1 day'))`, [profile.id, n, rating, ago]);
      await contest(1, 1100, 300);
      assert.deepEqual(await odds(1400, 90), { status: "inactive" });
      for (let i = 0; i < 8; i++) await contest(2 + i, 1180 + i * 10, 80 - i * 10);
      const [near, far, long, year] = [await odds(1300, 90), await odds(1600, 90), await odds(1300, 170), await odds(1300, 900)];
      assert.equal(near.status, "ok"); assert.equal(near.rating, 1250);
      assert(near.chance > far.chance && long.chance > near.chance, "closer targets and later dates have better odds");
      assert.equal(near.capped, false); assert.equal(year.capped, true); assert.equal(year.days, 180, "nothing is shown past the longest period that passed its test");
      assert.deepEqual(await odds(1200, 90), { status: "reached" });
      assert.deepEqual(await odds(2300, 90), { status: "too_far" });
      assert.deepEqual(await odds(1400, -3), { status: "past" });
      assert.equal((await b.request("GET", "/api/training/goal-odds?target=1400&deadline=soon")).status, 400);
      assert.equal((await b.request("GET", `/api/training/goal-odds?target=1400&deadline=${day(90)}&userId=1`)).status, 400, "no way to ask about someone else");
      assert.equal((await new Browser(api.base, fixture.config.APP_ORIGIN).request("GET", `/api/training/goal-odds?target=1400&deadline=${day(90)}`)).status, 401);
    });

    await t.test("contact: stores valid messages, drops honeypot bots silently, validates and rate-limits", async () => {
      const visitor = new Browser(api.base, fixture.config.APP_ORIGIN);
      await visitor.prepare(); // the page fetches its CSRF token first, signed in or not
      const message = { name: "Asha Rao", email: "asha@example.invalid", role: "club_owner", organization: "Greenwood High", message: "We'd like to try this with our club of 30 students." };
      assert.equal((await visitor.request("POST", "/api/contact", message)).status, 201);
      assert.equal((await visitor.request("POST", "/api/contact", { ...message, website: "http://spam.example" })).status, 201);
      const bad = await visitor.request("POST", "/api/contact", { ...message, email: "not-an-email" });
      assert.equal(bad.status, 400); assert.match(bad.data.message, /valid email/);
      assert.equal((await visitor.request("POST", "/api/contact", { ...message, role: "admin" })).status, 400);
      assert.equal((await visitor.request("POST", "/api/contact", { ...message, extra: 1 })).status, 400);
      const { rows } = await pool.query("select name,role,organization,user_id from contact_messages");
      assert.deepEqual(rows, [{ name: "Asha Rao", role: "club_owner", organization: "Greenwood High", user_id: null }], "the honeypot message is not stored");
      // Every attempt counts, rejected ones included, so a bot can't probe the validator for free.
      assert.equal((await visitor.request("POST", "/api/contact", message)).status, 429, "the sixth attempt within the hour is refused");
    });

    await t.test("consistency: the browser time zone applies only without a goal; bad zones are ignored", async () => {
      const { b, id } = await signedIn();
      assert.equal((await b.request("GET", "/api/sheets/consistency?tz=Asia%2FKolkata")).data.timeZone, "Asia/Kolkata");
      assert.equal((await b.request("GET", "/api/sheets/consistency?tz=Not%2FAZone")).data.timeZone, "UTC");
      await pool.query(`insert into training_goals(user_id,target_rating,deadline,daily_minutes,training_days,intensity,focus,progression,time_zone)
        values($1,1400,'2027-06-01',60,'[1,2,3,4,5]','standard','balanced','adaptive','Europe/Paris')`, [id]);
      assert.equal((await b.request("GET", "/api/sheets/consistency?tz=Asia%2FKolkata")).data.timeZone, "Europe/Paris", "the goal's zone wins");
    });
  } finally { await api.close(); await fixture.close(); }
});

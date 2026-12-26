// C13 club announcements: who may post, who is told, and what other clubs can see.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Browser, testApi, testDatabase } from "./helpers";
import { ANNOUNCEMENT_LIMITS, announcementInput, linkParts, splitAnnouncements, type Announcement, type ClubAnnouncements, type UnreadAnnouncement } from "../shared/announcements";
import type { CodeforcesClient } from "../server/codeforces/client";

const item = (id: number, over: Partial<Announcement> = {}): Announcement => ({ id, title: `A${id}`, body: null, topUntil: null, postedBy: null, createdAt: "", edited: false, isNew: false, ...over });

test("the top holds the newest few that haven't run out, and never hides a new one", () => {
  const now = Date.parse("2026-12-26T12:00:00Z"), old = "2026-12-25T12:00:00Z", later = "2026-12-27T12:00:00Z";
  const ids = (items: Announcement[]) => { const { top, earlier } = splitAnnouncements(items, now); return [top.map(a => a.id), earlier.map(a => a.id)]; };
  assert.deepEqual(ids([item(5), item(4, { topUntil: old }), item(3, { topUntil: later }), item(2), item(1)]), [[5, 3, 2], [4, 1]]);
  assert.deepEqual(ids([5, 4, 3, 2, 1].map(n => item(n, { isNew: n > 1 }))), [[5, 4, 3, 2], [1]]);
});

test("web addresses in the text become links; nothing else does", () => {
  const links = (text: string) => linkParts(text).filter(p => p.url).map(p => p.url);
  assert.deepEqual(links("Join (https://meet.example/abc), then http://a.example/x?y=1."), ["https://meet.example/abc", "http://a.example/x?y=1"]);
  assert.deepEqual(links("javascript:alert(1) www.example.com https://drive.google.com@evil.example/x"), []);
  const text = "Read https://a.example/ first.\nThen come."; assert.equal(linkParts(text).map(p => p.text).join(""), text);
});

test("a title is required, and blank details are stored as none", () => {
  assert.equal(announcementInput.safeParse({ title: "  " }).success, false);
  assert.equal(announcementInput.safeParse({ title: "x", topUntil: "Saturday" }).success, false);
  assert.deepEqual(announcementInput.parse({ title: " Contest ", body: " " }), { title: "Contest", body: null, topUntil: null });
});

test("club announcements: staff and leads post, members are told once, other clubs see nothing", { timeout: 120_000 }, async t => {
  const db = await testDatabase(); const { pool } = db.database;
  const api = await testApi(db.config, db.database, {} as unknown as CodeforcesClient);
  const person = async (type: "student" | "faculty" = "student") => { const b = new Browser(api.base, db.config.APP_ORIGIN); const { response } = await b.register(type); return { b, id: response.data.user.id as number }; };
  type Person = Awaited<ReturnType<typeof person>>;
  try {
    const owner = await person("faculty"), mentor = await person("faculty"), lead = await person(), student = await person(), late = await person(), outsider = await person("faculty");
    const club = (await owner.b.request("POST", "/api/clubs", { name: "News Club" })).data;
    const join = async (p: Person, role: "mentor" | "student") => {
      const invite = (await owner.b.request("POST", `/api/clubs/${club.id}/invites`, { role })).data;
      assert.equal((await p.b.request("POST", "/api/clubs/join", { code: invite.code })).status, 200);
    };
    await join(mentor, "mentor"); await join(lead, "student"); await join(student, "student");
    assert.equal((await owner.b.request("PUT", `/api/clubs/${club.id}/members/${lead.id}/lead`, { lead: true })).status, 200);
    const base = `/api/clubs/${club.id}/announcements`, post = { title: "Contest Saturday, 6 pm", body: "Lab 3" };
    const read = async (p: Person) => (await p.b.request("GET", base)).data as ClubAnnouncements;
    const unread = async (p: Person) => ((await p.b.request("GET", "/api/clubs/announcements/unread")).data as UnreadAnnouncement[]).map(a => a.title);

    await t.test("each editor posts, edits and deletes; a student and an outsider can't", async () => {
      for (const p of [owner, mentor, lead]) {
        assert.equal((await read(p)).canEdit, true);
        const made = await p.b.request("POST", base, post); assert.equal(made.status, 201);
        assert.equal((await p.b.request("PUT", `${base}/${made.data.id}`, { title: "Moved to Sunday", body: "" })).status, 200);
        const [seen] = (await read(student)).items; assert.deepEqual([seen.title, seen.body, seen.edited], ["Moved to Sunday", null, true]); assert.ok(seen.postedBy);
        for (const [who, status] of [[student, 403], [outsider, 404]] as const) {
          assert.equal((await who.b.request("POST", base, post)).status, status);
          assert.equal((await who.b.request("PUT", `${base}/${made.data.id}`, post)).status, status);
          assert.equal((await who.b.request("DELETE", `${base}/${made.data.id}`)).status, status);
        }
        assert.equal((await p.b.request("DELETE", `${base}/${made.data.id}`)).status, 200);
        assert.equal((await p.b.request("DELETE", `${base}/${made.data.id}`)).status, 404);
      }
      assert.equal((await read(student)).canEdit, false);
      assert.equal((await outsider.b.request("GET", base)).status, 404);
      for (const path of [base, "/api/clubs/announcements/unread"]) assert.equal((await fetch(`${api.base}${path}`)).status, 401);
    });

    const first = (await lead.b.request("POST", base, post)).data.id as number;
    await t.test("every member but the author is told until they have been shown it", async () => {
      for (const p of [owner, mentor, student]) assert.deepEqual(await unread(p), [post.title]);
      assert.deepEqual([await unread(lead), await unread(outsider)], [[], []]);
      assert.deepEqual((await read(student)).items.map(a => a.isNew), [true]);
      const second = (await mentor.b.request("POST", base, { title: "Room change" })).data.id as number;
      // Seeing the first one doesn't hide one posted a moment later.
      assert.equal((await student.b.request("POST", `${base}/seen`, { id: first })).status, 200);
      assert.deepEqual(await unread(student), ["Room change"]);
      await student.b.request("POST", `${base}/seen`, { id: second }); await student.b.request("POST", `${base}/seen`, { id: first });
      assert.deepEqual(await unread(student), [], "the mark never moves back");
      assert.equal((await unread(owner)).length, 2, "one member's mark doesn't touch another's");
      await mentor.b.request("PUT", `${base}/${second}`, { title: "Room change: Lab 5" });
      assert.deepEqual(await unread(student), [], "an edit doesn't notify again");
      await student.b.request("POST", `${base}/seen`, { id: 2147483647 });
      await mentor.b.request("POST", base, { title: "Third" });
      assert.deepEqual(await unread(student), ["Third"], "a made-up number can't silence later ones");
    });

    await t.test("one that has run out isn't new, and someone who joins later isn't told about old ones", async () => {
      await mentor.b.request("POST", base, { title: "Yesterday", topUntil: "2020-01-01T00:00:00.000Z" });
      assert.deepEqual(await unread(student), ["Third"]);
      await join(late, "student");
      assert.deepEqual(await unread(late), []); assert.equal((await read(late)).items.length, 4, "but can still read them");
    });

    await t.test("another club can't change these or use their numbers", async () => {
      const other = (await outsider.b.request("POST", "/api/clubs", { name: "Other" })).data, theirs = `/api/clubs/${other.id}/announcements`;
      assert.deepEqual((await outsider.b.request("GET", theirs)).data.items, []);
      assert.equal((await outsider.b.request("PUT", `${theirs}/${first}`, post)).status, 404);
      assert.equal((await outsider.b.request("DELETE", `${theirs}/${first}`)).status, 404);
      await outsider.b.request("POST", `${theirs}/seen`, { id: first });
      const { rows: [mark] } = await pool.query("select announcement_seen_id as n from club_memberships where club_id=$1 and user_id=$2", [other.id, outsider.id]); assert.equal(mark.n, 0);
    });

    await t.test("leaving ends access, and the author's name goes but the announcement stays", async () => {
      assert.equal((await owner.b.request("DELETE", `/api/clubs/${club.id}/members/${lead.id}`)).status, 200);
      assert.equal((await lead.b.request("GET", base)).status, 404); assert.deepEqual(await unread(lead), []);
      assert.equal((await read(student)).items.find(a => a.id === first)!.postedBy, null);
    });

    await t.test("a full club has to delete old ones first", async () => {
      await pool.query("insert into club_announcements(club_id,title) select $1,'Old' from generate_series(1,$2::int)", [club.id, ANNOUNCEMENT_LIMITS.perClub]);
      assert.equal((await owner.b.request("POST", base, post)).status, 409);
    });
  } finally { await api.close(); await db.close(); }
});

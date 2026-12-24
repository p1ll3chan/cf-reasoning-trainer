// C10 club library: which links are accepted, who may edit, and what each club can see.
import { RESOURCES } from "../shared/resources";
import { focusFirst, suggestionLink } from "../shared/library";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Browser, testApi, testDatabase } from "./helpers";
import { clubLinkInput, filterLinks, libraryTopics, linkSite, webLink, type ClubLink } from "../shared/library";
import type { CodeforcesClient } from "../server/codeforces/client";

test("links: only plain web addresses are accepted", () => {
  assert.equal(webLink("  https://Drive.Google.com/file/d/1?usp=sharing "), "https://drive.google.com/file/d/1?usp=sharing");
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "drive.google.com/x", "", "https://drive.google.com@evil.example/x"]) assert.equal(webLink(bad), null, bad);
  assert.equal(linkSite("https://www.youtube.com/watch?v=1"), "youtube.com");
  // Checked in its saved form: é becomes six characters.
  assert.equal(clubLinkInput.safeParse({ title: "x", url: `https://a.example/${"é".repeat(200)}` }).success, false);
});

test("topics ignore capitals; search matches every word across title, topic, note and site", () => {
  const link = (id: number, title: string, topic: string | null, note: string | null = null): ClubLink => ({ id, title, topic, note, url: "https://youtube.com/x", addedBy: null, createdAt: "" });
  const links = [link(1, "Knapsack", "DP"), link(2, "Segment trees", "Data structures", "Read before Friday"), link(3, "Digit tricks", "dp"), link(4, "Welcome", null)];
  assert.deepEqual(libraryTopics(links), ["Data structures", "DP"]);
  const ids = (topic: string | null, search: string) => filterLinks(links, topic, search).map(l => l.id);
  assert.deepEqual(ids("DP", ""), [1, 3]); assert.deepEqual(ids(null, "  friday SEGMENT"), [2]);
  assert.deepEqual(ids("DP", "segment"), []); assert.equal(ids(null, "youtube").length, 4);
});

test("club library: mentors, owners and club leads edit; students read; other clubs see nothing", { timeout: 120_000 }, async t => {
  const db = await testDatabase(); const { pool } = db.database;
  const api = await testApi(db.config, db.database, {} as unknown as CodeforcesClient);
  const person = async (type: "student" | "faculty" = "student") => { const b = new Browser(api.base, db.config.APP_ORIGIN); const { response } = await b.register(type); return { b, id: response.data.user.id as number }; };
  try {
    const owner = await person("faculty"), mentor = await person("faculty"), lead = await person(), student = await person(), outsider = await person("faculty");
    const club = (await owner.b.request("POST", "/api/clubs", { name: "Library Club" })).data;
    for (const [p, role] of [[mentor, "mentor"], [lead, "student"], [student, "student"]] as const) {
      const invite = (await owner.b.request("POST", `/api/clubs/${club.id}/invites`, { role })).data;
      assert.equal((await p.b.request("POST", "/api/clubs/join", { code: invite.code })).status, 200);
    }
    assert.equal((await owner.b.request("PUT", `/api/clubs/${club.id}/members/${lead.id}/lead`, { lead: true })).status, 200);
    const base = `/api/clubs/${club.id}/library`, link = { title: "Tree notes", url: "https://drive.google.com/file/d/1", topic: "Trees", note: "Read first" };
    const read = async (p = student) => (await p.b.request("GET", base)).data as { canEdit: boolean; links: ClubLink[] };

    await t.test("each editor adds, edits and deletes", async () => {
      for (const p of [owner, mentor, lead]) {
        assert.equal((await read(p)).canEdit, true);
        const made = await p.b.request("POST", base, link); assert.equal(made.status, 201);
        assert.equal((await p.b.request("PUT", `${base}/${made.data.id}`, { ...link, title: "Renamed", topic: "", note: " " })).status, 200);
        const [seen] = (await read()).links;
        assert.deepEqual([seen.title, seen.url, seen.topic, seen.note], ["Renamed", link.url, null, null]); assert.ok(seen.addedBy);
        assert.equal((await p.b.request("DELETE", `${base}/${made.data.id}`)).status, 200);
        assert.equal((await p.b.request("DELETE", `${base}/${made.data.id}`)).status, 404);
      }
    });

    const id = (await mentor.b.request("POST", base, link)).data.id as number;
    await t.test("a student reads but can't change; outsiders and signed-out visitors get nothing", async () => {
      const seen = await read(); assert.equal(seen.canEdit, false); assert.equal(seen.links.length, 1);
      assert.equal((await student.b.request("POST", base, { ...link, url: "https://example.com/" })).status, 403);
      assert.equal((await student.b.request("PUT", `${base}/${id}`, link)).status, 403);
      assert.equal((await student.b.request("DELETE", `${base}/${id}`)).status, 403);
      assert.equal((await outsider.b.request("GET", base)).status, 404);
      assert.equal((await outsider.b.request("POST", base, link)).status, 404);
      assert.equal((await fetch(`${api.base}${base}`)).status, 401);
    });

    await t.test("another club can't see or change this club's links, but may add the same one", async () => {
      const other = (await outsider.b.request("POST", "/api/clubs", { name: "Other" })).data, theirs = `/api/clubs/${other.id}/library`;
      assert.deepEqual((await outsider.b.request("GET", theirs)).data.links, []);
      assert.equal((await outsider.b.request("PUT", `${theirs}/${id}`, link)).status, 404);
      assert.equal((await outsider.b.request("DELETE", `${theirs}/${id}`)).status, 404);
      assert.equal((await outsider.b.request("POST", theirs, link)).status, 201);
    });

    await t.test("the same link twice and bad input are refused with a reason", async () => {
      const again = await owner.b.request("POST", base, { ...link, title: "Copy" }); assert.equal(again.status, 409); assert.match(again.data.message, /already in the library/);
      const second = (await owner.b.request("POST", base, { ...link, url: "https://example.com/b" })).data.id;
      assert.equal((await owner.b.request("PUT", `${base}/${second}`, link)).status, 409);
      for (const [bad, message] of [[{ url: "javascript:alert(1)" }, /https/], [{ title: " " }, /title/], [{ note: "x".repeat(301) }, /note/], [{ topic: "x".repeat(41) }, /topic/]] as const) {
        const r = await owner.b.request("POST", base, { ...link, ...bad }); assert.equal(r.status, 400); assert.match(r.data.message, message);
      }
    });

    await t.test("a full library refuses more links", async () => {
      await pool.query("insert into club_links(club_id,title,url) select $1,'x','https://example.com/n/'||n from generate_series(1,498) n", [club.id]);
      assert.match((await owner.b.request("POST", base, { ...link, url: "https://example.com/one-more" })).data.message, /500 links/);
    });

    await t.test("links stay when their author leaves, without the name; a former lead can't edit", async () => {
      assert.equal((await mentor.b.request("POST", `/api/clubs/${club.id}/leave`)).status, 200);
      const kept = (await read()).links.find(l => l.id === id); assert.ok(kept); assert.equal(kept.addedBy, null);
      await owner.b.request("PUT", `/api/clubs/${club.id}/members/${lead.id}/lead`, { lead: false });
      assert.equal((await lead.b.request("DELETE", `${base}/${id}`)).status, 403);
    });
  } finally { await api.close(); await db.close(); }
});

test("every built-in suggestion can be saved as a library link, and focus topics come first", () => {
  for (const r of RESOURCES) { const link = suggestionLink(r); const saved = clubLinkInput.parse(link); assert.equal(saved.url, link.url, `${r.id} is recognised once saved`); assert.ok(saved.topic && saved.note); }
  const handbook = RESOURCES.find(r => r.id === "cses-handbook")!;
  assert.equal(suggestionLink(handbook, ["dp"]).topic, "dp"); assert.equal(suggestionLink(handbook, ["flows"]).topic, handbook.topics[0]);
  const link = (id: number, topic: string | null) => ({ id, topic, title: "t", url: "https://a.example/", note: null, addedBy: null, createdAt: "" });
  assert.deepEqual(focusFirst([link(1, null), link(2, "Graphs"), link(3, "DP"), link(4, "dp")], ["dp"]).map(l => l.id), [3, 4, 1, 2]);
});

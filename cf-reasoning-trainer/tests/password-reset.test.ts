import test from "node:test";
import assert from "node:assert/strict";
import { createServer, connect } from "node:net";
import { createSmtpMailer, type Mail } from "../server/mail";
import { readConfig } from "../server/config";
import { ACCOUNT_DAILY } from "../server/services/password-reset.service";
import { Browser, testApi, testDatabase } from "./helpers";

const NEW = "a-brand-new-password-1", settle = async (check: () => boolean) => { for (let i = 0; i < 200 && !check(); i++) await new Promise(r => setTimeout(r, 10)); };

test("password reset: single-use link, no account hints, every device signed out", { timeout: 120_000 }, async t => {
  const db = await testDatabase(), { pool } = db.database, mails: Mail[] = [];
  let broken = false;
  const api = await testApi(db.config, db.database, undefined, undefined, undefined, undefined, async mail => { if (broken) throw new Error("mail_refused_step_2_535"); mails.push(mail); });
  const open = async () => { const b = new Browser(api.base, db.config.APP_ORIGIN); await b.prepare(); return b; };
  const ask = (b: Browser, email: string) => b.request("POST", "/api/password/forgot", { email });
  const tokenOf = (mail: Mail) => /\/reset-password#([A-Za-z0-9_-]{43})\n/.exec(mail.text)![1];
  const reset = async (token: string, password = NEW) => (await open()).request("POST", "/api/password/reset", { token, password });
  try {
    const owner = await open(), { input } = await owner.register("faculty"), other = await open(), { input: otherInput } = await other.register();
    const login = async (password: string) => (await open()).request("POST", "/api/login", { username: input.username, password });
    const second = await open(); assert.equal((await second.request("POST", "/api/login", { username: input.username, password: input.password })).status, 200);

    await t.test("known and unknown addresses get the same answer; only the known one gets an email", async () => {
      const unknown = await ask(await open(), "nobody@example.invalid"), known = await ask(await open(), ` ${input.email.toUpperCase()} `);
      assert.deepEqual([unknown.status, unknown.data], [202, { ok: true }]); assert.deepEqual([known.status, known.data], [202, { ok: true }]);
      await settle(() => mails.length === 1); assert.equal(mails.length, 1);
      assert.equal(mails[0].to, input.email); assert.ok(mails[0].text.includes(input.username) && mails[0].text.includes(`${db.config.APP_ORIGIN}/reset-password#`));
      const { rows } = await pool.query("select token_hash from password_resets"); assert.equal(rows.length, 1); assert.notEqual(rows[0].token_hash, tokenOf(mails[0]), "only a hash is stored");
      assert.doesNotMatch(JSON.stringify(api.logs), /@example/);
    });
    await t.test("a weak password or a wrong link changes nothing", async () => {
      assert.equal((await reset(tokenOf(mails[0]), "short")).status, 400);
      assert.equal((await reset("x".repeat(43))).status, 400);
      assert.equal((await login(input.password)).status, 200, "the old password still works");
    });
    await t.test("of two uses at once only one succeeds; old password and all sessions end, other accounts are untouched", async () => {
      await ask(await open(), input.email); await settle(() => mails.length === 2);
      assert.equal((await second.request("GET", "/api/user")).status, 200);
      const both = await Promise.all([reset(tokenOf(mails[0])), reset(tokenOf(mails[0]))]);
      assert.deepEqual(both.map(r => r.status).sort(), [200, 400]);
      assert.deepEqual(both.find(r => r.status === 200)!.data, { username: input.username, accountType: "faculty" });
      assert.equal((await reset(tokenOf(mails[1]))).status, 400, "the account's other link stopped working");
      for (const b of [owner, second]) assert.equal((await b.request("GET", "/api/user")).status, 401, "signed out at once, despite the session cache");
      assert.equal((await other.request("GET", "/api/user")).status, 200);
      assert.equal((await login(input.password)).status, 401);
      const fresh = await open(); assert.equal((await fresh.request("POST", "/api/login", { username: input.username, password: NEW })).status, 200);
      assert.equal((await fresh.request("GET", "/api/user")).status, 200, "a new sign-in works straight away");
      await settle(() => mails.length === 3); assert.match(mails[2].subject, /was changed/);
    });
    await t.test("an expired link is refused", async () => {
      await ask(await open(), otherInput.email); await settle(() => mails.length === 4);
      await pool.query("update password_resets set expires_at=now() - interval '1 second' where used_at is null");
      assert.equal((await reset(tokenOf(mails[3]))).status, 400);
    });
    await t.test("an account gets at most five emails a day, even when asked for in parallel", async () => {
      await Promise.all(Array.from({ length: 8 }, async () => ask(await open(), otherInput.email)));
      await new Promise(r => setTimeout(r, 500));
      assert.equal(mails.filter(m => m.to === otherInput.email).length, ACCOUNT_DAILY);
    });
    await t.test("a mail failure isn't shown to the visitor", async () => {
      await pool.query("update password_resets set created_at=now() - interval '2 days'"); broken = true;
      assert.equal((await ask(await open(), otherInput.email)).status, 202); broken = false;
    });
    await t.test("one address is limited", async () => {
      let last = 0; for (let i = 0; i < 31; i++) last = (await ask(other, "nobody@example.invalid")).status;
      assert.equal(last, 429);
    });
    await t.test("without email settings the page says so", async () => {
      const off = await testApi(db.config, db.database), b = new Browser(off.base, db.config.APP_ORIGIN); await b.prepare();
      try { const r = await ask(b, input.email); assert.equal(r.status, 503); assert.match(r.data.message, /contact page/); } finally { await off.close(); }
    });
  } finally { await api.close(); await db.close(); }
});

test("SMTP: sends one well-formed message, refuses bad input and reports failures without personal data", { timeout: 60_000 }, async () => {
  let replies: Record<string, string> = {}; const seen: string[] = [];
  const server = createServer(socket => {
    let data = false, buffer = ""; socket.setEncoding("utf8"); socket.on("error", () => {}); socket.write("220 test ready\r\n");
    socket.on("data", chunk => { buffer += chunk; for (let end; (end = buffer.indexOf("\r\n")) >= 0;) {
      const line = buffer.slice(0, end); buffer = buffer.slice(end + 2); seen.push(line);
      if (data) { if (line === ".") { data = false; socket.write("250 queued\r\n"); } continue; }
      const verb = line.split(" ")[0];
      if (verb === "DATA") data = true;
      socket.write(replies[verb] ?? ({ EHLO: "250-test\r\n250-SIZE 1000\r\n250 AUTH PLAIN\r\n", AUTH: "235 ok\r\n", DATA: "354 go\r\n", QUIT: "221 bye\r\n" } as Record<string, string>)[verb] ?? "250 ok\r\n");
    } });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve)); const port = (server.address() as { port: number }).port;
  const send = createSmtpMailer({ host: "127.0.0.1", port, user: "sender", password: "synthetic", from: "sender@example.invalid", fromName: "mycpteam" }, () => connect(port, "127.0.0.1"));
  try {
    await send({ to: "a@example.invalid", subject: "Hello", text: "first\n.hidden dot\nlast" });
    assert.ok(seen.includes(`AUTH PLAIN ${Buffer.from("\0sender\0synthetic").toString("base64")}`));
    for (const line of ["MAIL FROM:<sender@example.invalid>", "RCPT TO:<a@example.invalid>", "From: mycpteam <sender@example.invalid>", "Subject: Hello", "..hidden dot", "last"]) assert.ok(seen.includes(line), line);
    const count = seen.length;
    for (const to of ["a@example.invalid\r\nRCPT TO:<b@example.invalid>", "a@example.invalid>", "a b@example.invalid"]) await assert.rejects(send({ to, subject: "x", text: "x" }), /mail_invalid/);
    await assert.rejects(send({ to: "a@example.invalid", subject: "x\r\nBcc: b@example.invalid", text: "x" }), /mail_invalid/);
    assert.equal(seen.length, count, "nothing was sent");
    replies = { RCPT: "550 no such user a@example.invalid\r\n" };
    await assert.rejects(send({ to: "a@example.invalid", subject: "x", text: "x" }), (e: Error) => e.message === "mail_refused_step_4_550");
    replies = { AUTH: "535 bad\r\n" }; await assert.rejects(send({ to: "a@example.invalid", subject: "x", text: "x" }), /mail_refused_step_2_535/);
  } finally { server.close(); }
});

test("email settings are all or nothing, and empty lines mean off", () => {
  const base = { NODE_ENV: "test", APP_ORIGIN: "http://127.0.0.1:5000", DATABASE_URL: "postgresql://u:p@127.0.0.1:5432/d", DATABASE_ID: "3f0c8a52-6f0e-4f53-9a53-0d8a3f6f1c11", SESSION_SECRET: "k".repeat(48) };
  assert.equal(readConfig({ ...base, SMTP_HOST: "", SMTP_USER: "", SMTP_PASSWORD: "", MAIL_FROM: "" }).SMTP_HOST, undefined);
  assert.throws(() => readConfig({ ...base, SMTP_HOST: "smtp.example.invalid" }), /SMTP_USER/);
  assert.equal(readConfig({ ...base, SMTP_HOST: "smtp.example.invalid", SMTP_USER: "a@example.invalid", SMTP_PASSWORD: "x" }).SMTP_PORT, 465);
});

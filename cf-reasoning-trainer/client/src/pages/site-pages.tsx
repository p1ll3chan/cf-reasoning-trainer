// About, Contact, Privacy and Terms (U1 D49, D53, D54). Every statement here describes what the app actually does.
import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "wouter";
import { useMutation } from "@tanstack/react-query";
import SiteLayout, { usePageTitle } from "@/components/site-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiRequest } from "@/lib/queryClient";
import { BRAND } from "@shared/brand";
import { CONTACT_LIMITS, CONTACT_ROLES, type ContactRole } from "@shared/contact";

function PageShell({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  usePageTitle(`${title} · ${BRAND.name}`);
  return <SiteLayout>
    <div className="hero-ink border-b-[3px] border-foreground"><div className="mx-auto max-w-[1100px] space-y-4 px-4 py-12">
      <h1 className="sticker-settle inline-block -rotate-[1.5deg] bg-primary px-4 py-1.5 text-4xl text-foreground shadow-[6px_6px_0_hsl(var(--background))] sm:text-5xl">{title}</h1>
      <p className="font-mono text-sm opacity-80">// {sub}</p></div></div>
    <div className="mx-auto max-w-[1100px] px-4 py-12">{children}</div>
  </SiteLayout>;
}

function Prose({ children }: { children: ReactNode }) {
  return <div className="max-w-[70ch] space-y-5 text-[17px] leading-7 [&_h2]:pt-4 [&_h2]:text-2xl [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1">{children}</div>;
}

export function AboutPage() {
  return <PageShell title="About" sub="why this exists">
    <Prose>
      <p>{BRAND.name} started inside a college competitive programming club. Running a club means a dozen spreadsheets, a group chat, and no clear view of who is stuck. Practising alone means guessing which problem to try next.</p>
      <p>So we built one place for both. Students get a daily plan sized to their time and pitched at their level. Mentors get the view a coach needs: who practised, who is stuck, and on what.</p>
      <h2>How it works with Codeforces</h2>
      <ul>
        <li>You connect your public Codeforces handle. We never ask for your Codeforces password.</li>
        <li>We read public data through the Codeforces API: your rating history and submissions.</li>
        <li>Problem statements stay on Codeforces. We link to them and never copy them.</li>
        <li>We're an independent project, not affiliated with Codeforces.</li>
      </ul>
      <h2>What we believe</h2>
      <ul>
        <li><b>Effort over promises.</b> We show your streaks, solves and skill estimates with the evidence behind them. We never promise a rating.</li>
        <li><b>Private by default.</b> Your notes, timer and personal sheets are yours. Club mentors see only what the club needs, and only while you're a member.</li>
      </ul>
      <p><Link href="/contact" className="text-primary">Get in touch</Link> if you want to bring {BRAND.name} to your school or college.</p>
    </Prose>
  </PageShell>;
}

type Sent = { ok: true };
export function ContactPage() {
  const [form, setForm] = useState({ name: "", email: "", role: "student" as ContactRole, organization: "", message: "", website: "" });
  const send = useMutation({ mutationFn: async () => (await apiRequest("POST", "/api/contact", form)).json() as Promise<Sent> });
  const set = (key: keyof typeof form) => (value: string) => setForm(f => ({ ...f, [key]: value }));
  function submit(event: FormEvent) { event.preventDefault(); send.mutate(); }
  return <PageShell title="Contact" sub="bring it to your club, ask a question, report a problem">
    <div className="grid gap-10 lg:grid-cols-[1fr_20rem]">
      {send.isSuccess ? <div role="status" className="space-y-3 border-[3px] border-foreground bg-success p-6 shadow-hard">
          <p className="font-display text-2xl font-extrabold uppercase">Message sent</p>
          <p>Thanks{form.name ? `, ${form.name.split(" ")[0]}` : ""}. We read every message and reply by email.</p>
          <Button variant="outline" onClick={() => { send.reset(); setForm(f => ({ ...f, message: "" })); }}>Send another</Button></div>
        : <form onSubmit={submit} className="space-y-4 border-[3px] border-foreground bg-card p-6 shadow-hard" noValidate={false}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="c-name">Your name</Label><Input id="c-name" required maxLength={CONTACT_LIMITS.name} value={form.name} onChange={e => set("name")(e.target.value)} autoComplete="name" /></div>
            <div className="space-y-1.5"><Label htmlFor="c-email">Email</Label><Input id="c-email" type="email" required maxLength={CONTACT_LIMITS.email} value={form.email} onChange={e => set("email")(e.target.value)} autoComplete="email" /></div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="c-role">You are a</Label>
              <Select value={form.role} onValueChange={v => set("role")(v)}><SelectTrigger id="c-role"><SelectValue /></SelectTrigger>
                <SelectContent>{CONTACT_ROLES.map(r => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1.5"><Label htmlFor="c-org">School, college or club <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Input id="c-org" maxLength={CONTACT_LIMITS.organization} value={form.organization} onChange={e => set("organization")(e.target.value)} autoComplete="organization" /></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="c-message">Message</Label>
            <Textarea id="c-message" required rows={6} maxLength={CONTACT_LIMITS.message} value={form.message} onChange={e => set("message")(e.target.value)} />
            <p className="text-right font-mono text-xs text-muted-foreground">{form.message.length}/{CONTACT_LIMITS.message}</p></div>
          {/* Spam trap: hidden from people and assistive tech; a filled value is silently dropped by the server. */}
          <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden"><label htmlFor="c-website">Website</label>
            <input id="c-website" tabIndex={-1} autoComplete="off" value={form.website} onChange={e => set("website")(e.target.value)} /></div>
          {send.isError && <p role="alert" className="text-sm font-semibold text-destructive">{(send.error as Error).message}</p>}
          <Button type="submit" disabled={send.isPending || !form.name.trim() || !form.email.trim() || !form.message.trim()}>{send.isPending ? "Sending…" : "Send message"}</Button>
        </form>}
      <aside className="space-y-4 text-sm">
        <div className="border-2 border-foreground bg-card p-4"><p className="font-mono text-xs font-bold uppercase text-muted-foreground">Clubs</p><p className="mt-1">Running a club at your school or college? Tell us its size and we'll help you set it up.</p></div>
        <div className="border-2 border-foreground bg-card p-4"><p className="font-mono text-xs font-bold uppercase text-muted-foreground">Bugs and ideas</p><p className="mt-1">Found a bug or have an idea? Send it with this form, or tell your club's mentor.</p></div>
      </aside>
    </div>
  </PageShell>;
}

const UPDATED = "27 December 2026";
const TERMS_UPDATED = "20 December 2026";
export function PrivacyPage() {
  return <PageShell title="Privacy" sub={`last updated ${UPDATED}`}>
    <Prose>
      <p>This page explains what {BRAND.name} stores, why, and who can see it. It describes the app as it works today, during the beta.</p>
      <h2>What we store</h2>
      <ul>
        <li><b>Your account:</b> username, display name, email address and a bcrypt hash of your password. We never store your password in plain text. If you forget it, we email a reset link to that address through our email provider.</li>
        <li><b>Public Codeforces data</b> for the handle you connect: your rating history and submissions, read from the public Codeforces API.</li>
        <li><b>What you create:</b> training goals, daily plans and timer records, journal notes, code and notes in the practice workspace, problem sheets and tick-offs, club memberships, assignments, comments, club calendar events and club library links.</li>
        <li><b>A handle you try on the front page</b> isn't saved. We look up its public rating, remember the answer in memory for 15 minutes, and then drop it.</li>
        <li><b>Messages you send</b> through the contact form.</li>
      </ul>
      <h2>Who can see it</h2>
      <ul>
        <li>Your notes, code, training timer, daily plan, target and personal sheets are visible only to you.</li>
        <li>Your practice streak and league are visible only to you unless you join a club's leaderboard. Then that club's members see them, with your active days and topics. You can leave the leaderboard at any time.</li>
        <li>Whether you're online is hidden unless you turn it on in a club. Then only that club's members see it. We keep no history of when you were online.</li>
        <li>If you join a club, its owners and mentors can see your Codeforces rating, rating history, recent submissions, your club assignments and comments, and your progress on sheets shared with the club, only while you are a member. You can check who has access on the "Who can see my data" page and leave a club at any time.</li>
        <li>We don't sell your data, show ads or use third-party trackers.</li>
      </ul>
      <h2>Cookies</h2>
      <p>We use one cookie to keep you signed in. It's http-only, sent only over HTTPS on the live site, and expires after 8 hours.</p>
      <h2>Your choices</h2>
      <p>You can change the Codeforces handle you connect, leave clubs and delete your sheets in the app. To delete your account and everything linked to it, <Link href="/contact" className="text-primary">contact us</Link> and we will remove it.</p>
    </Prose>
  </PageShell>;
}

export function TermsPage() {
  return <PageShell title="Terms" sub={`last updated ${TERMS_UPDATED}`}>
    <Prose>
      <p>{BRAND.name} is in beta. By using it you agree to these terms.</p>
      <h2>Using the service</h2>
      <ul>
        <li>Use your own account and keep your password safe.</li>
        <li>Only connect a Codeforces handle that belongs to you.</li>
        <li>Be respectful in club comments. Club owners and mentors can remove members.</li>
        <li>Don't try to break, overload or scrape the service, or access data that isn't yours.</li>
      </ul>
      <h2>Codeforces</h2>
      <p>We are not affiliated with Codeforces. Problems, statements and verdicts belong to Codeforces and their authors; we only link to them and read public data through the official API.</p>
      <h2>No guarantees</h2>
      <p>Daily plans, skill estimates and streaks are practice aids. They don't guarantee any rating or result. The service is provided as is during the beta and may change or be unavailable at times.</p>
      <h2>Changes</h2>
      <p>We may update these terms as the product grows. We'll change the date at the top when we do.</p>
    </Prose>
  </PageShell>;
}

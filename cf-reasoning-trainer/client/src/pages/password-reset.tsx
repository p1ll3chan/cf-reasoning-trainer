// Forgotten password: ask for a link by email, then choose a new password with it.
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "wouter";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePageTitle } from "@/components/site-layout";
import { ApiError, apiRequest, resetSessionCache, setCsrfToken } from "@/lib/queryClient";
import { BRAND } from "@shared/brand";
import { newPasswordSchema, type AccountType } from "@shared/contracts";

const linkClass = "inline-flex min-h-11 items-center font-semibold underline decoration-primary decoration-2 underline-offset-4";
const buttonLink = "inline-flex min-h-11 items-center border-[3px] border-foreground bg-primary px-4 text-sm font-bold uppercase text-foreground shadow-hard-sm";

function Shell({ title, children }: { title: string; children: ReactNode }) {
  usePageTitle(`${title} · ${BRAND.name}`);
  return <main className="flex min-h-screen items-center justify-center bg-background p-6">
    <section className="w-full max-w-md space-y-5 border-[3px] border-foreground bg-card p-6 shadow-hard-lg">
      <Link href="/" className="inline-block bg-foreground px-2.5 py-1 font-display text-sm font-extrabold uppercase text-background">{BRAND.name}</Link>
      <h1 className="text-3xl">{title}</h1>
      {children}
    </section></main>;
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const ask = useMutation({ mutationFn: async () => { await apiRequest("POST", "/api/password/forgot", { email }); } });
  function submit(event: FormEvent) { event.preventDefault(); ask.mutate(); }
  if (ask.isSuccess) return <Shell title="Check your email">
    <div role="status" className="space-y-3">
      <p>If <b className="break-all">{email.trim()}</b> has an account, a link is on its way. It works once, for 30 minutes, and the email also shows your username.</p>
      <p className="text-sm">Nothing after a few minutes? Look in spam, and check that this is the address you signed up with.</p></div>
    <div className="flex flex-wrap items-center gap-x-5"><button type="button" className={linkClass} onClick={() => ask.reset()}>Use another address</button><Link href="/auth" className={linkClass}>Back to sign in</Link></div>
  </Shell>;
  return <Shell title="Forgot your password?">
    <p>Enter the email you signed up with. We'll send your username and a link to choose a new password.</p>
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-1.5"><Label htmlFor="f-email">Email</Label><Input id="f-email" type="email" required maxLength={254} autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></div>
      {ask.isError && <p role="alert" className="text-sm font-semibold text-destructive">{(ask.error as Error).message}</p>}
      <Button type="submit" className="w-full" disabled={ask.isPending || !email.trim()}>{ask.isPending ? "Sending…" : "Send the link"}</Button>
    </form>
    <div className="flex flex-wrap gap-x-5"><Link href="/auth" className={linkClass}>Back to sign in</Link><Link href="/contact" className={linkClass}>Contact us</Link></div>
  </Shell>;
}

export function ResetPasswordPage() {
  const client = useQueryClient();
  const [token] = useState(() => typeof window === "undefined" ? "" : window.location.hash.slice(1));
  const [password, setPassword] = useState(""), [again, setAgain] = useState(""), [problem, setProblem] = useState("");
  // The link's secret leaves the address bar and history as soon as the page has read it.
  useEffect(() => { if (window.location.hash) window.history.replaceState(null, "", window.location.pathname); }, []);
  const save = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/password/reset", { token, password })).json() as Promise<{ username: string; accountType: AccountType }>,
    // Every session of the account just ended, this browser's included.
    onSuccess: async () => { setCsrfToken(); await resetSessionCache(client, null); },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    const checked = newPasswordSchema.safeParse(password);
    const message = !checked.success ? checked.error.issues[0].message : password !== again ? "The two passwords don't match" : "";
    setProblem(message); if (!message) save.mutate();
  }
  if (save.isSuccess) return <Shell title="Password changed">
    <p role="status">Sign in as <b>{save.data.username}</b> with your new password. Every other device was signed out.</p>
    <Link href={save.data.accountType === "faculty" ? "/faculty/auth" : "/auth"} className={buttonLink}>Sign in</Link>
  </Shell>;
  const expired = save.error instanceof ApiError && save.error.status === 400;
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || expired) return <Shell title="This link doesn't work">
    <p role="alert">It has expired, was already used, or was cut off when it was copied. Links work once, for 30 minutes.</p>
    <Link href="/forgot-password" className={buttonLink}>Get a new link</Link>
  </Shell>;
  const error = problem || (save.error as Error | null)?.message;
  return <Shell title="Choose a new password">
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-1.5"><Label htmlFor="r-new">New password</Label><Input id="r-new" type="password" required autoComplete="new-password" aria-describedby="r-help" value={password} onChange={e => setPassword(e.target.value)} />
        <p id="r-help" className="text-xs text-muted-foreground">At least 12 characters.</p></div>
      <div className="space-y-1.5"><Label htmlFor="r-again">New password again</Label><Input id="r-again" type="password" required autoComplete="new-password" value={again} onChange={e => setAgain(e.target.value)} /></div>
      {error && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
      <Button type="submit" className="w-full" disabled={save.isPending || !password || !again}>{save.isPending ? "Saving…" : "Save new password"}</Button>
    </form>
  </Shell>;
}

// Header and footer for the public site (U1 D53): front page, About, Contact, Privacy and Terms.
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { Menu, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { BRAND } from "@shared/brand";

const links = [{ href: "/about", label: "About" }, { href: "/contact", label: "Contact" }] as const;

export function usePageTitle(title: string) {
  useEffect(() => { const before = document.title; document.title = title; return () => { document.title = before; }; }, [title]);
}

export default function SiteLayout({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const cta = user
    ? <Link href="/dashboard" className="press inline-flex min-h-11 items-center border-[3px] border-foreground bg-primary px-4 text-[13px] font-bold uppercase tracking-[0.03em] shadow-hard">Open dashboard</Link>
    : <>
      <Link href="/auth" className="inline-flex min-h-11 items-center px-2 text-[13px] font-bold uppercase tracking-[0.03em] underline decoration-primary decoration-2 underline-offset-4">Student sign in</Link>
      <Link href="/faculty/auth" className="inline-flex min-h-11 items-center px-2 text-[13px] font-bold uppercase tracking-[0.03em] underline decoration-primary decoration-2 underline-offset-4">Faculty</Link>
      <Link href="/faculty/auth?mode=register&next=%2Fclubs" className="press inline-flex min-h-11 items-center border-[3px] border-foreground bg-primary px-4 text-[13px] font-bold uppercase tracking-[0.03em] shadow-hard">Start a club</Link>
    </>;
  return <div className="flex min-h-screen flex-col bg-background text-foreground">
    <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:bg-card focus:p-3">Skip to content</a>
    <header className="sticky top-0 z-50 border-b-[3px] border-foreground bg-card">
      <div className="mx-auto flex h-16 max-w-[1100px] items-center justify-between gap-4 px-4">
        <Link href="/" className="bg-foreground px-2.5 py-1 font-display text-sm font-extrabold uppercase text-background">{BRAND.name}</Link>
        <nav aria-label="Site" className="hidden items-center gap-5 md:flex">
          {links.map(l => <Link key={l.href} href={l.href} className="text-[13px] font-bold uppercase tracking-[0.03em] hover:underline hover:decoration-primary hover:decoration-2 hover:underline-offset-4">{l.label}</Link>)}
          {cta}
        </nav>
        <button type="button" className="inline-flex h-11 w-11 items-center justify-center border-2 border-foreground md:hidden" aria-expanded={open} aria-controls="site-menu"
          aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen(o => !o)}>{open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}</button>
      </div>
      {open && <nav id="site-menu" aria-label="Site" className="flex flex-col gap-3 border-t-2 border-foreground bg-card px-4 py-4 md:hidden">
        {links.map(l => <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="min-h-11 py-2 text-[13px] font-bold uppercase">{l.label}</Link>)}
        <div className="flex flex-wrap items-center gap-3">{cta}</div>
      </nav>}
    </header>
    <main id="main" className="flex-1">{children}</main>
    <footer className="ink-panel border-t-[3px] border-foreground bg-foreground text-background">
      <div className="mx-auto grid max-w-[1100px] gap-6 px-4 py-10 sm:grid-cols-[1fr_auto]">
        <div className="space-y-2"><p className="font-display text-lg font-extrabold uppercase">{BRAND.name}</p>
          <p className="max-w-md font-mono text-sm opacity-80">// {BRAND.tagline.toLowerCase()}</p>
          <p className="text-xs opacity-70">Not affiliated with Codeforces. Problem statements stay on Codeforces.</p></div>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
          <Link href="/about" className="min-h-8 underline-offset-4 hover:underline">About</Link>
          <Link href="/contact" className="min-h-8 underline-offset-4 hover:underline">Contact</Link>
          <Link href="/privacy" className="min-h-8 underline-offset-4 hover:underline">Privacy</Link>
          <Link href="/terms" className="min-h-8 underline-offset-4 hover:underline">Terms</Link>
          <Link href="/auth" className="min-h-8 underline-offset-4 hover:underline">Student sign in</Link>
          <Link href="/faculty/auth" className="min-h-8 underline-offset-4 hover:underline">Faculty sign in</Link>
        </nav>
      </div>
    </footer>
  </div>;
}

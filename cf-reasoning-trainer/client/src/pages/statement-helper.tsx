// C8 (D67): how to install the statement helper for the pilot (load unpacked). Signed-in only, like statements.
import { Download } from "lucide-react";
import { PageHeading } from "@/components/page-state";
import { HELPER_ZIP } from "@/lib/statement-helper";

const STEPS: Array<[string, string]> = [
  ["Download and unzip", "Save the zip and unzip it. You get a folder called myicpcteam-helper."],
  ["Open extensions", "In Chrome, Edge or Brave, go to chrome://extensions (Edge: edge://extensions)."],
  ["Turn on Developer mode", "It's a switch in the top-right corner of that page."],
  ["Load unpacked", "Click Load unpacked and choose the myicpcteam-helper folder. Then reload this site."],
];

export default function StatementHelperPage() {
  const installed = typeof document !== "undefined" && !!document.documentElement.getAttribute("data-cpteam-extension");
  return <div className="max-w-3xl space-y-5">
    <PageHeading eyebrow="Practice" title="Statement helper" description="Codeforces blocks servers from reading problem pages. This browser extension brings the statement you open on Codeforces into your workspace." />
    {installed && <p role="status" className="border-[3px] border-foreground bg-success px-4 py-3 text-sm font-semibold">The helper is installed on this browser.</p>}
    <a href={HELPER_ZIP} download className="press inline-flex min-h-11 items-center gap-2 border-[3px] border-foreground bg-primary px-4 text-sm font-bold uppercase shadow-hard">
      <Download className="h-4 w-4" aria-hidden="true" />Download the helper</a>
    <ol className="grid gap-3 sm:grid-cols-2">
      {STEPS.map(([title, body], i) => <li key={title} className="border-[3px] border-foreground bg-card p-4 shadow-hard">
        <p className="font-mono text-xs font-bold">STEP {i + 1}</p>
        <p className="font-display text-lg font-extrabold uppercase">{title}</p>
        <p className="text-sm">{body}</p>
      </li>)}
    </ol>
    <section className="space-y-1 border-[3px] border-foreground bg-card p-4 text-sm">
      <h2 className="font-display text-lg font-extrabold uppercase">What it reads</h2>
      <p>Only the statement on a Codeforces problem page you opened, and only when you start it from the workspace or press its Send button. It never opens pages by itself, never touches Cloudflare checks, never submits code and never reads cookies or other sites. The copy it brings back is visible only to you.</p>
    </section>
  </div>;
}

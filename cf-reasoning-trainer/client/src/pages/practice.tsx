// /practice/:key: the U2 workspace for any Codeforces problem (from a sheet, a contest or a Blitz race).
import { Link } from "wouter";
import { PageHeading } from "@/components/page-state";
import { PracticeWorkspace } from "@/components/workspace";
import { problemKey } from "@shared/practice";

export default function PracticePage({ params }: { params: { key: string } }) {
  const key = decodeURIComponent(params.key);
  if (!problemKey.safeParse(key).success) return <div className="space-y-3"><PageHeading eyebrow="Practice" title="Problem not found" description="That link doesn't point to a Codeforces problem." /><Link href="/today" className="text-primary">Back to today</Link></div>;
  return <div className="space-y-5"><PageHeading eyebrow="Practice" title="Workspace" description="Free practice: your code and notes are saved for this problem." /><PracticeWorkspace problemKey={key} /></div>;
}

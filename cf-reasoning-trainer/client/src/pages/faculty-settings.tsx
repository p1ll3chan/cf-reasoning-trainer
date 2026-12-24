// Faculty /settings: account and appearance only. The Codeforces handle, rating target and daily plan are student settings.
import { UserRound } from "lucide-react";
import { Link } from "wouter";
import { PageHeading } from "@/components/page-state";
import { AppearanceCard } from "@/components/settings-extra";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/hooks/use-auth";

export default function FacultySettings() {
  const { user } = useAuth();
  return <div className="space-y-8">
    <PageHeading eyebrow="Faculty workspace" title="Account Settings" description="Your account and how the site looks for you." />
    <Card><CardHeader><CardTitle className="flex items-center gap-2 text-xl"><UserRound className="h-5 w-5 text-primary" aria-hidden="true" />Account</CardTitle></CardHeader>
      <CardContent className="space-y-4"><dl className="grid gap-4 text-sm sm:grid-cols-3">
        {[["Name", user!.name], ["Username", user!.username], ["Account type", "Faculty"]].map(([label, value]) =>
          <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="mt-1 break-words font-medium">{value}</dd></div>)}</dl>
        <p className="text-sm">Club members, invite codes and club leads are on each club's page. <Link href="/clubs" className="text-primary underline-offset-4 hover:underline">Manage clubs</Link></p></CardContent></Card>
    <AppearanceCard />
  </div>;
}

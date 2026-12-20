import type { ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

// DESIGN.md page title: a tilted ink sticker, then the club's mono `//` line, then plain description.
export function PageHeading({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return <header className="space-y-4">
    <h1 className="page-title">{title}</h1>
    <div className="space-y-1.5"><p className="club-sub">{eyebrow}</p><p className="max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">{description}</p></div>
  </header>;
}

// An empty or setup state: one card, the icon beside the title (no icon tile), one sentence, one action.
export function StateCard({ icon, title, description, children }: { icon: ReactNode; title: string; description: string; children?: ReactNode }) {
  return <Card className="border-dashed"><CardHeader className="space-y-2">
    <CardTitle className="flex items-center gap-2 text-xl"><span aria-hidden="true" className="shrink-0">{icon}</span>{title}</CardTitle>
    <CardDescription className="max-w-xl leading-6">{description}</CardDescription>
  </CardHeader>{children && <CardContent>{children}</CardContent>}</Card>;
}

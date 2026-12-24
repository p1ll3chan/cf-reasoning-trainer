// The club tags on a sheet: every member of a ticked club sees it.
export function ClubPicker({ clubs, value, onChange, disabled }: { clubs: Array<{ id: number; name: string }>; value: number[]; onChange: (ids: number[]) => void; disabled?: boolean }) {
  if (!clubs.length) return null;
  const none = !clubs.some(c => value.includes(c.id));
  return <fieldset className="space-y-1.5" disabled={disabled}><legend className="text-sm font-medium">Clubs that see this sheet</legend>
    <div className="flex flex-wrap gap-2">{clubs.map(c => { const on = value.includes(c.id);
      return <label key={c.id} className={`inline-flex min-h-11 min-w-0 max-w-full cursor-pointer items-center gap-2 border-2 border-foreground px-3 text-sm font-semibold focus-within:outline focus-within:outline-[3px] focus-within:outline-offset-2 focus-within:outline-ring ${on ? "bg-foreground text-background" : "bg-background"}`}>
        <input type="checkbox" className="h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" checked={on} onChange={() => onChange(on ? value.filter(id => id !== c.id) : [...value, c.id])} /><span className="min-w-0 break-words">{c.name}</span></label>; })}</div>
    <p className="text-xs text-muted-foreground">{none ? "No club is ticked, so only you can see it." : "Everyone in a ticked club sees the sheet and their own progress. Mentors and owners also see each student's progress."}</p>
  </fieldset>;
}

// U6 sheet looks: cover colour, wallpaper pattern and sticker, plus the style picker.
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Brain, Coffee, Flame, Heart, Rocket, Star, Target, Trophy, Zap, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { send } from "@/lib/clubs";
import { SHEET_COLORS, SHEET_STICKERS, WALLPAPERS, type SheetColor } from "@shared/practice";

export const STICKERS: Record<string, LucideIcon> = { star: Star, fire: Flame, rocket: Rocket, brain: Brain, trophy: Trophy, heart: Heart, bolt: Zap, coffee: Coffee, target: Target };
export type Look = { color: string; wallpaper: string; sticker: string };

export function Cover({ look, className = "", children }: { look: Look; className?: string; children?: React.ReactNode }) {
  const paper = !(look.color in SHEET_COLORS) || look.color === "paper", bg = paper ? "hsl(var(--card))" : SHEET_COLORS[look.color as SheetColor];
  const Sticker = STICKERS[look.sticker];
  const dark = look.color === "ink";
  return <div className={`${paper ? "" : "on-color "}relative overflow-hidden border-b-[3px] border-foreground ${look.wallpaper !== "none" ? `wp-${look.wallpaper}` : ""} ${className}`}
    style={{ backgroundColor: bg }}>
    {dark && look.wallpaper !== "none" && <div className={`absolute inset-0 wp-${look.wallpaper} invert`} aria-hidden="true" />}
    {Sticker && <span className="sticker-settle absolute right-3 top-3 inline-flex h-12 w-12 rotate-6 items-center justify-center border-[3px] border-foreground bg-card shadow-hard" aria-hidden="true">
      <Sticker className="h-6 w-6" strokeWidth={2.5} /></span>}
    {children}
  </div>;
}

export function StylePicker({ sheetId, look, onDone }: { sheetId: number; look: Look; onDone: () => void }) {
  const client = useQueryClient();
  const [value, setValue] = useState(look);
  const save = useMutation({ mutationFn: () => send("PATCH", `/api/sheets/${sheetId}/style`, value),
    onSuccess: async () => { await client.invalidateQueries({ predicate: q => typeof q.queryKey[0] === "string" && q.queryKey[0].startsWith("/api/sheets") }); onDone(); } });
  return <div className="space-y-3 border-[3px] border-foreground bg-card p-3 shadow-hard" role="group" aria-label="Sheet style">
    <Cover look={value} className="h-20" />
    <fieldset><legend className="mb-1 font-mono text-[10px] font-bold uppercase">Colour</legend>
      <div className="flex flex-wrap gap-1.5">{Object.entries(SHEET_COLORS).map(([name, hex]) => <button key={name} type="button" aria-label={name} aria-pressed={value.color === name}
        onClick={() => setValue({ ...value, color: name })} className={`h-8 w-8 border-2 border-foreground ${value.color === name ? "ring-2 ring-foreground ring-offset-2" : ""}`} style={{ background: hex }} />)}</div></fieldset>
    <fieldset><legend className="mb-1 font-mono text-[10px] font-bold uppercase">Wallpaper</legend>
      <div className="flex flex-wrap gap-1.5">{WALLPAPERS.map(w => <button key={w} type="button" aria-pressed={value.wallpaper === w} onClick={() => setValue({ ...value, wallpaper: w })}
        className={`h-8 min-w-14 border-2 border-foreground bg-card px-1 font-mono text-[10px] uppercase ${w !== "none" ? `wp-${w}` : ""} ${value.wallpaper === w ? "ring-2 ring-foreground ring-offset-2" : ""}`}>{w}</button>)}</div></fieldset>
    <fieldset><legend className="mb-1 font-mono text-[10px] font-bold uppercase">Sticker</legend>
      <div className="flex flex-wrap gap-1.5">{SHEET_STICKERS.map(s => { const Icon = STICKERS[s]; return <button key={s || "none"} type="button" aria-label={s || "no sticker"} aria-pressed={value.sticker === s}
        onClick={() => setValue({ ...value, sticker: s })} className={`inline-flex h-9 w-9 items-center justify-center border-2 border-foreground bg-card ${value.sticker === s ? "bg-primary" : ""}`}>
        {Icon ? <Icon className="h-4 w-4" aria-hidden="true" /> : <span className="font-mono text-[10px]">none</span>}</button>; })}</div></fieldset>
    {save.isError && <p role="alert" className="text-sm text-destructive">{(save.error as Error).message}</p>}
    <div className="flex gap-2"><Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save look"}</Button>
      <Button size="sm" variant="outline" onClick={onDone}>Cancel</Button></div>
  </div>;
}

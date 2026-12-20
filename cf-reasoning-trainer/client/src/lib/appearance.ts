// U7: applies the signed-in user's accent to the whole app and returns the wallpaper class for the
// main area (the layout paints its own background, so a body class would be hidden).
import { useEffect } from "react";
import { useAppearance } from "./practice";
import { ACCENTS, WALLPAPERS } from "@shared/practice";

export function useApplyAppearance(): string {
  const appearance = useAppearance(true);
  const accent = appearance.data?.accent, wallpaper = appearance.data?.wallpaper;
  useEffect(() => {
    const root = document.documentElement;
    if (accent && accent in ACCENTS) { root.style.setProperty("--primary", ACCENTS[accent]); root.style.setProperty("--ring", ACCENTS[accent]); }
    return () => { root.style.removeProperty("--primary"); root.style.removeProperty("--ring"); };
  }, [accent]);
  return wallpaper && wallpaper !== "none" && (WALLPAPERS as readonly string[]).includes(wallpaper) ? `wp-${wallpaper}` : "";
}

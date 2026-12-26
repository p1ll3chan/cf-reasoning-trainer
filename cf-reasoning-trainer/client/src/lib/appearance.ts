// U7: applies the signed-in user's light or dark mode and accent to the whole app, and returns the wallpaper class for
// the main area (the layout paints its own background, so a body class would be hidden).
import { useEffect } from "react";
import { useAppearance } from "./practice";
import { ACCENTS, WALLPAPERS } from "@shared/practice";

const DEVICE_DARK = "(prefers-color-scheme: dark)";
export function useApplyAppearance(): string {
  const appearance = useAppearance(true);
  const accent = appearance.data?.accent, wallpaper = appearance.data?.wallpaper, mode = appearance.data?.mode;
  useEffect(() => {
    const root = document.documentElement;
    if (accent && accent in ACCENTS) { root.style.setProperty("--primary", ACCENTS[accent]); root.style.setProperty("--ring", ACCENTS[accent]); }
    return () => { root.style.removeProperty("--primary"); root.style.removeProperty("--ring"); };
  }, [accent]);
  // Kept after sign-out: the browser remembers the last mode, so public/theme.js can apply it before the page shows.
  useEffect(() => {
    if (!mode) return;
    const device = window.matchMedia(DEVICE_DARK);
    const apply = () => document.documentElement.classList.toggle("dark", mode === "dark" || (mode === "system" && device.matches));
    apply();
    try { window.localStorage.setItem("theme", mode); } catch { /* storage is blocked: the mode still applies to this page */ }
    if (mode !== "system") return;
    device.addEventListener("change", apply);
    return () => device.removeEventListener("change", apply);
  }, [mode]);
  return wallpaper && wallpaper !== "none" && (WALLPAPERS as readonly string[]).includes(wallpaper) ? `wp-${wallpaper}` : "";
}

export const navigation = [
  { href: "/dashboard", label: "Home", icon: "dashboard" },
  { href: "/today", label: "Today", icon: "today" },
  { href: "/reasoning", label: "Profile", icon: "reasoning" },
  { href: "/clubs", label: "Clubs", icon: "clubs" },
  { href: "/sheets", label: "Sheets", icon: "sheets" },
  { href: "/progress", label: "Progress", icon: "progress" },
  { href: "/settings", label: "Settings", icon: "settings" },
] as const;

export type TrainingRoute = (typeof navigation)[number]["href"];

export const navigation = [
  { href: "/dashboard", label: "Home", icon: "dashboard" },
  { href: "/today", label: "Today", icon: "today" },
  { href: "/reasoning", label: "Profile", icon: "reasoning" },
  { href: "/clubs", label: "Clubs", icon: "clubs" },
  { href: "/sheets", label: "Sheets", icon: "sheets" },
  { href: "/blogs", label: "Blogs", icon: "blogs" },
  { href: "/progress", label: "Progress", icon: "progress" },
  { href: "/settings", label: "Settings", icon: "settings" },
] as const;

export type TrainingRoute = (typeof navigation)[number]["href"];

// C7 D64: the faculty workspace. Faculty run clubs; the practice pages stay in the student workspace.
export const facultyNavigation = navigation.filter(item => (["/dashboard", "/clubs", "/sheets", "/blogs", "/settings"] as string[]).includes(item.href))
  .map(item => item.href === "/dashboard" ? { ...item, label: "Clubs today" } : item.href === "/clubs" ? { ...item, label: "Manage clubs" } : item);

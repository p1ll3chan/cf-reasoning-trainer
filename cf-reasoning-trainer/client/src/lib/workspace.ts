// Which pages belong to which account type (D59, D64). Faculty run clubs; Codeforces setup, targets and practice
// pages belong to students. App.tsx guards routes with this, and sign-in uses it to pick where to go next.
import type { AccountType } from "@shared/contracts";

const STUDENT_PAGES = ["/welcome", "/today", "/reasoning", "/knowledge-coverage", "/progress", "/statement-helper", "/practice", "/clubs/sharing"];
const pathOf = (url: string) => url.split(/[?#]/)[0].replace(/\/+$/, "") || "/";

export const isStudentPage = (url: string) => STUDENT_PAGES.some(page => pathOf(url) === page || pathOf(url).startsWith(`${page}/`));
export const isStudentProfile = (url: string) => /^\/clubs\/[^/]+\/students\//.test(pathOf(url));

/** Same-site paths only: "/x" but never "//host", "/\host" or a full URL (open-redirect guard). */
export const safeNext = (raw: string | null) => raw && /^\/(?![/\\])/.test(raw) ? raw : null;

/** Where a signed-in account goes: its own setup after sign-up, else the page it asked for if that page is for it. */
export function afterAuth(type: AccountType, next: string | null, registered: boolean): string {
  if (registered) return type === "faculty" ? "/clubs" : "/welcome";
  if (!next || (type === "faculty" && isStudentPage(next))) return "/dashboard";
  return next;
}

/** The sign-in page for a signed-out visitor: by the page asked for, else the account type last used here. */
export function signInPath(location: string, last: AccountType | null): string {
  const type = isStudentProfile(location) ? "faculty" : isStudentPage(location) ? "student" : last ?? "student";
  return `${type === "faculty" ? "/faculty/auth" : "/auth"}?next=${encodeURIComponent(location)}`;
}

const KEY = "last-account-type";
export function lastAccountType(): AccountType | null {
  try { const v = window.localStorage.getItem(KEY); return v === "faculty" || v === "student" ? v : null; } catch { return null; }
}
export function rememberAccountType(type: AccountType) { try { window.localStorage.setItem(KEY, type); } catch { /* private mode */ } }

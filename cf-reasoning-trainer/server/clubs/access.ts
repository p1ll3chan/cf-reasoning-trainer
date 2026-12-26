// The only place club membership and role are checked (D9). Every club read or write
// starts here; service functions take the returned Membership, which only this file can
// construct (branded type), so a caller cannot invent one (outside-voice O5).
import type { Pool, PoolClient } from "pg";
import { HttpError } from "../http";
import type { ClubRole } from "../../shared/clubs";

declare const membershipBrand: unique symbol;
export type Membership = { readonly clubId: number; readonly userId: number; readonly role: ClubRole; readonly lead: boolean; readonly [membershipBrand]: true };

// D16 permission matrix. Owner has every mentor power; one role per club.
const MATRIX = {
  view: ["owner", "mentor", "student"],
  seeStudents: ["owner", "mentor"],       // roster, students table, student summary
  assign: ["owner", "mentor"],
  manageInvites: ["owner"],
  changeRole: ["owner"],
  removeStudent: ["owner", "mentor"],
  removeStaff: ["owner"],                 // remove a mentor or an owner
  deleteClub: ["owner"],
  shareSheet: ["owner", "mentor"],        // share a sheet you own with the club (C3 D39)
  setLead: ["owner", "mentor"],           // C7 D61: make a student club lead, or undo it
  seeActivity: ["owner", "mentor"],       // C7 D62: the lead activity view; club leads also get it (see LEAD_ACTIONS)
  editCalendar: ["owner", "mentor"],      // C9: meetings and events on the club calendar; club leads also may (see LEAD_ACTIONS)
  editLibrary: ["owner", "mentor"],       // C10: links in the club library; club leads also may (see LEAD_ACTIONS)
  announce: ["owner", "mentor"],          // C13: club announcements; club leads also may (see LEAD_ACTIONS)
} as const satisfies Record<string, readonly ClubRole[]>;
// C7 D62: what a club lead (a student with the lead flag) may do beyond a student: the activity view (no student details),
// the club calendar (C9), the club library (C10) and announcements (C13).
const LEAD_ACTIONS: ReadonlySet<string> = new Set(["seeActivity", "editCalendar", "editLibrary", "announce"]);
export type ClubAction = keyof typeof MATRIX;

export function allows(role: ClubRole, action: ClubAction, lead = false) {
  return (MATRIX[action] as readonly ClubRole[]).includes(role) || (lead && role === "student" && LEAD_ACTIONS.has(action));
}

type Queryable = Pool | PoolClient;
/**
 * The caller's membership in a club, or 404 when they are not a member (no existence
 * leak) and 403 when their role does not allow the action.
 */
export async function requireMembership(db: Queryable, clubId: number, userId: number, action: ClubAction = "view") {
  const { rows: [row] } = await db.query<{ role: ClubRole; is_lead: boolean }>("select role,is_lead from club_memberships where club_id=$1 and user_id=$2", [clubId, userId]);
  if (!row) throw new HttpError(404, "Club not found");
  if (!allows(row.role, action, row.is_lead)) throw new HttpError(403, "Your role in this club can't do that");
  return { clubId, userId, role: row.role, lead: row.is_lead } as Membership;
}

/** A current student of the same club, visible only to its mentors and owners (D14, D16, D18). */
export async function requireStudentOf(db: Queryable, viewer: Membership, studentId: number) {
  if (!allows(viewer.role, "seeStudents")) throw new HttpError(403, "Your role in this club can't do that");
  const { rows: [row] } = await db.query<{ role: ClubRole }>("select role from club_memberships where club_id=$1 and user_id=$2", [viewer.clubId, studentId]);
  // Mentors see students' data only, never other mentors' or owners' (D16).
  if (!row || row.role !== "student") throw new HttpError(404, "This student is no longer in the club.");
  return studentId;
}

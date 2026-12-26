// /api/clubs (C1). Every club-scoped route resolves the caller's membership through
// access.ts first; existing owner-only routes are untouched (D12).
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { asyncHandler, HttpError } from "../http";
import { requireAuth } from "../middlewares/security";
import type { createClubService } from "../clubs/service";
import type { ClubCalendarService } from "../clubs/calendar";
import type { ClubLibraryService } from "../clubs/library";
import type { ClubAnnouncementsService } from "../clubs/announcements";
import { announcementInput, announcementSeenInput } from "../../shared/announcements";
import { clubLinkInput } from "../../shared/library";
import { calendarRange, clubEventInput } from "../../shared/calendar";
import { timeZone } from "../../shared/training";
import { assignmentDoneInput, assignmentInput, clubNameInput, commentInput, deleteClubInput, inviteInput, joinInput, leadInput, roleInput } from "../../shared/clubs";

const id = z.coerce.number().int().positive();
// Club inputs carry user-facing wording (D22), so their first issue becomes the 400 message.
function input<T extends z.ZodTypeAny>(schema: T, value: unknown): z.output<T> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid request data");
  return parsed.data;
}

export function clubsRouter(clubs: ReturnType<typeof createClubService>, calendar: ClubCalendarService, library: ClubLibraryService, announcements: ClubAnnouncementsService) {
  const router = Router();
  router.use(requireAuth);
  // Single-process limits, like the auth limiter (server/routes/index.ts): joins (D13) and club creation (D19).
  const joinLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false,
    message: { message: "Too many tries. Wait 15 minutes and try again." } });
  const createLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false,
    message: { message: "Too many clubs created. Try again in an hour." } });
  const member = (req: { params: Record<string, string>; user?: { id: number } }, action?: Parameters<typeof clubs.requireMembership>[2]) =>
    clubs.requireMembership(id.parse(req.params.clubId), req.user!.id, action);

  router.get("/", asyncHandler(async (req, res) => { res.json(await clubs.myClubs(req.user!.id)); }));
  router.post("/", createLimiter, asyncHandler(async (req, res) => { res.status(201).json(await clubs.createClub(req.user!.id, input(clubNameInput, req.body).name)); }));
  router.get("/sharing", asyncHandler(async (req, res) => { res.json(await clubs.sharing(req.user!.id)); }));
  router.post("/join/preview", joinLimiter, asyncHandler(async (req, res) => { res.json(await clubs.previewJoin(req.user!.id, input(joinInput, req.body).code)); }));
  router.post("/join", joinLimiter, asyncHandler(async (req, res) => { res.json(await clubs.join(req.user!.id, input(joinInput, req.body).code)); }));

  router.get("/announcements/unread", asyncHandler(async (req, res) => { res.json(await announcements.unread(req.user!.id)); }));

  router.get("/:clubId", asyncHandler(async (req, res) => { res.json(await clubs.clubDetail(await member(req))); }));
  router.delete("/:clubId", asyncHandler(async (req, res) => {
    res.json(await clubs.deleteClub(await member(req, "deleteClub"), input(deleteClubInput, req.body).confirmName));
  }));
  router.post("/:clubId/leave", asyncHandler(async (req, res) => { res.json(await clubs.leave(await member(req))); }));

  router.get("/:clubId/members", asyncHandler(async (req, res) => { res.json(await clubs.members(await member(req, "seeStudents"))); }));
  router.patch("/:clubId/members/:userId", asyncHandler(async (req, res) => {
    res.json(await clubs.changeRole(await member(req, "changeRole"), id.parse(req.params.userId), input(roleInput, req.body).role));
  }));
  router.put("/:clubId/members/:userId/lead", asyncHandler(async (req, res) => {
    res.json(await clubs.setLead(await member(req, "setLead"), id.parse(req.params.userId), input(leadInput, req.body).lead));
  }));
  router.get("/:clubId/activity", asyncHandler(async (req, res) => {
    const zone = timeZone.safeParse(typeof req.query.tz === "string" ? req.query.tz : "UTC");
    if (!zone.success) throw new HttpError(400, "Unknown time zone");
    res.json(await clubs.activity(await member(req, "seeActivity"), zone.data));
  }));
  router.delete("/:clubId/members/:userId", asyncHandler(async (req, res) => {
    res.json(await clubs.removeMember(await member(req, "removeStudent"), id.parse(req.params.userId)));
  }));

  router.get("/:clubId/overview", asyncHandler(async (req, res) => {
    const zone = timeZone.safeParse(typeof req.query.tz === "string" ? req.query.tz : "UTC");
    if (!zone.success) throw new HttpError(400, "Unknown time zone");
    res.json(await clubs.overview(await member(req, "seeStudents"), zone.data));
  }));
  router.get("/:clubId/students", asyncHandler(async (req, res) => { res.json(await clubs.students(await member(req, "seeStudents"))); }));
  router.get("/:clubId/students/:userId/summary", asyncHandler(async (req, res) => {
    res.json(await clubs.studentSummary(await member(req, "seeStudents"), id.parse(req.params.userId)));
  }));

  router.get("/:clubId/invites", asyncHandler(async (req, res) => { res.json(await clubs.listInvites(await member(req, "manageInvites"))); }));
  router.post("/:clubId/invites", asyncHandler(async (req, res) => {
    const body = input(inviteInput, req.body);
    res.status(201).json(await clubs.createInvite(await member(req, "manageInvites"), body.expiresInDays, body.role));
  }));
  router.delete("/:clubId/invites/:inviteId", asyncHandler(async (req, res) => {
    res.json(await clubs.revokeInvite(await member(req, "manageInvites"), id.parse(req.params.inviteId)));
  }));

  // C9 club calendar: every member reads; owners, mentors and club leads write.
  router.get("/:clubId/calendar", asyncHandler(async (req, res) => {
    const range = input(calendarRange, { from: req.query.from, to: req.query.to });
    res.json(await calendar.list(await member(req), range.from, range.to));
  }));
  router.post("/:clubId/calendar", asyncHandler(async (req, res) => {
    res.status(201).json(await calendar.create(await member(req, "editCalendar"), input(clubEventInput, req.body)));
  }));
  router.put("/:clubId/calendar/:eventId", asyncHandler(async (req, res) => {
    res.json(await calendar.update(await member(req, "editCalendar"), id.parse(req.params.eventId), input(clubEventInput, req.body)));
  }));
  router.delete("/:clubId/calendar/:eventId", asyncHandler(async (req, res) => {
    res.json(await calendar.remove(await member(req, "editCalendar"), id.parse(req.params.eventId)));
  }));

  // C10 club library: every member reads; owners, mentors and club leads write.
  router.get("/:clubId/library", asyncHandler(async (req, res) => { res.json(await library.list(await member(req))); }));
  router.post("/:clubId/library", asyncHandler(async (req, res) => {
    res.status(201).json(await library.create(await member(req, "editLibrary"), input(clubLinkInput, req.body)));
  }));
  router.put("/:clubId/library/:linkId", asyncHandler(async (req, res) => {
    res.json(await library.update(await member(req, "editLibrary"), id.parse(req.params.linkId), input(clubLinkInput, req.body)));
  }));
  router.delete("/:clubId/library/:linkId", asyncHandler(async (req, res) => {
    res.json(await library.remove(await member(req, "editLibrary"), id.parse(req.params.linkId)));
  }));

  // C13 announcements: every member reads; owners, mentors and club leads write.
  router.get("/:clubId/announcements", asyncHandler(async (req, res) => { res.json(await announcements.list(await member(req))); }));
  router.post("/:clubId/announcements", asyncHandler(async (req, res) => {
    res.status(201).json(await announcements.create(await member(req, "announce"), input(announcementInput, req.body)));
  }));
  router.post("/:clubId/announcements/seen", asyncHandler(async (req, res) => {
    res.json(await announcements.markSeen(await member(req), input(announcementSeenInput, req.body).id));
  }));
  router.put("/:clubId/announcements/:announcementId", asyncHandler(async (req, res) => {
    res.json(await announcements.update(await member(req, "announce"), id.parse(req.params.announcementId), input(announcementInput, req.body)));
  }));
  router.delete("/:clubId/announcements/:announcementId", asyncHandler(async (req, res) => {
    res.json(await announcements.remove(await member(req, "announce"), id.parse(req.params.announcementId)));
  }));

  router.get("/:clubId/problems/lookup", asyncHandler(async (req, res) => {
    res.json(await clubs.lookupProblem(await member(req, "assign"), z.string().min(1).max(300).parse(req.query.q)));
  }));
  router.get("/:clubId/assignments", asyncHandler(async (req, res) => {
    const studentId = req.query.studentId === undefined ? undefined : id.parse(req.query.studentId);
    res.json(await clubs.assignments(await member(req), studentId));
  }));
  router.post("/:clubId/assignments", asyncHandler(async (req, res) => {
    res.status(201).json(await clubs.assign(await member(req, "assign"), input(assignmentInput, req.body)));
  }));
  router.patch("/:clubId/assignments/:assignmentId", asyncHandler(async (req, res) => {
    res.json(await clubs.setDone(await member(req), id.parse(req.params.assignmentId), input(assignmentDoneInput, req.body).done));
  }));
  router.get("/:clubId/assignments/:assignmentId/comments", asyncHandler(async (req, res) => {
    res.json(await clubs.comments(await member(req), id.parse(req.params.assignmentId)));
  }));
  router.post("/:clubId/assignments/:assignmentId/comments", asyncHandler(async (req, res) => {
    res.status(201).json(await clubs.addComment(await member(req), id.parse(req.params.assignmentId), input(commentInput, req.body).body));
  }));
  return router;
}

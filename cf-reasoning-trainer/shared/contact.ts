// Contact form contract (U1 D54), shared by the page and the server.
import { z } from "zod";

export const CONTACT_ROLES = [
  { value: "student", label: "Student" }, { value: "mentor", label: "Mentor or teacher" },
  { value: "club_owner", label: "Club owner or organiser" }, { value: "other", label: "Something else" },
] as const;
export type ContactRole = (typeof CONTACT_ROLES)[number]["value"];
export const CONTACT_LIMITS = { name: 100, email: 254, organization: 120, message: 4000 } as const;

export const contactInput = z.object({
  name: z.string().trim().min(1, "Add your name").max(CONTACT_LIMITS.name),
  email: z.string().trim().max(CONTACT_LIMITS.email).email("Enter a valid email address"),
  role: z.enum(CONTACT_ROLES.map(r => r.value) as [ContactRole, ...ContactRole[]]),
  organization: z.string().trim().max(CONTACT_LIMITS.organization).default(""),
  message: z.string().trim().min(10, "Write a little more so we can help").max(CONTACT_LIMITS.message),
  // Honeypot: real visitors never see this field.
  website: z.string().max(200).default(""),
}).strict();

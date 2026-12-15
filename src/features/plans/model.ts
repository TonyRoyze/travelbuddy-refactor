import { z } from "zod";

const planStatus = z.enum(["open", "fulfilled", "closed"]);
export type PlanStatus = z.infer<typeof planStatus>;

export const plansSearchSchema = z.object({
  q: z.string().trim().max(120).catch(""),
  destination: z.string().trim().max(120).catch(""),
  status: planStatus.or(z.literal("all")).catch("open"),
  mineOnly: z.union([z.boolean(), z.stringbool()]).catch(false),
  page: z.coerce.number().int().min(1).max(1000).catch(1),
});
export type PlansSearchFilters = z.infer<typeof plansSearchSchema>;

const tripDate = z.iso.date().refine((date) => !date.startsWith("0000"));
const travelerCount = z.number().int().min(1).max(12);
const budget = z.number().nonnegative().max(9999999999.99).multipleOf(0.01);
const formNumber = z.union([
  z
    .string()
    .trim()
    .regex(/^\d+(\.\d+)?$/)
    .transform(Number),
  z.number(),
]);

export const createPlanSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, "Give your trip a title of at least 3 characters.")
      .max(160),
    destination: z
      .string()
      .trim()
      .min(2, "Enter a destination of at least 2 characters.")
      .max(120),
    startDate: tripDate,
    endDate: tripDate,
    travelers: formNumber.pipe(travelerCount),
    budgetLkr: z.preprocess(
      (value) => (typeof value === "string" && !value.trim() ? null : value),
      formNumber.pipe(budget).nullable().default(null),
    ),
    interests: z
      .string()
      .trim()
      .max(240, "Keep interests within 240 characters.")
      .default(""),
    languages: z
      .string()
      .trim()
      .max(160, "Keep languages within 160 characters.")
      .default(""),
    notes: z.string().trim().max(1500).default(""),
  })
  .refine((plan) => plan.endDate >= plan.startDate, {
    message: "The end date must be on or after the start date.",
    path: ["endDate"],
  });
export type CreatePlan = z.infer<typeof createPlanSchema>;

const travelerPlanSchema = z.object({
  id: z.uuid(),
  travelerId: z.uuid(),
  travelerName: z.string(),
  travelerAvatarMediaId: z.uuid().nullable(),
  isOwner: z.boolean(),
  title: z.string(),
  destination: z.string(),
  startDate: tripDate,
  endDate: tripDate,
  travelers: travelerCount,
  budgetLkr: budget.nullable(),
  interests: z.string(),
  languages: z.string(),
  notes: z.string(),
  status: planStatus,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TravelerPlan = z.infer<typeof travelerPlanSchema>;

export const travelerPlansResultSchema = z.object({
  items: z.array(travelerPlanSchema),
  total: z.int().nonnegative(),
  counts: z.object({
    open: z.int().nonnegative(),
    all: z.int().nonnegative(),
    mine: z.int().nonnegative(),
  }),
  page: z.int().positive(),
  pageSize: z.int().positive(),
});
export type TravelerPlansResult = z.infer<typeof travelerPlansResultSchema>;

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
export function formatDateRange(startDate: string, endDate: string) {
  return dateFormatter.formatRange(new Date(startDate), new Date(endDate));
}

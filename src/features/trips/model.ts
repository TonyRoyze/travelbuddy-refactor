import { z } from "zod";

const destination = z.string().trim().max(120).default("");
const notes = z.string().trim().max(1500).default("");
const date = z.union([z.iso.date(), z.literal("")]).nullish();
const kind = z.enum(["activity", "tour", "transport", "custom"]);
const day = z.number().int().min(1).max(30);
const time = z.union([z.literal(""), z.iso.time({ precision: -1 })]);
const price = z.number().min(0).max(9999999999.99).multipleOf(0.01);
const packageId = z.string().trim().min(1).max(80);
const stopTitle = z.string().trim().min(1, "Enter a stop name.").max(200);

export type TripItemKind = z.infer<typeof kind>;

export const tripFormSchema = z
  .object({
    title: z.string().trim().min(1, "Enter a trip name.").max(140),
    destination,
    startDate: date,
    endDate: date,
    notes,
  })
  .refine(
    ({ startDate, endDate }) => !startDate || !endDate || endDate >= startDate,
    {
      path: ["endDate"],
      message: "The end date cannot be before the start date.",
    },
  );

export const tripItemFormSchema = z
  .object({
    packageId: packageId.nullish(),
    itemKind: kind.default("activity"),
    dayNumber: day.default(1),
    title: stopTitle.optional(),
    destination: z.string().trim().max(120).optional(),
    startTime: time.default(""),
    estimatedPriceLkr: price.optional(),
    notes,
  })
  .refine((item) => item.title || item.packageId, {
    path: ["title"],
    message: "Enter a stop name.",
  });

const tripItemSchema = z.object({
  id: z.uuid(),
  tripId: z.uuid(),
  packageId: packageId.nullable(),
  itemKind: kind,
  dayNumber: day,
  position: z.number().int().nonnegative(),
  title: stopTitle,
  destination,
  startTime: time,
  estimatedPriceLkr: price,
  notes,
  createdAt: z.iso.datetime({ offset: true }),
  image: z.string().nullable(),
  duration: z.string().nullable(),
  price: z.number().nullable(),
});

export const tripSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  destination,
  startDate: z.iso.date().nullable(),
  endDate: z.iso.date().nullable(),
  notes,
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  items: z.array(tripItemSchema),
});

export type Trip = z.infer<typeof tripSchema>;
export type TripItem = z.infer<typeof tripItemSchema>;

export function groupItemsByDay(items: readonly TripItem[]) {
  const days = new Map<number, TripItem[]>();
  const ordered = [...items].sort(
    (a, b) =>
      a.dayNumber - b.dayNumber ||
      a.position - b.position ||
      Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );
  for (const item of ordered) {
    const group = days.get(item.dayNumber);
    if (group) group.push(item);
    else days.set(item.dayNumber, [item]);
  }
  return Array.from(days, ([dayNumber, items]) => ({ dayNumber, items }));
}

export function tripEstimatedTotalLkr(
  items: readonly Pick<TripItem, "estimatedPriceLkr">[],
) {
  return (
    items.reduce(
      (sum, item) => sum + Math.round(item.estimatedPriceLkr * 100),
      0,
    ) / 100
  );
}

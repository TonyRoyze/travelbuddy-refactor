import { describe, expect, it } from "vitest";
import {
  groupItemsByDay,
  tripEstimatedTotalLkr,
  tripFormSchema,
  tripItemFormSchema,
  type TripItem,
} from "./model";

describe("trip form", () => {
  it("trims fields and allows flexible dates", () => {
    expect(
      tripFormSchema.parse({ title: "  Ella  ", notes: "  By rail " }),
    ).toEqual({
      title: "Ella",
      destination: "",
      notes: "By rail",
    });
    for (const dates of [
      { startDate: "", endDate: null },
      { endDate: "2026-01-01" },
      { startDate: "2028-02-29", endDate: "2028-02-29" },
      { startDate: "2026-12-31", endDate: "2027-01-01" },
    ])
      expect(
        tripFormSchema.safeParse({ title: "Trip", ...dates }).success,
      ).toBe(true);
  });
  it("accepts the maximum lengths", () => {
    expect(
      tripFormSchema.safeParse({
        title: "a".repeat(140),
        destination: "b".repeat(120),
        notes: "c".repeat(1500),
      }).success,
    ).toBe(true);
  });
  it.each([
    { title: " " },
    { title: "a".repeat(141) },
    { destination: "a".repeat(121) },
    { notes: "a".repeat(1501) },
    { startDate: "2026-02-29" },
    { endDate: "tomorrow" },
    { startDate: "2026-12-31", endDate: "2026-12-30" },
  ])("rejects invalid fields %#", (fields) => {
    expect(tripFormSchema.safeParse({ title: "Trip", ...fields }).success).toBe(
      false,
    );
  });
});

describe("trip item form", () => {
  it("leaves package defaults to the server", () => {
    expect(tripItemFormSchema.parse({ packageId: "tour-12" })).toEqual({
      packageId: "tour-12",
      itemKind: "activity",
      dayNumber: 1,
      startTime: "",
      notes: "",
    });
  });
  it.each(["custom", "activity", "tour", "transport"])(
    "allows a %s stop without a package",
    (itemKind) => {
      expect(
        tripItemFormSchema.parse({
          itemKind,
          title: "  Train  ",
          dayNumber: 30,
          startTime: "23:59",
          estimatedPriceLkr: 9999999999.99,
        }),
      ).toMatchObject({ title: "Train", dayNumber: 30, itemKind });
    },
  );
  it("accepts midnight, a free stop and maximum text lengths", () => {
    expect(
      tripItemFormSchema.safeParse({
        title: "T".repeat(200),
        destination: "d".repeat(120),
        notes: "n".repeat(1500),
        startTime: "00:00",
        estimatedPriceLkr: 0,
        dayNumber: 1,
      }).success,
    ).toBe(true);
  });
  it.each([
    { title: undefined },
    { title: "  " },
    { title: "a".repeat(201) },
    { destination: "a".repeat(121) },
    { notes: "a".repeat(1501) },
    { packageId: "" },
    { packageId: "p".repeat(81) },
    { itemKind: "meal" },
    { dayNumber: 0 },
    { dayNumber: 31 },
    { dayNumber: 1.2 },
    { startTime: "24:00" },
    { startTime: "10:60" },
    { startTime: "10:20:30" },
    { estimatedPriceLkr: -1 },
    { estimatedPriceLkr: 1.011 },
    { estimatedPriceLkr: 1e10 },
    { estimatedPriceLkr: Infinity },
  ])("rejects invalid stop fields %#", (fields) => {
    expect(
      tripItemFormSchema.safeParse({ title: "Stop", ...fields }).success,
    ).toBe(false);
  });
});

function stop(
  title: string,
  dayNumber: number,
  position: number,
  createdAt = "2026-12-01T09:00:00Z",
): TripItem {
  return {
    id: crypto.randomUUID(),
    tripId: crypto.randomUUID(),
    packageId: null,
    itemKind: "custom",
    dayNumber,
    position,
    title,
    destination: "",
    startTime: "",
    estimatedPriceLkr: 0,
    notes: "",
    createdAt,
    image: null,
    price: null,
    duration: null,
  };
}
describe("itinerary", () => {
  it("groups sparse days and orders by position then creation without mutating input", () => {
    const items = [
      stop("Train", 30, 0),
      stop("Tea", 1, 3),
      stop("Walk", 1, 2),
      stop("Bus", 1, 2, "2026-12-01T08:00:00Z"),
    ];
    expect(groupItemsByDay(Object.freeze(items))).toEqual([
      { dayNumber: 1, items: [items[3], items[2], items[1]] },
      { dayNumber: 30, items: [items[0]] },
    ]);
  });
  it("handles an empty trip", () => {
    expect(groupItemsByDay([])).toEqual([]);
    expect(tripEstimatedTotalLkr([])).toBe(0);
  });
  it("adds saved estimates to the cent independently of the current catalog price", () => {
    const items = [
      { ...stop("Tour", 1, 0), estimatedPriceLkr: 0.1, price: 3000 },
      { ...stop("Bus", 2, 0), estimatedPriceLkr: 0.2 },
      stop("Walk", 2, 1),
    ];
    expect(tripEstimatedTotalLkr(items)).toBe(0.3);
  });
});

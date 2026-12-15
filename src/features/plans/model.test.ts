import { describe, expect, it } from "vitest";
import {
  createPlanSchema,
  formatDateRange,
  plansSearchSchema,
  travelerPlansResultSchema,
} from "./model";

describe("plansSearchSchema", () => {
  const defaults = {
    q: "",
    destination: "",
    status: "open",
    mineOnly: false,
    page: 1,
  };
  it("defaults to open plans and drops unrelated parameters", () => {
    expect(plansSearchSchema.parse({})).toEqual(defaults);
    expect(
      plansSearchSchema.parse({
        q: "x".repeat(121),
        destination: "x".repeat(121),
        status: "draft",
        mineOnly: "maybe",
        page: "1001",
        travelerId: "other",
      }),
    ).toEqual(defaults);
  });
  it("normalizes a bookmarked search for the caller's plans", () => {
    expect(
      plansSearchSchema.parse({
        q: "  tea ",
        destination: " Ella ",
        status: "all",
        mineOnly: "true",
        page: "1000",
      }),
    ).toEqual({
      q: "tea",
      destination: "Ella",
      status: "all",
      mineOnly: true,
      page: 1000,
    });
  });
  it.each(["open", "fulfilled", "closed", "all"])(
    "accepts %s and preserves false",
    (status) => {
      expect(
        plansSearchSchema.parse({ status, mineOnly: "false" }),
      ).toMatchObject({ status, mineOnly: false });
    },
  );
  it.each([0, -1, 2.5, "NaN", 1001])("resets invalid page %s", (page) => {
    expect(plansSearchSchema.parse({ page }).page).toBe(1);
  });
});

const trip = {
  title: "Tea estates by train",
  destination: "Ella",
  startDate: "2030-01-01",
  endDate: "2030-01-08",
  travelers: 2,
};

describe("createPlanSchema", () => {
  it("trims fields and fills optional values", () => {
    expect(
      createPlanSchema.parse({
        ...trip,
        title: " Tea estates by train ",
        destination: " Ella ",
      }),
    ).toEqual({
      ...trip,
      budgetLkr: null,
      interests: "",
      languages: "",
      notes: "",
    });
  });
  it("accepts a single-day trip and a valid leap day", () => {
    expect(
      createPlanSchema.safeParse({
        ...trip,
        startDate: "2032-02-29",
        endDate: "2032-02-29",
      }).success,
    ).toBe(true);
  });
  it.each([
    { startDate: "2030-01-09" },
    { endDate: "2030-02-29" },
    { startDate: "2029-02-30" },
    { startDate: "0000-01-01" },
    { endDate: "" },
    { startDate: "01/01/2030" },
    { title: "  ab " },
    { destination: " " },
    { title: "x".repeat(161) },
    { destination: "x".repeat(121) },
    { interests: "x".repeat(241) },
    { languages: "x".repeat(161) },
    { notes: "x".repeat(1501) },
  ])("rejects invalid dates or text %#", (fields) => {
    expect(createPlanSchema.safeParse({ ...trip, ...fields }).success).toBe(
      false,
    );
  });
  it.each([1, 12, "3"])("accepts %s travelers", (travelers) => {
    expect(createPlanSchema.parse({ ...trip, travelers }).travelers).toBe(
      Number(travelers),
    );
  });
  it.each([0, 13, 1.5, "", true, null, undefined])(
    "rejects traveler count %s",
    (travelers) => {
      expect(createPlanSchema.safeParse({ ...trip, travelers }).success).toBe(
        false,
      );
    },
  );
  it.each([
    [undefined, null],
    [null, null],
    ["", null],
    ["  ", null],
    [0, 0],
    ["1500.75", 1500.75],
    [9999999999.99, 9999999999.99],
  ])("parses budget %s", (budgetLkr, expected) => {
    expect(createPlanSchema.parse({ ...trip, budgetLkr }).budgetLkr).toBe(
      expected,
    );
  });
  it.each([-0.01, "-1", 0.001, 10000000000, "abc", Infinity, NaN, false])(
    "rejects invalid budget %s",
    (budgetLkr) => {
      expect(createPlanSchema.safeParse({ ...trip, budgetLkr }).success).toBe(
        false,
      );
    },
  );
});

describe("formatDateRange", () => {
  it.each([
    ["2030-01-01", "1 Jan 2030"],
    ["2030-01-08", "1–8 Jan 2030"],
    ["2030-02-01", "1 Jan–1 Feb 2030"],
    ["2031-02-01", "1 Jan 2030–1 Feb 2031"],
  ])(
    "formats a range ending %s without shifting calendar days",
    (end, expected) => {
      expect(
        formatDateRange(trip.startDate, end).replace(/\s*–\s*/g, "–"),
      ).toBe(expected);
    },
  );
});

it("requires valid plan and account IDs and an explicit ownership flag", () => {
  const plan = {
    ...createPlanSchema.parse(trip),
    id: "c8d05102-a65b-4012-bb24-11aeb63e507e",
    travelerId: "078d9987-5596-46c1-a0be-aa909908944f",
    travelerName: "Pat",
    travelerAvatarMediaId: null,
    isOwner: false,
    status: "open",
    createdAt: "2030-01-01T00:00:00Z",
    updatedAt: "2030-01-01T00:00:00Z",
  };
  const result = {
    items: [plan],
    total: 1,
    counts: { open: 1, all: 1, mine: 0 },
    page: 1,
    pageSize: 20,
  };
  expect(travelerPlansResultSchema.parse(result)).toEqual(result);
  for (const invalid of [
    { id: "bad" },
    { travelerId: "bad" },
    { isOwner: "false" },
  ]) {
    expect(
      travelerPlansResultSchema.safeParse({
        ...result,
        items: [{ ...plan, ...invalid }],
      }).success,
    ).toBe(false);
  }
});

import { describe, expect, it } from "vitest";
import {
  canAttachLocalGuide,
  filterLocalGuides,
  guideAddonNotesSchema,
  type AvailableLocalGuide,
} from "./local-guide-model";

const guide: AvailableLocalGuide = {
  id: "anuki",
  displayName: "Anuki Perera",
  avatarMediaId: null,
  homeBase: "Kandy",
  currentLocation: "Nuwara Eliya",
  languages: "Sinhala,  English",
  specialties: "Tea country, Hiking",
  yearsExperience: 5,
  bio: "Birdwatching enthusiast",
  dailyFeeLkr: 8500,
  matchesDestination: true,
};
const guides = [
  guide,
  {
    ...guide,
    id: "ravi",
    displayName: "Ravi Kumar",
    homeBase: "Ella",
    currentLocation: "",
    languages: "Tamil, English",
    specialties: "Hiking",
    matchesDestination: false,
  },
  {
    ...guide,
    id: "mala",
    displayName: "Mala",
    homeBase: "",
    currentLocation: "",
    languages: "",
    specialties: "",
    matchesDestination: false,
  },
];

describe("filterLocalGuides", () => {
  it("keeps the incoming order with blank filters", () => {
    expect(filterLocalGuides(guides, " ", "\t")).toEqual(guides);
    expect(filterLocalGuides([], "", "")).toEqual([]);
  });

  it.each([
    ["  PERERA  ", "display name"],
    ["kaNDy", "home base"],
    ["ELIYA", "current location"],
    ["Tea COUNTRY", "specialties"],
    ["sInHaLa", "languages"],
  ])("finds %s in the %s", (query) => {
    expect(filterLocalGuides(guides, query, "")).toEqual([guide]);
  });

  it("combines search with the case-insensitive language tag", () => {
    expect(filterLocalGuides(guides, "hiking", " tamil ")).toEqual([guides[1]]);
    expect(filterLocalGuides(guides, "hiking", "ENGLISH")).toEqual(
      guides.slice(0, 2),
    );
    expect(filterLocalGuides(guides, "", "Eng")).toEqual([]);
    expect(filterLocalGuides(guides, "kandy", "Tamil")).toEqual([]);
  });

  it("returns no results for an unknown term or a term found only in the bio", () => {
    expect(filterLocalGuides(guides, "colombo", "")).toEqual([]);
    expect(filterLocalGuides(guides, "birdwatching", "")).toEqual([]);
  });
});

describe("canAttachLocalGuide", () => {
  it("allows upcoming bookings", () => {
    expect(canAttachLocalGuide({ status: "Upcoming" })).toBe(true);
  });

  it.each(["Completed", "Cancelled"] as const)(
    "disallows %s bookings",
    (status) => {
      expect(canAttachLocalGuide({ status })).toBe(false);
    },
  );
});

describe("guideAddonNotesSchema", () => {
  it("accepts empty notes and trims surrounding whitespace", () => {
    expect(guideAddonNotesSchema.parse("")).toBe("");
    expect(guideAddonNotesSchema.parse(" \t ")).toBe("");
    expect(guideAddonNotesSchema.parse("  Please meet us\nin Kandy.\n")).toBe(
      "Please meet us\nin Kandy.",
    );
  });

  it("allows up to 500 characters after trimming", () => {
    const notes = "a".repeat(500);
    expect(guideAddonNotesSchema.parse(` ${notes} `)).toBe(notes);
    expect(guideAddonNotesSchema.safeParse(`${notes}a`).success).toBe(false);
  });

  it.each([null, undefined, 500])("rejects non-string notes (%s)", (value) => {
    expect(guideAddonNotesSchema.safeParse(value).success).toBe(false);
  });
});

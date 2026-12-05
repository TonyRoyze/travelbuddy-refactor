import { describe, expect, it } from "vitest";
import { peopleSearchSchema, profileLinkForPerson } from "./model";

describe("people search and filter model", () => {
  it("validates defaults and normalizes invalid role/page inputs", () => {
    expect(peopleSearchSchema.parse({})).toEqual({
      role: "everyone",
      q: "",
      location: "",
      language: "",
      page: 1,
    });

    expect(
      peopleSearchSchema.parse({
        role: "buddies",
        q: "  tea ",
        location: " Ella ",
        language: " English ",
        page: "3",
      }),
    ).toEqual({
      role: "buddies",
      q: "tea",
      location: "Ella",
      language: "English",
      page: 3,
    });

    expect(
      peopleSearchSchema.parse({
        role: "admins",
        page: -4,
      }),
    ).toEqual({
      role: "everyone",
      q: "",
      location: "",
      language: "",
      page: 1,
    });
  });

  it("maps buddies and travelers to their public profile routes", () => {
    expect(
      profileLinkForPerson({ id: "buddy-1", roleKind: "buddy" }),
    ).toEqual({
      to: "/buddy/$id",
      params: { id: "buddy-1" },
    });
    expect(
      profileLinkForPerson({ id: "trav-1", roleKind: "traveler" }),
    ).toEqual({
      to: "/traveler/$id",
      params: { id: "trav-1" },
    });
  });
});

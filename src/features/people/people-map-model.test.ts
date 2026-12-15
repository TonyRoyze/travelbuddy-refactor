import { describe, expect, it } from "vitest";
import { sriLankanTowns } from "@/features/nearby/towns";
import { peopleSearchSchema, type PersonPin } from "./model";
import { distanceKm, resolvePersonCoordinates, townCoordinates } from "./people-map-model";

const person = { id: "first-person", currentLocation: "", homeBase: "", pin: null };

describe("people view", () => {
  it("accepts map links and defaults missing or invalid views to list", () => {
    expect(peopleSearchSchema.parse({ view: "map" }).view).toBe("map");
    expect(peopleSearchSchema.parse({}).view).toBe("list");
    expect(peopleSearchSchema.parse({ view: "gallery" }).view).toBe("list");
  });
});

describe("resolvePersonCoordinates", () => {
  it.each(sriLankanTowns)("maps %s near its town center", (town) => {
    const point = resolvePersonCoordinates({ ...person, homeBase: town });
    expect(point).toMatchObject({ area: town, source: "profile" });
    expect(distanceKm(point!, townCoordinates[town])).toBeLessThan(1);
  });

  it("prefers the current town and recognizes case and punctuation", () => {
    expect(resolvePersonCoordinates({
      ...person,
      currentLocation: "  nuwara-ELIYA, Sri Lanka ",
      homeBase: "Kandy",
    })).toMatchObject({ area: "Nuwara Eliya" });
  });

  it("falls back to home base without matching parts of unrelated town names", () => {
    expect(resolvePersonCoordinates({
      ...person,
      currentLocation: "Millawana",
      homeBase: "Galle district",
    })).toMatchObject({ area: "Galle" });
    expect(resolvePersonCoordinates({ ...person, currentLocation: "Ellawalla" })).toBeNull();
    expect(resolvePersonCoordinates(person)).toBeNull();
  });

  it("uses a stable, different offset for each person in the same town", () => {
    const first = { ...person, currentLocation: "Kandy" };
    const second = { ...first, id: "second-person" };
    const firstPoint = resolvePersonCoordinates(first);
    expect(firstPoint).toEqual(resolvePersonCoordinates(first));
    expect(firstPoint).not.toEqual(resolvePersonCoordinates(second));
  });

  it.each<PersonPin["source"]>(["pin", "meeting_point"])("preserves an explicit %s ahead of profile towns", (source) => {
    const pin = { area: "Matara", latitude: 5.95, longitude: 80.53, source };
    expect(resolvePersonCoordinates({
      ...person,
      pin,
      homeBase: "Colombo",
      currentLocation: "Kandy",
    })).toEqual(pin);
  });
});

describe("distanceKm", () => {
  it("returns zero for the same point", () => {
    expect(distanceKm(townCoordinates.Colombo, townCoordinates.Colombo)).toBe(0);
  });

  it("calculates symmetric great-circle distances in kilometers", () => {
    const { Colombo, Kandy } = townCoordinates;
    const distance = distanceKm(Colombo, Kandy);
    expect(distance).toBeCloseTo(94.35, 1);
    expect(distanceKm(Kandy, Colombo)).toBeCloseTo(distance, 10);
  });

  it("handles points on opposite sides of the international date line", () => {
    expect(distanceKm({ latitude: 0, longitude: 179.5 }, { latitude: 0, longitude: -179.5 }))
      .toBeCloseTo(111.195, 2);
  });
});

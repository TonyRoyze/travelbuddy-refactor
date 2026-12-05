import { describe, expect, it } from "vitest";
import {
  DEFAULT_GUESTS,
  guestsToTravelers,
  readRememberedGuests,
  readRememberedTravelers,
  travelerStorageKey,
  travelersToGuests,
  writeRememberedGuests,
  writeRememberedTravelers,
} from "./traveler-memory";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe("traveler count memory", () => {
  it("stores and reads per-user guest breakdowns with guest fallback", () => {
    const storage = memoryStorage();
    expect(readRememberedGuests(storage)).toBeNull();

    const guestChoice = { adults: 2, children: 1, infants: 1, pets: 0 };
    writeRememberedGuests(storage, guestChoice);
    expect(readRememberedGuests(storage)).toEqual(guestChoice);
    expect(readRememberedTravelers(storage, "user-1")).toBe(4);

    writeRememberedTravelers(storage, 6, "user-1", guestChoice);
    expect(readRememberedGuests(storage, "user-1")).toEqual({
      adults: 6,
      children: 0,
      infants: 0,
      pets: 0,
    });
    expect(readRememberedGuests(storage)).toEqual(guestChoice);
    expect(readRememberedGuests(storage, "user-2")).toEqual(guestChoice);
  });

  it("preserves guest breakdown when traveler count matches", () => {
    const previous = { adults: 2, children: 2, infants: 0, pets: 1 };
    expect(travelersToGuests(4, previous)).toEqual(previous);
    expect(travelersToGuests(5, previous)).toEqual({
      adults: 5,
      children: 0,
      infants: 0,
      pets: 1,
    });
    expect(travelersToGuests(99)).toEqual({
      adults: 12,
      children: 0,
      infants: 0,
      pets: 0,
    });
    expect(travelersToGuests(0)).toEqual(DEFAULT_GUESTS);
    expect(guestsToTravelers({ adults: 10, children: 5, infants: 0, pets: 1 })).toBe(12);
  });

  it("ignores invalid payloads, zero-traveler writes, and throwing storage", () => {
    const storage = memoryStorage();
    storage.setItem(travelerStorageKey(), "{not json");
    expect(readRememberedGuests(storage)).toBeNull();

    storage.setItem(
      travelerStorageKey(),
      JSON.stringify({ adults: 0, children: 0, infants: 0, pets: 1 }),
    );
    expect(readRememberedGuests(storage)).toBeNull();

    writeRememberedGuests(storage, { adults: 0, children: 0, infants: 0, pets: 0 }, "u1");
    expect(storage.getItem(travelerStorageKey("u1"))).toBeNull();

    const failingStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(readRememberedGuests(failingStorage)).toBeNull();
    expect(() => writeRememberedGuests(failingStorage, DEFAULT_GUESTS)).not.toThrow();
  });
});

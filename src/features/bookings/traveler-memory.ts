import type { Guests } from "@/features/catalog/guest-selector";

export const DEFAULT_GUESTS: Guests = {
  adults: 1,
  children: 0,
  infants: 0,
  pets: 0,
};

function isGuestCount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 12
  );
}

function parseGuests(value: unknown): Guests | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const obj = value as Record<string, unknown>;
  if (
    !isGuestCount(obj.adults) ||
    !isGuestCount(obj.children) ||
    !isGuestCount(obj.infants) ||
    !isGuestCount(obj.pets)
  ) {
    return null;
  }
  const total = obj.adults + obj.children + obj.infants;
  if (total < 1 || total > 12) return null;
  return {
    adults: obj.adults,
    children: obj.children,
    infants: obj.infants,
    pets: obj.pets,
  };
}

export const travelerStorageKey = (userId?: string) =>
  `travelbuddy:travelers:${userId ?? "guest"}`;

export function guestsToTravelers(guests: Guests): number {
  return Math.min(
    12,
    Math.max(0, guests.adults + guests.children + guests.infants),
  );
}

export function travelersToGuests(count: number, previous?: Guests): Guests {
  const clamped = Number.isFinite(count)
    ? Math.min(12, Math.max(1, Math.trunc(count)))
    : 1;
  const pets = previous
    ? Math.min(12, Math.max(0, Math.trunc(previous.pets)))
    : 0;
  if (previous && guestsToTravelers(previous) === clamped) {
    return { ...previous, pets };
  }
  return {
    adults: clamped,
    children: 0,
    infants: 0,
    pets,
  };
}

export function readRememberedGuests(
  storage: Pick<Storage, "getItem"> | null,
  userId?: string,
): Guests | null {
  if (!storage) return null;
  try {
    const raw = userId
      ? (storage.getItem(travelerStorageKey(userId)) ??
        storage.getItem(travelerStorageKey()))
      : storage.getItem(travelerStorageKey());
    if (!raw) return null;
    return parseGuests(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writeRememberedGuests(
  storage: Pick<Storage, "setItem"> | null,
  guests: Guests,
  userId?: string,
): void {
  if (!storage) return;
  const parsed = parseGuests(guests);
  if (!parsed) return;
  try {
    storage.setItem(travelerStorageKey(userId), JSON.stringify(parsed));
  } catch {
    // Ignore storage unavailability or quota failures.
  }
}

export function readRememberedTravelers(
  storage: Pick<Storage, "getItem"> | null,
  userId?: string,
): number | null {
  const guests = readRememberedGuests(storage, userId);
  return guests ? guestsToTravelers(guests) : null;
}

export function writeRememberedTravelers(
  storage: Pick<Storage, "setItem"> | null,
  count: number,
  userId?: string,
  previous?: Guests,
): void {
  writeRememberedGuests(storage, travelersToGuests(count, previous), userId);
}

import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/features/auth/session";
import type { Guests } from "@/features/catalog/guest-selector";
import {
  DEFAULT_GUESTS,
  guestsToTravelers,
  readRememberedGuests,
  travelerStorageKey,
  writeRememberedGuests,
  writeRememberedTravelers,
} from "./traveler-memory";

const CHANGE_EVENT = "travelbuddy:travelers-changed";

function getStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function notifyChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
}

export function useRememberedTravelers() {
  const { session } = useSession();
  const userId = session?.user.id;
  const [, setRevision] = useState(0);

  useEffect(() => {
    const bump = () => setRevision((value) => value + 1);
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === travelerStorageKey(userId) ||
        event.key === travelerStorageKey()
      ) {
        bump();
      }
    };
    window.addEventListener(CHANGE_EVENT, bump);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, bump);
      window.removeEventListener("storage", onStorage);
    };
  }, [userId]);

  const stored = readRememberedGuests(getStorage(), userId);
  const hasRemembered = stored !== null;
  const guests = stored ?? DEFAULT_GUESTS;
  const travelers = guestsToTravelers(guests);

  const rememberGuests = useCallback(
    (next: Guests) => {
      if (guestsToTravelers(next) < 1) return;
      writeRememberedGuests(getStorage(), next, userId);
      notifyChange();
    },
    [userId],
  );

  const rememberTravelers = useCallback(
    (count: number) => {
      const storage = getStorage();
      const previous = readRememberedGuests(storage, userId) ?? undefined;
      writeRememberedTravelers(storage, count, userId, previous);
      notifyChange();
    },
    [userId],
  );

  return {
    guests,
    travelers,
    hasRemembered,
    rememberGuests,
    rememberTravelers,
  };
}

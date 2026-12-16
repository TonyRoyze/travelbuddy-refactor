import { lazy, Suspense, useRef } from "react";
import { Search, UsersRound } from "lucide-react";

const loadGuestPopover = () =>
  import("./guest-selector-popover").then((module) => ({
    default: module.GuestSelectorPopover,
  }));
const GuestSelectorPopover = lazy(loadGuestPopover);

export type Guests = {
  adults: number;
  children: number;
  infants: number;
  pets: number;
};

export function GuestSelector({
  value,
  onChange,
  open,
  onOpenChange,
}: {
  value: Guests;
  onChange: (value: Guests) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const people = value.adults + value.children + value.infants;
  const summary = [
    people ? `${people} ${people === 1 ? "guest" : "guests"}` : "",
    value.pets ? `${value.pets} ${value.pets === 1 ? "pet" : "pets"}` : "",
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <>
      <div
        className="home-guest-segment"
        data-has-guests={summary ? true : undefined}
        data-open={open || undefined}
      >
        <button
          ref={anchor}
          type="button"
          className="home-guest-trigger"
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={`Who: ${summary || "Add guests"}`}
          onPointerEnter={() => void loadGuestPopover()}
          onFocus={() => void loadGuestPopover()}
          onClick={() => onOpenChange(!open)}
        >
          <span className="home-search-label">
            <UsersRound aria-hidden="true" /> Who
          </span>
          <span className="home-guest-summary">{summary || "Add guests"}</span>
        </button>
        <button
          type="submit"
          className="home-search-submit"
          aria-label="Search experiences"
        >
          <Search aria-hidden="true" />
          <span>Explore</span>
        </button>
      </div>
      {open && (
        <Suspense fallback={null}>
          <GuestSelectorPopover
            anchor={anchor}
            value={value}
            onChange={onChange}
            open={open}
            onOpenChange={onOpenChange}
          />
        </Suspense>
      )}
    </>
  );
}

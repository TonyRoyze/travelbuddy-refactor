import { lazy, Suspense, useState, type FormEvent, type ReactNode } from "react";
import { Search, CalendarDays } from "lucide-react";
import type { Guests } from "./guest-selector";
import type { SearchSuggestion } from "./search-input";

const MobileSearchSheet = lazy(() =>
  import("./mobile-search-sheet").then((module) => ({
    default: module.MobileSearchSheet,
  })),
);

type Props = {
  destination: string;
  onDestinationChange: (value: string, suggestion?: SearchSuggestion) => void;
  suggestions: SearchSuggestion[];
  loading: boolean;
  date: string;
  endDate: string;
  onDatesChange: (start: string, end: string) => void;
  guests: Guests;
  onGuestsChange: (value: Guests) => void;
  onSearch: (event: FormEvent<HTMLFormElement>) => void | boolean;
  filters?: ReactNode;
  filterSummary?: string;
  onClearFilters?: () => void;
  error?: string;
};

const formatDate = (value: string) =>
  new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(
    new Date(`${value}T12:00:00`),
  );

export function MobileSearch(props: Props) {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<"where" | "when" | "who" | "filters">(
    "where",
  );
  const people =
    props.guests.adults + props.guests.children + props.guests.infants;
  const guestSummary =
    [
      people ? `${people} ${people === 1 ? "guest" : "guests"}` : "",
      props.guests.pets ? `${props.guests.pets} pets` : "",
    ]
      .filter(Boolean)
      .join(", ") || "Add guests";
  const dateSummary = props.date
    ? `${formatDate(props.date)}${props.endDate ? ` – ${formatDate(props.endDate)}` : " · Add end date"}`
    : "Add dates";

  return (
    <>
      <button
        type="button"
        className="mobile-search-launch md:hidden"
        onClick={() => {
          setSection("where");
          setOpen(true);
        }}
      >
        <Search aria-hidden="true" />
        <span>
          <strong>{props.destination || "Where to?"}</strong>
          <small>
            {props.date ? dateSummary : "Any dates"} ·{" "}
            {people ? guestSummary : "Add guests"}
          </small>
        </span>
        <span className="mobile-search-launch-filter">
          <span className="sr-only">Open search filters</span>
          <CalendarDays aria-hidden="true" />
        </span>
      </button>
      {open && (
        <Suspense fallback={null}>
          <MobileSearchSheet
            {...props}
            open={open}
            onOpenChange={setOpen}
            section={section}
            onSectionChange={setSection}
            dateSummary={dateSummary}
            guestSummary={guestSummary}
            people={people}
          />
        </Suspense>
      )}
    </>
  );
}

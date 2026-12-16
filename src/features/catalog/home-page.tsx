import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Compass,
  MapPin,
  Calendar as CalendarIcon,
  Sparkles,
  Building2,
  Landmark,
  Utensils,
  Trees,
} from "lucide-react";
import { catalogQuery } from "@/lib/queries";
import { rpc } from "@/lib/supabase";
import { searchSchema } from "@/lib/validation";
import { useLiveNowUpdates } from "@/lib/live-now";
import { Loading, NoResults, Problem } from "@/components/custom-ui/feedback";
import { ExperienceCard } from "./experience-card";
import { Media } from "./media";
import { destinations } from "./destinations";
import { destinationSlug } from "./destination-links";
import { MobileSearch } from "./mobile-search";
import { GuestSelector, type Guests } from "./guest-selector";
import { guestsToTravelers } from "@/features/bookings/traveler-memory";
import { useRememberedTravelers } from "@/features/bookings/use-remembered-travelers";
import type { SearchSuggestion } from "./search-input";

const loadHomeDatePopover = () =>
  import("./home-date-popover").then((module) => ({
    default: module.HomeDatePopover,
  }));
const HomeDatePopover = lazy(loadHomeDatePopover);

const categories = [
  { label: "Tours", category: "Tours & sightseeing", icon: Landmark },
  { label: "Food & drink", category: "Food & drink", icon: Utensils },
  { label: "Attractions", category: "Tickets & passes", icon: Compass },
  { label: "Day trips", category: "Day trips", icon: Sparkles },
  { label: "Wildlife", category: "Wildlife", icon: Trees },
  {
    label: "Cultural experiences",
    category: "Cultural experiences",
    icon: Landmark,
  },
];

const defaultCatalogFilters = searchSchema.parse({});

export function HomePage() {
  const navigate = useNavigate();
  const [searchError, setSearchError] = useState("");
  const [date, setDate] = useState("");
  const [destinationText, setDestinationText] = useState("");
  const [selectedSuggestion, setSelectedSuggestion] =
    useState<SearchSuggestion>();
  const [destinationOpen, setDestinationOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [debouncedDestination, setDebouncedDestination] = useState("");
  const [guestsOpen, setGuestsOpen] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const [endDate, setEndDate] = useState("");
  const dateAnchor = useRef<HTMLButtonElement>(null);
  const destinationContainer = useRef<HTMLLabelElement>(null);
  const { guests: rememberedGuests, rememberGuests } = useRememberedTravelers();
  const [draftGuests, setDraftGuests] = useState<Guests | null>(null);
  const guests = draftGuests ?? rememberedGuests;
  const setGuests = (next: Guests) => {
    setDraftGuests(next);
    rememberGuests(next);
  };
  const travelers = guestsToTravelers(guests);
  const query = useQuery(catalogQuery(defaultCatalogFilters));
  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedDestination(destinationText.trim()),
      180,
    );
    return () => window.clearTimeout(timer);
  }, [destinationText]);
  useEffect(() => {
    if (!destinationOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        destinationContainer.current &&
        !destinationContainer.current.contains(event.target as Node)
      ) {
        setDestinationOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [destinationOpen]);
  const destinationMatches = useQuery({
    queryKey: ["search-suggestions", debouncedDestination],
    enabled: debouncedDestination.length >= 2,
    queryFn: async () =>
      (await rpc("search_suggestions", {
        query: debouncedDestination,
      })) as unknown as SearchSuggestion[],
    staleTime: 30000,
    retry: false,
  });
  useLiveNowUpdates();
  const packages = query.data?.items ?? [];
  const popularDestinations: SearchSuggestion[] = Array.from(
    new Map(
      packages
        .filter((item) => item.destination.trim())
        .map((item) => [
          item.destination,
          { value: item.destination, kind: "destination" as const },
        ]),
    ).values(),
  ).slice(0, 7);
  const suggestionItems =
    destinationText.trim().length >= 2
      ? destinationText.trim() === debouncedDestination
        ? (destinationMatches.data ?? [])
        : []
      : popularDestinations;

  function chooseSuggestion(item: SearchSuggestion) {
    setDestinationText(item.value);
    setSelectedSuggestion(item);
    setDestinationOpen(false);
    setHighlightedIndex(-1);
  }

  function onDestinationKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!destinationOpen) {
      if (event.key === "ArrowDown") {
        setDestinationOpen(true);
        setHighlightedIndex(0);
      }
      return;
    }
    if (event.key === "Escape") {
      setDestinationOpen(false);
      setHighlightedIndex(-1);
    } else if (event.key === "ArrowDown" && suggestionItems.length > 0) {
      event.preventDefault();
      setHighlightedIndex((i) => (i + 1) % suggestionItems.length);
    } else if (event.key === "ArrowUp" && suggestionItems.length > 0) {
      event.preventDefault();
      setHighlightedIndex(
        (i) => (i - 1 + suggestionItems.length) % suggestionItems.length,
      );
    } else if (
      event.key === "Enter" &&
      highlightedIndex >= 0 &&
      highlightedIndex < suggestionItems.length
    ) {
      event.preventDefault();
      chooseSuggestion(suggestionItems[highlightedIndex]);
    }
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!destinationText.trim() && !date && !travelers && !guests.pets) {
      setSearchError(
        "Choose a destination, dates, or guests before searching.",
      );
      return false;
    }
    setSearchError("");
    if (travelers >= 1) rememberGuests(guests);
    const data = new FormData(event.currentTarget);
    void navigate({
      to: "/search",
      search: searchSchema.parse({
        q:
          selectedSuggestion &&
          !["destination", "country", "category"].includes(
            selectedSuggestion.kind,
          )
            ? selectedSuggestion.value
            : selectedSuggestion
              ? undefined
              : destinationText || data.get("q"),
        destination:
          selectedSuggestion?.kind === "destination"
            ? selectedSuggestion.value
            : undefined,
        country:
          selectedSuggestion?.kind === "country"
            ? selectedSuggestion.value
            : undefined,
        category:
          selectedSuggestion?.kind === "category"
            ? selectedSuggestion.value
            : undefined,
        date: date || undefined,
        travelers: travelers || undefined,
      }),
    });
  }

  return (
    <div className="home-page utrippers-home">
      {/* A landscape led welcome to Sri Lanka */}
      <section className="home-hero relative">
        <div className="utrippers-hero-art" aria-hidden="true">
          <div className="utrippers-hero-night" />
        </div>
        <div className="utrippers-hero-shade" aria-hidden="true" />
        <div className="utrippers-hero-content relative">
          <h1>
            Find your next
            <br />
            <span>great story.</span>
          </h1>
          <p className="hero-description">
            Discover unforgettable experiences, wherever you go.
          </p>

          <div className="mt-8 w-full md:hidden">
            <MobileSearch
              destination={destinationText}
              onDestinationChange={(value, suggestion) => {
                setDestinationText(value);
                setSelectedSuggestion(suggestion);
              }}
              suggestions={
                destinationText.trim().length >= 2
                  ? suggestionItems
                  : popularDestinations.length
                    ? popularDestinations
                    : destinations.map((place) => ({
                        value: place.query,
                        kind: "destination" as const,
                      }))
              }
              loading={
                destinationText.trim().length >= 2 &&
                destinationMatches.isFetching
              }
              date={date}
              endDate={endDate}
              onDatesChange={(start, end) => {
                setDate(start);
                setEndDate(end);
              }}
              guests={guests}
              onGuestsChange={setGuests}
              onSearch={search}
              error={searchError}
            />
          </div>

          {/* Search Bar Embedded in Hero */}
          <div
            className="home-search-band hidden w-full mt-8 sm:mt-10 md:block"
            data-guests-open={guestsOpen || undefined}
          >
            <form
              className="home-search w-full bg-background text-foreground shadow-2xl rounded-2xl sm:rounded-full border border-border p-2"
              onSubmit={search}
            >
              <label
                ref={destinationContainer}
                className="home-search-place home-search-field relative text-left"
                htmlFor="home-where"
              >
                <span className="home-search-label text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                  <MapPin className="size-3.5 text-primary" /> Where
                </span>
                <div className="home-destination-input">
                  <input
                    id="home-where"
                    name="q"
                    role="combobox"
                    aria-expanded={destinationOpen}
                    aria-controls="home-destination-listbox"
                    aria-autocomplete="list"
                    maxLength={120}
                    autoComplete="off"
                    placeholder="Search destinations"
                    className="home-destination-input-control"
                    value={destinationText}
                    onFocus={() => setDestinationOpen(true)}
                    onKeyDown={onDestinationKeyDown}
                    onChange={(event) => {
                      setDestinationText(event.target.value);
                      setSelectedSuggestion(undefined);
                      setDestinationOpen(true);
                      setHighlightedIndex(-1);
                    }}
                  />
                </div>
                {destinationOpen && (
                  <div
                    className="home-destination-popover absolute top-[calc(100%+12px)] left-0 z-50"
                    role="region"
                    aria-label="Destination suggestions"
                  >
                    <div className="home-destination-popover-heading">
                      {destinationText.trim().length >= 2
                        ? "Matching destinations and experiences"
                        : "Suggested destinations"}
                    </div>
                    {suggestionItems.length ? (
                      <div
                        id="home-destination-listbox"
                        role="listbox"
                        className="home-destination-list"
                      >
                        {suggestionItems.map((item, index) => {
                          const Icon =
                            item.kind === "country"
                              ? Building2
                              : item.kind === "category"
                                ? Compass
                                : item.kind === "package"
                                  ? Sparkles
                                  : MapPin;
                          const country = packages.find(
                            (result) => result.destination === item.value,
                          )?.country;
                          const description =
                            item.kind === "destination"
                              ? country
                                ? `Explore experiences · ${country}`
                                : "Explore local experiences"
                              : item.kind === "country"
                                ? "Explore experiences around the country"
                                : item.kind === "category"
                                  ? "Browse this experience category"
                                  : "View this experience";
                          return (
                            <button
                              type="button"
                              role="option"
                              aria-selected={highlightedIndex === index}
                              data-highlighted={
                                highlightedIndex === index ? "" : undefined
                              }
                              key={`${item.kind}:${item.value}`}
                              className="home-destination-option"
                              onMouseEnter={() => setHighlightedIndex(index)}
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => chooseSuggestion(item)}
                            >
                              <span
                                className="home-destination-icon"
                                data-kind={item.kind}
                              >
                                <Icon aria-hidden="true" />
                              </span>
                              <span className="home-destination-copy">
                                <strong>{item.value}</strong>
                                <small>{description}</small>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="home-destination-empty">
                        {destinationMatches.isPending
                          ? "Finding places…"
                          : "No matches yet. Keep typing or search this place."}
                      </p>
                    )}
                  </div>
                )}
              </label>

              <button
                ref={dateAnchor}
                type="button"
                className="home-date-trigger"
                aria-expanded={dateOpen}
                aria-haspopup="dialog"
                aria-label={`When: ${date ? `${date}${endDate ? ` to ${endDate}` : ""}` : "Choose dates"}`}
                onPointerEnter={() => void loadHomeDatePopover()}
                onFocus={() => void loadHomeDatePopover()}
                onClick={() => setDateOpen((open) => !open)}
              >
                <span className="home-search-label">
                  <CalendarIcon aria-hidden="true" /> When
                </span>
                <span className="home-date-value">
                  {date
                    ? `${new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(`${date}T12:00:00`))}${endDate ? ` – ${new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(new Date(`${endDate}T12:00:00`))}` : " · Choose end date"}`
                    : "Add dates"}
                </span>
              </button>
              {dateOpen && (
                <Suspense fallback={null}>
                  <HomeDatePopover
                    anchor={dateAnchor}
                    open={dateOpen}
                    onOpenChange={setDateOpen}
                    date={date}
                    endDate={endDate}
                    onSelectRange={(start, end) => {
                      setDate(start);
                      setEndDate(end);
                    }}
                  />
                </Suspense>
              )}

              <GuestSelector
                value={guests}
                onChange={setGuests}
                open={guestsOpen}
                onOpenChange={setGuestsOpen}
              />
            </form>
          </div>
        </div>
      </section>

      {searchError && (
        <p
          role="alert"
          className="home-search-error mx-auto hidden px-6 text-center font-medium text-destructive md:block"
        >
          {searchError}
        </p>
      )}

      {guestsOpen && (
        <div
          className="home-search-backdrop fixed inset-0 z-40 bg-black/40 backdrop-blur-xs"
          onClick={() => setGuestsOpen(false)}
          aria-hidden="true"
        />
      )}

      <div className="utrippers-home-content">
        <nav
          className="utrippers-categories"
          aria-label="Experience categories"
        >
          {categories.map(({ label, category, icon: Icon }) => (
            <Link key={category} to="/search" search={{ category }}>
              <Icon size={20} aria-hidden="true" />
              <span>{label}</span>
            </Link>
          ))}
        </nav>

        {/* Top Experiences Grid */}
        {(query.isPending || query.error || packages.length > 0) && (
          <section aria-labelledby="home-experiences-title">
            <div className="flex items-center justify-between mb-6">
              <div>
                <p className="utrippers-eyebrow">
                  A little curiosity goes a long way
                </p>
                <h2
                  id="home-experiences-title"
                  className="utrippers-section-title"
                >
                  Find your next story.
                </h2>
              </div>
              <Link
                to="/search"
                search={{ country: "Sri Lanka" }}
                className="text-sm font-semibold text-primary hover:underline flex items-center gap-1"
              >
                See all <ArrowRight className="size-4" />
              </Link>
            </div>

            {query.isPending ? (
              <Loading />
            ) : query.error ? (
              <Problem error={query.error} />
            ) : !packages.length ? (
              <NoResults
                title="More experiences are on the way"
                description="Explore another destination to find your next adventure."
              />
            ) : (
              <div className="utrippers-experience-grid">
                {packages.slice(0, 12).map((experience) => (
                  <ExperienceCard
                    key={experience.id}
                    experience={experience}
                    travelers={travelers || undefined}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {/* Popular Destinations Grid */}
        <section aria-labelledby="home-destinations-title">
          <div className="flex items-center justify-between mb-6">
            <div>
              <p className="utrippers-eyebrow">Start with a place</p>
              <h2
                id="home-destinations-title"
                className="utrippers-section-title"
              >
                Where will curiosity take you?
              </h2>
            </div>
          </div>

          <div className="utrippers-destination-grid">
            {destinations.map((destination) => (
              <Link
                key={destination.name}
                to="/destinations/$slug"
                params={{ slug: destinationSlug(destination.name) }}
                className="group relative block aspect-[16/10] overflow-hidden rounded-2xl bg-neutral-900 shadow-md"
              >
                <Media
                  src={destination.image}
                  alt={destination.name}
                  className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />
                <div className="absolute bottom-0 inset-x-0 p-5 text-white flex items-end justify-between">
                  <div>
                    <h3 className="text-xl font-bold">{destination.name}</h3>
                    <p className="text-xs text-neutral-300">
                      {destination.country}
                    </p>
                  </div>
                  <span className="flex size-9 items-center justify-center rounded-full bg-white/20 backdrop-blur-md text-white group-hover:bg-primary transition-colors">
                    <ArrowRight className="size-4" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

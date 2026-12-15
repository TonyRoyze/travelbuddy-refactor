import { lazy, Suspense, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  Compass,
  Globe,
  List,
  Map as MapIcon,
  MapPin,
  Search,
  Sparkles,
  UsersRound,
} from "lucide-react";
import { peopleSearchQuery } from "./queries";
import {
  peopleSearchSchema,
  profileLinkForPerson,
  type PeopleRoleFilter,
  type PeopleSearchFilters,
  type PersonSummary,
} from "./model";
import { splitProfileTags } from "@/features/account/profile-model";
import { ProfileAvatar } from "@/features/account/profile-avatar";
import { LocationAutocomplete } from "@/components/custom-ui/location-autocomplete";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { Loading, NoResults, Problem } from "@/components/custom-ui/feedback";
import { cn } from "@/lib/utils";

const PeopleMap = lazy(() =>
  import("./people-map").then(({ PeopleMap }) => ({ default: PeopleMap })),
);

const roleOptions: Array<{ value: PeopleRoleFilter; label: string }> = [
  { value: "everyone", label: "Everyone" },
  { value: "buddies", label: "Local Buddies" },
  { value: "travelers", label: "Travellers" },
];

export function PeoplePage({ filters }: { filters: PeopleSearchFilters }) {
  const navigate = useNavigate();
  const [formKey, setFormKey] = useState(0);
  const query = useQuery({
    ...peopleSearchQuery(filters),
    enabled: filters.view === "list",
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = peopleSearchSchema.parse({
      role: filters.role,
      q: String(form.get("q") ?? ""),
      location: String(form.get("location") ?? ""),
      language: String(form.get("language") ?? ""),
      page: 1,
      view: filters.view,
    });
    void navigate({ to: "/people", search: next });
  }

  function clearFilters() {
    setFormKey((value) => value + 1);
    void navigate({
      to: "/people",
      search: peopleSearchSchema.parse({ role: filters.role, view: filters.view }),
    });
  }

  const counts = filters.view === "list" ? query.data?.counts : undefined;
  const items = query.data?.items ?? [];
  const hasActiveCriteria = !!(filters.q || filters.location || filters.language);

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            Community
          </p>
          <h1>Meet local buddies and fellow travellers</h1>
          <p className="mt-2 max-w-2xl text-muted-foreground">
            Filter by role, destination, language, or shared interests to
            connect with locals and travelers across Sri Lanka.
          </p>
        </div>
        <div
          role="navigation"
          aria-label="Discovery mode"
          className="inline-flex rounded-full border bg-muted/40 p-1"
        >
          <Link
            to="/search"
            search={{
              q: filters.q,
              destination: filters.location,
            }}
            className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <Compass className="size-4" aria-hidden="true" />
            Experiences
          </Link>
          <span
            aria-current="page"
            className="inline-flex items-center gap-1.5 rounded-full bg-background px-3.5 py-1.5 text-sm font-semibold text-foreground shadow-xs"
          >
            <UsersRound className="size-4 text-primary" aria-hidden="true" />
            People
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Filter people by role" className="flex flex-wrap gap-2">
          {roleOptions.map((option) => {
          const active = filters.role === option.value;
          const count = counts?.[option.value];
          return (
            <Button
              key={option.value}
              type="button"
              variant={active ? "default" : "outline"}
              aria-pressed={active}
              onClick={() =>
                void navigate({
                  to: "/people",
                  search: { ...filters, role: option.value, page: 1 },
                })
              }
            >
              <span>{option.label}</span>
              {typeof count === "number" && (
                <span
                  className={cn(
                    "ml-1 rounded-full px-2 py-0.5 text-xs tabular-nums",
                    active
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {count}
                </span>
              )}
            </Button>
          );
          })}
        </div>
        <div role="group" aria-label="People view" className="inline-flex gap-1 rounded-lg border bg-muted/40 p-1">
          {([
            { view: "list", label: "List", Icon: List },
            { view: "map", label: "Map", Icon: MapIcon },
          ] as const).map(({ view, label, Icon }) => (
            <Button
              key={view}
              type="button"
              size="sm"
              variant={filters.view === view ? "default" : "ghost"}
              aria-pressed={filters.view === view}
              onClick={() => void navigate({ to: "/people", search: { ...filters, view } })}
            >
              <Icon aria-hidden="true" />
              {label}
            </Button>
          ))}
        </div>
      </div>

      <form
        key={JSON.stringify([filters.role, filters.q, filters.location, filters.language, filters.page, formKey])}
        onSubmit={submit}
        className="grid items-end gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
      >
        <Field>
          <FieldLabel htmlFor="people-q">Search people</FieldLabel>
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="people-q"
              name="q"
              defaultValue={filters.q}
              placeholder="Name, interests, or specialties"
              className="pl-9"
              maxLength={120}
            />
          </div>
        </Field>
        <Field>
          <FieldLabel htmlFor="people-location">Location</FieldLabel>
          <LocationAutocomplete
            id="people-location"
            name="location"
            defaultValue={filters.location}
            placeholder="Any city or area"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="people-language">Language</FieldLabel>
          <Input
            id="people-language"
            name="language"
            defaultValue={filters.language}
            placeholder="e.g. English, Sinhala"
            maxLength={60}
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="submit">Apply</Button>
          {hasActiveCriteria && (
            <Button type="button" variant="outline" onClick={clearFilters}>
              Clear
            </Button>
          )}
        </div>
      </form>

      {filters.view === "map" ? (
        <Suspense fallback={<Loading />}>
          <PeopleMap filters={filters} />
        </Suspense>
      ) : query.isPending ? (
        <Loading />
      ) : query.error ? (
        <div className="flex flex-col gap-3">
          <Problem error={query.error} />
          <Button variant="outline" onClick={() => void query.refetch()}>
            Retry people search
          </Button>
        </div>
      ) : !items.length ? (
        <NoResults
          title="No matching people found"
          description="Try switching between Everyone, Local Buddies, and Travellers or clearing your filters."
        />
      ) : (
        <>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            Showing {items.length} of {query.data.total}{" "}
            {query.data.total === 1 ? "person" : "people"}
          </p>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((person) => (
              <PersonCard key={person.id} person={person} />
            ))}
          </div>
          {query.data.total > query.data.pageSize && (
            <div className="mt-4 flex items-center justify-center gap-4">
              <Button
                variant="outline"
                disabled={filters.page === 1}
                onClick={() =>
                  void navigate({
                    to: "/people",
                    search: { ...filters, page: filters.page - 1 },
                  })
                }
              >
                Previous
              </Button>
              <span className="text-sm">Page {filters.page}</span>
              <Button
                variant="outline"
                disabled={
                  filters.page * query.data.pageSize >= query.data.total
                }
                onClick={() =>
                  void navigate({
                    to: "/people",
                    search: { ...filters, page: filters.page + 1 },
                  })
                }
              >
                Next
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function PersonCard({ person }: { person: PersonSummary }) {
  const link = profileLinkForPerson(person);
  const location = person.currentLocation || person.homeBase;
  const languages = splitProfileTags(person.languages);
  const tags = splitProfileTags(
    person.roleKind === "buddy" ? person.specialties : person.interests,
  );

  return (
    <article className="flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-xs transition-shadow hover:shadow-md">
      <div className="flex items-start gap-4">
        <ProfileAvatar
          name={person.displayName}
          mediaId={person.avatarMediaId}
          className="size-16 text-lg"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={person.roleKind === "buddy" ? "default" : "secondary"}>
              {person.roleKind === "buddy" ? "Local Buddy" : "Traveller"}
            </Badge>
            {person.online && (
              <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
                Online now
              </Badge>
            )}
          </div>
          <h2 className="mt-2 truncate text-lg font-semibold">
            <Link {...link} className="hover:text-primary">
              {person.displayName}
            </Link>
          </h2>
          {location && (
            <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
              <MapPin className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span className="truncate">{location}</span>
            </p>
          )}
        </div>
      </div>

      {person.bio && (
        <p className="line-clamp-3 text-sm text-muted-foreground">
          {person.bio}
        </p>
      )}

      {languages.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Globe className="size-3.5 text-muted-foreground" aria-hidden="true" />
          {languages.slice(0, 4).map((lang) => (
            <Badge key={lang} variant="secondary">
              {lang}
            </Badge>
          ))}
        </div>
      )}

      {tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Sparkles className="size-3.5 text-muted-foreground" aria-hidden="true" />
          {tags.slice(0, 4).map((tag) => (
            <Badge key={tag} variant="outline">
              {tag}
            </Badge>
          ))}
        </div>
      )}

      <div className="mt-auto flex items-center justify-between gap-3 border-t border-border/60 pt-3 text-sm">
        <span className="text-xs text-muted-foreground">
          {person.roleKind === "buddy"
            ? `${person.packagesCount} ${person.packagesCount === 1 ? "experience" : "experiences"}`
            : person.travelStyle || "Open to local plans"}
        </span>
        <Link
          {...link}
          className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
        >
          View profile
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

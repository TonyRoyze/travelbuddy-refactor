export type PeopleRoleFilter = "everyone" | "buddies" | "travelers";

export type PeopleSearchFilters = {
  role: PeopleRoleFilter;
  q: string;
  location: string;
  language: string;
  page: number;
  view: "list" | "map";
};

function parsePeopleSearch(input: unknown): PeopleSearchFilters {
  const obj =
    typeof input === "object" && input !== null
      ? (input as Record<string, unknown>)
      : {};
  const role: PeopleRoleFilter =
    obj.role === "buddies" || obj.role === "travelers" ? obj.role : "everyone";
  const trimMax = (v: unknown, max: number) => {
    if (typeof v !== "string") return "";
    const trimmed = v.trim();
    return trimmed.length <= max ? trimmed : "";
  };
  const rawPage =
    obj.page === undefined || obj.page === null || obj.page === ""
      ? NaN
      : Number(obj.page);
  const page =
    Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= 1000 ? rawPage : 1;
  const view = obj.view === "map" ? "map" : "list";
  return {
    role,
    q: trimMax(obj.q, 120),
    location: trimMax(obj.location, 120),
    language: trimMax(obj.language, 60),
    page,
    view,
  };
}

export const peopleSearchSchema = {
  parse: parsePeopleSearch,
  safeParse(input: unknown) {
    return { success: true as const, data: parsePeopleSearch(input) };
  },
};

export interface PersonSummary {
  id: string;
  displayName: string;
  roleKind: "buddy" | "traveler";
  avatarMediaId: string | null;
  homeBase: string;
  currentLocation: string;
  languages: string;
  bio: string;
  interests: string;
  travelStyle: string;
  specialties: string;
  yearsExperience: number | null;
  online: boolean;
  packagesCount: number;
}

export interface AreaCoordinates {
  latitude: number;
  longitude: number;
}

export interface PersonPin extends AreaCoordinates {
  area: string;
  source: "pin" | "meeting_point";
}

export interface NearbyPersonSummary extends PersonSummary {
  pin: PersonPin | null;
}

export interface AccountMapPinInput extends AreaCoordinates {
  area: string;
  visible: boolean;
}

export interface AccountMapPin extends AccountMapPinInput {
  updatedAt: string;
}

export interface PeopleSearchResult {
  items: PersonSummary[];
  total: number;
  counts: {
    everyone: number;
    buddies: number;
    travelers: number;
  };
  page: number;
  pageSize: number;
}

export function profileLinkForPerson(
  person: Pick<PersonSummary, "id" | "roleKind">,
) {
  return person.roleKind === "buddy"
    ? ({ to: "/buddy/$id", params: { id: person.id } } as const)
    : ({ to: "/traveler/$id", params: { id: person.id } } as const);
}

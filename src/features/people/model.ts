import { z } from "zod";

const peopleRoleFilters = ["everyone", "buddies", "travelers"] as const;
export type PeopleRoleFilter = (typeof peopleRoleFilters)[number];

export const peopleSearchSchema = z.object({
  role: z.enum(peopleRoleFilters).catch("everyone"),
  q: z.string().trim().max(120).catch(""),
  location: z.string().trim().max(120).catch(""),
  language: z.string().trim().max(60).catch(""),
  page: z.coerce.number().int().min(1).max(1000).catch(1),
  view: z.enum(["list", "map"]).catch("list"),
});

export type PeopleSearchFilters = z.infer<typeof peopleSearchSchema>;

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

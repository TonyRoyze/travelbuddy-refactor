import { queryOptions } from "@tanstack/react-query";
import { rpc } from "@/lib/supabase";
import type {
  AccountMapPin,
  NearbyPersonSummary,
  PeopleSearchFilters,
  PeopleSearchResult,
} from "./model";

type DirectoryFilters = Pick<PeopleSearchFilters, "role" | "q" | "location" | "language">;

export const peopleSearchQuery = ({ role, q, location, language, page }: DirectoryFilters & { page: number }) =>
  queryOptions({
    queryKey: ["people", { role, q, location, language, page }],
    queryFn: async () =>
      (await rpc("search_people", {
        filters: { role, q, location, language, page },
      })) as unknown as PeopleSearchResult,
    staleTime: 15_000,
  });

export const nearbyPeopleKey = ["nearby-people"] as const;

export const nearbyPeopleQuery = ({ role, q, location, language }: DirectoryFilters) =>
  queryOptions({
    queryKey: [...nearbyPeopleKey, { role, q, location, language }],
    queryFn: async () =>
      (await rpc("nearby_people", {
        filters: { role, q, location, language },
      })) as unknown as NearbyPersonSummary[],
    staleTime: 15_000,
  });

export const myMapPinQuery = (userId: string) =>
  queryOptions({
    queryKey: ["my-map-pin", userId],
    queryFn: async () => (await rpc("my_map_pin", {})) as unknown as AccountMapPin | null,
    staleTime: 15_000,
  });

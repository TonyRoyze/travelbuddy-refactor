import { queryOptions } from "@tanstack/react-query";
import { rpc } from "@/lib/supabase";
import type { PeopleSearchFilters, PeopleSearchResult } from "./model";

export const peopleSearchQuery = (filters: PeopleSearchFilters) =>
  queryOptions({
    queryKey: ["people", filters],
    queryFn: async () =>
      (await rpc("search_people", {
        filters,
      })) as unknown as PeopleSearchResult,
    staleTime: 15_000,
  });

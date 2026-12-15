import { queryOptions } from "@tanstack/react-query";
import { rpc } from "@/lib/supabase";
import { travelerPlansResultSchema, type PlansSearchFilters } from "./model";

export const plansQueryKey = ["traveler-plans"] as const;

export const travelerPlansQuery = (
  filters: PlansSearchFilters,
  userId?: string,
) =>
  queryOptions({
    // Owner actions and the My Plans count depend on the current session.
    queryKey: [...plansQueryKey, userId, filters],
    queryFn: async () =>
      travelerPlansResultSchema.parse(await rpc("traveler_plans", { filters })),
    staleTime: 15_000,
  });

import {
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { rpc } from "@/lib/supabase";
import { tripFormSchema, tripItemFormSchema, tripSchema } from "./model";

export const tripsQuery = () =>
  queryOptions({
    queryKey: ["trips"],
    queryFn: async () => tripSchema.array().parse(await rpc("trips", {})),
  });

export async function saveTrip(fields: unknown, tripId?: string) {
  const parsed = tripFormSchema.safeParse(fields);
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  return tripSchema.parse(
    await rpc("save_trip", { input: parsed.data, trip_id: tripId }),
  );
}

export async function addTripItem(tripId: string, fields: unknown) {
  const parsed = tripItemFormSchema.safeParse(fields);
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  await rpc("add_trip_item", { trip_id: tripId, input: parsed.data });
}

export function useTripMutation<T, V>(
  mutationFn: (variables: V) => Promise<T>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () =>
      client.invalidateQueries({ queryKey: tripsQuery().queryKey }),
  });
}

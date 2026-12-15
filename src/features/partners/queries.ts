import {
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { rpc } from "@/lib/supabase";
import type { PartnerWorkspace } from "./model";

export const supplierPartnersQuery = () =>
  queryOptions({
    queryKey: ["supplier-partners"],
    queryFn: async () =>
      (await rpc("supplier_partners", {})) as unknown as PartnerWorkspace,
    retry: false,
  });

export function usePartnerMutation<T>(
  mutationFn: (input: T) => Promise<unknown>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () =>
      client.invalidateQueries({ queryKey: supplierPartnersQuery().queryKey }),
  });
}

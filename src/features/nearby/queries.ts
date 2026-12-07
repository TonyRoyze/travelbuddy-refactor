import { queryOptions } from "@tanstack/react-query";
import { rpc } from "@/lib/supabase";
import type { ProviderDiscovery } from "./types";
export const providerDiscoveryQuery = () =>
  queryOptions({
    queryKey: ["provider-discovery"],
    queryFn: async () =>
      (await rpc("provider_discovery", {})) as unknown as ProviderDiscovery,
    staleTime: 0,
  });

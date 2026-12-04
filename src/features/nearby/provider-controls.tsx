import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { rpc } from "@/lib/supabase";
import { useSession } from "@/features/auth/session";
import { providerDiscoveryQuery } from "./queries";
import { heartbeatKey, useProviderHeartbeat } from "./provider-heartbeat";
import { broadcastLiveNowChange } from "@/lib/live-now";
import type { ProviderPresence } from "./types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Problem, Loading } from "@/components/custom-ui/feedback";
export function ProviderControls() {
  const { session } = useSession();
  const discovery = useQuery(providerDiscoveryQuery());
  const heartbeat = useProviderHeartbeat();
  const client = useQueryClient();
  const toggle = useMutation({
    onMutate: async () => {
      await client.cancelQueries({ queryKey: heartbeatKey(session!.user.id) });
    },
    mutationFn: async (accepting: boolean) =>
      (await rpc("set_provider_accepting", {
        accepting_requests: accepting,
      })) as unknown as ProviderPresence,
    onSuccess: (status) => {
      client.setQueryData(heartbeatKey(session!.user.id), status);
      void client.invalidateQueries({ queryKey: ["account"] });
      void client.invalidateQueries({ queryKey: ["catalog"] });
      void client.invalidateQueries({ queryKey: ["package"] });
      void client.invalidateQueries({ queryKey: ["provider-discovery"] });
      void client.invalidateQueries({ queryKey: ["nearby-live"] });
      broadcastLiveNowChange();
    },
  });
  if (discovery.isPending) return <Loading />;
  if (discovery.error)
    return (
      <div className="flex flex-col gap-3">
        <Problem error={discovery.error} />
        <Button variant="outline" onClick={() => void discovery.refetch()}>
          Retry provider settings
        </Button>
      </div>
    );
  const presence = heartbeat.data ?? discovery.data.presence;
  return (
    <section className="flex flex-col gap-5">
      <div>
        <h2>Live availability</h2>
        <p className="mt-2 text-muted-foreground">
          Let travelers know when you’re ready to receive requests.
        </p>
      </div>
      <Button
        type="button"
        variant={presence.accepting ? "outline" : "default"}
        disabled={toggle.isPending}
        onClick={() => toggle.mutate(!presence.accepting)}
      >
        {toggle.isPending
          ? "Updating availability…"
          : presence.accepting
            ? "Go offline"
            : "Go online"}
      </Button>
      <Badge
        variant={presence.online && !heartbeat.error ? "default" : "secondary"}
      >
        {presence.online && !heartbeat.error
          ? "Online and accepting requests"
          : presence.accepting
            ? "Reconnecting…"
            : "Offline"}
      </Badge>
      <p className="text-sm text-muted-foreground">
        Go offline to stop appearing in live discovery immediately. Your choice
        is saved until you go online again. Existing booking messages and their
        notifications stay enabled. While online, keep the app open; you’ll
        disappear from live discovery within two minutes of losing connection.
      </p>
      {toggle.error && <Problem error={toggle.error} />}
    </section>
  );
}

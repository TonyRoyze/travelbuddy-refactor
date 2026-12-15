import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin } from "lucide-react";
import { Loading, Problem } from "@/components/custom-ui/feedback";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldLabel } from "@/components/ui/field";
import { sriLankanTowns } from "@/features/nearby/towns";
import { rpc } from "@/lib/supabase";
import type { AccountMapPin, AreaCoordinates } from "./model";
import { townCoordinates } from "./people-map-model";
import { myMapPinQuery, nearbyPeopleKey } from "./queries";

export type MapArea = AreaCoordinates & { area: string };

export function PeopleMapPinEditor({
  userId,
  draft,
  picking,
  onChangeArea,
  onTogglePicking,
  onClose,
}: {
  userId: string;
  draft: MapArea | null;
  picking: boolean;
  onChangeArea: (area: MapArea) => void;
  onTogglePicking: () => void;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const options = myMapPinQuery(userId);
  const pinQuery = useQuery(options);
  const [visibility, setVisibility] = useState<boolean>();
  const saved = pinQuery.data;
  const area = draft ?? saved;
  const visible = visibility ?? saved?.visible ?? true;
  const town = sriLankanTowns.find((town) => town === area?.area);

  const changePin = useMutation({
    mutationFn: async (action: "save" | "clear") => {
      if (action === "clear") {
        await rpc("clear_account_map_pin", {});
        return null;
      }
      if (!area) throw new Error("Choose an area to save your pin.");
      return (await rpc("save_account_map_pin", {
        input: {
          area: area.area,
          latitude: area.latitude,
          longitude: area.longitude,
          visible,
        },
      })) as unknown as AccountMapPin;
    },
    onSuccess: (pin) => {
      if (client.getQueryState(options.queryKey)) {
        client.setQueryData(options.queryKey, pin);
      }
      void client.invalidateQueries({ queryKey: nearbyPeopleKey });
      onClose();
    },
  });

  return (
    <section
      id="people-map-pin-editor"
      aria-label="Pin my area"
      className="flex flex-col gap-3 rounded-xl border bg-card p-4"
    >
      {pinQuery.isPending ? (
        <Loading />
      ) : pinQuery.error ? (
        <>
          <Problem error={pinQuery.error} />
          <Button variant="outline" className="self-start" onClick={() => void pinQuery.refetch()}>
            Retry area settings
          </Button>
        </>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            changePin.mutate("save");
          }}
        >
          <p className="text-sm text-muted-foreground">
            Share an approximate area. The map can also show towns from public
            profiles and published meeting points.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1.5">
              <FieldLabel htmlFor="people-map-town">Town or area</FieldLabel>
              <select
                id="people-map-town"
                className="h-11 max-w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring"
                value={town ?? (area ? "map-area" : "")}
                disabled={changePin.isPending}
                onChange={(event) => {
                  const town = sriLankanTowns.find((option) => option === event.target.value);
                  if (town) onChangeArea({ area: town, ...townCoordinates[town] });
                }}
              >
                <option disabled value="">Choose a Sri Lankan town</option>
                {area && !town && <option value="map-area">{area.area}</option>}
                {sriLankanTowns.map((town) => <option key={town}>{town}</option>)}
              </select>
            </div>
            <Button
              type="button"
              size="sm"
              variant={picking ? "secondary" : "outline"}
              aria-pressed={picking}
              disabled={changePin.isPending}
              onClick={onTogglePicking}
            >
              <MapPin aria-hidden="true" />
              {picking ? "Cancel map selection" : "Pick on map"}
            </Button>
          </div>
          <FieldLabel className="min-h-7 items-center">
            <Checkbox checked={visible} onCheckedChange={setVisibility} disabled={changePin.isPending} />
            Show my area pin on the public map
          </FieldLabel>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={!area || picking || changePin.isPending}>
              Save area pin
            </Button>
            {saved && (
              <Button type="button" size="sm" variant="destructive" disabled={changePin.isPending} onClick={() => changePin.mutate("clear")}>
                Clear pin
              </Button>
            )}
          </div>
          {changePin.error && <Problem error={changePin.error} />}
        </form>
      )}
    </section>
  );
}

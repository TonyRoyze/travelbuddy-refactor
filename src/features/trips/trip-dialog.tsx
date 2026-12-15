import { DatePicker } from "@/components/custom-ui/date-picker";
import { Problem } from "@/components/custom-ui/feedback";
import { LocationAutocomplete } from "@/components/custom-ui/location-autocomplete";
import { SelectCombobox } from "@/components/custom-ui/select-combobox";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { rpc } from "@/lib/supabase";
import type { Trip, TripItemKind } from "./model";
import { addTripItem, saveTrip, useTripMutation } from "./queries";

export type TripAction =
  | { type: "create" }
  | { type: "edit" | "delete"; trip: Trip }
  | { type: "add"; trip: Trip; dayNumber: number };

const titles = {
  create: "New trip",
  edit: "Edit trip",
  delete: "Delete trip",
  add: "Add stop",
};
const labels: Record<TripItemKind, string> = {
  custom: "Custom stop",
  activity: "Activity",
  tour: "Tour",
  transport: "Transport",
};

export function TripDialog({
  action,
  onClose,
  onSaved,
}: {
  action: TripAction;
  onClose: () => void;
  onSaved: (id?: string) => void;
}) {
  const trip = action.type === "create" ? undefined : action.trip;
  const deleting = action.type === "delete";
  const adding = action.type === "add";
  const mutation = useTripMutation(async (form: FormData) => {
    if (action.type === "delete") {
      await rpc("delete_trip", { trip_id: action.trip.id });
      return undefined;
    }
    const fields = Object.fromEntries(form);
    if (action.type === "add") {
      await addTripItem(action.trip.id, {
        ...fields,
        dayNumber: Number(form.get("dayNumber")),
        estimatedPriceLkr: Number(form.get("estimatedPriceLkr")),
      });
      return action.trip.id;
    }
    return (await saveTrip(fields, trip?.id)).id;
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) onClose();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{titles[action.type]}</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {deleting
              ? `Delete “${trip?.title}” and all its stops? This cannot be undone.`
              : adding
                ? `Plan a stop for ${trip?.title}.`
                : "Give your trip a name. You can fill in the rest later."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid min-w-0 gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            mutation.mutate(new FormData(event.currentTarget), {
              onSuccess: onSaved,
            });
          }}
        >
          {!deleting && (
            <>
              <div className="grid gap-2">
                <Label htmlFor="plan-title">
                  {adding ? "Stop name" : "Trip name"}
                </Label>
                <Input
                  id="plan-title"
                  name="title"
                  required
                  maxLength={adding ? 200 : 140}
                  defaultValue={adding ? "" : trip?.title}
                  placeholder={
                    adding ? "Train to Ella" : "Hill country by rail"
                  }
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="plan-destination">Destination</Label>
                <LocationAutocomplete
                  id="plan-destination"
                  name="destination"
                  defaultValue={trip?.destination}
                />
              </div>
              {action.type === "add" ? (
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid min-w-0 gap-2">
                    <Label htmlFor="plan-kind">Type</Label>
                    <SelectCombobox
                      id="plan-kind"
                      name="itemKind"
                      defaultValue="custom"
                      options={Object.entries(labels).map(([value, label]) => ({
                        value,
                        label,
                      }))}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="plan-day">Day</Label>
                    <Input
                      id="plan-day"
                      name="dayNumber"
                      type="number"
                      min={1}
                      max={30}
                      required
                      defaultValue={action.dayNumber}
                    />
                  </div>
                  <div className="grid min-w-0 gap-2">
                    <Label htmlFor="plan-time">Start time</Label>
                    <Input id="plan-time" name="startTime" type="time" />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="plan-price">Estimate (LKR)</Label>
                    <Input
                      id="plan-price"
                      name="estimatedPriceLkr"
                      type="number"
                      min={0}
                      max={9999999999.99}
                      step="0.01"
                      placeholder="0"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid min-w-0 gap-2">
                    <Label htmlFor="plan-start">Start date</Label>
                    <DatePicker
                      id="plan-start"
                      name="startDate"
                      defaultValue={trip?.startDate ?? ""}
                    />
                  </div>
                  <div className="grid min-w-0 gap-2">
                    <Label htmlFor="plan-end">End date</Label>
                    <DatePicker
                      id="plan-end"
                      name="endDate"
                      defaultValue={trip?.endDate ?? ""}
                    />
                  </div>
                </div>
              )}
              <div className="grid gap-2">
                <Label htmlFor="plan-notes">Notes</Label>
                <Textarea
                  id="plan-notes"
                  name="notes"
                  maxLength={1500}
                  defaultValue={adding ? "" : trip?.notes}
                />
              </div>
            </>
          )}
          {mutation.error && <Problem error={mutation.error} />}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={mutation.isPending}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant={deleting ? "destructive" : "default"}
              disabled={mutation.isPending}
            >
              {mutation.isPending
                ? deleting
                  ? "Deleting…"
                  : "Saving…"
                : deleting || adding
                  ? titles[action.type]
                  : trip
                    ? "Save changes"
                    : "Create trip"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

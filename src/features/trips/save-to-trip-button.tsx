import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { Bookmark, Check } from "lucide-react";
import { Loading, Problem } from "@/components/custom-ui/feedback";
import { SelectCombobox } from "@/components/custom-ui/select-combobox";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSession } from "@/features/auth/session";
import type { Experience } from "@/features/catalog/types";
import { useMoney } from "@/features/currency/currency-provider";
import type { TripItemKind } from "./model";
import { addTripItem, saveTrip, tripsQuery, useTripMutation } from "./queries";

type SaveProps = {
  experience: Pick<
    Experience,
    "id" | "title" | "destination" | "price" | "category"
  >;
  itemKind?: TripItemKind;
  compact?: boolean;
  returnTo?: string;
};

function SaveForm({ experience, itemKind }: SaveProps) {
  const trips = useQuery(tripsQuery());
  const client = useQueryClient();
  const [selected, setSelected] = useState<string>();
  const selection = selected ?? trips.data?.[0]?.id ?? "new";
  const id = useId();
  const save = useTripMutation(async (form: FormData) => {
    let trip = trips.data?.find((t) => t.id === selection);
    if (selection === "new") {
      trip = await saveTrip({
        title: form.get("title"),
        destination: experience.destination,
      });
      // Keep the trip available if the second request fails.
      const created = trip;
      client.setQueryData(tripsQuery().queryKey, (previous = []) => [
        created,
        ...previous,
      ]);
      setSelected(created.id);
    }
    if (!trip) throw new Error("Choose an available trip.");
    const dayNumber = Number(form.get("dayNumber"));
    await addTripItem(trip.id, {
      packageId: experience.id,
      title: experience.title,
      destination: experience.destination,
      estimatedPriceLkr: experience.price,
      itemKind:
        itemKind ??
        (experience.category === "Tours & sightseeing" ? "tour" : "activity"),
      dayNumber,
    });
    return { title: trip.title, dayNumber };
  });
  if (trips.isPending) return <Loading />;
  if (trips.error) return <Problem error={trips.error} />;
  if (save.isSuccess)
    return (
      <>
        <p role="status" className="flex items-center gap-2 wrap-anywhere">
          <Check className="size-5 shrink-0 text-primary" aria-hidden />
          Saved to day {save.data.dayNumber} of {save.data.title}.
        </p>
        <Link to="/trips" className={buttonVariants()}>
          View trip planner
        </Link>
      </>
    );
  return (
    <form
      className="grid min-w-0 gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(new FormData(event.currentTarget));
      }}
    >
      {trips.data.length > 0 && (
        <div className="grid min-w-0 gap-2">
          <Label htmlFor={id}>Trip</Label>
          <SelectCombobox
            id={id}
            value={selection}
            onValueChange={setSelected}
            disabled={save.isPending}
            options={[
              { value: "new", label: "Create a new trip" },
              ...trips.data.map((t) => ({ value: t.id, label: t.title })),
            ]}
          />
        </div>
      )}
      {selection === "new" && (
        <div className="grid gap-2">
          <Label htmlFor={id + "-name"}>New trip name</Label>
          <Input
            id={id + "-name"}
            name="title"
            required
            maxLength={140}
            placeholder={
              experience.destination
                ? `Trip to ${experience.destination}`
                : "My next trip"
            }
          />
        </div>
      )}
      <div className="grid gap-2">
        <Label htmlFor={id + "-day"}>Day</Label>
        <Input
          id={id + "-day"}
          name="dayNumber"
          type="number"
          required
          min={1}
          max={30}
          defaultValue={1}
        />
      </div>
      {save.error && <Problem error={save.error} />}
      <Button type="submit" disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Save to trip"}
      </Button>
    </form>
  );
}

export function SaveToTripButton(props: SaveProps) {
  const { compact, experience, returnTo } = props;
  const { session, ready } = useSession();
  const navigate = useNavigate();
  const href = useLocation({ select: (location) => location.href });
  const money = useMoney();
  const button = (
    <Button
      type="button"
      variant={compact ? "secondary" : "outline"}
      size={compact ? "icon" : "default"}
      className={
        compact
          ? "absolute top-2 right-2 z-10 size-10 rounded-full bg-background/95 text-primary shadow-sm hover:bg-background"
          : undefined
      }
      aria-label={compact ? `Save ${experience.title} to trip` : undefined}
      title="Save to trip"
      disabled={!ready}
      onClick={
        !session
          ? () =>
              navigate({ to: "/login", search: { returnTo: returnTo ?? href } })
          : undefined
      }
    >
      <Bookmark aria-hidden />
      {!compact && "Save to trip"}
    </Button>
  );
  if (!session) return button;
  return (
    <Dialog>
      <DialogTrigger render={button} />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save to trip</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {experience.title} · {money(experience.price)}
          </DialogDescription>
        </DialogHeader>
        <SaveForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

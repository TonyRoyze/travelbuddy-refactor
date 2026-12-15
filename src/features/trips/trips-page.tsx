import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { addDays, format, parseISO } from "date-fns";
import {
  Bus,
  CalendarDays,
  Compass,
  MapPin,
  MapPinned,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Loading, NoResults, Problem } from "@/components/custom-ui/feedback";
import { Button, buttonVariants } from "@/components/ui/button";
import { useSession } from "@/features/auth/session";
import { Media } from "@/features/catalog/media";
import { useMoney } from "@/features/currency/currency-provider";
import { rpc } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import {
  groupItemsByDay,
  tripEstimatedTotalLkr,
  type Trip,
  type TripItem,
} from "./model";
import { tripsQuery, useTripMutation } from "./queries";
import { TripDialog, type TripAction } from "./trip-dialog";

function tripDates({ startDate, endDate }: Trip) {
  const start = startDate && format(parseISO(startDate), "d MMM yyyy");
  const end = endDate && format(parseISO(endDate), "d MMM yyyy");
  if (start && end) return start === end ? start : `${start} – ${end}`;
  if (start) return `From ${start}`;
  if (end) return `Until ${end}`;
  return "Dates flexible";
}

function Stop({ item }: { item: TripItem }) {
  const money = useMoney();
  const remove = useTripMutation(() =>
    rpc("remove_trip_item", { item_id: item.id }),
  );
  const Icon = {
    transport: Bus,
    tour: MapPinned,
    activity: Compass,
    custom: MapPin,
  }[item.itemKind];
  return (
    <li className="py-4">
      <div className="flex items-start gap-3">
        {item.image ? (
          <Media
            src={item.image}
            alt=""
            className="size-14 shrink-0 rounded-xl object-cover sm:size-20"
          />
        ) : (
          <div className="grid size-14 shrink-0 place-items-center rounded-xl bg-muted text-primary sm:size-20">
            <Icon aria-hidden />
          </div>
        )}
        <div className="min-w-0 flex-1 wrap-anywhere">
          <p className="text-xs text-muted-foreground">
            {item.startTime && (
              <strong className="mr-2 text-foreground">{item.startTime}</strong>
            )}
            <span className="capitalize">{item.itemKind}</span>
            {item.duration && ` · ${item.duration}`}
          </p>
          <h4 className="mt-1 font-semibold">
            {item.packageId ? (
              <Link
                className="text-primary hover:underline"
                to="/experience/$id"
                params={{ id: item.packageId }}
                search={{}}
              >
                {item.title}
              </Link>
            ) : (
              item.title
            )}
          </h4>
          {item.destination && (
            <p className="text-sm text-muted-foreground">{item.destination}</p>
          )}
          {item.notes && (
            <p className="mt-2 text-sm whitespace-pre-wrap">{item.notes}</p>
          )}
          <p className="mt-1 text-sm font-medium tabular-nums">
            {money(item.estimatedPriceLkr)}
          </p>
          {item.price !== null && item.price !== item.estimatedPriceLkr && (
            <p className="text-xs text-muted-foreground">
              Now listed at {money(item.price)}
            </p>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Remove ${item.title} from day ${item.dayNumber}`}
          disabled={remove.isPending}
          onClick={() => remove.mutate()}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>
      {remove.error && <Problem error={remove.error} />}
    </li>
  );
}

function Itinerary({
  trip,
  onAction,
}: {
  trip: Trip;
  onAction: (action: TripAction) => void;
}) {
  const money = useMoney();
  const days = groupItemsByDay(trip.items);
  return (
    <section className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-60 wrap-anywhere">
          <h2>{trip.title}</h2>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-sm text-muted-foreground [&_svg]:size-4 [&_svg]:shrink-0">
            {trip.destination && (
              <span className="flex items-center gap-1">
                <MapPin aria-hidden />
                {trip.destination}
              </span>
            )}
            <span className="flex items-center gap-1">
              <CalendarDays aria-hidden />
              {tripDates(trip)}
            </span>
          </div>
        </div>
        <div className="flex gap-1">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onAction({ type: "edit", trip })}
          >
            <Pencil aria-hidden />
            Edit trip
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Delete trip"
            onClick={() => onAction({ type: "delete", trip })}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
      </div>
      {trip.notes && (
        <p className="mt-4 max-w-prose text-sm whitespace-pre-wrap wrap-anywhere">
          {trip.notes}
        </p>
      )}
      <div className="my-6 flex flex-wrap items-center justify-between gap-4 rounded-xl bg-secondary p-4 text-secondary-foreground">
        <div>
          <p className="text-sm">Estimated budget</p>
          <strong className="text-xl tabular-nums">
            {money(tripEstimatedTotalLkr(trip.items))}
          </strong>
        </div>
        <Button
          onClick={() =>
            onAction({
              type: "add",
              trip,
              dayNumber: days.at(-1)?.dayNumber ?? 1,
            })
          }
        >
          <Plus aria-hidden />
          Add stop
        </Button>
      </div>
      {!days.length && (
        <NoResults
          title="Plan your first day"
          description="Add a stop here or save an experience from Explore."
        />
      )}
      {days.map(({ dayNumber, items }) => (
        <section
          key={dayNumber}
          className="relative ml-4 border-l pb-5 pl-7 last:pb-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex flex-wrap items-baseline gap-x-3 font-semibold">
              <span
                aria-hidden
                className="absolute top-1.5 -left-4 grid size-8 place-items-center rounded-full bg-primary text-sm text-primary-foreground"
              >
                {dayNumber}
              </span>
              Day {dayNumber}
              {trip.startDate && (
                <span className="text-sm font-normal text-muted-foreground">
                  {format(
                    addDays(parseISO(trip.startDate), dayNumber - 1),
                    "EEE, d MMM",
                  )}
                </span>
              )}
            </h3>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Add a stop to day ${dayNumber}`}
              onClick={() => onAction({ type: "add", trip, dayNumber })}
            >
              <Plus aria-hidden />
              Add stop
            </Button>
          </div>
          <ol className="divide-y">
            {items.map((item) => (
              <Stop key={item.id} item={item} />
            ))}
          </ol>
        </section>
      ))}
      <Link
        className={buttonVariants({ variant: "outline" })}
        to="/search"
        search={{}}
      >
        <Compass aria-hidden />
        Explore experiences
      </Link>
    </section>
  );
}

export function TripsPage() {
  const { session, ready } = useSession();
  const trips = useQuery({ ...tripsQuery(), enabled: !!session });
  const [selected, setSelected] = useState<string>();
  const [action, setAction] = useState<TripAction>();
  if (!ready) return <Loading />;
  if (!session)
    return (
      <Link
        to="/login"
        search={{ returnTo: "/trips" }}
        className={buttonVariants()}
      >
        Sign in to plan a trip
      </Link>
    );
  if (trips.isPending) return <Loading />;
  if (trips.error) return <Problem error={trips.error} />;
  const active = trips.data.find((t) => t.id === selected) ?? trips.data[0];
  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1>Trip planner</h1>
        <Button onClick={() => setAction({ type: "create" })}>
          <Plus aria-hidden />
          New trip
        </Button>
      </div>
      {active ? (
        <div className="grid items-start gap-6 md:grid-cols-[14rem_minmax(0,1fr)] lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-10">
          <nav
            aria-label="Your trips"
            className="flex min-w-0 gap-2 overflow-x-auto p-1 md:flex-col"
          >
            {trips.data.map((trip) => (
              <button
                key={trip.id}
                type="button"
                aria-current={trip.id === active.id ? "true" : undefined}
                className={cn(
                  "w-52 shrink-0 cursor-pointer rounded-xl p-3 text-left text-sm hover:bg-muted focus-visible:outline-ring md:w-full",
                  trip.id === active.id &&
                    "bg-secondary text-secondary-foreground hover:bg-secondary",
                )}
                onClick={() => setSelected(trip.id)}
              >
                <strong className="block truncate">{trip.title}</strong>
                <span className="mt-1 block text-xs">{tripDates(trip)}</span>
              </button>
            ))}
          </nav>
          <Itinerary trip={active} onAction={setAction} />
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 py-10">
          <MapPinned className="size-12 text-primary" aria-hidden />
          <NoResults
            title="Where would you like to go?"
            description="Start a new trip or save an experience to build your first itinerary."
          />
          <Link
            className={buttonVariants({ variant: "outline" })}
            to="/search"
            search={{}}
          >
            <Compass aria-hidden />
            Explore experiences
          </Link>
        </div>
      )}
      {action && (
        <TripDialog
          action={action}
          onClose={() => setAction(undefined)}
          onSaved={(id) => {
            setSelected(id);
            setAction(undefined);
          }}
        />
      )}
    </div>
  );
}

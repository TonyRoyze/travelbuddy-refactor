import { SaveToTripButton } from "@/features/trips/save-to-trip-button";
import { DatePicker } from "@/components/custom-ui/date-picker";
import { useMoney } from "@/features/currency/currency-provider";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { useRef, useState } from "react";
import { BookingPolicy } from "@/features/bookings/policy";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  MapPin,
  Clock,
  Star,
  Check,
  MessageCircle,
  Send,
  ArrowRight,
} from "lucide-react";
import { packageQuery } from "@/lib/queries";
import { useLiveNowUpdates } from "@/lib/live-now";
import { rpc } from "@/lib/supabase";
import { today, type Selection } from "@/lib/validation";
import type { Availability } from "./types";
import { useSession } from "@/features/auth/session";
import { VideoMedia } from "./media";
import { PhotoGallery } from "./photo-gallery";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectCombobox } from "@/components/custom-ui/select-combobox";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { addDays } from "./selection";
import { useCart } from "@/features/bookings/cart-provider";
import { useRememberedTravelers } from "@/features/bookings/use-remembered-travelers";
import { CartStorageNotice } from "@/features/bookings/cart-page";
import { Problem, Loading } from "@/components/custom-ui/feedback";
import { Badge } from "@/components/ui/badge";
import { ExperienceReviews } from "@/features/reviews/reviews";
import { ShareExperienceInChatDialog } from "@/features/messaging/package-share-dialog";
export function ExperiencePage({
  id,
  initial,
}: {
  id: string;
  initial: Omit<Selection, "travelers"> & { travelers?: number; item?: string };
}) {
  useLiveNowUpdates();
  const money = useMoney();
  const detail = useQuery(packageQuery(id));
  const { travelers: rememberedTravelers, rememberTravelers } =
    useRememberedTravelers();
  const [selection, setSelection] = useState<
    Omit<Selection, "travelers"> & { travelers?: number }
  >(() => ({
    ...initial,
    date:
      initial.date &&
      initial.date >= today() &&
      initial.date <= addDays(today(), 180)
        ? initial.date
        : undefined,
  }));
  const travelers = selection.travelers ?? rememberedTravelers;
  const cart = useCart();
  const editing = cart.items.find(
    (item) => item.id === initial.item && item.experienceId === id,
  );
  const [cartNotice, setCartNotice] = useState("");
  const [cartError, setCartError] = useState<unknown>();
  const saving = useRef(false);
  const [adding, setAdding] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const navigate = useNavigate();
  const { session } = useSession();
  const availability = useQuery({
    queryKey: [
      "availability",
      id,
      selection.date,
      selection.option,
      travelers,
    ],
    enabled: !!detail.data,
    queryFn: async () => {
      const args = {
        package_id: id,
        day: selection.date ?? today(),
        option_index: detail.data?.options[selection.option]
          ? selection.option
          : 0,
        travelers,
      };
      let result = (await rpc("availability", args)) as unknown as Availability;
      if (!selection.date && result.next && result.next.date !== args.day)
        result = (await rpc("availability", {
          ...args,
          day: result.next.date,
        })) as unknown as Availability;
      return result;
    },
    staleTime: 10_000,
    refetchInterval: 20_000,
    refetchIntervalInBackground: false,
  });
  if (detail.isPending) return <Loading />;
  if (detail.error) return <Problem error={detail.error} />;
  const p = detail.data;
  const highlights = p.highlights.filter((text) => text.trim());
  const included = p.included.filter((text) => text.trim());
  const notIncluded = p.notIncluded.filter((text) => text.trim());
  const itinerary = p.itinerary.filter(
    (step) => step.title.trim() || step.detail.trim(),
  );
  const a = availability.data;
  const date = selection.date ?? a?.date ?? today();
  const option = p.options[selection.option] ? selection.option : 0;
  const slots =
    a?.slots.filter((s) => s.remaining >= travelers) ?? [];
  const time = slots.some((s) => s.time === selection.time)
    ? selection.time
    : slots[0]?.time;
  const chosen = { option, travelers, date, time };
  const back =
    "/experience/" +
    encodeURIComponent(id) +
    "?" +
    new URLSearchParams({
      ...chosen,
      ...(editing ? { item: editing.id } : {}),
      option: String(chosen.option),
      travelers: String(chosen.travelers),
      time: time ?? "",
    }).toString();
  async function book(checkout = true) {
    if (!time || saving.current) return;
    rememberTravelers(travelers);
    if (!session) {
      await navigate({ to: "/login", search: { returnTo: back } });
      return;
    }
    saving.current = true;
    setAdding(true);
    setCartError(undefined);
    setCartNotice("");
    try {
      cart.put({
        id: editing?.id ?? crypto.randomUUID(),
        experienceId: id,
        ...chosen,
        time,
      });
      if (checkout) await navigate({ to: "/checkout", search: { cart: true } });
      else if (editing) await navigate({ to: "/cart", search: {} });
      else
        setCartNotice(
          "Added to your cart. Places are reserved only after checkout confirmation.",
        );
    } catch (error) {
      setCartError(error);
    } finally {
      saving.current = false;
      setAdding(false);
    }
  }
  return (
    <article>
      <Link
        to="/search"
        search={{}}
        className="mb-6 inline-flex min-h-11 items-center text-sm font-semibold text-primary"
      >
        Explore experiences
      </Link>
      <div className="mb-6 [&_h1]:my-4 [&_h1]:max-w-4xl">
        <div>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground [&_svg]:size-4">
            <MapPin />
            {p.destination}, {p.country}
          </p>
          <h1>{p.title}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm [&_svg]:size-4 [&_svg]:fill-primary [&_svg]:text-primary [&_span]:text-muted-foreground">
            <Star />
            {p.rating} <span>({p.reviews} reviews)</span>
            <span>
              Hosted by{" "}
              {p.providerId ? (
                <Link
                  to="/buddy/$id"
                  params={{ id: p.providerId }}
                  className="text-primary"
                >
                  {p.supplier}
                </Link>
              ) : (
                p.supplier
              )}
            </span>
            {p.liveNow && <Badge variant="secondary">Live now</Badge>}
          </p>
        </div>
      </div>
      <div className="mb-6">
        <PhotoGallery images={[p.image, ...p.gallery]} title={p.title} />
      </div>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-12">
        <div className="flex flex-col gap-8 [&_section]:flex [&_section]:flex-col [&_section]:gap-4 [&_section>p]:leading-relaxed [&_section>p]:text-muted-foreground">
          <div className="flex flex-wrap gap-4 rounded-lg border bg-card p-5 text-sm [&_span]:flex [&_span]:items-center [&_span]:gap-2 [&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:text-primary">
            <span>
              <Clock />
              {p.duration}
            </span>
            <span>{p.languages.join(", ")}</span>
            {p.freeCancellation && (
              <span>
                <Check />
                Free cancellation up to 24 hours before
              </span>
            )}
          </div>
          <section>
            <h2>Cancellation &amp; payment</h2>
            <BookingPolicy experience={p} date={date} time={time} />
          </section>
          {!!p.videoIds?.length && (
            <section>
              <h2>A glimpse of the experience</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {p.videoIds.map((id, index) => (
                  <VideoMedia
                    key={id}
                    id={id}
                    title={`Experience video ${index + 1}`}
                  />
                ))}
              </div>
            </section>
          )}
          {p.description.trim() && (
            <section>
              <h2>A closer look</h2>
              <p>{p.description}</p>
            </section>
          )}
          {highlights.length > 0 && (
            <section>
              <h2>What makes it special</h2>
              <ul className="flex flex-col gap-3 [&_li]:flex [&_li]:items-start [&_li]:gap-3 [&_svg]:mt-0.5 [&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:text-primary">
                {highlights.map((h) => (
                  <li key={h}>
                    <Check />
                    {h}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {(included.length > 0 || notIncluded.length > 0) && (
            <section>
              <h2>Included in your experience</h2>
              <ul className="flex flex-col gap-3 [&_li]:flex [&_li]:items-start [&_li]:gap-3 [&_svg]:mt-0.5 [&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:text-primary">
                {included.map((h) => (
                  <li key={h}>
                    <Check />
                    {h}
                  </li>
                ))}
              </ul>
              {notIncluded.length > 0 && (
                <p className="text-muted-foreground mt-4">
                  Not included: {notIncluded.join(", ")}.
                </p>
              )}
            </section>
          )}
          {itinerary.length > 0 && (
            <section>
              <h2>Your journey</h2>
              <ol className="flex flex-col gap-6 border-l-2 pl-5 [&_li]:flex [&_li]:gap-5 [&_li>span]:w-20 [&_li>span]:shrink-0 [&_li>span]:text-sm [&_li>span]:text-primary [&_h3]:mb-2 [&_p]:text-muted-foreground">
                {itinerary.map((s, i) => (
                  <li key={i}>
                    <span>{s.time}</span>
                    <div>
                      <h3>{s.title}</h3>
                      <p>{s.detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {p.meetingPoint.trim() && (
            <section>
              <h2>Where you’ll meet</h2>
              <p>{p.meetingPoint}</p>
            </section>
          )}
          <ExperienceReviews packageId={p.id} />
        </div>
        <Card className="row-start-1 self-start lg:sticky lg:top-24 lg:row-auto">
          <CardHeader>
            <p>
              From{" "}
              <strong>
                {money(
                  p.options[option]?.price ?? p.price,
                  p.currency ?? "LKR",
                )}
              </strong>{" "}
              / person
            </p>
            <CardTitle>Choose your date and travelers</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <FieldGroup>
              <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1 [&>*]:min-w-0">
                <Field>
                  <FieldLabel htmlFor="date">Date</FieldLabel>
                  <DatePicker
                    id="date"
                    name="date"
                    min={today()}
                    max={addDays(today(), 180)}
                    value={date}
                    onValueChange={(date) =>
                      setSelection({
                        ...selection,
                        date,
                        time: undefined,
                      })
                    }
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="travelers">Travelers</FieldLabel>
                  <Input
                    id="travelers"
                    type="number"
                    min="1"
                    max="12"
                    value={travelers}
                    onChange={(e) => {
                      const nextTravelers = Math.max(
                        1,
                        Math.min(12, Math.floor(Number(e.target.value)) || 1),
                      );
                      rememberTravelers(nextTravelers);
                      setSelection({
                        ...selection,
                        travelers: nextTravelers,
                        time: undefined,
                      });
                    }}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="time">
                  Start time · Sri Lanka time
                </FieldLabel>
                <SelectCombobox
                  id="time"
                  value={time ?? ""}
                  placeholder={
                    availability.isPending ? "Checking times…" : "Choose a time"
                  }
                  onValueChange={(value) =>
                    setSelection({ ...selection, time: value })
                  }
                  options={slots.map((s) => ({
                    value: s.time,
                    label: `${s.time} · ${s.remaining} places left`,
                  }))}
                />
              </Field>
            </FieldGroup>
            {availability.error && <Problem error={availability.error} />}
            <p className="flex items-center justify-between">
              <span>Total · {travelers} travelers</span>
              <strong>
                {money(
                  (Math.round((p.options[option]?.price ?? 0) * 100) *
                    travelers) /
                    100,
                )}
              </strong>
            </p>
            <CartStorageNotice />
            {cartError !== undefined && <Problem error={cartError} />}
            {cartNotice && <p role="status">{cartNotice}</p>}
          </CardContent>
          <CardFooter className="flex-col items-stretch gap-3">
            <Button
              size="lg"
              className="text-white"
              disabled={
                !time ||
                availability.isPending ||
                !!availability.error ||
                adding
              }
              onClick={() => void book()}
            >
              Book Now
              <ArrowRight data-icon="inline-end" />
            </Button>
            <Button
              variant="outline"
              disabled={
                !time ||
                availability.isPending ||
                !!availability.error ||
                adding
              }
              onClick={() => void book(false)}
            >
              {editing ? "Update cart" : "Add to cart"}
            </Button>
            {!availability.isPending && !slots.length && (
              <p role="status">
                {a?.next ? (
                  <Button
                    variant="link"
                    onClick={() =>
                      setSelection({
                        ...selection,
                        date: a.next!.date,
                        time: a.next!.time,
                      })
                    }
                  >
                    Next available: {a.next.date} at {a.next.time}
                  </Button>
                ) : (
                  "No available dates for this selection."
                )}
              </p>
            )}
            <Button
              variant="outline"
              disabled={!p.canChat}
              onClick={() =>
                session
                  ? navigate({
                      to: "/inbox",
                      search: { packageId: id, returnTo: back },
                    })
                  : navigate({ to: "/login", search: { returnTo: back } })
              }
            >
              <MessageCircle data-icon="inline-start" />
              {p.canChat ? "Chat with provider" : "Provider chat unavailable"}
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                session
                  ? setShareOpen(true)
                  : navigate({ to: "/login", search: { returnTo: back } })
              }
            >
              <Send data-icon="inline-start" />
              Share in chat
            </Button>
            <SaveToTripButton experience={p} returnTo={back} />
            <p className="text-sm text-muted-foreground">
              Ask your host a question before confirming. Your selection stays
              with you. Chatting does not reserve places.
            </p>
          </CardFooter>
        </Card>
      </div>
      {session && (
        <ShareExperienceInChatDialog
          open={shareOpen}
          onOpenChange={setShareOpen}
          experience={p}
        />
      )}
    </article>
  );
}

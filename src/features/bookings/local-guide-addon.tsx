import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Compass } from "lucide-react";
import { Loading, NoResults, Problem } from "@/components/custom-ui/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Textarea } from "@/components/ui/textarea";
import { ProfileAvatar } from "@/features/account/profile-avatar";
import { splitProfileTags } from "@/features/account/profile-model";
import { useMoney } from "@/features/currency/currency-provider";
import { formatMoney } from "@/features/currency/model";
import { rpc } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import {
  canAttachLocalGuide,
  filterLocalGuides,
  guideAddonNotesSchema,
  type BookingGuideAddon,
} from "./local-guide-model";
import { availableLocalGuidesQuery, bookingGuideAddonsQuery } from "./queries";
import type { Booking } from "./types";

const addonStatusLabels = {
  requested: "Requested",
  confirmed: "Confirmed",
  cancelled: "Cancelled",
} satisfies Record<BookingGuideAddon["status"], string>;

const separateFeeNote = "Add-on fee is settled separately upon confirmation";

function DailyFee({ amount }: { amount: number }) {
  const money = useMoney();
  const base = formatMoney(amount, "LKR");
  const displayed = money(amount, "LKR");
  return (
    <span className="text-sm font-medium">
      {base} / day
      {displayed !== base && (
        <span className="block text-xs font-normal text-muted-foreground">
          {displayed} / day
        </span>
      )}
    </span>
  );
}

export function BookingLocalGuideAddon({
  booking,
  addon,
}: {
  booking: Booking;
  addon?: BookingGuideAddon;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const client = useQueryClient();
  const queryKey = bookingGuideAddonsQuery().queryKey;
  const attach = useMutation({
    mutationFn: ({ guideId, notes }: { guideId: string; notes: string }) =>
      rpc("attach_booking_guide", {
        booking_id: booking.id,
        guide_id: guideId,
        notes,
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey });
      setPickerOpen(false);
    },
  });
  const remove = useMutation({
    mutationFn: () => rpc("remove_booking_guide", { booking_id: booking.id }),
    onSuccess: () => client.invalidateQueries({ queryKey }),
  });
  const canManage = canAttachLocalGuide(booking);
  const actionError = remove.error || (!pickerOpen && attach.error);

  if (!addon && !canManage) return null;

  return (
    <section
      aria-label="Local guide add-on"
      className="mt-2 flex min-w-0 flex-col gap-3 rounded-lg border bg-muted/30 p-4"
    >
      {addon ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <ProfileAvatar
              name={addon.guideName}
              mediaId={addon.guideAvatarMediaId}
              className="size-10 text-sm"
            />
            <div className="min-w-0 flex-1 basis-36">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  to="/buddy/$id"
                  params={{ id: addon.guideId }}
                  className="font-semibold wrap-break-word text-primary hover:underline"
                >
                  {addon.guideName}
                </Link>
                <Badge variant="outline">
                  {addonStatusLabels[addon.status]}
                </Badge>
              </div>
              {(addon.guideHomeBase || addon.guideLanguages) && (
                <p className="text-sm wrap-break-word text-muted-foreground">
                  {[addon.guideHomeBase, addon.guideLanguages]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </div>
            <DailyFee amount={addon.dailyFeeLkr} />
          </div>
          {addon.notes && (
            <p className="text-sm wrap-break-word whitespace-pre-wrap">
              <span className="font-medium">Guide notes </span>
              {addon.notes}
            </p>
          )}
          <p className="text-xs text-muted-foreground">{separateFeeNote}.</p>
        </>
      ) : (
        <div className="flex items-start gap-3">
          <Compass
            aria-hidden="true"
            className="mt-0.5 size-5 shrink-0 text-primary"
          />
          <div>
            <p className="font-semibold">Explore with a local guide</p>
            <p className="text-sm text-muted-foreground">
              Find someone who knows the area and speaks your language.
            </p>
          </div>
        </div>
      )}
      {canManage && (
        <div className="flex flex-wrap gap-2">
          <Dialog
            open={pickerOpen}
            onOpenChange={(open) => {
              if (open) attach.reset();
              setPickerOpen(open);
            }}
          >
            <DialogTrigger
              render={
                <Button
                  type="button"
                  size="sm"
                  variant={addon ? "outline" : "default"}
                  disabled={remove.isPending || attach.isPending}
                />
              }
            >
              {attach.isPending
                ? "Saving…"
                : addon
                  ? "Change guide"
                  : "Add local guide"}
            </DialogTrigger>
            <DialogContent className="sm:max-w-2xl">
              <DialogHeader>
                <DialogTitle>
                  {addon ? "Change local guide" : "Add local guide"}
                </DialogTitle>
                <DialogDescription>
                  Choose a guide for {booking.experience.title}.{" "}
                  {separateFeeNote}.
                </DialogDescription>
              </DialogHeader>
              {pickerOpen && (
                <GuidePicker
                  destination={booking.experience.destination}
                  addon={addon}
                  saving={attach.isPending}
                  error={attach.error}
                  onSave={attach.mutate}
                />
              )}
            </DialogContent>
          </Dialog>
          {addon && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={remove.isPending || attach.isPending}
              onClick={() => remove.mutate()}
            >
              {remove.isPending ? "Removing…" : "Remove"}
            </Button>
          )}
        </div>
      )}
      {actionError && <Problem error={actionError} />}
    </section>
  );
}

function GuidePicker({
  destination,
  addon,
  saving,
  error,
  onSave,
}: {
  destination: string;
  addon?: BookingGuideAddon;
  saving: boolean;
  error: Error | null;
  onSave: (selection: { guideId: string; notes: string }) => void;
}) {
  const fieldId = useId();
  const [search, setSearch] = useState("");
  const [language, setLanguage] = useState("");
  const [destinationOnly, setDestinationOnly] = useState(false);
  const [guideId, setGuideId] = useState(addon?.guideId ?? "");
  const [notes, setNotes] = useState(addon?.notes ?? "");
  const query = useQuery(availableLocalGuidesQuery(destination));

  if (query.isPending) return <Loading />;
  if (query.error) return <Problem error={query.error} />;
  if (query.data.length === 0) {
    return (
      <NoResults
        title="No local guides available"
        description="Check back later to see who’s available for your trip."
      />
    );
  }

  const languages = new Map<string, string>();
  for (const guide of query.data) {
    for (const tag of splitProfileTags(guide.languages)) {
      languages.set(tag.toLowerCase(), tag);
    }
  }
  const languageOptions = [...languages].sort(([, a], [, b]) =>
    a.localeCompare(b),
  );
  const guides = filterLocalGuides(query.data, search, language).filter(
    (guide) => !destinationOnly || guide.matchesDestination,
  );
  const selectedGuide = query.data.find((guide) => guide.id === guideId);
  const parsedNotes = guideAddonNotesSchema.safeParse(notes);

  return (
    <form
      className="flex min-w-0 flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (selectedGuide && parsedNotes.success && !saving) {
          onSave({ guideId: selectedGuide.id, notes: parsedNotes.data });
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor={`${fieldId}-search`}>Search guides</Label>
          <Input
            id={`${fieldId}-search`}
            type="search"
            placeholder="Name, location, or specialty"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor={`${fieldId}-language`}>Language</Label>
          <select
            id={`${fieldId}-language`}
            className="h-12 w-full rounded-lg border border-input bg-card px-3 text-base focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:text-sm"
            value={language}
            onChange={(event) => setLanguage(event.target.value)}
          >
            <option value="">All languages</option>
            {languageOptions.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      {destination && (
        <Label className="w-fit">
          <Checkbox
            checked={destinationOnly}
            onCheckedChange={setDestinationOnly}
          />
          Only show guides matching {destination}
        </Label>
      )}
      {guides.length ? (
        <fieldset disabled={saving} className="min-w-0">
          <legend className="sr-only">Choose a local guide</legend>
          <div className="flex max-h-64 flex-col gap-2 overflow-y-auto p-1">
            {guides.map((guide) => (
              <label
                key={guide.id}
                className={cn(
                  "flex cursor-pointer flex-wrap items-center gap-3 rounded-lg border p-3 hover:bg-muted/50 has-focus-visible:ring-2 has-focus-visible:ring-ring",
                  guide.id === guideId && "border-primary bg-primary/5",
                )}
              >
                <input
                  type="radio"
                  name="local-guide"
                  value={guide.id}
                  checked={guide.id === guideId}
                  onChange={() => setGuideId(guide.id)}
                  className="size-4 shrink-0 accent-primary"
                />
                <span className="min-w-0 flex-1 basis-32 wrap-break-word">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{guide.displayName}</span>
                    {guide.matchesDestination && (
                      <Badge>Destination match</Badge>
                    )}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {[guide.homeBase || guide.currentLocation, guide.languages]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {guide.specialties && (
                    <span className="block text-xs text-muted-foreground">
                      {guide.specialties}
                    </span>
                  )}
                </span>
                <DailyFee amount={guide.dailyFeeLkr} />
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <NoResults
          title="No matching guides"
          description="Try another search or clear a filter."
        />
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${fieldId}-notes`}>Guide notes (optional)</Label>
        <Textarea
          id={`${fieldId}-notes`}
          placeholder="Share a preference or anything your guide should know."
          maxLength={500}
          rows={2}
          value={notes}
          disabled={saving}
          onChange={(event) => setNotes(event.target.value)}
          aria-invalid={!parsedNotes.success}
          aria-describedby={`${fieldId}-notes-limit`}
        />
        <p
          id={`${fieldId}-notes-limit`}
          className="text-xs text-muted-foreground"
        >
          {notes.length}/500 characters
        </p>
      </div>
      {error && <Problem error={error} />}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {selectedGuide && (
          <p
            role="status"
            className="text-sm wrap-break-word text-muted-foreground"
          >
            {selectedGuide.displayName} selected
          </p>
        )}
        <Button
          type="submit"
          disabled={!selectedGuide || !parsedNotes.success || saving}
        >
          {saving ? "Saving…" : addon ? "Save guide" : "Request guide"}
        </Button>
      </div>
    </form>
  );
}

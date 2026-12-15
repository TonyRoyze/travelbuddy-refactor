import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Problem } from "@/components/custom-ui/feedback";
import { LocationAutocomplete } from "@/components/custom-ui/location-autocomplete";
import { TagsInput } from "@/components/custom-ui/tags-input";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  LANGUAGE_SUGGESTIONS,
  TRAVELER_INTEREST_SUGGESTIONS,
} from "@/features/account/profile-model";
import { useRememberedTravelers } from "@/features/bookings/use-remembered-travelers";
import { rpc } from "@/lib/supabase";
import { today } from "@/lib/validation";
import { createPlanSchema, type CreatePlan } from "./model";
import { plansQueryKey } from "./queries";

export function PlanFormDialog({ onPosted }: { onPosted: () => void }) {
  const [open, setOpen] = useState(false);
  const client = useQueryClient();
  const { travelers, rememberTravelers } = useRememberedTravelers();
  const create = useMutation({
    mutationFn: (input: CreatePlan) => rpc("create_traveler_plan", { input }),
    onSuccess: (_, input) => {
      rememberTravelers(input.travelers);
      void client.invalidateQueries({ queryKey: plansQueryKey });
      setOpen(false);
      onPosted();
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (create.isPending) return;
        if (next) create.reset();
        setOpen(next);
      }}
    >
      <DialogTrigger render={<Button />}>
        <Plus aria-hidden="true" />
        Post a trip plan
      </DialogTrigger>
      <DialogContent
        className="sm:max-w-xl sm:p-6"
        showCloseButton={!create.isPending}
      >
        <DialogHeader>
          <DialogTitle>Post a trip plan</DialogTitle>
          <DialogDescription>
            Anyone can see your plan, even after you close it. Leave out contact
            details and exact accommodation addresses.
          </DialogDescription>
        </DialogHeader>
        <PlanForm
          travelers={travelers}
          pending={create.isPending}
          error={create.error}
          onSubmit={create.mutate}
          onCancel={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function PlanForm({
  travelers,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  travelers: number;
  pending: boolean;
  error: Error | null;
  onSubmit: (input: CreatePlan) => void;
  onCancel: () => void;
}) {
  const [startDate, setStartDate] = useState("");
  const [interests, setInterests] = useState<string[]>([]);
  const [languages, setLanguages] = useState<string[]>([]);
  const [validationError, setValidationError] = useState<Error | null>(null);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const parsed = createPlanSchema.safeParse({
      ...Object.fromEntries(new FormData(event.currentTarget)),
      interests: interests.join(", "),
      languages: languages.join(", "),
    });
    if (!parsed.success) {
      setValidationError(new Error(parsed.error.issues[0].message));
      return;
    }
    setValidationError(null);
    onSubmit(parsed.data);
  }

  return (
    <form onSubmit={submit}>
      <fieldset disabled={pending} className="grid min-w-0 gap-4">
        <Field>
          <FieldLabel htmlFor="plan-title">Trip title</FieldLabel>
          <Input
            id="plan-title"
            name="title"
            required
            minLength={3}
            maxLength={160}
            placeholder="Looking for a hiking buddy in Ella"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="plan-destination">Destination</FieldLabel>
          <LocationAutocomplete
            id="plan-destination"
            name="destination"
            required
            minLength={2}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="plan-start">Start date</FieldLabel>
            <Input
              id="plan-start"
              type="date"
              name="startDate"
              required
              min={today()}
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="plan-end">End date</FieldLabel>
            <Input
              id="plan-end"
              type="date"
              name="endDate"
              required
              min={startDate || today()}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="plan-travelers">Travelers</FieldLabel>
            <Input
              id="plan-travelers"
              type="number"
              name="travelers"
              required
              min={1}
              max={12}
              defaultValue={travelers}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="plan-budget">
              Budget in LKR (optional)
            </FieldLabel>
            <Input
              id="plan-budget"
              type="number"
              name="budgetLkr"
              min={0}
              max={9999999999.99}
              step="0.01"
              placeholder="Total for your group"
            />
          </Field>
        </div>
        <TagField
          id="plan-interests"
          label="Interests"
          value={interests}
          onChange={setInterests}
          suggestions={TRAVELER_INTEREST_SUGGESTIONS}
        />
        <TagField
          id="plan-languages"
          label="Languages"
          value={languages}
          onChange={setLanguages}
          suggestions={LANGUAGE_SUGGESTIONS}
        />
        <Field>
          <FieldLabel htmlFor="plan-notes">Notes (optional)</FieldLabel>
          <Textarea
            id="plan-notes"
            name="notes"
            maxLength={1500}
            rows={3}
            placeholder="What would you like a local buddy to help with?"
          />
        </Field>
        {(validationError || error) && (
          <Problem error={validationError ?? error} />
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit">{pending ? "Posting…" : "Post plan"}</Button>
        </div>
      </fieldset>
    </form>
  );
}

function TagField({
  id,
  label,
  value,
  onChange,
  suggestions,
}: {
  id: string;
  label: string;
  value: string[];
  onChange: (value: string[]) => void;
  suggestions: readonly string[];
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label} (optional)</FieldLabel>
      <TagsInput
        id={id}
        inputLabel={label}
        value={value}
        onChange={onChange}
        placeholder="Type and press Enter, or choose below"
        maxTagLength={40}
      />
      <div className="flex flex-wrap gap-1.5">
        {suggestions.map((tag) => {
          const selected = value.find(
            (item) => item.toLowerCase() === tag.toLowerCase(),
          );
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={!!selected}
              disabled={!selected && value.length >= 12}
              className="rounded-full border px-2.5 py-1 text-xs hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 aria-pressed:border-primary aria-pressed:bg-secondary aria-pressed:text-primary"
              onClick={() =>
                onChange(
                  selected
                    ? value.filter((item) => item !== selected)
                    : [...value, tag],
                )
              }
            >
              {tag}
            </button>
          );
        })}
      </div>
    </Field>
  );
}

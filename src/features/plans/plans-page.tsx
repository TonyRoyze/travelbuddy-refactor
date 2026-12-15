import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  CalendarDays,
  Languages,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UsersRound,
  Wallet,
} from "lucide-react";
import { Loading, NoResults, Problem } from "@/components/custom-ui/feedback";
import { LocationAutocomplete } from "@/components/custom-ui/location-autocomplete";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ProfileAvatar } from "@/features/account/profile-avatar";
import { splitProfileTags } from "@/features/account/profile-model";
import { useSession } from "@/features/auth/session";
import { useMoney } from "@/features/currency/currency-provider";
import { accountQuery } from "@/lib/queries";
import { rpc } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import {
  formatDateRange,
  plansSearchSchema,
  type PlansSearchFilters,
  type PlanStatus,
  type TravelerPlan,
} from "./model";
import { PlanFormDialog } from "./plan-form-dialog";
import { plansQueryKey, travelerPlansQuery } from "./queries";

const tabs = [
  { key: "open", label: "Open Plans", status: "open", mineOnly: false },
  { key: "all", label: "All Plans", status: "all", mineOnly: false },
  { key: "mine", label: "My Plans", status: "all", mineOnly: true },
] as const;

export function PlansPage({ filters }: { filters: PlansSearchFilters }) {
  const { session, ready } = useSession();
  const navigate = useNavigate();
  const account = useQuery({ ...accountQuery(), enabled: !!session });
  const needsLogin = filters.mineOnly && !session;
  const query = useQuery({
    ...travelerPlansQuery(filters, session?.user.id),
    enabled: ready && !needsLogin,
  });
  const data = query.data;
  const hasSearch = !!(filters.q || filters.destination);
  function search(changes: Partial<PlansSearchFilters>) {
    void navigate({
      to: "/plans",
      search: { ...filters, page: 1, ...changes },
    });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    search({
      q: String(form.get("q") ?? "").trim(),
      destination: String(form.get("destination") ?? "").trim(),
    });
  }

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1>Traveler plans</h1>
          <p className="mt-2 text-muted-foreground">
            Share your next trip or find travelers looking for a local buddy in
            Sri Lanka.
          </p>
        </div>
        {session && account.data?.onboarding === "completed" ? (
          <PlanFormDialog
            onPosted={() =>
              search(plansSearchSchema.parse({ status: "all", mineOnly: true }))
            }
          />
        ) : (
          <Link
            to={session ? "/register/complete" : "/login"}
            search={{ returnTo: "/plans" }}
            className={buttonVariants()}
          >
            <Plus aria-hidden="true" />
            Post a trip plan
          </Link>
        )}
      </header>

      <div className="flex flex-col gap-4">
        <div
          role="group"
          aria-label="Filter trip plans"
          className="flex flex-wrap gap-x-3 border-b sm:gap-x-6"
        >
          {tabs.map(({ key, label, status, mineOnly }) => {
            const selected =
              filters.mineOnly === mineOnly &&
              (mineOnly || filters.status === status);
            return (
              <button
                type="button"
                key={key}
                aria-pressed={selected}
                className={cn(
                  "flex min-h-11 items-center gap-1.5 border-b-2 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring",
                  selected
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
                onClick={() => {
                  if (mineOnly && !session) {
                    void navigate({
                      to: "/login",
                      search: { returnTo: "/plans" },
                    });
                  } else search({ status, mineOnly });
                }}
              >
                {label}
                {data && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-xs tabular-nums",
                      selected ? "bg-secondary" : "bg-muted",
                    )}
                  >
                    {data.counts[key]}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <form
          key={JSON.stringify([filters.q, filters.destination])}
          onSubmit={submit}
          className="grid items-end gap-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto]"
        >
          <Field>
            <FieldLabel htmlFor="plans-q">Keywords</FieldLabel>
            <Input
              id="plans-q"
              name="q"
              defaultValue={filters.q}
              maxLength={120}
              placeholder="Trip, interest, language or traveler"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="plans-destination">Destination</FieldLabel>
            <LocationAutocomplete
              id="plans-destination"
              name="destination"
              defaultValue={filters.destination}
              placeholder="Any town or area"
            />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" variant="secondary" className="flex-1">
              <Search aria-hidden="true" />
              Search
            </Button>
            {hasSearch && (
              <Button
                type="button"
                variant="outline"
                onClick={() => search({ q: "", destination: "" })}
              >
                Clear
              </Button>
            )}
          </div>
        </form>
      </div>

      {ready && needsLogin ? (
        <Link
          to="/login"
          search={{ returnTo: "/plans" }}
          className={buttonVariants({ variant: "outline" })}
        >
          Sign in to see your plans
        </Link>
      ) : query.isPending ? (
        <Loading />
      ) : query.error ? (
        <div className="flex flex-col items-start gap-3">
          <Problem error={query.error} />
          <Button variant="outline" onClick={() => void query.refetch()}>
            Retry search
          </Button>
        </div>
      ) : (
        data && (
          <>
            {!data.items.length ? (
              <NoResults
                title={
                  filters.page > 1
                    ? "No more plans on this page"
                    : hasSearch
                      ? "No plans match your search"
                      : filters.mineOnly
                        ? "You haven’t posted a plan yet"
                        : "No trip plans yet"
                }
                description={
                  filters.page > 1
                    ? "Return to the previous page to see earlier results."
                    : hasSearch
                      ? "Try a different destination or clear your search."
                      : "Post a trip plan to tell local buddies where you’re going and what you’d like to do."
                }
              />
            ) : (
              <div className="grid gap-5 lg:grid-cols-2">
                {data.items.map((plan) => (
                  <PlanCard key={plan.id} plan={plan} />
                ))}
              </div>
            )}
            {(filters.page > 1 || data.total > data.pageSize) && (
              <nav
                aria-label="Trip plan pages"
                className="flex items-center justify-center gap-4"
              >
                <Button
                  variant="outline"
                  disabled={filters.page === 1}
                  onClick={() => search({ page: filters.page - 1 })}
                >
                  Previous
                </Button>
                <span className="text-sm tabular-nums" aria-live="polite">
                  Page {filters.page}
                </span>
                <Button
                  variant="outline"
                  disabled={
                    filters.page >= 1000 ||
                    filters.page * data.pageSize >= data.total
                  }
                  onClick={() => search({ page: filters.page + 1 })}
                >
                  Next
                </Button>
              </nav>
            )}
          </>
        )
      )}
    </section>
  );
}

function PlanCard({ plan }: { plan: TravelerPlan }) {
  const money = useMoney();
  return (
    <article className="flex min-w-0 flex-col gap-4 rounded-2xl border bg-card p-4 [overflow-wrap:anywhere] sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-semibold text-primary">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="size-4 shrink-0" aria-hidden="true" />
            {formatDateRange(plan.startDate, plan.endDate)}
          </span>
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <MapPin className="size-4 shrink-0" aria-hidden="true" />
            {plan.destination}
          </span>
        </div>
        <Badge
          variant={plan.status === "open" ? "default" : "outline"}
          className="capitalize"
        >
          {plan.status}
        </Badge>
      </div>
      <div>
        <h2 className="text-xl font-semibold">{plan.title}</h2>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <span className="flex items-center gap-1.5">
            <UsersRound className="size-4" aria-hidden="true" />
            {plan.travelers} {plan.travelers === 1 ? "traveler" : "travelers"}
          </span>
          {plan.budgetLkr !== null && (
            <span className="flex items-center gap-1.5">
              <Wallet className="size-4" aria-hidden="true" />
              {money(plan.budgetLkr, "LKR")} budget
            </span>
          )}
        </div>
      </div>
      {plan.notes && (
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
          {plan.notes}
        </p>
      )}
      <PlanTags label="Interests" value={plan.interests} />
      <PlanTags label="Languages" value={plan.languages} />
      <footer className="mt-auto flex flex-col gap-3 border-t pt-4">
        <Link
          to="/traveler/$id"
          params={{ id: plan.travelerId }}
          className="inline-flex w-fit items-center gap-2 text-sm font-semibold hover:text-primary hover:underline"
        >
          <ProfileAvatar
            name={plan.travelerName}
            mediaId={plan.travelerAvatarMediaId}
            className="size-9 text-sm"
          />
          {plan.travelerName}
        </Link>
        {plan.isOwner && <OwnerActions plan={plan} />}
      </footer>
    </article>
  );
}

function PlanTags({
  label,
  value,
}: {
  label: "Languages" | "Interests";
  value: string;
}) {
  const tags = [...new Set(splitProfileTags(value))];
  if (!tags.length) return null;
  const Icon = label === "Languages" ? Languages : Sparkles;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Icon className="mr-1 size-4 text-muted-foreground" aria-hidden="true" />
      <span className="sr-only">{label}</span>
      {tags.map((tag) => (
        <Badge
          key={tag}
          className="max-w-full whitespace-normal"
          variant={label === "Languages" ? "outline" : "secondary"}
        >
          {tag}
        </Badge>
      ))}
    </div>
  );
}

function OwnerActions({ plan }: { plan: TravelerPlan }) {
  const client = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const action = useMutation({
    mutationFn: async (next: PlanStatus | "delete") => {
      if (next === "delete")
        await rpc("delete_traveler_plan", { plan_id: plan.id });
      else
        await rpc("update_traveler_plan_status", {
          plan_id: plan.id,
          next_status: next,
        });
    },
    onSuccess: () => client.invalidateQueries({ queryKey: plansQueryKey }),
  });
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {confirmDelete ? (
          <>
            <p className="w-full text-sm">Permanently delete this trip plan?</p>
            <Button
              size="sm"
              variant="outline"
              disabled={action.isPending}
              onClick={() => {
                action.reset();
                setConfirmDelete(false);
              }}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={action.isPending}
              onClick={() => action.mutate("delete")}
            >
              Delete plan
            </Button>
          </>
        ) : (
          <>
            <Button
              size="sm"
              variant="secondary"
              disabled={action.isPending}
              onClick={() =>
                action.mutate(plan.status === "open" ? "fulfilled" : "open")
              }
            >
              {plan.status === "open" ? "Mark fulfilled" : "Reopen"}
            </Button>
            {plan.status !== "closed" && (
              <Button
                size="sm"
                variant="outline"
                disabled={action.isPending}
                onClick={() => action.mutate("closed")}
              >
                Close
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto text-destructive"
              disabled={action.isPending}
              onClick={() => {
                action.reset();
                setConfirmDelete(true);
              }}
            >
              <Trash2 aria-hidden="true" />
              Delete
            </Button>
          </>
        )}
      </div>
      {action.error && <Problem error={action.error} />}
    </>
  );
}

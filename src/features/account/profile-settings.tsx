import { currencies, type DisplayCurrency } from "@/features/currency/model";
import { SelectCombobox } from "@/components/custom-ui/select-combobox";
import { LocationAutocomplete } from "@/components/custom-ui/location-autocomplete";
import { TagsInput } from "@/components/custom-ui/tags-input";
import { useState, type FormEvent } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { accountQuery } from "@/lib/queries";
import { rpc } from "@/lib/supabase";
import { useTheme, type Theme } from "@/app/theme";
import {
  LANGUAGE_SUGGESTIONS,
  TRAVELER_INTEREST_SUGGESTIONS,
  joinProfileTags,
  profileSchema,
  profileSignature,
  splitProfileTags,
  type ProfileDetails,
} from "./profile-model";
import type { Account } from "./types";
import { ProfileMedia } from "./profile-media";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Loading, Problem } from "@/components/custom-ui/feedback";
export function ProfileSettingsPage() {
  const account = useQuery(accountQuery());
  if (account.isPending) return <Loading />;
  if (account.error) return <Problem error={account.error} />;
  return <Settings key={account.data.id} account={account.data} />;
}
function Settings({ account }: { account: Account }) {
  const buddy = account.roles.some(
    (role) => role === "provider" || role === "guide",
  );
  return (
    <section className="profile-workspace mx-auto flex max-w-6xl flex-col gap-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/account" className="text-primary">
          Back to your account
        </Link>
        {buddy ? (
          <Link
            to="/buddy/$id"
            params={{ id: account.id }}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            View public profile
          </Link>
        ) : (
          <Link
            to="/traveler/$id"
            params={{ id: account.id }}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            View public profile
          </Link>
        )}
      </div>
      <div>
        <h1>{buddy ? "Your Buddy profile" : "Make it easier to meet."}</h1>
        <p className="mt-3 text-muted-foreground">
          {buddy
            ? "Show travelers what you know and the places you love."
            : "Share your interests, languages, and location so local buddies can tailor recommendations."}
        </p>
      </div>
      <div className="flex flex-col gap-6">
        <ProfileMedia account={account} kind="photo" />
        <div className="flex flex-col gap-6">
          <ProfileForm account={account} buddy={buddy} />
          {buddy && <ProfileMedia account={account} kind="video" />}
          <DisplaySettings />
        </div>
      </div>
    </section>
  );
}
function ProfileForm({ account, buddy }: { account: Account; buddy: boolean }) {
  const client = useQueryClient();
  const [draft, setDraft] = useState(() => ({
    displayName: account.displayName,
    profileDetails: account.profileDetails,
  }));
  const [base, setBase] = useState(() => ({
    signature: profileSignature(account),
    revision: account.revision,
  }));
  const [savedDraft, setSavedDraft] = useState(() => ({
    displayName: account.displayName,
    profileDetails: account.profileDetails,
  }));
  const [error, setError] = useState<unknown>();
  const save = useMutation({
    mutationFn: async () => {
      const input = profileSchema.parse(draft);
      const revision =
        profileSignature(account) === base.signature
          ? account.revision
          : base.revision;
      return (await rpc("save_profile", {
        input,
        expected_revision: revision,
      })) as unknown as Account;
    },
    onSuccess: (updated) => {
      client.setQueryData(["account"], updated);
      setDraft({
        displayName: updated.displayName,
        profileDetails: updated.profileDetails,
      });
      setSavedDraft({
        displayName: updated.displayName,
        profileDetails: updated.profileDetails,
      });
      setBase({
        signature: profileSignature(updated),
        revision: updated.revision,
      });
      void client.invalidateQueries({
        queryKey: ["buddy-profile", account.id],
      });
    },
  });
  const detail = <K extends keyof ProfileDetails>(
    key: K,
    value: ProfileDetails[K],
  ) =>
    setDraft((previous) => ({
      ...previous,
      profileDetails: { ...previous.profileDetails, [key]: value },
    }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(undefined);
    const parsed = profileSchema.safeParse(draft);
    if (!parsed.success) {
      setError(
        new Error(
          "Check the field lengths and enter whole years of experience between 0 and 80.",
        ),
      );
      return;
    }
    save.mutate();
  };
  const reload = async () => {
    const latest = await client.fetchQuery({ ...accountQuery(), staleTime: 0 });
    setDraft({
      displayName: latest.displayName,
      profileDetails: latest.profileDetails,
    });
    setBase({ signature: profileSignature(latest), revision: latest.revision });
    const reloaded = {
      displayName: latest.displayName,
      profileDetails: latest.profileDetails,
    };
    setDraft(reloaded);
    setSavedDraft(reloaded);
    save.reset();
    setError(undefined);
  };
  const languages = splitProfileTags(draft.profileDetails.languages);
  const interests = splitProfileTags(draft.profileDetails.interests);
  const specialties = splitProfileTags(draft.profileDetails.specialties);
  const completenessChecks = [
    { label: "Photo", done: !!account.avatarMediaId },
    { label: "Bio", done: !!draft.profileDetails.bio.trim() },
    {
      label: "Location",
      done: !!(
        draft.profileDetails.homeBase.trim() ||
        draft.profileDetails.currentLocation.trim()
      ),
    },
    { label: "Languages", done: languages.length > 0 },
    {
      label: buddy ? "Specialties" : "Interests",
      done: (buddy ? specialties : interests).length > 0,
    },
  ];
  const completedCount = completenessChecks.filter((item) => item.done).length;

  return (
    <Card>
      <CardHeader>
        <CardTitle>About you</CardTitle>
        <CardDescription>
          These details help people put a face to your plans.
        </CardDescription>
        <div
          aria-label="Profile completeness"
          className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border bg-muted/35 p-3"
        >
          <span className="text-xs font-semibold text-foreground">
            Profile completeness: {completedCount}/{completenessChecks.length}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {completenessChecks.map((item) => (
              <Badge
                key={item.label}
                variant={item.done ? "secondary" : "outline"}
              >
                {item.done ? `✓ ${item.label}` : item.label}
              </Badge>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="flex flex-col gap-7">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="profile-name">Your name</FieldLabel>
              <Input
                id="profile-name"
                autoComplete="name"
                value={draft.displayName}
                onChange={(event) =>
                  setDraft({ ...draft, displayName: event.target.value })
                }
                minLength={1}
                maxLength={120}
                required
                disabled={save.isPending}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="profile-email">Email address</FieldLabel>
              <Input
                id="profile-email"
                value={account.email}
                type="email"
                readOnly
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="profile-bio">A little about you</FieldLabel>
              <Textarea
                id="profile-bio"
                value={draft.profileDetails.bio}
                onChange={(event) => detail("bio", event.target.value)}
                maxLength={500}
                rows={4}
                disabled={save.isPending}
              />
              <p className="text-xs text-muted-foreground">
                Up to 500 characters
              </p>
            </Field>
          </FieldGroup>
          <div>
            <h2 className="text-xl">
              {buddy ? "Your local knowledge" : "Your way of travelling"}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {buddy
                ? "Help travelers discover what makes your area special."
                : "Give a local buddy a sense of what you enjoy."}
            </p>
          </div>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="profile-base">
                {buddy ? "Your local area" : "Where are you based?"}
              </FieldLabel>
              <LocationAutocomplete
                id="profile-base"
                value={draft.profileDetails.homeBase}
                onValueChange={(value) => detail("homeBase", value)}
                placeholder="City or region"
                disabled={save.isPending}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="profile-languages">Languages</FieldLabel>
              <TagsInput
                id="profile-languages"
                value={languages}
                onChange={(items) =>
                  detail("languages", joinProfileTags(items, 160))
                }
                maxTags={12}
                maxTagLength={40}
                inputLabel="Add a language"
                disabled={save.isPending}
                placeholder="For example, English"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {LANGUAGE_SUGGESTIONS.map((lang) => {
                  const selected = languages.some(
                    (item) =>
                      item.toLocaleLowerCase() === lang.toLocaleLowerCase(),
                  );
                  return (
                    <button
                      key={lang}
                      type="button"
                      disabled={save.isPending || selected}
                      onClick={() =>
                        detail(
                          "languages",
                          joinProfileTags([...languages, lang], 160),
                        )
                      }
                      className="rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                    >
                      + {lang}
                    </button>
                  );
                })}
              </div>
            </Field>
            {buddy ? (
              <>
                <Field>
                  <FieldLabel htmlFor="profile-specialties">
                    Specialties
                  </FieldLabel>
                  <TagsInput
                    id="profile-specialties"
                    value={draft.profileDetails.specialties
                      .split(",")
                      .map((item) => item.trim())
                      .filter(Boolean)}
                    onChange={(items) =>
                      detail("specialties", items.join(", "))
                    }
                    maxTags={12}
                    maxTagLength={60}
                    inputLabel="Add a specialty"
                    disabled={save.isPending}
                    placeholder="Food, hiking, culture…"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="profile-years">
                    Years of experience
                  </FieldLabel>
                  <Input
                    id="profile-years"
                    type="number"
                    min={0}
                    max={80}
                    step={1}
                    value={draft.profileDetails.yearsExperience ?? ""}
                    onChange={(event) =>
                      detail(
                        "yearsExperience",
                        event.target.value === ""
                          ? null
                          : Number(event.target.value),
                      )
                    }
                    disabled={save.isPending}
                  />
                </Field>
              </>
            ) : (
              <>
                <Field>
                  <FieldLabel htmlFor="profile-currency">
                    Display currency
                  </FieldLabel>
                  <SelectCombobox
                    id="profile-currency"
                    value={draft.profileDetails.displayCurrency}
                    onValueChange={(value) =>
                      detail("displayCurrency", value as DisplayCurrency)
                    }
                    disabled={save.isPending}
                    options={currencies.map((currency) => ({
                      value: currency,
                      label: `${currency}${currency === "LKR" ? " — Sri Lankan rupee" : ""}`,
                    }))}
                  />
                  <p className="text-xs text-muted-foreground">
                    Conversions are approximate and use the latest available
                    daily rate. Payments are always charged in LKR; your bank’s
                    rate and fees may differ.
                  </p>
                </Field>
                <Field>
                  <FieldLabel htmlFor="profile-current-location">
                    Current or visiting location
                  </FieldLabel>
                  <LocationAutocomplete
                    id="profile-current-location"
                    value={draft.profileDetails.currentLocation}
                    onValueChange={(value) => detail("currentLocation", value)}
                    placeholder="Where are you traveling right now?"
                    disabled={save.isPending}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="profile-interests">Interests</FieldLabel>
                  <TagsInput
                    id="profile-interests"
                    value={interests}
                    onChange={(items) =>
                      detail("interests", joinProfileTags(items, 240))
                    }
                    maxTags={12}
                    maxTagLength={40}
                    inputLabel="Add an interest"
                    placeholder="Nature, food, history…"
                    disabled={save.isPending}
                  />
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {TRAVELER_INTEREST_SUGGESTIONS.map((interest) => {
                      const selected = interests.some(
                        (item) =>
                          item.toLocaleLowerCase() ===
                          interest.toLocaleLowerCase(),
                      );
                      return (
                        <button
                          key={interest}
                          type="button"
                          disabled={save.isPending || selected}
                          onClick={() =>
                            detail(
                              "interests",
                              joinProfileTags([...interests, interest], 240),
                            )
                          }
                          className="rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                        >
                          + {interest}
                        </button>
                      );
                    })}
                  </div>
                </Field>
                <Field>
                  <FieldLabel htmlFor="profile-style">Travel style</FieldLabel>
                  <Input
                    id="profile-style"
                    value={draft.profileDetails.travelStyle}
                    onChange={(event) =>
                      detail("travelStyle", event.target.value)
                    }
                    maxLength={120}
                    placeholder="Slow travel, adventure…"
                    disabled={save.isPending}
                  />
                </Field>
              </>
            )}
          </FieldGroup>
          {(error || save.error) && (
            <div className="flex flex-col gap-3">
              <Problem error={error ?? save.error} />
              <Button
                type="button"
                variant="outline"
                onClick={() => void reload().catch(setError)}
              >
                Reload saved profile
              </Button>
            </div>
          )}
          <Button
            type="submit"
            disabled={
              save.isPending ||
              JSON.stringify(draft) === JSON.stringify(savedDraft)
            }
          >
            {save.isPending ? "Saving profile…" : "Save profile"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
function DisplaySettings() {
  const { theme, setTheme, storageError } = useTheme();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Display</CardTitle>
        <CardDescription>
          Choose a comfortable view for browsing.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ToggleGroup
          value={[theme]}
          onValueChange={(values) => {
            if (["light", "dark", "system"].includes(values[0]))
              setTheme(values[0] as Theme);
          }}
          aria-label="Display preference"
          variant="outline"
        >
          {(["light", "dark", "system"] as const).map((value) => (
            <ToggleGroupItem
              key={value}
              value={value}
              aria-label={`${value} theme`}
            >
              {value[0].toUpperCase() + value.slice(1)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {storageError && (
          <p role="status">
            Your display preference will last only while this tab is open.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

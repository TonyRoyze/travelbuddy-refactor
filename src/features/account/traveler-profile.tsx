import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import {
  Compass,
  Globe,
  MapPin,
  MessageCircle,
  Navigation,
  Sparkles,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import { rpc } from "@/lib/supabase";
import { accountQuery } from "@/lib/queries";
import { useSession } from "@/features/auth/session";
import type { TravelerProfile } from "./types";
import { splitProfileTags } from "./profile-model";
import { ProfileAvatar } from "./profile-avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Loading, NoResults, Problem } from "@/components/custom-ui/feedback";

export function TravelerProfilePage({ id }: { id: string }) {
  const { session } = useSession();
  const own = useQuery({ ...accountQuery(), enabled: !!session });
  const valid = z.uuid().safeParse(id).success;
  const query = useQuery({
    queryKey: ["traveler-profile", id],
    enabled: valid,
    queryFn: async () =>
      (await rpc("traveler_profile", {
        profile_id: id,
      })) as unknown as TravelerProfile,
    staleTime: 0,
    retry: false,
  });

  if (!valid) {
    return (
      <NoResults
        title="Traveler profile not found"
        description="Explore other travelers and local hosts."
      />
    );
  }
  if (query.isPending) return <Loading />;
  if (query.error) {
    return query.error.message.includes("Traveler profile not found") ? (
      <NoResults
        title="Traveler profile not found"
        description="This profile is not available."
      />
    ) : (
      <div className="flex flex-col gap-3">
        <Problem error={query.error} />
        <Button variant="outline" onClick={() => void query.refetch()}>
          Retry profile
        </Button>
      </div>
    );
  }

  const p = query.data;
  const d = p.profileDetails;
  const languages = splitProfileTags(d.languages);
  const interests = splitProfileTags(d.interests);

  return (
    <section className="mx-auto flex max-w-5xl flex-col gap-8">
      {(own.data?.id === id || p.isBuddy) && (
        <div className="flex flex-wrap items-center gap-3">
          {own.data?.id === id && (
            <Link
              to="/account/settings"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Edit profile
            </Link>
          )}
          {p.isBuddy && (
            <Link
              to="/buddy/$id"
              params={{ id: p.id }}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              View Buddy profile
            </Link>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-6 border-b pb-8">
        <ProfileAvatar
          name={p.displayName}
          mediaId={p.avatarMediaId}
          className="size-28 md:size-36"
        />
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">Traveller</Badge>
            {d.travelStyle && (
              <Badge variant="outline" className="gap-1">
                <Compass className="size-3.5" aria-hidden="true" />
                {d.travelStyle}
              </Badge>
            )}
          </div>
          <h1 className="editorial-title text-4xl md:text-6xl">
            {p.displayName}
          </h1>
          <div className="flex flex-wrap gap-5 text-sm text-muted-foreground">
            {d.homeBase && (
              <p className="inline-flex items-center gap-1.5 text-foreground">
                <MapPin className="size-4 text-primary" aria-hidden="true" />
                Based in {d.homeBase}
              </p>
            )}
            {d.currentLocation && (
              <p className="inline-flex items-center gap-1.5 text-foreground">
                <Navigation className="size-4 text-primary" aria-hidden="true" />
                Currently in {d.currentLocation}
              </p>
            )}
            {languages.length > 0 && (
              <p className="inline-flex items-center gap-1.5 text-foreground">
                <MessageCircle className="size-4 text-primary" aria-hidden="true" />
                {languages.join(", ")}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-8 md:grid-cols-2">
        <div className="flex flex-col gap-4">
          <h2 className="text-xl font-semibold">About</h2>
          {d.bio ? (
            <p className="whitespace-pre-line leading-relaxed text-muted-foreground">
              {d.bio}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              No bio added yet.
            </p>
          )}
        </div>

        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Globe className="size-4 text-primary" aria-hidden="true" />
              Languages
            </h2>
            {languages.length ? (
              <div className="flex flex-wrap gap-2">
                {languages.map((language) => (
                  <Badge key={language} variant="secondary">
                    {language}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                No languages listed yet.
              </p>
            )}
          </div>

          <div className="flex flex-col gap-3">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Sparkles className="size-4 text-primary" aria-hidden="true" />
              Interests
            </h2>
            {interests.length ? (
              <div className="flex flex-wrap gap-2">
                {interests.map((interest) => (
                  <Badge key={interest} variant="outline">
                    {interest}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                No interests listed yet.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

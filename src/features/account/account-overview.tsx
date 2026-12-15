import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  BadgeCheck,
  CalendarDays,
  MapPinned,
  ClipboardList,
  Handshake,
  Settings,
  MessageCircle,
  ShieldCheck,
  ChevronRight,
  ShoppingBag,
  UserRound,
  Package,
  Star,
  LogOut,
  Pencil,
} from "lucide-react";
import type { Account } from "./types";
import { ProfileAvatar } from "./profile-avatar";
import { ProviderControls } from "@/features/nearby/provider-controls";
import { unregisterCurrentPushDevice } from "@/features/messaging/native-push";
import { supabase } from "@/lib/supabase";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Problem } from "@/components/custom-ui/feedback";
export function SignOutButton() {
  const client = useQueryClient(),
    navigate = useNavigate();
  const logout = useMutation({
    mutationFn: async () => {
      await unregisterCurrentPushDevice();
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      client.clear();
      await navigate({ to: "/login", search: {} });
    },
  });
  return (
    <div className="flex flex-col gap-3">
      <Button
        variant="destructive"
        size="sm"
        aria-label={logout.isPending ? "Signing out" : "Sign out"}
        title={logout.isPending ? "Signing out…" : "Sign out"}
        disabled={logout.isPending}
        onClick={() => logout.mutate()}
      >
        <LogOut aria-hidden="true" />
        Sign out
      </Button>
      {logout.error && <Problem error={logout.error} />}
    </div>
  );
}
export function AccountOverview({
  account: a,
  onOpenBuddyVerification,
}: {
  account: Account;
  onOpenBuddyVerification?: () => void;
}) {
  const buddy = a.roles.some((role) => role === "provider" || role === "guide");
  type AccountLinkItem = {
    kind: "link";
    to:
      | "/bookings"
      | "/trips"
      | "/plans"
      | "/cart"
      | "/inbox"
      | "/account/reviews"
      | "/account/settings"
      | "/account/security"
      | "/account/dashboard"
      | "/account/packages"
      | "/account/partners"
      | "/account/profile"
      | "/admin/verifications";
    icon: typeof ShieldCheck;
    label: string;
    description: string;
  };
  type AccountActionItem = {
    kind: "action";
    key: string;
    icon: typeof ShieldCheck;
    label: string;
    description: string;
    onClick: () => void;
  };
  type AccountMenuItem = AccountLinkItem | AccountActionItem;

  const tripPlanner: AccountLinkItem = {
    kind: "link",
    to: "/trips",
    icon: MapPinned,
    label: "Trip planner",
    description: "Save experiences and plan your days and budget",
  };
  const plansLink: AccountLinkItem = {
    kind: "link",
    to: "/plans",
    icon: ClipboardList,
    label: "Traveler plans",
    description: buddy
      ? "Find travelers looking for a local buddy"
      : "Post a trip and manage your requests for local buddies",
  };
  const travellerLinks: AccountLinkItem[] = [
    tripPlanner,
    {
      kind: "link",
      to: "/bookings",
      icon: CalendarDays,
      label: "Your bookings",
      description: "Your upcoming discoveries and past experiences",
    },
    plansLink,
    {
      kind: "link",
      to: "/cart",
      icon: ShoppingBag,
      label: "Your cart",
      description: "Review the experiences you’re planning",
    },
    {
      kind: "link",
      to: "/inbox",
      icon: MessageCircle,
      label: "Your inbox",
      description: "Conversations with local hosts and travelers",
    },
    {
      kind: "link",
      to: "/account/reviews",
      icon: Star,
      label: "Your reviews",
      description: "Review completed experiences and see your feedback",
    },
    {
      kind: "link",
      to: "/account/settings",
      icon: Settings,
      label: "Account settings",
      description: "Edit your profile, photo and display preferences",
    },
    {
      kind: "link",
      to: "/account/security",
      icon: ShieldCheck,
      label: "Account access",
      description: "Your sign-in and password options",
    },
  ];
  const admin = a.roles.includes("admin");
  const accountLinks: AccountLinkItem[] = buddy
    ? [
        {
          kind: "link",
          to: "/account/dashboard",
          icon: CalendarDays,
          label: "Bookings & conversations",
          description: "Guest reservations, arrivals and your traveler inbox",
        },
        tripPlanner,
        plansLink,
        {
          kind: "link",
          to: "/account/packages",
          icon: Package,
          label: "My packages",
          description:
            "Create experiences, manage drafts, schedules and reserved places",
        },
        {
          kind: "link",
          to: "/account/profile",
          icon: UserRound,
          label: "Buddy profile",
          description:
            "Your public introduction, photo, local knowledge and video clips",
        },
        {
          kind: "link",
          to: "/inbox",
          icon: MessageCircle,
          label: "Traveller conversations",
          description: "Answer questions and plan experiences with your guests",
        },
        {
          kind: "link",
          to: "/account/security",
          icon: ShieldCheck,
          label: "Account access",
          description: "Your sign-in and password options",
        },
      ]
    : travellerLinks;
  if (buddy || admin) {
    const packagesIndex = accountLinks.findIndex(
      (item) => item.to === "/account/packages",
    );
    accountLinks.splice(
      buddy && packagesIndex >= 0 ? packagesIndex + 1 : 0,
      0,
      {
        kind: "link",
        to: "/account/partners",
        icon: Handshake,
        label: "Suppliers & partners",
        description: "Manage contacts, commissions and package assignments",
      },
    );
  }
  const verificationItem: AccountActionItem | null = onOpenBuddyVerification
    ? {
        kind: "action",
        key: "buddy-verification",
        icon: BadgeCheck,
        label: buddy ? "Buddy verification" : "Apply to become a Buddy",
        description: buddy
          ? "Submit or update your identity, guide, or vehicle documents"
          : "Verify your identity to host local experiences",
        onClick: onOpenBuddyVerification,
      }
    : null;
  const accountItems: AccountMenuItem[] = verificationItem
    ? [
        ...accountLinks.slice(0, -1),
        verificationItem,
        ...accountLinks.slice(-1),
      ]
    : accountLinks;
  const links: AccountMenuItem[] = admin
    ? [
        {
          kind: "link",
          to: "/admin/verifications",
          icon: ShieldCheck,
          label: "Buddy verifications",
          description: "Review identity and credential applications",
        },
        ...accountItems,
      ]
    : accountItems;

  return (
    <section className="account-workspace mx-auto flex max-w-6xl flex-col gap-8">
      <div>
        <h1>Hello, {a.displayName.trim().split(/\s+/)[0]}.</h1>
        <p className="mt-3 text-muted-foreground">
          {buddy
            ? "Your Buddy dashboard. Manage your experiences and welcome travellers."
            : "A little curiosity. Everything in one place."}
        </p>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        <Card className="w-full max-w-full">
          <CardContent className="flex items-center gap-4">
            <div className="relative shrink-0">
              <ProfileAvatar
                name={a.displayName}
                mediaId={a.avatarMediaId}
                className="size-20"
              />
              <Badge
                className="absolute left-1 top-1 border-2 border-white"
                variant="secondary"
                aria-label={buddy ? "Buddy" : "Traveller"}
                title={buddy ? "Buddy" : "Traveller"}
              >
                {buddy ? "B" : "T"}
              </Badge>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <CardTitle className="flex flex-wrap items-center gap-2">
                {a.displayName}
                {admin && <Badge>Admin</Badge>}
              </CardTitle>
              <CardDescription className="break-all">{a.email}</CardDescription>
              {a.profileDetails.homeBase && (
                <p className="text-sm text-muted-foreground">
                  {a.profileDetails.homeBase}
                </p>
              )}
              {a.profileDetails.currentLocation &&
                a.profileDetails.currentLocation !==
                  a.profileDetails.homeBase && (
                  <p className="text-xs text-muted-foreground">
                    Currently in {a.profileDetails.currentLocation}
                  </p>
                )}
            </div>
          </CardContent>
          <CardContent className="grid w-full grid-cols-3 gap-2 pt-0 [&>*]:w-full">
            <Link
              to={buddy ? "/account/profile" : "/account/settings"}
              aria-label="Edit profile"
              title="Edit profile"
              className={buttonVariants({ variant: "default", size: "sm" })}
            >
              <Pencil data-icon="inline-start" />
              Edit
            </Link>
            {buddy ? (
              <Link
                to="/buddy/$id"
                params={{ id: a.id }}
                aria-label="View public profile"
                title="View public profile"
                className={buttonVariants({ variant: "default", size: "sm" })}
              >
                <UserRound data-icon="inline-start" />
                View
              </Link>
            ) : (
              <Link
                to="/traveler/$id"
                params={{ id: a.id }}
                aria-label="View public profile"
                title="View public profile"
                className={buttonVariants({ variant: "default", size: "sm" })}
              >
                <UserRound data-icon="inline-start" />
                View
              </Link>
            )}
            <SignOutButton />
          </CardContent>
        </Card>
        <div className="flex flex-col gap-6">
          <div className="divide-y rounded-xl border bg-card">
            {links.map((item) => {
              const Icon = item.icon;
              const content = (
                <>
                  <span className="rounded-lg bg-secondary p-3 text-primary">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="flex flex-1 flex-col gap-1">
                    <strong>{item.label}</strong>
                    <span className="text-sm text-muted-foreground">
                      {item.description}
                    </span>
                  </span>
                  <ChevronRight
                    className="size-5 shrink-0"
                    aria-hidden="true"
                  />
                </>
              );
              return item.kind === "link" ? (
                <Link
                  key={item.to}
                  to={item.to}
                  className="flex min-h-24 items-center gap-4 p-5 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {content}
                </Link>
              ) : (
                <button
                  key={item.key}
                  type="button"
                  onClick={item.onClick}
                  className="flex min-h-24 w-full cursor-pointer items-center gap-4 p-5 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {content}
                </button>
              );
            })}
          </div>
          {buddy && (
            <Card>
              <CardContent>
                <ProviderControls />
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </section>
  );
}

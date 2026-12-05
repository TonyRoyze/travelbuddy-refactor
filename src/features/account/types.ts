import type { ProfileDetails } from "./profile-model";
export interface Account {
  id: string;
  displayName: string;
  email: string;
  roles: ("traveler" | "provider" | "guide" | "admin")[];
  onboarding: "pending" | "completed";
  revision: number;
  liveNow: boolean;
  avatarMediaId: string | null;
  profileVideoIds: string[];
  profileDetails: ProfileDetails;
}

export interface BuddyProfile {
  id: string;
  displayName: string;
  avatarMediaId: string | null;
  profileVideoIds: string[];
  profileDetails: Omit<
    ProfileDetails,
    "interests" | "travelStyle" | "displayCurrency"
  >;
  packages: import("@/features/catalog/types").Experience[];
}

export interface TravelerProfile {
  id: string;
  displayName: string;
  avatarMediaId: string | null;
  isBuddy: boolean;
  profileDetails: Pick<
    ProfileDetails,
    "bio" | "homeBase" | "currentLocation" | "languages" | "interests" | "travelStyle"
  >;
}

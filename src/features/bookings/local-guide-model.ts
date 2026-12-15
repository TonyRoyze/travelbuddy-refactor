import { z } from "zod";
import { splitProfileTags } from "@/features/account/profile-model";
import type { Booking } from "./types";

export interface AvailableLocalGuide {
  id: string;
  displayName: string;
  avatarMediaId: string | null;
  homeBase: string;
  currentLocation: string;
  languages: string;
  specialties: string;
  yearsExperience: number | null;
  bio: string;
  dailyFeeLkr: number;
  matchesDestination: boolean;
}

export interface BookingGuideAddon {
  id: string;
  bookingId: string;
  guideId: string;
  guideName: string;
  guideAvatarMediaId: string | null;
  guideLanguages: string;
  guideHomeBase: string;
  dailyFeeLkr: number;
  notes: string;
  status: "requested" | "confirmed" | "cancelled";
  createdAt: string;
  updatedAt: string;
}

export const guideAddonNotesSchema = z.string().trim().max(500);

export function filterLocalGuides(
  guides: readonly AvailableLocalGuide[],
  query: string,
  language: string,
): AvailableLocalGuide[] {
  const search = query.trim().toLowerCase();
  const selectedLanguage = language.trim().toLowerCase();

  return guides.filter((guide) => {
    const searchableFields = [
      guide.displayName,
      guide.homeBase,
      guide.currentLocation,
      guide.specialties,
      guide.languages,
    ];
    return (
      (!search ||
        searchableFields.some((field) =>
          field.toLowerCase().includes(search),
        )) &&
      (!selectedLanguage ||
        splitProfileTags(guide.languages).some(
          (tag) => tag.toLowerCase() === selectedLanguage,
        ))
    );
  });
}

export function canAttachLocalGuide(booking: Pick<Booking, "status">): boolean {
  return booking.status === "Upcoming";
}

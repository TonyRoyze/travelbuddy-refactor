import { queryOptions } from "@tanstack/react-query";
import { rpc } from "@/lib/supabase";
import type {
  AvailableLocalGuide,
  BookingGuideAddon,
} from "./local-guide-model";

export const bookingGuideAddonsQuery = () =>
  queryOptions({
    queryKey: ["booking-guide-addons"],
    queryFn: async () =>
      (await rpc("booking_guide_addons", {})) as unknown as BookingGuideAddon[],
  });

export const availableLocalGuidesQuery = (destination: string) =>
  queryOptions({
    queryKey: ["available-local-guides", destination],
    queryFn: async () =>
      (await rpc("available_local_guides", {
        destination,
      })) as unknown as AvailableLocalGuide[],
  });

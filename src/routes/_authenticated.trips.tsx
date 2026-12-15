import { createFileRoute } from "@tanstack/react-router";
import { TripsPage } from "@/features/trips/trips-page";

export const Route = createFileRoute("/_authenticated/trips")({
  component: TripsPage,
});

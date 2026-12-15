import { createFileRoute } from "@tanstack/react-router";
import { PartnersPage } from "@/features/partners/partners-page";

export const Route = createFileRoute("/_authenticated/account/partners")({
  component: PartnersPage,
});

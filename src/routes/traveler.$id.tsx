import { createFileRoute } from "@tanstack/react-router";
import { TravelerProfilePage } from "@/features/account/traveler-profile";

export const Route = createFileRoute("/traveler/$id")({ component: Page });

function Page() {
  return <TravelerProfilePage id={Route.useParams().id} />;
}

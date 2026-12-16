import {
  createFileRoute,
  type SearchSchemaInput,
} from "@tanstack/react-router";
import { plansSearchSchema } from "@/features/plans/search-schema";
import { PlansPage } from "@/features/plans/plans-page";

export const Route = createFileRoute("/plans")({
  validateSearch: (input: SearchSchemaInput & Record<string, unknown>) =>
    plansSearchSchema.parse(input),
  component: Page,
});

function Page() {
  return <PlansPage filters={Route.useSearch()} />;
}

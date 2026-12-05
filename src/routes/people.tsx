import type { SearchSchemaInput } from "@tanstack/react-router";
import { createFileRoute } from "@tanstack/react-router";
import { peopleSearchSchema } from "@/features/people/model";
import { PeoplePage } from "@/features/people/people-page";

export const Route = createFileRoute("/people")({
  validateSearch: (input: SearchSchemaInput & Record<string, unknown>) =>
    peopleSearchSchema.parse(input),
  component: Page,
});

function Page() {
  return <PeoplePage filters={Route.useSearch()} />;
}

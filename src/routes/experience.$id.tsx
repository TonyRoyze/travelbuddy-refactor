import type { SearchSchemaInput } from "@tanstack/react-router";
import { createFileRoute } from "@tanstack/react-router";
import { ExperiencePage } from "@/features/catalog/experience-page";
import { z } from "zod";
import { selectionSchema } from "@/lib/validation";
const experienceSearchSchema = selectionSchema
  .omit({ travelers: true })
  .extend({
    travelers: z.coerce.number().int().min(1).max(12).optional().catch(undefined),
    item: z.uuid().optional(),
  });

export const Route = createFileRoute("/experience/$id")({
  validateSearch: (input: SearchSchemaInput & Record<string, unknown>) =>
    experienceSearchSchema.parse(input),
  component: Page,
});
function Page() {
  return (
    <ExperiencePage
      key={Route.useParams().id + JSON.stringify(Route.useSearch())}
      id={Route.useParams().id}
      initial={Route.useSearch()}
    />
  );
}

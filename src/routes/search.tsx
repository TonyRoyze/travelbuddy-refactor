import type { SearchSchemaInput } from "@tanstack/react-router";
import { createFileRoute } from "@tanstack/react-router";
import { CatalogPage } from "@/features/catalog/catalog-page";
import { catalogQuery } from "@/lib/queries";
import { searchSchema } from "@/lib/validation";
export const Route = createFileRoute("/search")({
  validateSearch: (input: SearchSchemaInput & Record<string, unknown>) =>
    searchSchema.parse(input),
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) => {
    void context.queryClient.prefetchQuery(catalogQuery(deps));
  },
  component: Page,
});
function Page() {
  return <CatalogPage filters={Route.useSearch()} />;
}

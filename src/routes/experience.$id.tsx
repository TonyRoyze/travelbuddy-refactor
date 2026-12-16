import type { SearchSchemaInput } from "@tanstack/react-router";
import { createFileRoute } from "@tanstack/react-router";
import { ExperiencePage } from "@/features/catalog/experience-page";
import { packageQuery } from "@/lib/queries";
import { isIsoDate, isTime, isUuid } from "@/lib/validation";

type ExperienceSearch = {
  date?: string;
  time?: string;
  option: number;
  travelers?: number;
  item?: string;
};

function parseExperienceSearch(
  input: SearchSchemaInput & Record<string, unknown>,
): ExperienceSearch {
  const result: ExperienceSearch = {
    option: (() => {
      const n =
        input.option === undefined || input.option === ""
          ? NaN
          : Number(input.option);
      return Number.isInteger(n) && n >= 0 && n <= 7 ? n : 0;
    })(),
  };
  if (input.date !== undefined) {
    if (!isIsoDate(input.date)) throw new Error("Invalid date.");
    result.date = input.date;
  }
  if (input.time !== undefined) {
    if (!isTime(input.time)) throw new Error("Invalid time.");
    result.time = input.time;
  }
  const t =
    input.travelers === undefined || input.travelers === ""
      ? NaN
      : Number(input.travelers);
  if (Number.isInteger(t) && t >= 1 && t <= 12) result.travelers = t;
  if (input.item !== undefined) {
    if (!isUuid(input.item)) throw new Error("Invalid item.");
    result.item = input.item;
  }
  return result;
}

export const Route = createFileRoute("/experience/$id")({
  validateSearch: parseExperienceSearch,
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(packageQuery(params.id));
  },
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

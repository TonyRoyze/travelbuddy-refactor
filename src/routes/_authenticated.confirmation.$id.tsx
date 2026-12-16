import {
  createFileRoute,
  type SearchSchemaInput,
} from "@tanstack/react-router";
import { BookingsPage } from "@/features/bookings/bookings-page";
import { isUuid } from "@/lib/validation";

function parseConfirmationSearch(
  input: SearchSchemaInput & Record<string, unknown>,
): { orderId?: string } {
  if (input.orderId === undefined) return {};
  if (!isUuid(input.orderId)) throw new Error("Invalid orderId.");
  return { orderId: input.orderId };
}

export const Route = createFileRoute("/_authenticated/confirmation/$id")({
  validateSearch: parseConfirmationSearch,
  component: Page,
});
function Page() {
  return (
    <BookingsPage
      id={Route.useParams().id}
      confirmation={true}
    />
  );
}

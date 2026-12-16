import type { SearchSchemaInput } from "@tanstack/react-router";
import { createFileRoute } from "@tanstack/react-router";
import { CheckoutPage } from "@/features/bookings/checkout-page";
import { selectionSchema, type Selection } from "@/lib/validation";

type CheckoutSearch = (Selection & { packageId: string }) | { cart: true };

function parseCheckoutSearch(
  input: SearchSchemaInput & Record<string, unknown>,
): CheckoutSearch {
  if (
    typeof input.packageId === "string" &&
    input.packageId.length >= 1 &&
    input.packageId.length <= 80
  ) {
    return {
      ...selectionSchema.parse(input),
      packageId: input.packageId,
    };
  }
  if (input.cart === true || input.cart === "true") {
    return { cart: true };
  }
  throw new Error("Invalid checkout parameters.");
}

export const Route = createFileRoute("/_authenticated/checkout")({
  validateSearch: parseCheckoutSearch,
  component: Page,
});
function Page() {
  const search = Route.useSearch();
  if ("cart" in search)
    return <CheckoutPage key="cart" {...selectionSchema.parse({})} />;
  return (
    <CheckoutPage
      key={JSON.stringify(search)}
      {...search}
    />
  );
}

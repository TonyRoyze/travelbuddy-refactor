import type { SearchSchemaInput } from "@tanstack/react-router";
import { createFileRoute } from "@tanstack/react-router";
import { InboxPage } from "@/features/messaging/inbox-page";
import { isUuid, safeReturn } from "@/lib/validation";

type InboxSearch = {
  conversation?: string;
  packageId?: string;
  returnTo?: string;
};

function parseInboxSearch(
  input: SearchSchemaInput & Record<string, unknown>,
): InboxSearch {
  const result: InboxSearch = {};
  if (input.conversation !== undefined) {
    if (!isUuid(input.conversation)) throw new Error("Invalid conversation.");
    result.conversation = input.conversation;
  }
  if (input.packageId !== undefined) {
    if (
      typeof input.packageId !== "string" ||
      input.packageId.length < 1 ||
      input.packageId.length > 80
    ) {
      throw new Error("Invalid packageId.");
    }
    result.packageId = input.packageId;
  }
  if (input.returnTo) {
    result.returnTo = safeReturn(input.returnTo);
  }
  return result;
}

export const Route = createFileRoute("/_authenticated/inbox")({
  validateSearch: parseInboxSearch,
  component: Page,
});
function Page() {
  return <InboxPage {...Route.useSearch()} />;
}

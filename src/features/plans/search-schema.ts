export type PlanStatus = "open" | "fulfilled" | "closed";

export type PlansSearchFilters = {
  q: string;
  destination: string;
  status: PlanStatus | "all";
  mineOnly: boolean;
  page: number;
};

function parseStringBool(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.toLowerCase();
    if (
      normalized === "true" ||
      normalized === "1" ||
      normalized === "yes" ||
      normalized === "on" ||
      normalized === "y" ||
      normalized === "enabled"
    )
      return true;
    if (
      normalized === "false" ||
      normalized === "0" ||
      normalized === "no" ||
      normalized === "off" ||
      normalized === "n" ||
      normalized === "disabled"
    )
      return false;
  }
  return false;
}

function parsePlansSearch(input: unknown): PlansSearchFilters {
  const obj =
    typeof input === "object" && input !== null
      ? (input as Record<string, unknown>)
      : {};
  const trimMax = (v: unknown, max: number) => {
    if (typeof v !== "string") return "";
    const trimmed = v.trim();
    return trimmed.length <= max ? trimmed : "";
  };
  const status: PlanStatus | "all" =
    obj.status === "open" ||
    obj.status === "fulfilled" ||
    obj.status === "closed" ||
    obj.status === "all"
      ? obj.status
      : "open";
  const rawPage =
    obj.page === undefined || obj.page === null || obj.page === ""
      ? NaN
      : Number(obj.page);
  const page =
    Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= 1000 ? rawPage : 1;
  return {
    q: trimMax(obj.q, 120),
    destination: trimMax(obj.destination, 120),
    status,
    mineOnly: parseStringBool(obj.mineOnly),
    page,
  };
}

export const plansSearchSchema = {
  parse: parsePlansSearch,
  safeParse(input: unknown) {
    return { success: true as const, data: parsePlansSearch(input) };
  },
};

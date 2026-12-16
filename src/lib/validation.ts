const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isIsoDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    ISO_DATE_RE.test(value) &&
    !Number.isNaN(Date.parse(value + "T00:00:00Z")) &&
    new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value
  );
}

export function isTime(value: unknown): value is string {
  return typeof value === "string" && TIME_RE.test(value);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

export const safeReturn = (value: unknown): string =>
  typeof value === "string" &&
  value.startsWith("/") &&
  !value.startsWith("//") &&
  !/[\\\r\n]/.test(value) &&
  !value.startsWith("/auth/") &&
  !value.startsWith("/login")
    ? value
    : "/";

export function today(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Colombo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function asRecord(input: unknown): Record<string, unknown> {
  return typeof input === "object" && input !== null
    ? (input as Record<string, unknown>)
    : {};
}

function coerceIntInRange(
  value: unknown,
  min: number,
  max: number,
): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < min || n > max) return undefined;
  return n;
}

function coerceNonNegNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return n;
}

function parseSearchBoolean(value: unknown): boolean {
  return value === true || value === "true" || value === "1" || value === "on";
}

function parseTrimmedString(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return trimmed.length <= max ? trimmed : "";
}

function parseStringMax(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.length <= max ? value : "";
}

export type Selection = {
  date?: string;
  time?: string;
  option: number;
  travelers: number;
};

type ParseResult<T> =
  | { success: true; data: T }
  | { success: false; error: Error };

function safeParseSelection(input: unknown): ParseResult<Selection> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { success: false, error: new Error("Expected selection object.") };
  }
  const obj = input as Record<string, unknown>;
  let dateVal: string | undefined;
  if (obj.date !== undefined) {
    if (!isIsoDate(obj.date)) {
      return { success: false, error: new Error("Invalid date.") };
    }
    dateVal = obj.date;
  }
  let timeVal: string | undefined;
  if (obj.time !== undefined) {
    if (!isTime(obj.time)) {
      return { success: false, error: new Error("Invalid time.") };
    }
    timeVal = obj.time;
  }
  const option = coerceIntInRange(obj.option, 0, 7) ?? 0;
  const travelers = coerceIntInRange(obj.travelers, 1, 12) ?? 1;
  const data: Selection = { option, travelers };
  if (dateVal !== undefined) data.date = dateVal;
  if (timeVal !== undefined) data.time = timeVal;
  return { success: true, data };
}

export const selectionSchema = {
  parse(input: unknown): Selection {
    const result = safeParseSelection(input);
    if (!result.success) throw result.error;
    return result.data;
  },
  safeParse: safeParseSelection,
};

export type SearchFilters = {
  travelers?: number;
  country: string;
  q: string;
  category: string;
  destination: string;
  date?: string;
  duration?: "short" | "long";
  live: boolean;
  minPrice?: number;
  maxPrice?: number;
  freeCancellation: boolean;
  sort: "recommended" | "price-low" | "rating";
  page: number;
};

function parseSearch(input: unknown): SearchFilters {
  const obj = asRecord(input);
  const travelers = coerceIntInRange(obj.travelers, 1, 12);
  const dateVal = isIsoDate(obj.date) ? obj.date : undefined;
  const duration =
    obj.duration === "short" || obj.duration === "long"
      ? obj.duration
      : undefined;
  const minPrice = coerceNonNegNumber(obj.minPrice);
  const maxPrice = coerceNonNegNumber(obj.maxPrice);
  const sort =
    obj.sort === "price-low" || obj.sort === "rating"
      ? obj.sort
      : "recommended";
  const page = coerceIntInRange(obj.page, 1, 10000) ?? 1;
  return {
    travelers,
    country: parseTrimmedString(obj.country, 120),
    q: parseTrimmedString(obj.q, 120),
    category: parseStringMax(obj.category, 80),
    destination: parseStringMax(obj.destination, 120),
    date: dateVal,
    duration,
    live: parseSearchBoolean(obj.live),
    minPrice,
    maxPrice,
    freeCancellation: parseSearchBoolean(obj.freeCancellation),
    sort,
    page,
  };
}

export const searchSchema = {
  parse: parseSearch,
  safeParse(input: unknown): ParseResult<SearchFilters> {
    return { success: true, data: parseSearch(input) };
  },
};

export { formatMoney as money } from "@/features/currency/model";

import { isIsoDate, isTime, isUuid } from "@/lib/validation";
import type { Experience, Availability } from "@/features/catalog/types";

export type CartItem = {
  id: string;
  experienceId: string;
  option: number;
  date: string;
  time: string;
  travelers: number;
};

function parseCartItem(input: unknown): CartItem {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error("Invalid cart item.");
  }
  const obj = input as Record<string, unknown>;
  if (
    !isUuid(obj.id) ||
    typeof obj.experienceId !== "string" ||
    obj.experienceId.length < 1 ||
    obj.experienceId.length > 80 ||
    typeof obj.option !== "number" ||
    !Number.isInteger(obj.option) ||
    obj.option < 0 ||
    obj.option > 7 ||
    !isIsoDate(obj.date) ||
    !isTime(obj.time) ||
    typeof obj.travelers !== "number" ||
    !Number.isInteger(obj.travelers) ||
    obj.travelers < 1 ||
    obj.travelers > 12
  ) {
    throw new Error("Invalid cart item.");
  }
  return {
    id: obj.id,
    experienceId: obj.experienceId,
    option: obj.option,
    date: obj.date,
    time: obj.time,
    travelers: obj.travelers,
  };
}

export type ReviewedItem = CartItem & { experience: Experience };
export const cartStorageKey = (userId: string) => `travelbuddy:cart:${userId}`;
export function readCart(raw: string | null): CartItem[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(parsed) || parsed.length > 20) return [];
    const items = parsed.map(parseCartItem);
    if (new Set(items.map((item) => item.id)).size !== items.length) return [];
    return items;
  } catch {
    return [];
  }
}
export function putCartItem(items: CartItem[], item: CartItem) {
  const parsed = parseCartItem(item);
  const exists = items.some((value) => value.id === parsed.id);
  if (!exists && items.length >= 20)
    throw new Error("You can book up to 20 experiences at a time.");
  return exists
    ? items.map((value) => (value.id === parsed.id ? parsed : value))
    : [...items, parsed];
}
export const itemTotal = (item: ReviewedItem) =>
  (Math.round(item.experience.options[item.option].price * 100) *
    item.travelers) /
  100;
export const cartTotal = (items: ReviewedItem[]) =>
  items.reduce((cents, item) => cents + Math.round(itemTotal(item) * 100), 0) /
  100;
export function checkCapacity(
  items: ReviewedItem[],
  availability: Availability[],
) {
  const demand = new Map<string, number>();
  items.forEach((item, index) => {
    const key = JSON.stringify([
      item.experienceId,
      item.option,
      item.date,
      item.time,
    ]);
    const count = (demand.get(key) ?? 0) + item.travelers;
    demand.set(key, count);
    const slot = availability[index]?.slots.find(
      (value) => value.time === item.time,
    );
    if (!slot)
      throw new Error(
        `${item.experience.title}: the selected time is no longer available (not enough places or the start time has passed). Choose another date or time in your cart.`,
      );
    if (
      !slot ||
      count > slot.remaining ||
      !item.experience.options[item.option]
    )
      throw new Error(
        `${item.experience.title}: this time no longer has enough places. Edit or remove the booking in your cart.`,
      );
  });
}
export const bookingSearch = (item: CartItem, editing = false) => ({
  date: item.date,
  time: item.time,
  option: item.option,
  travelers: item.travelers,
  ...(editing ? { item: item.id } : {}),
});
export function bookingReturn(item: CartItem, editing = false) {
  const search = bookingSearch(item, editing);
  return `/experience/${encodeURIComponent(item.experienceId)}?${new URLSearchParams(Object.entries(search).map(([key, value]) => [key, String(value)]))}`;
}

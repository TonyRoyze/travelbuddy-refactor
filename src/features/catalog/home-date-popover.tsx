import type { RefObject } from "react";
import type { DateRange } from "react-day-picker";
import { Calendar as DateCalendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTitle } from "@/components/ui/popover";
import { today } from "@/lib/validation";
import { addDays } from "./selection";

export function HomeDatePopover({
  anchor,
  open,
  onOpenChange,
  date,
  endDate,
  onSelectRange,
}: {
  anchor: RefObject<HTMLButtonElement | null>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  date: string;
  endDate: string;
  onSelectRange: (start: string, end: string) => void;
}) {
  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          onOpenChange(true);
          return;
        }
        if (date && !endDate) return;
        onOpenChange(false);
      }}
    >
      <PopoverContent
        anchor={anchor}
        align="center"
        sideOffset={12}
        collisionAvoidance={{
          side: "none",
          align: "shift",
          fallbackAxisSide: "none",
        }}
        className="home-date-popover"
      >
        <div className="home-date-popover-heading">
          <PopoverTitle className="home-guest-popover-title">
            When are you going?
          </PopoverTitle>
          <p>
            {date && !endDate
              ? "Choose your end date"
              : "Select your start date, then end date"}
          </p>
        </div>
        <DateCalendar
          mode="range"
          min={1}
          selected={
            date
              ? {
                  from: new Date(`${date}T12:00:00`),
                  ...(endDate
                    ? { to: new Date(`${endDate}T12:00:00`) }
                    : {}),
                }
              : undefined
          }
          onSelect={(range: DateRange | undefined) => {
            const toIso = (value: Date) => {
              const year = value.getFullYear();
              const month = String(value.getMonth() + 1).padStart(2, "0");
              const day = String(value.getDate()).padStart(2, "0");
              return `${year}-${month}-${day}`;
            };
            if (!range?.from) {
              onSelectRange("", "");
              return;
            }
            onSelectRange(toIso(range.from), range.to ? toIso(range.to) : "");
            if (range.to) onOpenChange(false);
          }}
          disabled={{
            before: new Date(`${today()}T00:00:00`),
            after: new Date(`${addDays(today(), 180)}T23:59:59`),
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

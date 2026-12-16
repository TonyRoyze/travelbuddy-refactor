import { lazy, Suspense, useState } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { Bookmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSession } from "@/features/auth/session";
import type { Experience } from "@/features/catalog/types";
import type { TripItemKind } from "./model";

const SaveToTripDialog = lazy(() =>
  import("./save-to-trip-dialog").then((module) => ({
    default: module.SaveToTripDialog,
  })),
);

type SaveProps = {
  experience: Pick<
    Experience,
    "id" | "title" | "destination" | "price" | "category"
  >;
  itemKind?: TripItemKind;
  compact?: boolean;
  returnTo?: string;
};

export function SaveToTripButton(props: SaveProps) {
  const { compact, experience, returnTo } = props;
  const { session, ready } = useSession();
  const navigate = useNavigate();
  const href = useLocation({ select: (location) => location.href });
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant={compact ? "secondary" : "outline"}
        size={compact ? "icon" : "default"}
        className={
          compact
            ? "absolute top-2 right-2 z-10 size-10 rounded-full bg-background/95 text-primary shadow-sm hover:bg-background"
            : undefined
        }
        aria-label={compact ? `Save ${experience.title} to trip` : undefined}
        title="Save to trip"
        disabled={!ready}
        onClick={() => {
          if (!session) {
            void navigate({
              to: "/login",
              search: { returnTo: returnTo ?? href },
            });
            return;
          }
          setOpen(true);
        }}
      >
        <Bookmark aria-hidden />
        {!compact && "Save to trip"}
      </Button>
      {session && open && (
        <Suspense fallback={null}>
          <SaveToTripDialog
            experience={experience}
            itemKind={props.itemKind}
            open={open}
            onOpenChange={setOpen}
          />
        </Suspense>
      )}
    </>
  );
}

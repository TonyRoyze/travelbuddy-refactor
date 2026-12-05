import { Link } from "@tanstack/react-router";
import { Car, Clock, ExternalLink, MapPin, Package } from "lucide-react";
import { Media } from "@/features/catalog/media";
import { useMoney } from "@/features/currency/currency-provider";
import type { ChatMessage } from "./types";

export function SharedPackageCard({
  pkg,
}: {
  pkg: NonNullable<ChatMessage["package"]>;
}) {
  const money = useMoney();
  return (
    <div className="mt-2.5 overflow-hidden rounded-xl border border-border/80 bg-background/90 text-foreground shadow-xs">
      {pkg.image && (
        <Media
          src={pkg.image}
          alt={pkg.title}
          className="aspect-[16/9] w-full object-cover"
        />
      )}
      <div className="flex flex-col gap-2 p-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1 font-medium text-primary">
            <Package className="size-3.5" aria-hidden="true" />
            Experience
          </span>
          {pkg.destination && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3" aria-hidden="true" />
              {pkg.destination}
            </span>
          )}
          {pkg.duration && (
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3" aria-hidden="true" />
              {pkg.duration}
            </span>
          )}
        </div>
        <strong className="text-sm leading-snug">{pkg.title}</strong>
        {pkg.description && (
          <p className="line-clamp-2 text-xs text-muted-foreground">
            {pkg.description}
          </p>
        )}
        {pkg.vehicleDetails && (
          <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Car className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{pkg.vehicleDetails}</span>
          </p>
        )}
        <div className="mt-1 flex items-center justify-between gap-2 border-t border-border/60 pt-2">
          <strong className="text-sm font-semibold">
            {money(pkg.price, pkg.currency)}
          </strong>
          {pkg.id && (
            <Link
              to="/experience/$id"
              params={{ id: pkg.id }}
              search={{}}
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
            >
              View experience
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

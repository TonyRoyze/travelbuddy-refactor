import { useEffect, useMemo, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  LocateFixed,
  Map as MapIcon,
  Minus,
  Navigation,
  Plus,
  Satellite,
  X,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  MAP_TILE_LAYERS,
  computeBoundsPoints,
  type MapViewMode,
} from "./map-layers";

export type MapPoint = {
  id: string;
  latitude: number;
  longitude: number;
  label: string;
  price?: string;
};

export function MeetingMap({
  points,
  selected,
  onSelect,
  onPick,
  className,
  markerStyle = "meeting",
  defaultView = "street",
}: {
  points: MapPoint[];
  selected?: string;
  onSelect?: (id: string) => void;
  onPick?: (latitude: number, longitude: number) => void;
  className?: string;
  markerStyle?: "meeting" | "price";
  defaultView?: MapViewMode;
}) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const tiles = useRef<Leaflet.TileLayer | null>(null);
  const library = useRef<typeof Leaflet | null>(null);
  const layer = useRef<Leaflet.LayerGroup | null>(null);
  const userMarker = useRef<Leaflet.CircleMarker | null>(null);
  const callbacks = useRef({ onSelect, onPick });
  const previousBounds = useRef("");
  const [ready, setReady] = useState(false);
  const [viewMode, setViewMode] = useState<MapViewMode>(defaultView);
  const [error, setError] = useState<string>();
  const [locationMessage, setLocationMessage] = useState<string>();
  const serialized = JSON.stringify(points);
  const stablePoints = useMemo(
    () => JSON.parse(serialized) as MapPoint[],
    [serialized],
  );
  useEffect(() => {
    callbacks.current = { onSelect, onPick };
  }, [onSelect, onPick]);

  useEffect(() => {
    let disposed = false;
    let resize: ResizeObserver | undefined;
    import("leaflet")
      .then((L) => {
        if (disposed || !element.current) return;
        library.current = L;
        const instance = L.map(element.current, {
          scrollWheelZoom: false,
          zoomControl: false,
        }).setView(DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM);
        map.current = instance;
        instance.attributionControl.setPrefix(false);
        layer.current = L.layerGroup().addTo(instance);
        instance.on("click", (event: Leaflet.LeafletMouseEvent) =>
          callbacks.current.onPick?.(
            Number(event.latlng.lat.toFixed(6)),
            Number(event.latlng.lng.toFixed(6)),
          ),
        );
        resize = new ResizeObserver(() =>
          instance.invalidateSize({ pan: false }),
        );
        resize.observe(element.current);
        setReady(true);
      })
      .catch(() => {
        if (!disposed)
          setError(
            "The map could not load. Use the list to explore meeting points.",
          );
      });
    return () => {
      disposed = true;
      resize?.disconnect();
      tiles.current = null;
      userMarker.current = null;
      map.current?.remove();
      map.current = null;
      layer.current = null;
      previousBounds.current = "";
    };
  }, []);

  useEffect(() => {
    const L = library.current;
    const instance = map.current;
    if (!ready || !L || !instance) return;
    tiles.current?.remove();
    const config = MAP_TILE_LAYERS[viewMode];
    const nextTiles = L.tileLayer(config.url, {
      attribution: config.attribution,
      maxZoom: config.maxZoom,
    });
    nextTiles.on("tileerror", () =>
      setError(
        viewMode === "satellite"
          ? "Satellite tiles could not load. Switch back to street view or retry."
          : "Map tiles could not load. You can still use the list and meeting-point details.",
      ),
    );
    nextTiles.addTo(instance);
    tiles.current = nextTiles;
  }, [ready, viewMode]);

  useEffect(() => {
    const L = library.current,
      instance = map.current,
      markers = layer.current;
    if (!ready || !L || !instance || !markers) return;
    markers.clearLayers();
    const groups = new Map<string, MapPoint[]>();
    stablePoints.forEach((point) => {
      const key = `${point.latitude},${point.longitude}`;
      groups.set(key, [...(groups.get(key) ?? []), point]);
    });
    for (const group of groups.values()) {
      const point = group.find((point) => point.id === selected) ?? group[0];
      const pin = document.createElement("span");
      pin.textContent =
        markerStyle === "price"
          ? `${point.price ?? point.label}${group.length > 1 ? ` (+${group.length - 1})` : ""}`
          : group.length > 1
            ? `${group.length} experiences`
            : "Meet here";
      pin.className = cn(
        markerStyle === "price"
          ? "catalog-price-pin"
          : "inline-flex h-10 items-center whitespace-nowrap rounded-full border-2 px-3 font-sans text-sm font-semibold shadow-sm",
        group.some((point) => point.id === selected)
          ? markerStyle === "price"
            ? "catalog-price-pin-active"
            : "border-primary bg-primary text-primary-foreground"
          : markerStyle === "price"
            ? ""
            : "border-primary bg-card text-foreground",
      );
      const marker = L.marker([point.latitude, point.longitude], {
        icon: L.divIcon({
          className: "",
          html: pin,
          iconSize:
            markerStyle === "price"
              ? [0, 0]
              : [group.length > 1 ? 130 : 100, 40],
          iconAnchor: markerStyle === "price" ? [0, 0] : [50, 40],
        }),
        zIndexOffset: group.some((point) => point.id === selected) ? 1000 : 0,
        title: group.map((point) => point.label).join(", "),
        keyboard: true,
      }).addTo(markers);
      marker
        .getElement()
        ?.setAttribute(
          "aria-label",
          group.length > 1
            ? `${group.length} experiences at ${point.label}`
            : point.label,
        );
      marker.on("click", (event) => {
        L.DomEvent.stopPropagation(event.originalEvent);
        callbacks.current.onSelect?.(point.id);
      });
    }
    const boundsPoints = computeBoundsPoints(stablePoints);
    const boundsKey = stablePoints
      .map((point) => `${point.id}:${point.latitude},${point.longitude}`)
      .join(";");
    if (boundsPoints.length && boundsKey !== previousBounds.current) {
      instance.fitBounds(L.latLngBounds(boundsPoints), {
        padding: [45, 45],
        maxZoom: 14,
        animate: false,
      });
      previousBounds.current = boundsKey;
    }
    const chosen = stablePoints.find((point) => point.id === selected);
    if (
      chosen &&
      !instance.getBounds().contains([chosen.latitude, chosen.longitude])
    )
      instance.panTo([chosen.latitude, chosen.longitude], { animate: false });
  }, [stablePoints, selected, ready, markerStyle]);

  function switchView(mode: MapViewMode) {
    setError(undefined);
    setViewMode(mode);
  }

  function recenter() {
    const L = library.current;
    const instance = map.current;
    if (!L || !instance) return;
    const boundsPoints = computeBoundsPoints(stablePoints);
    if (boundsPoints.length) {
      instance.fitBounds(L.latLngBounds(boundsPoints), {
        padding: [45, 45],
        maxZoom: 14,
        animate: true,
      });
    } else {
      instance.setView(DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM, { animate: true });
    }
  }

  function locate() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocationMessage("Location is unavailable in this browser.");
      return;
    }
    setLocationMessage("Finding your location…");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point: [number, number] = [
          position.coords.latitude,
          position.coords.longitude,
        ];
        const L = library.current;
        const instance = map.current;
        if (L && instance) {
          userMarker.current?.remove();
          userMarker.current = L.circleMarker(point, {
            radius: 8,
            color: "#ffffff",
            weight: 3,
            fillColor: "#006ce4",
            fillOpacity: 1,
          })
            .addTo(instance)
            .bindTooltip("Your location");
          instance.setView(point, Math.max(instance.getZoom(), 13), {
            animate: true,
          });
        }
        setLocationMessage("Centered on your approximate location.");
      },
      () => {
        setLocationMessage(
          "Could not access your location. You can still zoom or drag the map.",
        );
      },
      { enableHighAccuracy: false, timeout: 10000 },
    );
  }

  return (
    <div
      className={cn(
        "relative isolate overflow-hidden rounded-xl border bg-muted",
        className,
      )}
    >
      <div
        ref={element}
        role="region"
        aria-label={
          onPick
            ? "Choose the experience meeting point on the map"
            : markerStyle === "price"
              ? "Search results map with experience prices"
              : "Online providers’ experience meeting points"
        }
        className="h-full min-h-80 w-full"
      />
      <div
        role="group"
        aria-label="Map view"
        className="absolute top-3 left-3 z-[1000] inline-flex overflow-hidden rounded-full border border-border bg-card/95 p-0.5 text-foreground shadow-md backdrop-blur-xs"
      >
        {(
          [
            { mode: "street", label: "Street", Icon: MapIcon },
            { mode: "satellite", label: "Satellite", Icon: Satellite },
          ] as const
        ).map(({ mode, label, Icon }) => {
          const active = viewMode === mode;
          return (
            <button
              key={mode}
              type="button"
              aria-pressed={active}
              onClick={() => switchView(mode)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                active
                  ? "bg-primary text-primary-foreground"
                  : "text-foreground hover:bg-muted",
              )}
            >
              <Icon className="size-3.5" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
      <div
        role="group"
        aria-label="Map controls"
        className="absolute right-3 bottom-8 z-[1000] flex flex-col overflow-hidden rounded-xl border border-border bg-card/95 text-foreground shadow-md backdrop-blur-xs divide-y divide-border"
      >
        <button
          type="button"
          aria-label="Zoom in"
          title="Zoom in"
          onClick={() => map.current?.zoomIn()}
          className="flex size-9 items-center justify-center transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Plus className="size-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          title="Zoom out"
          onClick={() => map.current?.zoomOut()}
          className="flex size-9 items-center justify-center transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Minus className="size-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Recenter map"
          title="Recenter map"
          onClick={recenter}
          className="flex size-9 items-center justify-center transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
        >
          <LocateFixed className="size-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Show my location"
          title="Show my location"
          onClick={locate}
          className="flex size-9 items-center justify-center transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Navigation className="size-4" aria-hidden="true" />
        </button>
      </div>
      {locationMessage && (
        <div
          role="status"
          className="absolute right-14 bottom-8 left-3 z-[1000] flex items-center justify-between gap-2 rounded-lg border border-border bg-card/95 px-3 py-2 text-xs text-foreground shadow-md backdrop-blur-xs"
        >
          <span>{locationMessage}</span>
          <button
            type="button"
            aria-label="Dismiss location notice"
            onClick={() => setLocationMessage(undefined)}
            className="rounded p-0.5 hover:bg-muted"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
      {error && (
        <div className="absolute inset-x-3 bottom-8 z-[1001] pr-12">
          <Alert>
            <AlertDescription className="flex flex-wrap items-center gap-2">
              <span>{error}</span>
              <Button
                variant="link"
                size="sm"
                className="h-auto p-0"
                onClick={() => {
                  setError(undefined);
                  tiles.current?.redraw();
                }}
              >
                Retry map
              </Button>
              {viewMode === "satellite" && (
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto p-0"
                  onClick={() => switchView("street")}
                >
                  Switch to street view
                </Button>
              )}
            </AlertDescription>
          </Alert>
        </div>
      )}
    </div>
  );
}

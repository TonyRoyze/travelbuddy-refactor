import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import { ArrowRight, LocateFixed, MapPin, Minus, Navigation, Plus, X } from "lucide-react";
import { Loading, NoResults, Problem } from "@/components/custom-ui/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ProfileAvatar } from "@/features/account/profile-avatar";
import { splitProfileTags } from "@/features/account/profile-model";
import { useSession } from "@/features/auth/session";
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  MAP_TILE_LAYERS,
  computeBoundsPoints,
  type MapViewMode,
} from "@/features/nearby/map-layers";
import { sriLankanTowns } from "@/features/nearby/towns";
import { cn } from "@/lib/utils";
import { profileLinkForPerson, type AreaCoordinates, type NearbyPersonSummary, type PeopleSearchFilters } from "./model";
import { distanceKm, resolvePersonCoordinates, townCoordinates, type ResolvedPersonCoordinates } from "./people-map-model";
import { PeopleMapPinEditor, type MapArea } from "./people-map-pin-editor";
import { nearbyPeopleQuery } from "./queries";

type MapPerson = { person: NearbyPersonSummary; point: ResolvedPersonCoordinates | null };
type LeafletMap = { instance: Leaflet.Map; library: typeof Leaflet };

const mapModes = { street: "Street", satellite: "Satellite" } as const;
const roleLabels = { buddy: "Local Buddy", traveler: "Traveller" } as const;
const pinColors = {
  buddy: "rounded-full bg-blue-700",
  traveler: "rounded-lg bg-amber-800",
} as const;
const emptyPeople: NearbyPersonSummary[] = [];

export function PeopleMap({ filters }: { filters: PeopleSearchFilters }) {
  const { session } = useSession();
  const query = useQuery(nearbyPeopleQuery(filters));
  const items = query.data ?? emptyPeople;
  const people = useMemo(
    () => items.map((person) => ({ person, point: resolvePersonCoordinates(person) })),
    [items],
  );
  const [selectedId, select] = useState<string>();
  const selected = people.find(({ person }) => person.id === selectedId);
  const [location, setLocation] = useState<AreaCoordinates>();
  const [editingUserId, setEditingUserId] = useState<string>();
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState<MapArea | null>(null);
  const userId = session?.user.id;
  const editing = !!userId && editingUserId === userId;

  function closeEditor() {
    setEditingUserId(undefined);
    setDraft(null);
    setPicking(false);
  }

  function changeArea(area: MapArea) {
    setDraft(area);
    setPicking(false);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div aria-label="Map legend" className="flex flex-wrap gap-x-4 gap-y-2 text-xs font-medium">
          {(["buddy", "traveler"] as const).map((role) => (
            <span key={role} className="inline-flex items-center gap-1.5">
              <span className={cn("size-3", pinColors[role])} aria-hidden="true" />
              {roleLabels[role]}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-emerald-500" aria-hidden="true" />
            Online
          </span>
        </div>
        {userId && (
          <Button
            type="button"
            variant={editing ? "secondary" : "outline"}
            size="sm"
            aria-expanded={editing}
            aria-controls={editing ? "people-map-pin-editor" : undefined}
            onClick={() => {
              if (editing) closeEditor();
              else {
                setDraft(null);
                setPicking(false);
                setEditingUserId(userId);
              }
            }}
          >
            <MapPin aria-hidden="true" />
            {editing ? "Close area settings" : "Pin my area"}
          </Button>
        )}
      </div>
      {userId && editing && (
        <PeopleMapPinEditor
          key={userId}
          userId={userId}
          draft={draft}
          picking={picking}
          onChangeArea={changeArea}
          onTogglePicking={() => setPicking((value) => !value)}
          onClose={closeEditor}
        />
      )}
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <PeopleMapCanvas
          people={people}
          selectedId={selected?.person.id}
          onSelect={select}
          onLocate={setLocation}
          picking={editing && picking}
          draft={editing ? draft : null}
          onPick={changeArea}
        />
        <aside className="flex min-w-0 flex-col gap-3" aria-label="People on the map">
          {selected && (
            <PersonPreview selected={selected} location={location} onClose={() => select(undefined)} />
          )}
          {query.isPending ? (
            <Loading />
          ) : query.error ? (
            <>
              <Problem error={query.error} />
              <Button variant="outline" onClick={() => void query.refetch()}>
                Retry people search
              </Button>
            </>
          ) : !people.length ? (
            <NoResults title="No matching people found" description="Try another town, role, or search term." />
          ) : (
            <div className="overflow-hidden rounded-xl border bg-card">
              <h2 className="border-b px-3 py-2.5 text-sm font-semibold">People nearby</h2>
              <ul className="max-h-64 overflow-y-auto px-1.5 py-1.5 lg:max-h-92">
                {people.map(({ person, point }) => (
                  <li key={person.id}>
                    <button
                      type="button"
                      aria-pressed={selectedId === person.id}
                      onClick={() => select(person.id)}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring aria-pressed:bg-primary/10"
                    >
                      <span className={cn("size-2.5 shrink-0", pinColors[person.roleKind])} aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold">{person.displayName}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {roleLabels[person.roleKind]} · {point?.area ?? "Area unavailable"}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function PersonPreview({ selected: { person, point }, location, onClose }: {
  selected: MapPerson;
  location?: AreaCoordinates;
  onClose: () => void;
}) {
  const distance = location && point ? distanceKm(location, point) : undefined;
  const tags = splitProfileTags(person.roleKind === "buddy" ? person.specialties : person.interests);

  return (
    <article aria-label={`Profile preview for ${person.displayName}`} className="flex flex-col gap-3 rounded-xl border bg-card p-3">
      <div className="flex items-start gap-2.5">
        <ProfileAvatar name={person.displayName} mediaId={person.avatarMediaId} className="size-11 text-sm" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold">{person.displayName}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <Badge variant="secondary">{roleLabels[person.roleKind]}</Badge>
            {person.online && <Badge variant="outline">Online</Badge>}
          </div>
        </div>
        <Button type="button" variant="ghost" size="icon-xs" aria-label="Close profile preview" onClick={onClose}>
          <X aria-hidden="true" />
        </Button>
      </div>
      {point && (
        <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
          <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            {point.area}
            {distance !== undefined && (distance < 1 ? " · Less than 1 km away" : ` · About ${Math.round(distance)} km away`)}
          </span>
        </p>
      )}
      {person.languages && <p className="text-sm text-muted-foreground">{person.languages}</p>}
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {tags.slice(0, 4).map((tag) => <Badge key={tag} variant="outline">{tag}</Badge>)}
        </div>
      )}
      <Link {...profileLinkForPerson(person)} className="inline-flex items-center gap-1 self-start text-sm font-semibold text-primary hover:underline">
        View profile <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </article>
  );
}

function fitPeople({ instance, library }: LeafletMap, people: MapPerson[], animate: boolean) {
  const bounds = computeBoundsPoints(people.flatMap(({ point }) => point ? [point] : []));
  if (bounds.length) {
    instance.fitBounds(library.latLngBounds(bounds), { padding: [40, 45], maxZoom: 14, animate });
  } else {
    instance.setView(DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM, { animate });
  }
}

function areaAt(latitude: number, longitude: number): MapArea {
  const point = { latitude: Number(latitude.toFixed(2)), longitude: Number(longitude.toFixed(2)) };
  let nearest: string | undefined;
  let closest = 30;
  for (const town of sriLankanTowns) {
    const distance = distanceKm(point, townCoordinates[town]);
    if (distance < closest) {
      closest = distance;
      nearest = town;
    }
  }
  return { ...point, area: nearest ? `Near ${nearest}` : "Selected map area" };
}

function PeopleMapCanvas({
  people,
  selectedId,
  onSelect,
  onLocate,
  picking,
  draft,
  onPick,
}: {
  people: MapPerson[];
  selectedId?: string;
  onSelect: (id: string) => void;
  onLocate: (point: AreaCoordinates) => void;
  picking: boolean;
  draft: MapArea | null;
  onPick: (area: MapArea) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const tiles = useRef<Leaflet.TileLayer | null>(null);
  const markers = useRef(new Map<string, Leaflet.Marker>());
  const userMarker = useRef<Leaflet.CircleMarker | null>(null);
  const [map, setMap] = useState<LeafletMap>();
  const [mode, setMode] = useState<MapViewMode>("street");
  const [mapError, setMapError] = useState<string>();
  const [locationStatus, setLocationStatus] = useState<string>();
  const [locating, setLocating] = useState(false);
  const handlePick = useEffectEvent(({ latlng }: Leaflet.LeafletMouseEvent) => {
    if (picking) onPick(areaAt(latlng.lat, latlng.wrap().lng));
  });
  const selectMarker = useEffectEvent((ids: string[]) => {
    const index = selectedId ? ids.indexOf(selectedId) : -1;
    onSelect(ids[(index + 1) % ids.length]);
  });

  useEffect(() => {
    let disposed = false;
    let instance: Leaflet.Map | undefined;
    let resize: ResizeObserver | undefined;
    void import("leaflet").then((library) => {
      if (disposed || !element.current) return;
      instance = library.map(element.current, {
        zoomControl: false,
        scrollWheelZoom: false,
      }).setView(DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM);
      instance.attributionControl.setPrefix(false);
      instance.on("click", handlePick);
      resize = new ResizeObserver(() => instance?.invalidateSize({ pan: false }));
      resize.observe(element.current);
      setMap({ instance, library });
    }).catch(() => {
      if (!disposed) setMapError("The map could not load. You can still select a person from the list.");
    });
    return () => {
      disposed = true;
      resize?.disconnect();
      instance?.remove();
    };
  }, []);

  useEffect(() => {
    if (!map) return;
    const { url, attribution, maxZoom } = MAP_TILE_LAYERS[mode];
    const layer = map.library.tileLayer(url, { attribution, maxZoom });
    layer.on("tileerror", () => setMapError(`${mapModes[mode]} map tiles could not load.`));
    layer.addTo(map.instance);
    tiles.current = layer;
    return () => {
      layer.off();
      layer.remove();
      tiles.current = null;
    };
  }, [map, mode]);

  useEffect(() => {
    if (!map) return;
    const layer = map.library.layerGroup().addTo(map.instance);
    const markerById = markers.current;
    const groups = new Map<
      string,
      Array<{ person: NearbyPersonSummary; point: ResolvedPersonCoordinates }>
    >();
    for (const entry of people) {
      if (!entry.point) continue;
      const key = `${entry.point.latitude},${entry.point.longitude}`;
      const existing = groups.get(key);
      if (existing) existing.push({ person: entry.person, point: entry.point });
      else groups.set(key, [{ person: entry.person, point: entry.point }]);
    }
    for (const group of groups.values()) {
      const { person, point } = group[0];
      const ids = group.map(({ person }) => person.id);
      const multiple = group.length > 1;
      const dot = document.createElement("span");
      dot.className = cn(
        "relative flex size-8 items-center justify-center border-2 border-white font-sans text-xs font-bold text-white shadow-md",
        pinColors[person.roleKind],
      );
      dot.textContent = multiple ? String(group.length) : person.roleKind === "buddy" ? "B" : "T";
      if (group.some(({ person }) => person.online)) {
        const online = document.createElement("span");
        online.className = "absolute -top-1 -right-1 size-3 rounded-full border-2 border-white bg-emerald-500";
        dot.appendChild(online);
      }
      const label = multiple
        ? `${group.length} people near ${point.area}. Select to cycle through profiles.`
        : `${person.displayName}, ${roleLabels[person.roleKind]}${person.online ? ", online" : ""}`;
      const marker = map.library.marker([point.latitude, point.longitude], {
        icon: map.library.divIcon({ html: dot, className: "", iconSize: [32, 32], iconAnchor: [16, 16] }),
        title: label,
        bubblingMouseEvents: false,
      }).addTo(layer);
      marker.getElement()?.setAttribute("aria-label", label);
      marker.on("click", () => selectMarker(ids));
      ids.forEach((id) => markerById.set(id, marker));
    }
    fitPeople(map, people, false);
    return () => {
      layer.clearLayers();
      layer.remove();
      markerById.clear();
    };
  }, [map, people]);

  useEffect(() => {
    const marker = selectedId ? markers.current.get(selectedId) : undefined;
    if (!map || !marker) return;
    const icon = marker.getElement()?.firstElementChild;
    icon?.classList.add("ring-3", "ring-primary", "ring-offset-1");
    marker.setZIndexOffset(1000);
    if (!map.instance.getBounds().contains(marker.getLatLng())) {
      map.instance.panTo(marker.getLatLng());
    }
    return () => {
      icon?.classList.remove("ring-3", "ring-primary", "ring-offset-1");
      marker.setZIndexOffset(0);
    };
  }, [map, people, selectedId]);

  useEffect(() => {
    if (!map || !draft) return;
    const point: Leaflet.LatLngTuple = [draft.latitude, draft.longitude];
    const marker = map.library.circleMarker(point, {
      radius: 14,
      color: "#0e7490",
      fillColor: "#22d3ee",
      fillOpacity: 0.25,
      weight: 3,
      interactive: false,
    }).addTo(map.instance);
    if (!map.instance.getBounds().pad(-0.15).contains(point)) map.instance.panTo(point);
    return () => { marker.remove(); };
  }, [map, draft]);

  function locate() {
    if (!map || !navigator.geolocation) {
      setLocationStatus("Location is unavailable in this browser.");
      return;
    }
    setLocating(true);
    setLocationStatus("Finding your location…");
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (!element.current) return;
      const { latitude, longitude } = coords;
      const point: Leaflet.LatLngTuple = [latitude, longitude];
      userMarker.current?.remove();
      userMarker.current = map.library.circleMarker(point, {
        radius: 8,
        color: "#ffffff",
        fillColor: "#0369a1",
        fillOpacity: 1,
        weight: 3,
      }).bindTooltip("Your location").addTo(map.instance);
      map.instance.setView(point, Math.max(map.instance.getZoom(), 13));
      onLocate({ latitude, longitude });
      setLocating(false);
      setLocationStatus("Distances are approximate.");
    }, (error) => {
      setLocating(false);
      setLocationStatus(error.code === error.PERMISSION_DENIED
        ? "Allow location access in your browser to see distances."
        : "Could not find your location. Try again.");
    }, { enableHighAccuracy: false, timeout: 10000 });
  }

  return (
    <div className="relative isolate overflow-hidden rounded-xl border bg-muted">
      <div
        ref={element}
        role="region"
        aria-label={picking ? "Choose an approximate area on the map" : "Interactive map of people in Sri Lanka"}
        className={cn("h-96 w-full lg:h-144", picking && "cursor-crosshair")}
      />
      <div role="group" aria-label="Map view" className="absolute top-3 left-3 z-[1000] flex gap-1 rounded-lg border bg-card p-1 shadow-sm">
        {(["street", "satellite"] as const).map((view) => (
          <Button
            key={view}
            type="button"
            size="sm"
            variant={view === mode ? "default" : "ghost"}
            aria-pressed={view === mode}
            disabled={!map}
            onClick={() => {
              if (view === mode) return;
              setMapError(undefined);
              setMode(view);
            }}
          >
            {mapModes[view]}
          </Button>
        ))}
      </div>
      <div role="group" aria-label="Map controls" className="absolute right-3 bottom-8 z-[1000] flex flex-col divide-y rounded-lg border bg-card shadow-sm">
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Zoom in" title="Zoom in" disabled={!map} onClick={() => map?.instance.zoomIn()}>
          <Plus aria-hidden="true" />
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Zoom out" title="Zoom out" disabled={!map} onClick={() => map?.instance.zoomOut()}>
          <Minus aria-hidden="true" />
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Recenter map" title="Recenter map" disabled={!map} onClick={() => map && fitPeople(map, people, true)}>
          <LocateFixed aria-hidden="true" />
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="My location" title="My location" disabled={!map || locating} onClick={locate}>
          <Navigation aria-hidden="true" />
        </Button>
      </div>
      {(mapError || picking || locationStatus) && (
        <div className="absolute right-17 bottom-8 left-3 z-[1000] flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 text-xs shadow-sm">
          <span role="status">{mapError ?? (picking ? "Select an approximate area on the map." : locationStatus)}</span>
          {mapError && map && (
            <Button type="button" variant="link" size="xs" onClick={() => {
              setMapError(undefined);
              tiles.current?.redraw();
            }}>
              Retry tiles
            </Button>
          )}
          {!mapError && !picking && (
            <Button type="button" variant="ghost" size="icon-xs" aria-label="Dismiss location notice" onClick={() => setLocationStatus(undefined)}>
              <X aria-hidden="true" />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

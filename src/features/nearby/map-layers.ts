export type MapViewMode = "street" | "satellite";

export const DEFAULT_MAP_CENTER: [number, number] = [7.8731, 80.7718];
export const DEFAULT_MAP_ZOOM = 7;

export const MAP_TILE_LAYERS = {
  street: {
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 19,
  },
  satellite: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution:
      "Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics",
    maxZoom: 18,
  },
} as const;

export function computeBoundsPoints(
  points: ReadonlyArray<{ latitude: number; longitude: number }>,
): Array<[number, number]> {
  return points
    .filter(
      (point) =>
        Number.isFinite(point.latitude) &&
        Number.isFinite(point.longitude) &&
        Math.abs(point.latitude) <= 90 &&
        Math.abs(point.longitude) <= 180,
    )
    .map((point) => [point.latitude, point.longitude]);
}

export function nextMapViewMode(mode: MapViewMode): MapViewMode {
  return mode === "street" ? "satellite" : "street";
}

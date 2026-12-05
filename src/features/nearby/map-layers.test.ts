import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  MAP_TILE_LAYERS,
  computeBoundsPoints,
  nextMapViewMode,
} from "./map-layers";

describe("map layers and helpers", () => {
  it("defines distinct street and satellite tile configurations", () => {
    expect(MAP_TILE_LAYERS.street.url).toContain("openstreetmap.org");
    expect(MAP_TILE_LAYERS.satellite.url).toContain("World_Imagery");
    expect(MAP_TILE_LAYERS.street.maxZoom).toBeGreaterThanOrEqual(18);
    expect(DEFAULT_MAP_CENTER).toHaveLength(2);
    expect(DEFAULT_MAP_ZOOM).toBeGreaterThan(0);
  });

  it("filters valid coordinates for map recentering", () => {
    expect(
      computeBoundsPoints([
        { latitude: 7.2906, longitude: 80.6337 },
        { latitude: NaN, longitude: 80 },
        { latitude: 91, longitude: 80 },
        { latitude: 6.9271, longitude: -181 },
        { latitude: 6.0535, longitude: 80.221 },
      ]),
    ).toEqual([
      [7.2906, 80.6337],
      [6.0535, 80.221],
    ]);
  });

  it("toggles between street and satellite view modes", () => {
    expect(nextMapViewMode("street")).toBe("satellite");
    expect(nextMapViewMode("satellite")).toBe("street");
  });
});

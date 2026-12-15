import { sriLankanTowns } from "@/features/nearby/towns";
import type { AreaCoordinates, NearbyPersonSummary, PersonPin } from "./model";

export type SriLankanTown = (typeof sriLankanTowns)[number];

// Approximate town centers, with GeoNames as a reference: https://www.geonames.org/LK/
export const townCoordinates: Record<SriLankanTown, AreaCoordinates> = {
  Anuradhapura: { latitude: 8.3122, longitude: 80.4131 },
  "Arugam Bay": { latitude: 6.8414, longitude: 81.8317 },
  Badulla: { latitude: 6.9934, longitude: 81.055 },
  Bandarawela: { latitude: 6.8289, longitude: 80.9997 },
  Batticaloa: { latitude: 7.7102, longitude: 81.6924 },
  Bentota: { latitude: 6.4259, longitude: 79.9957 },
  Beruwala: { latitude: 6.4788, longitude: 79.9828 },
  Colombo: { latitude: 6.9271, longitude: 79.8612 },
  Dambulla: { latitude: 7.8742, longitude: 80.6511 },
  Ella: { latitude: 6.8667, longitude: 81.0466 },
  Galle: { latitude: 6.0461, longitude: 80.2103 },
  Habarana: { latitude: 8.0362, longitude: 80.7522 },
  Haputale: { latitude: 6.7657, longitude: 80.951 },
  Hikkaduwa: { latitude: 6.1407, longitude: 80.1012 },
  Jaffna: { latitude: 9.6685, longitude: 80.0074 },
  Kalpitiya: { latitude: 8.2333, longitude: 79.7667 },
  Kalutara: { latitude: 6.5854, longitude: 79.9607 },
  Kandy: { latitude: 7.2906, longitude: 80.6337 },
  Kataragama: { latitude: 6.4134, longitude: 81.3326 },
  Kurunegala: { latitude: 7.4863, longitude: 80.3647 },
  Matara: { latitude: 5.9485, longitude: 80.5353 },
  Mirissa: { latitude: 5.9488, longitude: 80.4718 },
  Negombo: { latitude: 7.2083, longitude: 79.8358 },
  "Nuwara Eliya": { latitude: 6.9497, longitude: 80.7891 },
  Pasikuda: { latitude: 7.9299, longitude: 81.5664 },
  Polonnaruwa: { latitude: 7.9403, longitude: 81.0188 },
  Ratnapura: { latitude: 6.6828, longitude: 80.3992 },
  Sigiriya: { latitude: 7.9556, longitude: 80.7597 },
  Tangalle: { latitude: 6.0234, longitude: 80.7974 },
  Tissamaharama: { latitude: 6.2798, longitude: 81.287 },
  Trincomalee: { latitude: 8.5874, longitude: 81.2152 },
  Unawatuna: { latitude: 6.0097, longitude: 80.2498 },
  Weligama: { latitude: 5.975, longitude: 80.4297 },
};

export type ResolvedPersonCoordinates = PersonPin | (AreaCoordinates & {
  area: SriLankanTown;
  source: "profile";
});

function townInLocation(location: string) {
  const words = location.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const normalized = ` ${words.join(" ")} `;
  return sriLankanTowns.find((town) => normalized.includes(` ${town.toLowerCase()} `));
}

export function resolvePersonCoordinates(
  person: Pick<NearbyPersonSummary, "id" | "pin" | "currentLocation" | "homeBase">,
): ResolvedPersonCoordinates | null {
  if (person.pin) return person.pin;
  const town = townInLocation(person.currentLocation) ?? townInLocation(person.homeBase);
  if (!town) return null;

  // Stable offset within roughly a kilometer of the public town center.
  let hash = 2166136261;
  for (const character of person.id) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  }
  const angle = ((hash >>> 0) / 2 ** 32) * 2 * Math.PI;
  const radius = 0.003 + ((hash & 0xff) / 255) * 0.005;
  const { latitude, longitude } = townCoordinates[town];
  return {
    latitude: latitude + Math.sin(angle) * radius,
    longitude: longitude + Math.cos(angle) * radius,
    area: town,
    source: "profile",
  };
}

export function distanceKm(a: AreaCoordinates, b: AreaCoordinates) {
  const radians = Math.PI / 180;
  const latA = a.latitude * radians;
  const latB = b.latitude * radians;
  const deltaLon = (b.longitude - a.longitude) * radians;
  const haversine =
    Math.sin((latB - latA) / 2) ** 2 +
    Math.cos(latA) * Math.cos(latB) * Math.sin(deltaLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

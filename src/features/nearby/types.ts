type MeetingPoint = {
  area: string;
  label: string;
  latitude: number;
  longitude: number;
};
export type ProviderPresence = {
  accepting: boolean;
  online: boolean;
  expiresAt: string | null;
};
type ProviderListing = {
  id: string;
  title: string;
  published: boolean;
  meetingPoint: string;
  location: MeetingPoint | null;
};
export type ProviderDiscovery = {
  presence: ProviderPresence;
  packages: ProviderListing[];
};

import { z } from "zod";

export const partnerTypes = [
  "transport",
  "hotel",
  "guide_agency",
  "activity_operator",
  "restaurant",
  "other",
] as const;
export const partnerStatuses = ["active", "paused", "archived"] as const;

export const partnerTypeLabels = {
  transport: "Transport fleet",
  hotel: "Hotel",
  guide_agency: "Guide agency",
  activity_operator: "Activity operator",
  restaurant: "Restaurant",
  other: "Other",
} satisfies Record<(typeof partnerTypes)[number], string>;

export const partnerStatusLabels = {
  active: "Active",
  paused: "Paused",
  archived: "Archived",
} satisfies Record<(typeof partnerStatuses)[number], string>;

const decimal = z
  .number()
  .nonnegative()
  .multipleOf(0.01, "Use up to two decimal places.");

export const partnerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Enter a partner name with at least two characters.")
    .max(160),
  partnerType: z.enum(partnerTypes),
  contactName: z.string().trim().max(120).default(""),
  contactEmail: z
    .string()
    .trim()
    .max(160)
    .pipe(z.union([z.literal(""), z.email("Enter a valid contact email.")]))
    .default(""),
  contactPhone: z.string().trim().max(40).default(""),
  location: z.string().trim().max(120).default(""),
  commissionRate: decimal.max(100).default(0),
  status: z.enum(partnerStatuses).default("active"),
  notes: z.string().trim().max(1500).default(""),
});

export const packagePartnerLinkSchema = z.object({
  packageId: z.string().trim().min(1, "Choose a package.").max(80),
  partnerId: z.uuid("Choose an active partner."),
  roleLabel: z.string().trim().max(120).default(""),
  costLkr: decimal.max(9_999_999_999.99).default(0),
});

export interface SupplierPartner extends z.infer<typeof partnerSchema> {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export interface PackagePartnerLink extends z.infer<
  typeof packagePartnerLinkSchema
> {
  id: string;
  partnerName: string;
  packageTitle: string;
  createdAt: string;
}

export interface PartnerPackageSummary {
  id: string;
  title: string;
  destination: string;
  published: boolean;
}

export interface PartnerWorkspace {
  partners: SupplierPartner[];
  links: PackagePartnerLink[];
  packages: PartnerPackageSummary[];
}

export function summarizePartners({ partners, links }: PartnerWorkspace) {
  const commission = partners.reduce(
    (sum, p) => sum + Math.round(p.commissionRate * 100),
    0,
  );
  const cost = links.reduce(
    (sum, link) => sum + Math.round(link.costLkr * 100),
    0,
  );
  return {
    activeCount: partners.filter((p) => p.status === "active").length,
    linkedPackagesCount: new Set(links.map((link) => link.packageId)).size,
    averageCommission: partners.length ? commission / partners.length / 100 : 0,
    totalCostLkr: cost / 100,
  };
}

export function filterPartners(
  partners: SupplierPartner[],
  query: string,
  type: string,
  status: string,
) {
  const term = query.trim().toLowerCase();
  return partners.filter(
    (p) =>
      (type === "all" || p.partnerType === type) &&
      (status === "all" || p.status === status) &&
      (!term ||
        [
          p.name,
          p.contactName,
          p.contactEmail,
          p.contactPhone,
          p.location,
          partnerTypeLabels[p.partnerType],
          p.notes,
        ].some((field) => field.toLowerCase().includes(term))),
  );
}

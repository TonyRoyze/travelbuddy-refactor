import { describe, expect, it } from "vitest";
import {
  filterPartners,
  packagePartnerLinkSchema,
  partnerSchema,
  partnerStatuses,
  partnerTypes,
  summarizePartners,
  type SupplierPartner,
  type PackagePartnerLink,
} from "./model";

const input = { name: "Coast Rides", partnerType: "transport" };
const partner: SupplierPartner = {
  ...partnerSchema.parse(input),
  id: "89f784aa-b91c-465a-b19d-e678d6edcaf0",
  contactName: "Ashan Fernando",
  contactEmail: "desk@example.org",
  contactPhone: "+94 777 123456",
  location: "Galle",
  notes: "Wheelchair accessible",
  commissionRate: 12.5,
  createdAt: "2026-12-10T00:00:00Z",
  updatedAt: "2026-12-15T00:00:00Z",
};
const hotel: SupplierPartner = {
  ...partnerSchema.parse({
    name: "Hill View",
    partnerType: "hotel",
    status: "paused",
    commissionRate: 7.5,
  }),
  id: "d258c311-2ea2-45d0-8610-e6368b94d2f1",
  createdAt: partner.createdAt,
  updatedAt: partner.updatedAt,
};
const assignment: PackagePartnerLink = {
  id: "e23e0ffa-29ae-4467-9e27-964b3c0aaba4",
  packageId: "south-coast",
  packageTitle: "South Coast",
  partnerId: partner.id,
  partnerName: partner.name,
  roleLabel: "Airport transfer",
  costLkr: 1200.1,
  createdAt: partner.createdAt,
};

describe("partnerSchema", () => {
  it("normalizes text, fills optional fields and strips server metadata", () => {
    expect(
      partnerSchema.parse({
        ...input,
        id: partner.id,
        name: "  Coast Rides ",
        contactEmail: "  ",
        location: " Galle ",
      }),
    ).toEqual({
      ...input,
      contactName: "",
      contactEmail: "",
      contactPhone: "",
      location: "Galle",
      commissionRate: 0,
      status: "active",
      notes: "",
    });
  });
  it("accepts all types, statuses and inclusive field limits", () => {
    for (const partnerType of partnerTypes) {
      for (const status of partnerStatuses) {
        expect(
          partnerSchema.safeParse({
            partnerType,
            status,
            name: "a".repeat(160),
            commissionRate: 100,
            contactName: "n".repeat(120),
            contactPhone: "1".repeat(40),
            location: "x".repeat(120),
            notes: "n".repeat(1500),
            contactEmail: "info@example.org",
          }).success,
        ).toBe(true);
      }
    }
    expect(
      partnerSchema.parse({ ...input, name: "AB", commissionRate: 0.01 })
        .commissionRate,
    ).toBe(0.01);
  });
  it.each([
    ["name", "  a "],
    ["name", "x".repeat(161)],
    ["partnerType", "flight"],
    ["status", "inactive"],
    ["contactName", "x".repeat(121)],
    ["contactEmail", "missing-domain"],
    ["contactEmail", "a".repeat(150) + "@example.org"],
    ["contactPhone", "0".repeat(41)],
    ["location", "x".repeat(121)],
    ["notes", "x".repeat(1501)],
    ["commissionRate", -0.01],
    ["commissionRate", 100.01],
    ["commissionRate", 0.123],
    ["commissionRate", Number.NaN],
    ["commissionRate", "10"],
  ])("rejects invalid %s (case %#)", (key, value) => {
    expect(partnerSchema.safeParse({ ...input, [key]: value }).success).toBe(
      false,
    );
  });
});

describe("packagePartnerLinkSchema", () => {
  it("defaults the role and cost and preserves opaque package IDs", () => {
    expect(
      packagePartnerLinkSchema.parse({
        partnerId: partner.id,
        packageId: " tour-42 ",
      }),
    ).toEqual({
      partnerId: partner.id,
      packageId: "tour-42",
      costLkr: 0,
      roleLabel: "",
    });
  });
  it("accepts inclusive field limits and trims the role", () => {
    const result = packagePartnerLinkSchema.parse({
      ...assignment,
      packageId: "p".repeat(80),
      roleLabel: " " + "a".repeat(120) + " ",
      costLkr: 9999999999.99,
    });
    expect(result.roleLabel).toHaveLength(120);
    expect(result.costLkr).toBe(9999999999.99);
  });
  it.each([
    ["packageId", " "],
    ["packageId", "p".repeat(81)],
    ["partnerId", "not-a-uuid"],
    ["roleLabel", "r".repeat(121)],
    ["costLkr", -1],
    ["costLkr", 0.005],
    ["costLkr", Infinity],
    ["costLkr", 10000000000],
  ])("rejects invalid %s (case %#)", (key, value) => {
    expect(
      packagePartnerLinkSchema.safeParse({ ...assignment, [key]: value })
        .success,
    ).toBe(false);
  });
});

describe("summarizePartners", () => {
  it("returns zeroes for an empty directory", () => {
    expect(
      summarizePartners({ partners: [], packages: [], links: [] }),
    ).toEqual({
      activeCount: 0,
      linkedPackagesCount: 0,
      averageCommission: 0,
      totalCostLkr: 0,
    });
  });
  it("counts each package once but sums every cost and averages all partner rates", () => {
    const links = [
      assignment,
      {
        ...assignment,
        id: "second",
        partnerId: hotel.id,
        partnerName: hotel.name,
        costLkr: 0.2,
      },
      { ...assignment, id: "third", packageId: "another", costLkr: 100 },
    ];
    expect(
      summarizePartners({ partners: [partner, hotel], packages: [], links }),
    ).toEqual({
      activeCount: 1,
      linkedPackagesCount: 2,
      averageCommission: 10,
      totalCostLkr: 1300.3,
    });
  });
});

describe("filterPartners", () => {
  const partners = [partner, hotel];
  it.each([
    "  coast ",
    "FERNANDO",
    "@example",
    "123456",
    "gAlle",
    "Wheelchair",
    "Transport fleet",
  ])("matches %s regardless of case and surrounding spaces", (query) => {
    expect(filterPartners(partners, query, "all", "all")).toEqual([partner]);
  });
  it("combines the filters and preserves source order", () => {
    expect(filterPartners(partners, "", "hotel", "active")).toEqual([]);
    expect(filterPartners(partners, "View", "hotel", "paused")).toEqual([
      hotel,
    ]);
    expect(filterPartners(partners, "coast", "hotel", "paused")).toEqual([]);
    expect(filterPartners(partners, " ", "all", "all")).toEqual([
      partner,
      hotel,
    ]);
  });
});

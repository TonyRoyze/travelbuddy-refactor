import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { nic, name } from "../fixtures.test-support";
import {
  OcrClient,
  parseTesseractTsv,
  type OcrConfig,
  type OcrRunner,
} from "./ocr";

const ocrConfig: OcrConfig = {
  command: "tesseract",
  lang: "eng",
  timeoutMs: 15_000,
};

type WordInput = { text: string; conf: number };

function buildTsv(lines: Array<string | WordInput[]>, defaultConf = 95) {
  const rows = [
    "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
  ];
  lines.forEach((line, idx) => {
    const words =
      typeof line === "string"
        ? line
            .split(/\s+/)
            .filter(Boolean)
            .map((text) => ({ text, conf: defaultConf }))
        : line;
    words.forEach((word, wIdx) => {
      rows.push(
        `5\t1\t1\t1\t${idx + 1}\t${wIdx + 1}\t${wIdx * 50}\t${idx * 30}\t45\t20\t${word.conf}\t${word.text}`,
      );
    });
  });
  return rows.join("\n");
}

async function tinyJpegBase64(width = 640, height = 400) {
  const buf = await sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 255, g: 255, b: 255 },
    },
  })
    .jpeg()
    .toBuffer();
  return buf.toString("base64");
}

describe("OcrClient and TSV parser", () => {
  it("groups Tesseract TSV words into ordered lines with clamped scores", () => {
    const parsed = parseTesseractTsv(
      [
        "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
        "4\t1\t1\t1\t1\t0\t0\t0\t100\t20\t-1\t",
        "5\t1\t1\t1\t2\t2\t60\t30\t40\t20\t92\tSilva",
        "5\t1\t1\t1\t2\t1\t10\t30\t40\t20\t88\tKasun",
        "5\t1\t1\t1\t1\t1\t10\t10\t90\t20\t120\tNIC:",
      ].join("\n"),
    );
    expect(parsed.lines.map((line) => line.text)).toEqual([
      "NIC:",
      "Kasun Silva",
    ]);
    expect(parsed.lines[0].confidence).toBe(1);
    expect(parsed.lines[1].confidence).toBe(0.9);
  });

  it("extracts smart and old NIC fronts despite noisy non-Latin tokens", async () => {
    const jpeg = await tinyJpegBase64();
    const runner: OcrRunner = vi
      .fn<OcrRunner>()
      .mockResolvedValueOnce(
        buildTsv([
          "DEMOCRATIC SOCIALIST REPUBLIC OF SRI LANKA",
          "NATIONAL IDENTITY CARD",
          [
            { text: "ජාතික", conf: 15 },
            { text: "NIC", conf: 94 },
            { text: "No:", conf: 94 },
            { text: nic, conf: 96 },
          ],
          [
            { text: "නම", conf: 18 },
            { text: "Name:", conf: 93 },
            ...name.split(" ").map((text) => ({ text, conf: 95 })),
          ],
          "Date of Birth: 01/03/1990",
        ]),
      )
      .mockResolvedValueOnce(
        buildTsv([
          "IDENTITY CARD",
          "No: 900611234V",
          "Name: H.M. Kasun Silva",
          "Date of Birth: 1990.03.01",
        ]),
      );

    const client = new OcrClient(ocrConfig, runner);
    const smart = await client.extractDocument("id-front", jpeg);
    expect(smart).toMatchObject({
      detectedDocumentType: "nic-front",
      qualityFlags: [],
      fields: {
        nicNumber: nic,
        fullName: name,
        birthDate: "1990-03-01",
        nicFormat: "smart",
      },
    });
    expect(smart.fieldConfidences.nicNumber).toBeGreaterThanOrEqual(0.9);
    expect(smart.fieldConfidences.fullName).toBeGreaterThanOrEqual(0.9);
    expect(smart.overallConfidence).toBeGreaterThanOrEqual(0.8);

    const old = await client.extractDocument("id-front", jpeg);
    expect(old).toMatchObject({
      detectedDocumentType: "nic-front",
      fields: {
        nicNumber: "900611234V",
        fullName: "H.M. Kasun Silva",
        birthDate: "1990-03-01",
        nicFormat: "old",
      },
    });
  });

  it("classifies passport photo page without extracting passport identifiers", async () => {
    const jpeg = await tinyJpegBase64();
    const runner: OcrRunner = vi.fn<OcrRunner>().mockResolvedValueOnce(
      buildTsv([
        "PASSPORT DEMOCRATIC SOCIALIST REPUBLIC OF SRI LANKA",
        "P<LKASILVA<<KASUN<<<<<<<<<<<<<<<<<<<<<<<<<<<",
      ]),
    );
    const out = await new OcrClient(ocrConfig, runner).extractDocument(
      "id-front",
      jpeg,
      undefined,
      true,
    );
    expect(out).toMatchObject({
      detectedDocumentType: "passport",
      fields: {
        nicNumber: null,
        fullName: null,
        birthDate: null,
        nicFormat: null,
      },
      fieldConfidences: {
        nicNumber: 0,
        fullName: 0,
        birthDate: 0,
        nicFormat: 0,
      },
    });
    expect(out.overallConfidence).toBeGreaterThanOrEqual(0.8);
  });

  it("extracts driving licence front, back, vehicle, insurance, revenue, guide, and authorization", async () => {
    const jpeg = await tinyJpegBase64(1500, 900);
    const runner: OcrRunner = vi
      .fn<OcrRunner>()
      .mockResolvedValueOnce(
        buildTsv([
          "DEPARTMENT FOR REGISTRATION OF PERSONS",
          "Address: 12 Galle Road, Colombo",
          "Date of Issue: 01/02/2020",
          "If found please hand over to nearest Police Station",
        ]),
      )
      .mockResolvedValueOnce(
        buildTsv([
          "DRIVING LICENCE",
          "1. Silva",
          "2. Herath Mudiyanselage Kasun",
          "3. Date of Birth: 01.03.1990",
          "4a. Date of Issue: 03-10-2024",
          "4b. Date of Expiry: 02-01-2028",
          "4d. 199006101234",
          "5. B1234567",
        ]),
      )
      .mockResolvedValueOnce(
        buildTsv([
          "VEHICLE CATEGORIES",
          "Licence No: B1234567",
          "A1  03/10/2024  02/01/2028",
          "B   03/10/2024  02/01/2028",
        ]),
      )
      .mockResolvedValueOnce(
        buildTsv([
          "CERTIFICATE OF REGISTRATION OF MOTOR VEHICLE",
          "Registration No: WP CAB-1234",
          "Chassis No: TESTCHASSIS99",
          "Engine No: TESTENGINE88",
          "Class of Vehicle: Motor Car",
          "Make: Toyota Corolla",
          "Year of Manufacture: 2019",
          "Seating Capacity: 5",
          "Gross Weight: 1450 kg",
          "Registered Owner: Herath Mudiyanselage Kasun Silva",
          "Owner NIC: 199006101234",
          "Absolute Owner: Example Bank PLC",
        ]),
      )
      .mockResolvedValueOnce(
        buildTsv([
          "CERTIFICATE OF MOTOR INSURANCE",
          "Ceylinco General Insurance Ltd",
          "Policy No: POL-778899",
          "Registration No: CAB 1234",
          "Chassis No: TESTCHASSIS99",
          "Engine No: TESTENGINE88",
          "Type of Cover: Comprehensive",
          "Usage: Commercial Hiring",
          "Period of Cover: From 28/10/2026 To 28/10/2027",
        ]),
      )
      .mockResolvedValueOnce(
        buildTsv([
          "REVENUE LICENCE",
          "Registration No: CAB 1234",
          "Valid From: 28/10/2026 Valid Until: 28/10/2027",
        ]),
      )
      .mockResolvedValueOnce(
        buildTsv([
          "SLTDA TOURIST GUIDE LICENCE",
          "Registration No: TG-2048",
          "Name: Kasun Silva",
          "Category: National Tourist Guide",
          "Valid Until: 31/12/2027",
        ]),
      )
      .mockResolvedValueOnce(
        buildTsv([
          "VEHICLE OWNER AUTHORIZATION LETTER",
          "Owner Name: Nimal Perera",
          "Registration No: WP CAB-1234",
          "I hereby authorize use of my vehicle. Signed: N. Perera",
        ]),
      );

    const client = new OcrClient(ocrConfig, runner);

    expect(await client.extractDocument("id-back", jpeg)).toMatchObject({
      detectedDocumentType: "nic-back",
      overallConfidence: 0.95,
    });

    expect(
      await client.extractDocument("driving-licence-front", jpeg),
    ).toMatchObject({
      detectedDocumentType: "driving-licence-front",
      fields: {
        licenceNumber: "B1234567",
        nicNumber: "199006101234",
        fullName: "Herath Mudiyanselage Kasun Silva",
        birthDate: "1990-03-01",
        issueDate: "2024-10-03",
        expiresAt: "2028-01-02",
      },
    });

    expect(
      await client.extractDocument("driving-licence-back", jpeg),
    ).toMatchObject({
      detectedDocumentType: "driving-licence-back",
      fields: {
        licenceNumber: "B1234567",
        classes: [
          { category: "A1", expiresAt: "2028-01-02" },
          { category: "B", expiresAt: "2028-01-02" },
        ],
      },
    });

    expect(await client.extractDocument("vehicle", jpeg)).toMatchObject({
      detectedDocumentType: "vehicle",
      fields: {
        plate: "WP CAB-1234",
        chassisNumber: "TESTCHASSIS99",
        engineNumber: "TESTENGINE88",
        vehicleClass: "Motor Car",
        makeModel: "Toyota Corolla",
        manufactureYear: "2019",
        seatingCapacity: 5,
        grossWeightKg: 1450,
        ownerName: "Herath Mudiyanselage Kasun Silva",
        ownerNic: "199006101234",
        absoluteOwner: "Example Bank PLC",
      },
    });

    expect(await client.extractDocument("insurance", jpeg)).toMatchObject({
      detectedDocumentType: "insurance",
      fields: {
        insurer: "Ceylinco General Insurance Ltd",
        policyNumber: "POL-778899",
        plate: "CAB 1234",
        chassisNumber: "TESTCHASSIS99",
        engineNumber: "TESTENGINE88",
        coverageType: "Comprehensive",
        usage: "hiring",
        startsAt: "2026-10-28",
        expiresAt: "2027-10-28",
        temporaryCoverNote: false,
      },
    });

    expect(
      await client.extractDocument("revenue-licence", jpeg),
    ).toMatchObject({
      detectedDocumentType: "revenue-licence",
      fields: {
        plate: "CAB 1234",
        expiresAt: "2027-10-28",
      },
    });

    expect(await client.extractDocument("guide-licence", jpeg)).toMatchObject({
      detectedDocumentType: "guide-licence",
      fields: {
        licenceNumber: "TG-2048",
        fullName: "Kasun Silva",
        category: "National Tourist Guide",
        expiresAt: "2027-12-31",
      },
    });

    expect(
      await client.extractDocument("owner-authorization", jpeg),
    ).toMatchObject({
      detectedDocumentType: "owner-authorization",
      fields: {
        ownerName: "Nimal Perera",
        plate: "WP CAB-1234",
        signed: true,
      },
    });
  });

  it("flags genuine wrong-slot documents, keeps unreadable scans amber (< 0.8), and hides OCR failures", async () => {
    const jpeg = await tinyJpegBase64();
    const runner: OcrRunner = vi
      .fn<OcrRunner>()
      .mockResolvedValueOnce(
        buildTsv(["DRIVING LICENCE", "Licence No: B1234567"], 93),
      )
      .mockResolvedValueOnce(buildTsv(["unreadable smudges"], 35))
      .mockRejectedValueOnce(new Error("tesseract crashed with private path"));

    const client = new OcrClient(ocrConfig, runner);
    expect(await client.extractDocument("id-front", jpeg)).toMatchObject({
      detectedDocumentType: "driving-licence-front",
    });

    const unknown = await client.extractDocument("id-front", jpeg);
    expect(unknown.detectedDocumentType).toBe("unknown");
    expect(unknown.overallConfidence).toBeLessThan(0.8);

    await expect(client.extractDocument("id-front", jpeg)).rejects.toThrow(
      "tesseract crashed with private path",
    );

    const missingBinary = new OcrClient({
      ...ocrConfig,
      command: "/nonexistent/tesseract-binary",
    });
    await expect(
      missingBinary.extractDocument("id-front", jpeg),
    ).rejects.toThrow("Verification provider request failed.");
  });
});

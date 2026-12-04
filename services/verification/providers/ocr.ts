import { spawn } from "node:child_process";
import sharp from "sharp";
import { z } from "zod";
import { isCalendarDate, decodeNic } from "../rules/nic";
import { isLicensedSriLankanInsurer, normalizePlate } from "../rules/vehicle";
import type { DocumentSlot } from "../types";
import { ProviderRequestError } from "./http";

const documentTypes = [
  "nic-front",
  "nic-back",
  "passport",
  "driving-licence-front",
  "driving-licence-back",
  "vehicle",
  "insurance",
  "revenue-licence",
  "guide-licence",
  "owner-authorization",
  "selfie",
  "other",
  "unknown",
] as const;
const flags = [
  "blur",
  "glare",
  "cropping",
  "screen_photo",
  "digital_edit",
] as const;
const score = z.number().min(0).max(1);
const text = z.string().max(240).nullable();
const categoryList = z
  .array(z.strictObject({ category: z.string().max(20), expiresAt: text }))
  .max(20)
  .nullable();
const fieldShapes = {
  "id-front": {
    nicNumber: text,
    fullName: text,
    birthDate: text,
    nicFormat: z.enum(["old", "smart"]).nullable(),
  },
  "id-back": {},
  "driving-licence-front": {
    licenceNumber: text,
    nicNumber: text,
    fullName: text,
    birthDate: text,
    issueDate: text,
    expiresAt: text,
  },
  "driving-licence-back": { licenceNumber: text, classes: categoryList },
  vehicle: {
    plate: text,
    chassisNumber: text,
    engineNumber: text,
    vehicleClass: text,
    makeModel: text,
    manufactureYear: text,
    seatingCapacity: z.number().int().min(1).max(200).nullable(),
    grossWeightKg: z.number().int().min(100).max(50000).nullable(),
    ownerName: text,
    ownerNic: text,
    absoluteOwner: text,
  },
  insurance: {
    insurer: text,
    policyNumber: text,
    plate: text,
    chassisNumber: text,
    engineNumber: text,
    coverageType: text,
    usage: z.enum(["private", "commercial", "hiring", "other"]).nullable(),
    startsAt: text,
    expiresAt: text,
    temporaryCoverNote: z.boolean().nullable(),
  },
  "revenue-licence": { plate: text, expiresAt: text },
  "guide-licence": {
    licenceNumber: text,
    fullName: text,
    category: text,
    expiresAt: text,
  },
  "owner-authorization": {
    ownerName: text,
    plate: text,
    signed: z.boolean().nullable(),
  },
} satisfies Record<DocumentSlot, Record<string, z.ZodType>>;

function extractionSchema<S extends Record<string, z.ZodType>>(shape: S) {
  const scores = Object.fromEntries(
    Object.keys(shape).map((key) => [key, score]),
  );
  return z.strictObject({
    detectedDocumentType: z.enum(documentTypes),
    qualityFlags: z.array(z.enum(flags)).max(flags.length),
    fields: z.strictObject(shape),
    fieldConfidences: z.strictObject(scores),
    overallConfidence: score,
  });
}

export const extractionSchemas = {
  "id-front": extractionSchema(fieldShapes["id-front"]),
  "id-back": extractionSchema(fieldShapes["id-back"]),
  "driving-licence-front": extractionSchema(
    fieldShapes["driving-licence-front"],
  ),
  "driving-licence-back": extractionSchema(fieldShapes["driving-licence-back"]),
  vehicle: extractionSchema(fieldShapes.vehicle),
  insurance: extractionSchema(fieldShapes.insurance),
  "revenue-licence": extractionSchema(fieldShapes["revenue-licence"]),
  "guide-licence": extractionSchema(fieldShapes["guide-licence"]),
  "owner-authorization": extractionSchema(fieldShapes["owner-authorization"]),
};
export type ExtractionBySlot = {
  [K in DocumentSlot]: z.infer<(typeof extractionSchemas)[K]>;
};
export type DocumentExtraction = ExtractionBySlot[DocumentSlot];

export interface OcrConfig {
  command: string;
  lang: string;
  timeoutMs: number;
}
export type OcrRunner = (
  pngBuffer: Buffer,
  config: OcrConfig,
  signal?: AbortSignal,
) => Promise<string>;

export interface OcrWord {
  text: string;
  conf: number;
  start: number;
  end: number;
}
export interface OcrLine {
  text: string;
  words: OcrWord[];
  confidence: number;
}
export interface ParsedOcr {
  lines: OcrLine[];
  text: string;
}

const maxOcrBytes = 2 * 1024 * 1024;
const roundScore = (value: number) =>
  Math.round(Math.max(0, Math.min(1, value)) * 10000) / 10000;
const trimField = (value: string | null | undefined) => {
  const trimmed = value?.replace(/\s+/g, " ").trim() ?? "";
  return trimmed ? trimmed.slice(0, 240) : null;
};

export const runTesseractOcr: OcrRunner = (pngBuffer, config, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ProviderRequestError());
      return;
    }
    const child = spawn(
      config.command,
      ["stdin", "stdout", "-l", config.lang, "--psm", "6", "--oem", "1", "tsv"],
      { stdio: ["pipe", "pipe", "pipe"], shell: false },
    );
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (err) reject(err);
      else resolve(Buffer.concat(chunks).toString("utf8"));
    };
    const abortWithError = () => {
      child.kill("SIGKILL");
      finish(new ProviderRequestError());
    };
    const onAbort = () => abortWithError();
    const timer = setTimeout(abortWithError, config.timeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });

    child.stdin.on("error", () => {});
    child.stderr.resume();
    child.stdout.on("data", (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > maxOcrBytes) abortWithError();
      else chunks.push(chunk);
    });
    child.once("error", () => finish(new ProviderRequestError()));
    child.once("close", (code) => {
      if (code === 0) finish();
      else finish(new ProviderRequestError());
    });
    child.stdin.end(pngBuffer);
  });

export function parseTesseractTsv(tsv: string): ParsedOcr {
  const groups = new Map<
    string,
    { order: [number, number, number, number]; words: Array<{ wordNum: number; text: string; conf: number }> }
  >();
  for (const rawLine of tsv.split(/\r?\n/)) {
    if (!rawLine || rawLine.startsWith("level\t")) continue;
    const cols = rawLine.split("\t");
    if (cols.length < 12 || cols[0] !== "5") continue;
    const wordText = cols.slice(11).join("\t").trim();
    const conf = Number(cols[10]);
    if (!wordText || !Number.isFinite(conf) || conf < 0) continue;
    const page = Number(cols[1]) || 0;
    const block = Number(cols[2]) || 0;
    const par = Number(cols[3]) || 0;
    const line = Number(cols[4]) || 0;
    const wordNum = Number(cols[5]) || 0;
    const key = `${page}:${block}:${par}:${line}`;
    let group = groups.get(key);
    if (!group) {
      group = { order: [page, block, par, line], words: [] };
      groups.set(key, group);
    }
    group.words.push({
      wordNum,
      text: wordText,
      conf: Math.max(0, Math.min(1, conf / 100)),
    });
  }

  const ordered = [...groups.values()].sort(
    (a, b) =>
      a.order[0] - b.order[0] ||
      a.order[1] - b.order[1] ||
      a.order[2] - b.order[2] ||
      a.order[3] - b.order[3],
  );
  const lines: OcrLine[] = ordered.map((group) => {
    group.words.sort((a, b) => a.wordNum - b.wordNum);
    let cursor = 0;
    const words: OcrWord[] = [];
    for (const item of group.words) {
      if (cursor > 0) cursor += 1;
      const start = cursor;
      const end = start + item.text.length;
      words.push({ text: item.text, conf: item.conf, start, end });
      cursor = end;
    }
    const confidence = words.length
      ? roundScore(
          words.reduce((sum, word) => sum + word.conf, 0) / words.length,
        )
      : 0;
    return {
      text: words.map((word) => word.text).join(" "),
      words,
      confidence,
    };
  });

  return {
    lines,
    text: lines.map((line) => line.text).join("\n"),
  };
}

function spanConfidence(line: OcrLine, start: number, end: number): number {
  const matched = line.words.filter(
    (word) => word.end > start && word.start < end,
  );
  if (!matched.length) return line.confidence;
  return roundScore(
    matched.reduce((sum, word) => sum + word.conf, 0) / matched.length,
  );
}

const months: Record<string, string> = {
  jan: "01",
  january: "01",
  feb: "02",
  february: "02",
  mar: "03",
  march: "03",
  apr: "04",
  april: "04",
  may: "05",
  jun: "06",
  june: "06",
  jul: "07",
  july: "07",
  aug: "08",
  august: "08",
  sep: "09",
  sept: "09",
  september: "09",
  oct: "10",
  october: "10",
  nov: "11",
  november: "11",
  dec: "12",
  december: "12",
};

interface DateMatch {
  iso: string;
  start: number;
  end: number;
}

function buildIsoDate(year: string, month: string, day: string): string | null {
  const y = Number(year);
  if (y < 1900 || y > 2100) return null;
  const iso = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  return isCalendarDate(iso) ? iso : null;
}

export function findDatesInText(value: string): DateMatch[] {
  const found: DateMatch[] = [];
  const patterns: Array<{
    re: RegExp;
    parse: (m: RegExpMatchArray) => string | null;
  }> = [
    {
      re: /(?<!\d)((?:19|20|21)\d{2})[./-](\d{1,2})[./-](\d{1,2})(?!\d)/g,
      parse: (m) => buildIsoDate(m[1], m[2], m[3]),
    },
    {
      re: /(?<!\d)(\d{1,2})[./-](\d{1,2})[./-]((?:19|20|21)\d{2})(?!\d)/g,
      parse: (m) => buildIsoDate(m[3], m[2], m[1]),
    },
    {
      re: /\b(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s,/-]+((?:19|20|21)\d{2})\b/g,
      parse: (m) => {
        const month = months[m[2].toLowerCase()];
        return month ? buildIsoDate(m[3], month, m[1]) : null;
      },
    },
    {
      re: /\b([A-Za-z]{3,9})[\s-]+(\d{1,2}),?[\s-]+((?:19|20|21)\d{2})\b/g,
      parse: (m) => {
        const month = months[m[1].toLowerCase()];
        return month ? buildIsoDate(m[3], month, m[2]) : null;
      },
    },
  ];
  for (const { re, parse } of patterns) {
    for (const match of value.matchAll(re)) {
      const iso = parse(match);
      const start = match.index ?? -1;
      if (iso && start >= 0) {
        const end = start + match[0].length;
        if (!found.some((existing) => start < existing.end && end > existing.start))
          found.push({ iso, start, end });
      }
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

interface TextCandidate {
  value: string;
  confidence: number;
}

function cleanLabelTail(value: string): string {
  return value.replace(/^[\s:;.\-–—]+/, "").trim();
}

function extractLabeledLine(
  lines: OcrLine[],
  labelPattern: RegExp,
  options?: { excludeLine?: RegExp; acceptNextLine?: (text: string) => boolean },
): TextCandidate | null {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (options?.excludeLine?.test(line.text)) continue;
    const match = labelPattern.exec(line.text);
    if (!match) continue;
    const afterIndex = (match.index ?? 0) + match[0].length;
    const rawTail = line.text.slice(afterIndex);
    const cleaned = trimField(cleanLabelTail(rawTail));
    if (cleaned) {
      const valStart = line.text.indexOf(cleaned, afterIndex);
      return {
        value: cleaned,
        confidence:
          valStart >= 0
            ? spanConfidence(line, valStart, valStart + cleaned.length)
            : line.confidence,
      };
    }
    const next = lines[i + 1];
    if (
      next &&
      !options?.excludeLine?.test(next.text) &&
      (!options?.acceptNextLine || options.acceptNextLine(next.text))
    ) {
      const val = trimField(next.text);
      if (val) return { value: val, confidence: next.confidence };
    }
  }
  return null;
}

function extractLabeledDate(
  lines: OcrLine[],
  labelPattern: RegExp,
  pick: "first" | "last" = "first",
): TextCandidate | null {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = labelPattern.exec(line.text);
    if (!match) continue;
    const after = (match.index ?? 0) + match[0].length;
    const inlineDates = findDatesInText(line.text.slice(after));
    if (inlineDates.length) {
      const picked = pick === "last" ? inlineDates.at(-1)! : inlineDates[0];
      return {
        value: picked.iso,
        confidence: spanConfidence(line, after + picked.start, after + picked.end),
      };
    }
    const next = lines[i + 1];
    if (next) {
      const nextDates = findDatesInText(next.text);
      if (nextDates.length) {
        const picked = pick === "last" ? nextDates.at(-1)! : nextDates[0];
        return {
          value: picked.iso,
          confidence: spanConfidence(next, picked.start, picked.end),
        };
      }
    }
  }
  return null;
}

function findNicsInLine(line: OcrLine): Array<TextCandidate & { isOld: boolean }> {
  const results: Array<TextCandidate & { isOld: boolean }> = [];
  for (const match of line.text.matchAll(
    /(?<![\p{L}\d])(\d{12}|\d{9}[\s-]*[VXvx])(?![\p{L}\d])/gu,
  )) {
    const raw = match[1].replace(/[\s-]/g, "").toUpperCase();
    if (!decodeNic(raw)) continue;
    const start = match.index ?? 0;
    results.push({
      value: raw,
      isOld: /[VX]$/.test(raw),
      confidence: spanConfidence(line, start, start + match[0].length),
    });
  }
  return results;
}

function extractNic(
  lines: OcrLine[],
  preferredLine?: RegExp,
): (TextCandidate & { isOld: boolean }) | null {
  if (preferredLine) {
    for (let i = 0; i < lines.length; i++) {
      if (!preferredLine.test(lines[i].text)) continue;
      const inLine = findNicsInLine(lines[i]);
      if (inLine.length) return inLine[0];
      const next = lines[i + 1] ? findNicsInLine(lines[i + 1]) : [];
      if (next.length) return next[0];
    }
  }
  const all = lines.flatMap(findNicsInLine);
  return all[0] ?? null;
}

function extractPlate(
  lines: OcrLine[],
  preferredLine?: RegExp,
): TextCandidate | null {
  const scanLine = (line: OcrLine): TextCandidate | null => {
    const pattern =
      /\b(?:(WP|CP|SP|NP|EP|NW|NC|UP|SG|SB)[\s.-]*)?([A-Z]{2,3}[\s.-]*\d{4}|\d{2,3}[\s.-]+\d{4})\b/g;
    for (const match of line.text.toUpperCase().matchAll(pattern)) {
      const candidate = match[0].replace(/\s+/g, " ").trim();
      if (!normalizePlate(candidate)) continue;
      const start = match.index ?? 0;
      return {
        value: candidate,
        confidence: spanConfidence(line, start, start + match[0].length),
      };
    }
    return null;
  };
  if (preferredLine) {
    for (let i = 0; i < lines.length; i++) {
      if (!preferredLine.test(lines[i].text)) continue;
      const hit = scanLine(lines[i]) ?? (lines[i + 1] ? scanLine(lines[i + 1]) : null);
      if (hit) return hit;
    }
  }
  for (const line of lines) {
    const hit = scanLine(line);
    if (hit) return hit;
  }
  return null;
}

function extractSerial(
  lines: OcrLine[],
  labelPattern: RegExp,
): TextCandidate | null {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = labelPattern.exec(line.text);
    if (!match) continue;
    const after = (match.index ?? 0) + match[0].length;
    const searchIn = (target: OcrLine, offset: number): TextCandidate | null => {
      const sub = target.text.slice(offset);
      const token = /\b([A-Z0-9][A-Z0-9-]{3,39})\b/i.exec(sub);
      if (!token) return null;
      const val = token[1].toUpperCase();
      if (!/\d|[A-Z]/i.test(val) || /^(?:NONE|NULL|UNKNOWN|NUMBER|NO)$/i.test(val))
        return null;
      const absStart = offset + (token.index ?? 0);
      return {
        value: val,
        confidence: spanConfidence(target, absStart, absStart + token[1].length),
      };
    };
    const inline = searchIn(line, after);
    if (inline) return inline;
    if (lines[i + 1]) {
      const next = searchIn(lines[i + 1], 0);
      if (next) return next;
    }
  }
  return null;
}

const insurersPattern =
  /\b(?:Sri\s+Lanka\s+Insurance(?:\s+Corporation)?|SLIC(?:\s+General)?|Ceylinco(?:\s+General)?|Fairfirst|Allianz(?:\s+Insurance)?(?:\s+Lanka)?|Janashakthi(?:\s+General)?|HNB\s+General|LOLC(?:\s+General)?|Softlogic(?:\s+General)?|People'?s\s+Insurance|Co-?operative\s+Insurance|Sanasa(?:\s+General)?|Orient\s+Insurance|Continental\s+Insurance|Amana\s+Takaful(?:\s+General)?|MBSL\s+Insurance)(?:\s+(?:Insurance|General|Company|Co\.?|PLC|Ltd|Limited|Pvt\.?))*\b/i;

function extractFullName(
  lines: OcrLine[],
  options?: { allowNumberedNames?: boolean },
): TextCandidate | null {
  if (options?.allowNumberedNames) {
    const surname = extractLabeledLine(lines, /(?:^|\s)(?:1\.(?=\s|[A-Za-z])|Surname\b)/i);
    const otherNames = extractLabeledLine(
      lines,
      /(?:^|\s)(?:2\.(?=\s|[A-Za-z])|Other\s+Names?\b)/i,
    );
    if (surname && otherNames) {
      const combined = trimField(`${otherNames.value} ${surname.value}`);
      if (combined)
        return {
          value: combined,
          confidence: roundScore((surname.confidence + otherNames.confidence) / 2),
        };
    }
  }
  return extractLabeledLine(
    lines,
    /\b(?:Full\s+Name|Name\s+of\s+(?:Holder|Applicant|Guide)|Holder'?s?\s+Name|Name)\b/i,
    {
      excludeLine: /\b(?:Other\s+Names|Company|Insurer|Owner|Authority|Department)\b/i,
      acceptNextLine: (next) =>
        /^[A-Za-z][A-Za-z .'-]{2,80}$/.test(next.trim()) &&
        !/\b(?:Birth|Issue|Expir|Address|NIC|Sex|Gender|Date)\b/i.test(next),
    },
  );
}

function classifyDocument(
  ocr: ParsedOcr,
  slot: DocumentSlot,
  passport: boolean,
): { type: DocumentExtraction["detectedDocumentType"]; confidence: number } {
  const { text, lines } = ocr;
  if (!text.trim()) return { type: "unknown", confidence: 0 };

  const cueScore = (pattern: RegExp): number | null => {
    for (const line of lines) {
      const m = pattern.exec(line.text);
      if (m) {
        const s = m.index ?? 0;
        return spanConfidence(line, s, s + m[0].length);
      }
    }
    return null;
  };

  const hasPassportMrz = /P<[A-Z<]{3}[A-Z0-9<]{25,}/i.test(text);
  const passportHeader = cueScore(/\bPASSPORT\b/i);
  const dlHeader = cueScore(/\bDRIVING\s+LICEN[CS]E\b/i);
  const dlFrontCues = cueScore(
    /(?:^|\s)(?:4[abd]\.|Date\s+of\s+(?:Issue|Expir\w*)|Licence\s+No\.?(?![A-Za-z]))/i,
  );
  const dlCategoryRows = lines.filter((line) =>
    /^(?:\d+\.\s*)?(?:A1|A|B1|B|C1|C|CE|D1|D|DE|G1|G|J)\b/.test(line.text.trim()) &&
    (findDatesInText(line.text).length > 0 || /\bCategories\b/i.test(text)),
  );
  const dlBackHeader = cueScore(
    /\b(?:VEHICLE\s+CATEGORIES|CATEGORIES\s+OF\s+VEHICLES|RESTRICTIONS\s*\/\s*CODES)\b/i,
  );
  const vehicleHeader = cueScore(
    /\b(?:CERTIFICATE\s+OF\s+REGISTRATION(?:\s+OF\s+MOTOR\s+VEHICLE)?|REGISTERED\s+OWNER|SEATING\s+CAPACITY|GROSS\s+(?:VEHICLE\s+)?WEIGHT|ABSOLUTE\s+OWNER)\b/i,
  );
  const insuranceHeader = cueScore(
    /\b(?:CERTIFICATE\s+OF\s+(?:MOTOR\s+)?INSURANCE|COVER\s+NOTE|POLICY\s+(?:NO|NUMBER|SCHEDULE)|INSURANCE\s+(?:CERTIFICATE|POLICY))\b/i,
  );
  const insurerCue = cueScore(insurersPattern);
  const revenueHeader = cueScore(
    /\b(?:REVENUE\s+LICEN[CS]E|MOTOR\s+VEHICLE\s+LICEN[CS]E)\b/i,
  );
  const guideHeader = cueScore(
    /\b(?:TOURIST\s+GUIDE|SLTDA|TOURISM\s+DEVELOPMENT\s+AUTHORITY|NATIONAL\s+(?:TOURIST\s+)?GUIDE|CHAUFFEUR\s+(?:TOURIST\s+)?GUIDE)\b/i,
  );
  const authHeader = cueScore(
    /\b(?:AUTHORI[SZ]ATION|NO\s+OBJECTION\s+LETTER|PERMISSION\s+TO\s+(?:DRIVE|OPERATE|USE))\b/i,
  );
  const nicFrontHeader = cueScore(/\b(?:NATIONAL\s+)?IDENTITY\s+CARD\b/i);
  const nicBackCues = cueScore(
    /\b(?:PLACE\s+OF\s+BIRTH|IF\s+FOUND(?:\s+PLEASE)?|HAND\s+OVER|REGISTRAR\s+GENERAL|DATE\s+OF\s+ISSUE|ADDRESS)\b/i,
  );
  const hasValidNic = !!extractNic(lines);
  const hasDob = /\b(?:Date\s+of\s+Birth|DOB|Birth\s+Date)\b/i.test(text);

  // Strong, unambiguous wrong-slot / document-type cues evaluated first.
  const clearType = (): {
    type: DocumentExtraction["detectedDocumentType"];
    confidence: number;
  } | null => {
    if (hasPassportMrz || (passportHeader !== null && /\b(?:SRI\s+LANKA|NATIONALITY|REPUBLIC)\b/i.test(text))) {
      return {
        type: "passport",
        confidence: passportHeader ?? 0.9,
      };
    }
    if (revenueHeader !== null) {
      return { type: "revenue-licence", confidence: revenueHeader };
    }
    if (guideHeader !== null) {
      return { type: "guide-licence", confidence: guideHeader };
    }
    if (insuranceHeader !== null || (insurerCue !== null && /\b(?:POLICY|INSURED|PREMIUM|COVER)\b/i.test(text))) {
      return {
        type: "insurance",
        confidence: insuranceHeader ?? insurerCue ?? 0.85,
      };
    }
    if (vehicleHeader !== null && !insuranceHeader) {
      return { type: "vehicle", confidence: vehicleHeader };
    }
    if (dlBackHeader !== null || (dlCategoryRows.length >= 2 && !hasDob && !dlFrontCues)) {
      return {
        type: "driving-licence-back",
        confidence: dlBackHeader ?? dlCategoryRows[0]?.confidence ?? 0.85,
      };
    }
    if (dlHeader !== null || (dlFrontCues !== null && /\b[A-Z]\d{7}\b/.test(text))) {
      return {
        type: "driving-licence-front",
        confidence: dlHeader ?? dlFrontCues ?? 0.85,
      };
    }
    if (authHeader !== null && /\b(?:VEHICLE|OWNER)\b/i.test(text)) {
      return { type: "owner-authorization", confidence: authHeader };
    }
    return null;
  };

  const detected = clearType();
  if (detected) {
    // Allow driving-licence-back when slot is back and DL header appears with category rows.
    if (
      slot === "driving-licence-back" &&
      detected.type === "driving-licence-front" &&
      dlCategoryRows.length >= 1
    ) {
      return {
        type: "driving-licence-back",
        confidence: dlCategoryRows[0].confidence,
      };
    }
    return detected;
  }

  // Slot-guided positive identification when no conflicting strong header is present.
  if (slot === "id-front") {
    if (passport) {
      if (passportHeader !== null)
        return { type: "passport", confidence: passportHeader };
      if (nicFrontHeader !== null)
        return { type: "nic-front", confidence: nicFrontHeader };
      return { type: "unknown", confidence: 0 };
    }
    if (nicFrontHeader !== null || (hasValidNic && (hasDob || /\b(?:Name|Surname)\b/i.test(text)))) {
      return {
        type: "nic-front",
        confidence: nicFrontHeader ?? extractNic(lines)?.confidence ?? 0.85,
      };
    }
    if (nicBackCues !== null && !hasDob && !hasValidNic) {
      return { type: "nic-back", confidence: nicBackCues };
    }
  }

  if (slot === "id-back") {
    if (nicFrontHeader !== null && hasDob && hasValidNic) {
      return { type: "nic-front", confidence: nicFrontHeader };
    }
    if (
      nicBackCues !== null ||
      /\bDEPARTMENT\s+FOR\s+REGISTRATION\s+OF\s+PERSONS\b/i.test(text)
    ) {
      return {
        type: "nic-back",
        confidence:
          nicBackCues ??
          cueScore(/\bDEPARTMENT\s+FOR\s+REGISTRATION\s+OF\s+PERSONS\b/i) ??
          0.85,
      };
    }
  }

  if (slot === "driving-licence-front" && hasValidNic && dlFrontCues !== null) {
    return { type: "driving-licence-front", confidence: dlFrontCues };
  }
  if (slot === "driving-licence-back" && dlCategoryRows.length >= 1) {
    return { type: "driving-licence-back", confidence: dlCategoryRows[0].confidence };
  }
  if (slot === "vehicle" && extractPlate(lines) && /\b(?:Chassis|Engine|Make|Model|Owner)\b/i.test(text)) {
    const cue = cueScore(/\b(?:Chassis|Engine|Make|Model|Owner)\b/i);
    return { type: "vehicle", confidence: cue ?? 0.82 };
  }
  if (slot === "revenue-licence" && extractPlate(lines) && /\b(?:Valid|Expir\w*|Annual|Fee)\b/i.test(text)) {
    const cue = cueScore(/\b(?:Valid|Expir\w*|Annual|Fee)\b/i);
    return { type: "revenue-licence", confidence: cue ?? 0.82 };
  }
  if (slot === "owner-authorization" && /\b(?:Authori[sz]\w*|Consent|Allow\w*|Permit\w*)\b/i.test(text)) {
    const cue = cueScore(/\b(?:Authori[sz]\w*|Consent|Allow\w*|Permit\w*)\b/i);
    return { type: "owner-authorization", confidence: cue ?? 0.82 };
  }

  // Wrong-slot NIC fallback when a NIC front clearly lands in another slot.
  if (nicFrontHeader !== null && hasDob && hasValidNic) {
    return { type: "nic-front", confidence: nicFrontHeader };
  }

  return { type: "unknown", confidence: 0 };
}

function finalizeExtraction<K extends DocumentSlot>(
  slot: K,
  detectedDocumentType: DocumentExtraction["detectedDocumentType"],
  classConfidence: number,
  entries: Array<[keyof ExtractionBySlot[K]["fields"] & string, unknown, number]>,
): ExtractionBySlot[K] {
  const fields: Record<string, unknown> = {};
  const fieldConfidences: Record<string, number> = {};
  const populatedScores: number[] = [];
  for (const [key, value, conf] of entries) {
    const clean =
      typeof value === "string"
        ? trimField(value)
        : value === undefined
          ? null
          : value;
    fields[key] = clean;
    const valid =
      clean !== null && !(Array.isArray(clean) && clean.length === 0);
    const scoreVal = valid ? roundScore(conf) : 0;
    fieldConfidences[key] = scoreVal;
    if (valid) populatedScores.push(scoreVal);
  }
  const baseMean = populatedScores.length
    ? roundScore(
        populatedScores.reduce((a, b) => a + b, 0) / populatedScores.length,
      )
    : roundScore(classConfidence);
  const overallConfidence =
    detectedDocumentType === "unknown"
      ? roundScore(Math.min(baseMean, 0.79))
      : baseMean;

  return extractionSchemas[slot].parse({
    detectedDocumentType,
    qualityFlags: [],
    fields,
    fieldConfidences,
    overallConfidence,
  }) as ExtractionBySlot[K];
}

function extractSlotFields(
  slot: DocumentSlot,
  ocr: ParsedOcr,
  passport: boolean,
): DocumentExtraction {
  const { lines, text } = ocr;
  const classified = classifyDocument(ocr, slot, passport);

  switch (slot) {
    case "id-front": {
      if (passport) {
        return extractionSchemas["id-front"].parse({
          detectedDocumentType: classified.type,
          qualityFlags: [],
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
          overallConfidence:
            classified.type === "unknown"
              ? Math.min(classified.confidence, 0.79)
              : roundScore(classified.confidence),
        });
      }
      const nic = extractNic(lines, /\b(?:NIC|National\s+ID|Identity|No\.?(?![A-Za-z]))/i);
      const fullName = extractFullName(lines, { allowNumberedNames: true });
      const dob = extractLabeledDate(lines, /\b(?:Date\s+of\s+Birth|DOB|Birth\s+Date|Born)\b/i);
      const format = nic ? (nic.isOld ? "old" : "smart") : null;
      return finalizeExtraction("id-front", classified.type, classified.confidence, [
        ["nicNumber", nic?.value ?? null, nic?.confidence ?? 0],
        ["fullName", fullName?.value ?? null, fullName?.confidence ?? 0],
        ["birthDate", dob?.value ?? null, dob?.confidence ?? 0],
        ["nicFormat", format, nic?.confidence ?? 0],
      ]);
    }
    case "id-back":
      return finalizeExtraction("id-back", classified.type, classified.confidence, []);
    case "driving-licence-front": {
      const dlNo =
        extractSerial(lines, /(?:^|\s)(?:5\.|Licence\s+No\.?(?![A-Za-z])|DL\s+No\.?(?![A-Za-z]))/i) ??
        (() => {
          for (const line of lines) {
            const m = /\b([A-Z]\d{7})\b/.exec(line.text);
            if (m) {
              const s = m.index ?? 0;
              return { value: m[1], confidence: spanConfidence(line, s, s + m[1].length) };
            }
          }
          return null;
        })();
      const nic = extractNic(lines, /(?:^|\s)(?:4d\.|NIC\b|ID\s+No\.?(?![A-Za-z]))/i);
      const fullName = extractFullName(lines, { allowNumberedNames: true });
      const dob = extractLabeledDate(lines, /(?:^|\s)(?:3\.|Date\s+of\s+Birth\b|DOB\b)/i);
      const issue = extractLabeledDate(lines, /(?:^|\s)(?:4a\.|Date\s+of\s+Issue\b|Issue\s+Date\b|Issued\b)/i);
      const expiry = extractLabeledDate(lines, /(?:^|\s)(?:4b\.|Date\s+of\s+Expir\w*|Expir\w*|Valid\s+(?:Until|To)\b)/i);
      return finalizeExtraction(
        "driving-licence-front",
        classified.type,
        classified.confidence,
        [
          ["licenceNumber", dlNo?.value ?? null, dlNo?.confidence ?? 0],
          ["nicNumber", nic?.value ?? null, nic?.confidence ?? 0],
          ["fullName", fullName?.value ?? null, fullName?.confidence ?? 0],
          ["birthDate", dob?.value ?? null, dob?.confidence ?? 0],
          ["issueDate", issue?.value ?? null, issue?.confidence ?? 0],
          ["expiresAt", expiry?.value ?? null, expiry?.confidence ?? 0],
        ],
      );
    }
    case "driving-licence-back": {
      const dlNo =
        extractSerial(lines, /(?:^|\s)(?:5\.|Licence\s+No\.?(?![A-Za-z])|DL\s+No\.?(?![A-Za-z]))/i) ??
        (() => {
          for (const line of lines) {
            const m = /\b([A-Z]\d{7})\b/.exec(line.text);
            if (m) {
              const s = m.index ?? 0;
              return { value: m[1], confidence: spanConfidence(line, s, s + m[1].length) };
            }
          }
          return null;
        })();
      const categories: Array<{ category: string; expiresAt: string | null }> = [];
      const catScores: number[] = [];
      const seen = new Set<string>();
      const inTable = (idx: number) =>
        lines.slice(Math.max(0, idx - 3), idx).some((prev) =>
          /(?:\bCategor\w*|\bVehicle\s+Class\b|\bCode\b|\bIssue\b|\bExpir\w*|(?:^|\s)(?:9|10|11)\.)/i.test(prev.text),
        );
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const rowDates = findDatesInText(line.text);
        const catMatch = /^(?:\d+\.\s*)?(A1|B1|C1|D1|G1|CE|DE|A|B|C|D|G|J)\b/.exec(
          line.text.trim(),
        );
        if (catMatch && (rowDates.length > 0 || inTable(i))) {
          const category = catMatch[1];
          if (!seen.has(category)) {
            seen.add(category);
            const exp =
              rowDates.length >= 2
                ? rowDates[1]
                : rowDates.length === 1 && !/\bIssued?\b/i.test(line.text)
                  ? rowDates[0]
                  : null;
            categories.push({ category, expiresAt: exp?.iso ?? null });
            const start = line.text.indexOf(category);
            catScores.push(
              exp
                ? roundScore(
                    (spanConfidence(line, start, start + category.length) +
                      spanConfidence(line, exp.start, exp.end)) /
                      2,
                  )
                : spanConfidence(line, start, start + category.length),
            );
          }
        }
      }
      const catConf = catScores.length
        ? roundScore(catScores.reduce((a, b) => a + b, 0) / catScores.length)
        : 0;
      return finalizeExtraction(
        "driving-licence-back",
        classified.type,
        classified.confidence,
        [
          ["licenceNumber", dlNo?.value ?? null, dlNo?.confidence ?? 0],
          ["classes", categories.length ? categories : null, catConf],
        ],
      );
    }
    case "vehicle": {
      const plate = extractPlate(lines, /\b(?:Registration\s+No|Reg\.?\s*No|Vehicle\s+No)(?![A-Za-z])/i);
      const chassis = extractSerial(lines, /\bChassis\s+(?:No\.?(?![A-Za-z])|Number\b)/i);
      const engine = extractSerial(lines, /\bEngine\s+(?:No\.?(?![A-Za-z])|Number\b)/i);
      const vehicleClass = extractLabeledLine(
        lines,
        /\b(?:Class\s+of\s+Vehicle|Vehicle\s+Class)\b/i,
      );
      const makeModel = extractLabeledLine(lines, /\bMake(?:\s*\/\s*Model|\s+and\s+Model)?\b/i);
      const yearCand = extractLabeledLine(lines, /\bYear\s+of\s+Manufacture\b/i);
      const yearMatch = yearCand?.value.match(/\b(19\d{2}|20\d{2})\b/);
      const seatsCand = extractLabeledLine(lines, /\bSeating\s+Capacity\b/i);
      const seatsNum = seatsCand
        ? Number(seatsCand.value.match(/\b(\d{1,3})\b/)?.[1])
        : NaN;
      const seatingCapacity =
        Number.isInteger(seatsNum) && seatsNum >= 1 && seatsNum <= 200
          ? seatsNum
          : null;
      const gvwCand = extractLabeledLine(
        lines,
        /\bGross(?:\s+Vehicle)?\s+Weight\b/i,
      );
      const gvwNum = gvwCand
        ? Number(gvwCand.value.replace(/,/g, "").match(/\b(\d{3,5})\b/)?.[1])
        : NaN;
      const grossWeightKg =
        Number.isInteger(gvwNum) && gvwNum >= 100 && gvwNum <= 50000
          ? gvwNum
          : null;
      const ownerName = extractLabeledLine(
        lines,
        /\b(?:Registered\s+Owner|Current\s+Owner|Owner\s+Name|Name\s+of\s+Owner)\b/i,
        { excludeLine: /\bAbsolute\s+Owner\b/i },
      );
      const ownerNic = extractNic(lines, /\b(?:NIC|Owner\s+NIC|ID\s+No)\b/i);
      const absoluteOwner = extractLabeledLine(lines, /\bAbsolute\s+Owner\b/i);
      return finalizeExtraction("vehicle", classified.type, classified.confidence, [
        ["plate", plate?.value ?? null, plate?.confidence ?? 0],
        ["chassisNumber", chassis?.value ?? null, chassis?.confidence ?? 0],
        ["engineNumber", engine?.value ?? null, engine?.confidence ?? 0],
        ["vehicleClass", vehicleClass?.value ?? null, vehicleClass?.confidence ?? 0],
        ["makeModel", makeModel?.value ?? null, makeModel?.confidence ?? 0],
        ["manufactureYear", yearMatch?.[1] ?? null, yearCand?.confidence ?? 0],
        ["seatingCapacity", seatingCapacity, seatsCand?.confidence ?? 0],
        ["grossWeightKg", grossWeightKg, gvwCand?.confidence ?? 0],
        ["ownerName", ownerName?.value ?? null, ownerName?.confidence ?? 0],
        ["ownerNic", ownerNic?.value ?? null, ownerNic?.confidence ?? 0],
        ["absoluteOwner", absoluteOwner?.value ?? null, absoluteOwner?.confidence ?? 0],
      ]);
    }
    case "insurance": {
      const insurer = (() => {
        for (const line of lines) {
          const m = insurersPattern.exec(line.text);
          if (m && isLicensedSriLankanInsurer(m[0])) {
            const s = m.index ?? 0;
            return { value: m[0], confidence: spanConfidence(line, s, s + m[0].length) };
          }
        }
        return extractLabeledLine(lines, /\b(?:Insurer|Insurance\s+Company|Issued\s+by)\b/i);
      })();
      const policyNumber = extractSerial(
        lines,
        /\b(?:Policy\s+No\.?(?![A-Za-z])|Policy\s+Number\b|Certificate\s+No\.?(?![A-Za-z]))/i,
      );
      const plate = extractPlate(lines, /\b(?:Registration\s+No|Reg\.?\s*No|Vehicle\s+No)(?![A-Za-z])/i);
      const chassis = extractSerial(lines, /\bChassis\s+(?:No\.?(?![A-Za-z])|Number\b)/i);
      const engine = extractSerial(lines, /\bEngine\s+(?:No\.?(?![A-Za-z])|Number\b)/i);
      const coverage = (() => {
        const labeled = extractLabeledLine(lines, /\b(?:Coverage|Type\s+of\s+Cover)\b/i);
        if (labeled) return labeled;
        for (const line of lines) {
          const m = /\b(Comprehensive|Third\s+Party(?:\s+Only)?)\b/i.exec(line.text);
          if (m) {
            const s = m.index ?? 0;
            return { value: m[1], confidence: spanConfidence(line, s, s + m[1].length) };
          }
        }
        return null;
      })();
      const usageResult = (() => {
        const labeled = extractLabeledLine(lines, /\b(?:Class\s+of\s+Use|Usage|Purpose)\b/i);
        const parseUsage = (val: string) =>
          /\b(?:hiring|rent[\s-]*a[\s-]*car|passengers\s+for\s+hire)\b/i.test(val)
            ? ("hiring" as const)
            : /\bcommercial\b/i.test(val)
              ? ("commercial" as const)
              : /\bprivate\b/i.test(val)
                ? ("private" as const)
                : /\bother\b/i.test(val)
                  ? ("other" as const)
                  : null;
        if (labeled) {
          const u = parseUsage(labeled.value);
          if (u) return { value: u, confidence: labeled.confidence };
        }
        for (const line of lines) {
          if (/\b(?:not|excluding|except)\s+(?:use\s+)?for\s+hiring\b/i.test(line.text))
            continue;
          const m = /\b(hiring|commercial|private)\b/i.exec(line.text);
          if (m) {
            const s = m.index ?? 0;
            return {
              value: m[1].toLowerCase() as "hiring" | "commercial" | "private",
              confidence: spanConfidence(line, s, s + m[1].length),
            };
          }
        }
        return null;
      })();
      const startsAt =
        extractLabeledDate(lines, /\b(?:Start\s+Date|Effective\s+(?:From|Date)|Commencing|Valid\s+From|From)\b/i, "first") ??
        extractLabeledDate(lines, /\bPeriod\s+of\s+(?:Cover|Insurance)\b/i, "first");
      const expiresAt =
        extractLabeledDate(lines, /\b(?:Expir\w*(?:\s+Date)?|Valid\s+(?:Until|To)|To\s+Date|To\s*:)\b/i, "last") ??
        extractLabeledDate(lines, /\bPeriod\s+of\s+(?:Cover|Insurance)\b/i, "last");
      const coverCue = (() => {
        let certMatch: { value: boolean; confidence: number } | null = null;
        for (const line of lines) {
          const cover = /\b(?:Temporary\s+Cover(?:\s+Note)?|Cover\s+Note)\b/i.exec(line.text);
          if (cover) {
            const s = cover.index ?? 0;
            return { value: true, confidence: spanConfidence(line, s, s + cover[0].length) };
          }
          if (!certMatch) {
            const cert = /\b(?:Certificate\s+of\s+(?:Motor\s+)?Insurance|Policy\s+Schedule)\b/i.exec(line.text);
            if (cert) {
              const s = cert.index ?? 0;
              certMatch = { value: false, confidence: spanConfidence(line, s, s + cert[0].length) };
            }
          }
        }
        return certMatch;
      })();
      return finalizeExtraction("insurance", classified.type, classified.confidence, [
        ["insurer", insurer?.value ?? null, insurer?.confidence ?? 0],
        ["policyNumber", policyNumber?.value ?? null, policyNumber?.confidence ?? 0],
        ["plate", plate?.value ?? null, plate?.confidence ?? 0],
        ["chassisNumber", chassis?.value ?? null, chassis?.confidence ?? 0],
        ["engineNumber", engine?.value ?? null, engine?.confidence ?? 0],
        ["coverageType", coverage?.value ?? null, coverage?.confidence ?? 0],
        ["usage", usageResult?.value ?? null, usageResult?.confidence ?? 0],
        ["startsAt", startsAt?.value ?? null, startsAt?.confidence ?? 0],
        ["expiresAt", expiresAt?.value ?? null, expiresAt?.confidence ?? 0],
        ["temporaryCoverNote", coverCue?.value ?? null, coverCue?.confidence ?? 0],
      ]);
    }
    case "revenue-licence": {
      const plate = extractPlate(lines, /\b(?:Registration\s+No|Reg\.?\s*No|Vehicle\s+No)(?![A-Za-z])/i);
      const expiry =
        extractLabeledDate(lines, /\b(?:Valid\s+(?:Until|To)|Expir\w*|To\s+Date)\b/i, "last") ??
        extractLabeledDate(lines, /\bValid\s+From\b/i, "last");
      return finalizeExtraction(
        "revenue-licence",
        classified.type,
        classified.confidence,
        [
          ["plate", plate?.value ?? null, plate?.confidence ?? 0],
          ["expiresAt", expiry?.value ?? null, expiry?.confidence ?? 0],
        ],
      );
    }
    case "guide-licence": {
      const licenceNo = extractSerial(lines, /\b(?:Licence\s+No\.?(?![A-Za-z])|Registration\s+No\.?(?![A-Za-z])|Reg\.?\s*No\.?(?![A-Za-z])|ID\s+No\.?(?![A-Za-z]))/i);
      const fullName = extractFullName(lines);
      const category =
        extractLabeledLine(lines, /\bCategory\b/i) ??
        (() => {
          for (const line of lines) {
            const m = /\b(National(?:\s+Tourist\s+Guide)?|Chauffeur(?:\s+Tourist\s+Guide)?|Area\s+Guide|Site\s+Guide)\b/i.exec(line.text);
            if (m) {
              const s = m.index ?? 0;
              return { value: m[1], confidence: spanConfidence(line, s, s + m[1].length) };
            }
          }
          return null;
        })();
      const expiry = extractLabeledDate(lines, /\b(?:Valid\s+(?:Until|To)|Expir\w*)\b/i, "last");
      return finalizeExtraction(
        "guide-licence",
        classified.type,
        classified.confidence,
        [
          ["licenceNumber", licenceNo?.value ?? null, licenceNo?.confidence ?? 0],
          ["fullName", fullName?.value ?? null, fullName?.confidence ?? 0],
          ["category", category?.value ?? null, category?.confidence ?? 0],
          ["expiresAt", expiry?.value ?? null, expiry?.confidence ?? 0],
        ],
      );
    }
    case "owner-authorization": {
      const ownerName =
        extractLabeledLine(
          lines,
          /\b(?:Registered\s+Owner|Owner\s+Name|Signed\s+by)\b/i,
        ) ??
        extractLabeledLine(lines, /\b(?:Owner|From)\s*:/i, {
          excludeLine: /\bAuthori[sz]ation\b/i,
        });
      const plate = extractPlate(lines, /\b(?:Registration\s+No|Reg\.?\s*No|Vehicle\s+No)(?![A-Za-z])/i);
      const auth = /\b(?:authori[sz]\w*|permission|no\s+objection)\b/i.test(text);
      let signed: TextCandidate & { bool: boolean } | null = null;
      if (auth) {
        for (const line of lines) {
          const m = /\b(?:signed|signature)\b/i.exec(line.text);
          if (m) {
            const s = m.index ?? 0;
            signed = {
              value: "true",
              bool: true,
              confidence: spanConfidence(line, s, s + m[0].length),
            };
            break;
          }
        }
      }
      return finalizeExtraction(
        "owner-authorization",
        classified.type,
        classified.confidence,
        [
          ["ownerName", ownerName?.value ?? null, ownerName?.confidence ?? 0],
          ["plate", plate?.value ?? null, plate?.confidence ?? 0],
          ["signed", signed?.bool ?? null, signed?.confidence ?? 0],
        ],
      );
    }
  }
}

async function preprocessForOcr(normalizedJpegBase64: string): Promise<Buffer> {
  const bytes = Buffer.from(normalizedJpegBase64, "base64");
  if (!bytes.length) throw new ProviderRequestError();
  try {
    const image = sharp(bytes, { limitInputPixels: 24_000_000 }).timeout({
      seconds: 10,
    });
    const metadata = await image.metadata();
    if (!metadata.width) throw new ProviderRequestError();
    const scaled =
      metadata.width < 1400
        ? image.resize({
            width: 1600,
            fit: "inside",
            withoutEnlargement: false,
          })
        : image;
    return await scaled.greyscale().normalize().sharpen().png().toBuffer();
  } catch (error) {
    if (error instanceof ProviderRequestError) throw error;
    throw new ProviderRequestError();
  }
}

export class OcrClient {
  constructor(
    private readonly config: OcrConfig,
    private readonly runner: OcrRunner = runTesseractOcr,
  ) {}

  async extractDocument(
    slot: DocumentSlot,
    normalizedJpegBase64: string,
    signal?: AbortSignal,
    passport = false,
  ): Promise<DocumentExtraction> {
    const png = await preprocessForOcr(normalizedJpegBase64);
    const tsv = await this.runner(png, this.config, signal);
    return extractSlotFields(slot, parseTesseractTsv(tsv), passport);
  }
}

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadVerificationConfig } from "./config";

describe("loadVerificationConfig", () => {
  it("runs without provider keys or a credential pepper", () => {
    expect(loadVerificationConfig({})).toMatchObject({
      mode: "auto",
      providerMode: "option_a_inhouse",
      host: "127.0.0.1",
      port: 5176,
      hmacPepper: undefined,
      azureFace: undefined,
      ocr: {
        enabled: true,
        command: "tesseract",
        lang: "eng",
        timeoutMs: 15000,
      },
    });
  });

  it("accepts the configured modes and OCR settings", () => {
    const config = loadVerificationConfig({
      VERIFICATION_MODE: "assisted",
      VERIFICATION_PROVIDER_MODE: "option_b_hybrid",
      VERIFICATION_WORKER_ENABLED: "false",
      VERIFICATION_HMAC_PEPPER: "fixture",
      AZURE_FACE_ENDPOINT: "https://resource-123.cognitiveservices.azure.com/",
      AZURE_FACE_KEY: "fixture",
      VERIFICATION_OCR_ENABLED: "true",
      TESSERACT_PATH: "/opt/homebrew/bin/tesseract",
      VERIFICATION_OCR_LANG: "eng+snum",
      VERIFICATION_OCR_TIMEOUT_MS: "12000",
    });
    expect(config).toMatchObject({
      mode: "assisted",
      providerMode: "option_b_hybrid",
      workerEnabled: false,
      hmacPepper: "fixture",
      azureFace: {
        endpoint: "https://resource-123.cognitiveservices.azure.com",
      },
      ocr: {
        enabled: true,
        command: "/opt/homebrew/bin/tesseract",
        lang: "eng+snum",
        timeoutMs: 12000,
      },
    });
  });

  it.each([
    "http://resource.cognitiveservices.azure.com",
    "https://resource.cognitiveservices.azure.com:443",
    "https://resource.cognitiveservices.azure.com/face",
    "https://resource.cognitiveservices.azure.com?",
    "https://resource.cognitiveservices.azure.com/#",
    "https://resource.cognitiveservices.azure.com.evil.test",
    "https://user@resource.cognitiveservices.azure.com",
  ])("rejects an unauthorized Azure endpoint %s", (endpoint) => {
    expect(() =>
      loadVerificationConfig({ AZURE_FACE_ENDPOINT: endpoint }),
    ).toThrow("AZURE_FACE_ENDPOINT");
  });

  it("validates local OCR command, language, and timeout settings", () => {
    expect(
      loadVerificationConfig({ VERIFICATION_OCR_ENABLED: "false" }).ocr.enabled,
    ).toBe(false);
    expect(() =>
      loadVerificationConfig({ TESSERACT_PATH: "tesseract; rm -rf /" }),
    ).toThrow("TESSERACT_PATH");
    expect(() =>
      loadVerificationConfig({ VERIFICATION_OCR_LANG: "eng;id" }),
    ).toThrow("VERIFICATION_OCR_LANG");
    expect(() =>
      loadVerificationConfig({ VERIFICATION_OCR_TIMEOUT_MS: "50" }),
    ).toThrow("VERIFICATION_OCR_TIMEOUT_MS");
  });

  it("rejects invalid mode settings", () => {
    expect(() =>
      loadVerificationConfig({ VERIFICATION_MODE: "full-auto" }),
    ).toThrow("VERIFICATION_MODE");
    expect(() =>
      loadVerificationConfig({ VERIFICATION_PROVIDER_MODE: "hybrid" }),
    ).toThrow("VERIFICATION_PROVIDER_MODE");
  });

  it("ignores blank entries in .env.verification.local so .env.media.local values survive", () => {
    const dir = mkdtempSync(join(tmpdir(), "tb-verif-env-"));
    const prevCwd = process.cwd();
    const prevUrl = process.env.SUPABASE_URL;
    const prevKey = process.env.SUPABASE_SECRET_KEY;
    try {
      delete process.env.SUPABASE_URL;
      delete process.env.SUPABASE_SECRET_KEY;
      writeFileSync(
        join(dir, ".env.media.local"),
        "SUPABASE_URL=https://media.example.supabase.co\nSUPABASE_SECRET_KEY=media-secret\n",
      );
      writeFileSync(
        join(dir, ".env.verification.local"),
        "SUPABASE_URL=\nSUPABASE_SECRET_KEY=\nVERIFICATION_MODE=assisted\n",
      );
      process.chdir(dir);
      const loaded = loadVerificationConfig();
      expect(loaded.supabaseUrl).toBe("https://media.example.supabase.co");
      expect(loaded.supabaseSecretKey).toBe("media-secret");
      expect(loaded.mode).toBe("assisted");
    } finally {
      process.chdir(prevCwd);
      if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl;
      if (prevKey !== undefined) process.env.SUPABASE_SECRET_KEY = prevKey;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

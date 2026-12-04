import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { providerModeSchema, verificationModeSchema } from "./types";

function readLocalEnv(path: string) {
  try {
    return Object.fromEntries(
      Object.entries(parseEnv(readFileSync(path, "utf8"))).filter(
        ([, value]) => value !== "",
      ),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error("Unable to read verification environment files.", {
      cause: error,
    });
  }
}

function httpsOrigin(value: string, variable: string) {
  if (!/^https:\/\/[a-z0-9][a-z0-9.-]*(?::\d+)?\/?$/i.test(value))
    throw new Error(`${variable} must be an HTTPS origin.`);
  try {
    return new URL(value);
  } catch {
    throw new Error(`${variable} must be an HTTPS origin.`);
  }
}

function numberSetting(
  value: string | undefined,
  fallback: number,
  name: string,
  min: number,
  max: number,
) {
  if (!value) return fallback;
  const number = Number(value);
  if (
    !/^\d+$/.test(value) ||
    !Number.isSafeInteger(number) ||
    number < min ||
    number > max
  )
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  return number;
}

export function loadVerificationConfig(env?: NodeJS.ProcessEnv) {
  const settings = env ?? {
    ...readLocalEnv(".env.media.local"),
    ...readLocalEnv(".env.verification.local"),
    ...process.env,
  };
  const mode = verificationModeSchema.safeParse(
    settings.VERIFICATION_MODE ?? "auto",
  );
  if (!mode.success) throw new Error("Invalid VERIFICATION_MODE.");
  const providerMode = providerModeSchema.safeParse(
    settings.VERIFICATION_PROVIDER_MODE ?? "option_a_inhouse",
  );
  if (!providerMode.success)
    throw new Error("Invalid VERIFICATION_PROVIDER_MODE.");

  const faceEndpoint =
    settings.AZURE_FACE_ENDPOINT &&
    httpsOrigin(settings.AZURE_FACE_ENDPOINT, "AZURE_FACE_ENDPOINT");
  if (
    faceEndpoint &&
    (faceEndpoint.port ||
      !/^https:\/\/[a-z0-9-]+\.cognitiveservices\.azure\.com\/?$/i.test(
        settings.AZURE_FACE_ENDPOINT ?? "",
      ))
  )
    throw new Error(
      "AZURE_FACE_ENDPOINT must be an Azure Cognitive Services resource origin.",
    );

  const ocrCommand = settings.TESSERACT_PATH || "tesseract";
  if (!/^[a-zA-Z0-9._/\\:-]{1,260}$/.test(ocrCommand))
    throw new Error("Invalid TESSERACT_PATH.");
  const ocrLang = settings.VERIFICATION_OCR_LANG || "eng";
  if (!/^[a-zA-Z0-9_+-]{2,32}$/.test(ocrLang))
    throw new Error("Invalid VERIFICATION_OCR_LANG.");

  return {
    mode: mode.data,
    providerMode: providerMode.data,
    host: settings.VERIFICATION_HOST || "127.0.0.1",
    port: numberSetting(
      settings.VERIFICATION_PORT,
      5176,
      "VERIFICATION_PORT",
      1,
      65535,
    ),
    workerEnabled: settings.VERIFICATION_WORKER_ENABLED !== "false",
    pollIntervalMs: numberSetting(
      settings.VERIFICATION_POLL_INTERVAL_MS,
      5000,
      "VERIFICATION_POLL_INTERVAL_MS",
      100,
      60000,
    ),
    maxAttempts: numberSetting(
      settings.VERIFICATION_MAX_ATTEMPTS,
      3,
      "VERIFICATION_MAX_ATTEMPTS",
      1,
      10,
    ),
    allowedOrigins: new Set([
      ...(
        settings.VERIFICATION_ALLOWED_ORIGINS ??
        settings.MEDIA_ALLOWED_ORIGINS ??
        "http://localhost:5173,http://127.0.0.1:5173"
      )
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
      "capacitor://localhost",
    ]),
    supabaseUrl: settings.SUPABASE_URL || undefined,
    supabasePublishableKey: settings.SUPABASE_PUBLISHABLE_KEY || undefined,
    supabaseSecretKey: settings.SUPABASE_SECRET_KEY || undefined,
    hmacPepper: settings.VERIFICATION_HMAC_PEPPER || undefined,
    azureFace:
      faceEndpoint && settings.AZURE_FACE_KEY
        ? { endpoint: faceEndpoint.origin, key: settings.AZURE_FACE_KEY }
        : undefined,
    ocr: {
      enabled: settings.VERIFICATION_OCR_ENABLED !== "false",
      command: ocrCommand,
      lang: ocrLang,
      timeoutMs: numberSetting(
        settings.VERIFICATION_OCR_TIMEOUT_MS,
        15000,
        "VERIFICATION_OCR_TIMEOUT_MS",
        1000,
        60000,
      ),
    },
  } as const;
}
export type VerificationConfig = ReturnType<typeof loadVerificationConfig>;

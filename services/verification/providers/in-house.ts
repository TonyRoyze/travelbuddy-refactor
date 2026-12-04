import type { VerificationConfig } from "../config";
import { AzureFaceClient } from "./azure-face";
import type { IdentityVerificationProvider } from "./interface";
import { OcrClient } from "./ocr";
import {
  signSessionReference,
  verifySessionReference,
} from "./session-reference";

export function createVerificationProvider(
  config: VerificationConfig,
): IdentityVerificationProvider {
  const azureConfig =
    config.providerMode === "option_a_inhouse" ? config.azureFace : undefined;
  const azure = azureConfig && new AzureFaceClient(azureConfig);
  const ocr = config.ocr.enabled ? new OcrClient(config.ocr) : undefined;
  return {
    mode: config.providerMode,
    livenessConfigured: !!azure,
    ocrConfigured: !!ocr,
    async createLivenessSession(accountId) {
      if (!azure || !azureConfig) return null;
      const session = await azure.createLivenessSession(accountId);
      return {
        ...session,
        sessionId: signSessionReference(
          session.sessionId,
          accountId,
          azureConfig.key,
        ),
      };
    },
    async getLivenessResult(reference, accountId, submittedAt, signal) {
      if (!azure || !azureConfig) return { status: "unavailable" };
      const sessionId = verifySessionReference(
        reference,
        accountId,
        submittedAt,
        azureConfig.key,
      );
      return sessionId
        ? azure.getLivenessResult(sessionId, signal)
        : { status: "unavailable" };
    },
    getLivenessImage: async (imageId, signal) =>
      azure?.getLivenessImage(imageId, signal) ?? null,
    verifyFace: async (selfie, target, signal) =>
      azure?.verifyFace(selfie, target, signal) ?? null,
    extractDocument: async (slot, jpeg, signal, passport) =>
      ocr?.extractDocument(slot, jpeg, signal, passport) ?? null,
    async deleteLivenessSession(reference, accountId, submittedAt) {
      if (!azure || !azureConfig) return;
      const sessionId = verifySessionReference(
        reference,
        accountId,
        submittedAt,
        azureConfig.key,
      );
      if (sessionId) await azure.deleteLivenessSession(sessionId);
    },
  };
}

import { createHmac, timingSafeEqual } from "node:crypto";
import type { ExpoPushPayload, JsonObject } from "./message-push";

const DEFAULT_CHAT_WORKER_URL = "https://stutor-chat-worker.maksudkhan0164official.workers.dev";
const MAX_SKEW_MS = 5 * 60_000;

export type PrivatePushCategory = "message" | "connection" | "tutor_notice" | "schedule" | "unlock";
export type PrivatePushEvent = {
  eventId: string;
  category: PrivatePushCategory;
  recipientUid: string;
  senderUniqueId?: string;
  threadId?: string;
  muteKey?: string;
  payload: Omit<ExpoPushPayload, "to">;
};
export type PrivatePushDispatchResult = { sent: number; skipped: number; duplicate: boolean };

function registryUrl(): string {
  const base = process.env.STUTOR_CHAT_WORKER_URL?.trim()
    || process.env.EXPO_PUBLIC_CLOUDFLARE_CHAT_WORKER_URL?.trim()
    || process.env.EXPO_PUBLIC_STUTOR_CHAT_WORKER_URL?.trim()
    || DEFAULT_CHAT_WORKER_URL;
  return `${base.replace(/\/$/, "")}/v1/internal/push/deliver`;
}

function signingSecret(): string {
  const secret = process.env.STUTOR_PUSH_REGISTRY_SECRET?.trim();
  if (!secret || secret.length < 32) throw new Error("Private push registry signing secret is not configured.");
  return secret;
}

function sign(timestamp: string, body: string, secret: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

export async function dispatchPrivatePushEvents(events: PrivatePushEvent[]): Promise<PrivatePushDispatchResult> {
  if (!events.length) return { sent: 0, skipped: 0, duplicate: false };
  if (events.length > 100) throw new Error("Private push registry request exceeds the 100-event limit.");
  const secret = signingSecret();
  const body = JSON.stringify({ events });
  const timestamp = String(Date.now());
  const signature = sign(timestamp, body, secret);
  const response = await fetch(registryUrl(), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-stutor-timestamp": timestamp,
      "x-stutor-signature": signature,
    },
    body,
    signal: AbortSignal.timeout(8_000),
  }).catch(() => null);
  if (!response) throw new Error("Private push registry is unavailable; delivery was not confirmed.");
  if (!response.ok) throw new Error(`Private push registry rejected delivery (${response.status}).`);
  const result = await response.json().catch(() => null) as JsonObject | null;
  if (!result || result.ok !== true || typeof result.sent !== "number" || typeof result.skipped !== "number") {
    throw new Error("Private push registry returned an invalid delivery result.");
  }
  return {
    sent: Math.max(0, Math.floor(result.sent)),
    skipped: Math.max(0, Math.floor(result.skipped)),
    duplicate: result.duplicate === true,
  };
}

export function privatePushSignature(timestamp: string, body: string, secret: string): string {
  return sign(timestamp, body, secret);
}

export function verifyPrivatePushSignature(timestamp: string, body: string, signature: string, secret: string, now = Date.now()): boolean {
  if (!/^\d{10,13}$/.test(timestamp) || !/^[a-f0-9]{64}$/.test(signature) || !secret || Math.abs(now - Number(timestamp)) > MAX_SKEW_MS) return false;
  const expected = Buffer.from(sign(timestamp, body, secret), "hex");
  const supplied = Buffer.from(signature, "hex");
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

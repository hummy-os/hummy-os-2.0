import type { LogLevel } from "@/lib/generated/prisma/client";
import { sql } from "@/lib/db/neon";

type Input = {
  organizationId?: string | null;
  integrationId?: string | null;
  provider: string;
  level?: LogLevel;
  action: string;
  message?: string;
  request?: unknown;
  response?: unknown;
  durationMs?: number;
};

/** Registra uma chamada de integração (OpenClaw, Meta, etc). Nunca loga tokens. */
export async function createIntegrationLog(input: Input): Promise<void> {
  try {
    await sql`
      INSERT INTO "IntegrationLog" (
        "id", "organizationId", "integrationId", "provider", "level", "action",
        "message", "request", "response", "durationMs"
      )
      VALUES (
        ${crypto.randomUUID()}, ${input.organizationId ?? null},
        ${input.integrationId ?? null}, ${input.provider}, ${input.level ?? "info"},
        ${input.action}, ${input.message ?? null}, ${JSON.stringify(scrub(input.request))}::jsonb,
        ${JSON.stringify(scrub(input.response))}::jsonb, ${input.durationMs ?? null}
      )
    `;
  } catch (err) {
    console.error("[integrationLog] falha", err);
  }
}

const SENSITIVE = ["token", "secret", "authorization", "apikey", "password"];

function scrub(value: unknown): unknown {
  if (value == null) return null;
  try {
    const json = JSON.parse(
      JSON.stringify(value, (key, val) =>
        SENSITIVE.some((s) => key.toLowerCase().includes(s)) ? "[redacted]" : val,
      ),
    );
    return json;
  } catch {
    return null;
  }
}

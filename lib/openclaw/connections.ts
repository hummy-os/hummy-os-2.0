import "server-only";

import { randomUUID } from "crypto";
import { decryptSecret, encryptSecret, maskSecret } from "@/lib/crypto";
import { createIntegrationLog } from "@/lib/integration-log";
import { sql } from "@/lib/db/neon";

export type OpenClawRuntimeConfig = {
  id: string;
  name: string;
  gatewayUrl: string;
  authToken: string;
  externalAgentId: string;
};

export async function getOpenClawConnectionForAgent(
  agentId: string | null | undefined,
  organizationId: string,
): Promise<OpenClawRuntimeConfig | null> {
  const rows = agentId
    ? await sql`
        SELECT oc.*
        FROM "Agent" a
        JOIN "OpenClawConnection" oc ON oc."id" = a."openClawConnectionId"
        WHERE a."id" = ${agentId}
          AND a."organizationId" = ${organizationId}
          AND oc."organizationId" = ${organizationId}
        LIMIT 1
      `
    : await sql`
        SELECT *
        FROM "OpenClawConnection"
        WHERE "organizationId" = ${organizationId}
          AND "isDefault" = true
        ORDER BY "createdAt" ASC
        LIMIT 1
      `;

  const connection = rows[0];
  if (!connection) return null;

  return {
    id: connection.id,
    name: connection.name,
    gatewayUrl: connection.gatewayUrl,
    authToken: decryptSecret(connection.encryptedAuthToken),
    externalAgentId: connection.externalAgentId,
  };
}

export async function listOpenClawConnections(organizationId: string) {
  const rows = await sql`
    SELECT
      "id", "name", "gatewayUrl", "externalAgentId", "status",
      "isDefault", "lastCheckedAt", "lastError", "createdAt", "updatedAt",
      "encryptedAuthToken"
    FROM "OpenClawConnection"
    WHERE "organizationId" = ${organizationId}
    ORDER BY "isDefault" DESC, "name" ASC
  `;

  return rows.map((row: any) => ({
    ...row,
    tokenMasked: maskSecret(decryptSecret(row.encryptedAuthToken)),
    encryptedAuthToken: undefined,
  }));
}

export async function upsertOpenClawConnection(params: {
  id?: string | null;
  organizationId: string;
  name: string;
  gatewayUrl: string;
  authToken?: string | null;
  externalAgentId?: string | null;
  isDefault?: boolean;
}) {
  const gatewayUrl = params.gatewayUrl.replace(/\/$/, "");
  const externalAgentId = params.externalAgentId || "main";

  if (params.id) {
    const existing = await sql`
      SELECT "encryptedAuthToken"
      FROM "OpenClawConnection"
      WHERE "id" = ${params.id}
        AND "organizationId" = ${params.organizationId}
      LIMIT 1
    `;
    if (!existing[0]) return null;
    const encryptedAuthToken = params.authToken
      ? encryptSecret(params.authToken)
      : existing[0].encryptedAuthToken;

    const [updated] = await sql`
      UPDATE "OpenClawConnection"
      SET
        "name" = ${params.name},
        "gatewayUrl" = ${gatewayUrl},
        "encryptedAuthToken" = ${encryptedAuthToken},
        "externalAgentId" = ${externalAgentId},
        "isDefault" = ${Boolean(params.isDefault)},
        "updatedAt" = NOW()
      WHERE "id" = ${params.id}
        AND "organizationId" = ${params.organizationId}
      RETURNING "id", "name"
    `;
    if (params.isDefault) await unsetOtherDefaults(params.organizationId, updated.id);
    return updated;
  }

  if (!params.authToken) {
    throw new Error("Token obrigatorio para criar conexao OpenClaw.");
  }

  const [created] = await sql`
    INSERT INTO "OpenClawConnection" (
      "id", "organizationId", "name", "gatewayUrl", "encryptedAuthToken",
      "externalAgentId", "isDefault", "updatedAt"
    )
    VALUES (
      ${randomUUID()},
      ${params.organizationId},
      ${params.name},
      ${gatewayUrl},
      ${encryptSecret(params.authToken)},
      ${externalAgentId},
      ${Boolean(params.isDefault)},
      NOW()
    )
    RETURNING "id", "name"
  `;
  if (params.isDefault) await unsetOtherDefaults(params.organizationId, created.id);
  return created;
}

export async function testOpenClawConnection(
  connectionId: string,
  organizationId: string,
) {
  const rows = await sql`
    SELECT *
    FROM "OpenClawConnection"
    WHERE "id" = ${connectionId}
      AND "organizationId" = ${organizationId}
    LIMIT 1
  `;
  const connection = rows[0];
  if (!connection) return null;

  const url = `${String(connection.gatewayUrl).replace(/\/$/, "")}/health`;
  const start = Date.now();

  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        authorization: `Bearer ${decryptSecret(connection.encryptedAuthToken)}`,
        "ngrok-skip-browser-warning": "true",
      },
      cache: "no-store",
    });
    const healthy = res.ok;
    const status = healthy ? "connected" : "error";
    const lastError = healthy ? null : `HTTP ${res.status}`;

    await sql`
      UPDATE "OpenClawConnection"
      SET
        "status" = ${status}::"IntegrationStatus",
        "lastCheckedAt" = NOW(),
        "lastError" = ${lastError},
        "updatedAt" = NOW()
      WHERE "id" = ${connectionId}
    `;
    await createIntegrationLog({
      organizationId,
      provider: "openclaw",
      level: healthy ? "info" : "error",
      action: "GET /health",
      message: healthy ? connection.name : lastError,
      durationMs: Date.now() - start,
    });

    return { configured: true, healthy, status, lastError };
  } catch (err) {
    const lastError = err instanceof Error ? err.message : "erro desconhecido";
    await sql`
      UPDATE "OpenClawConnection"
      SET
        "status" = 'error'::"IntegrationStatus",
        "lastCheckedAt" = NOW(),
        "lastError" = ${lastError},
        "updatedAt" = NOW()
      WHERE "id" = ${connectionId}
    `;
    await createIntegrationLog({
      organizationId,
      provider: "openclaw",
      level: "error",
      action: "GET /health",
      message: lastError,
      durationMs: Date.now() - start,
    });
    return { configured: true, healthy: false, status: "error", lastError };
  }
}

async function unsetOtherDefaults(organizationId: string, currentId: string) {
  await sql`
    UPDATE "OpenClawConnection"
    SET "isDefault" = false, "updatedAt" = NOW()
    WHERE "organizationId" = ${organizationId}
      AND "id" <> ${currentId}
  `;
}

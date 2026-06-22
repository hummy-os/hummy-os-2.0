import { env } from "@/lib/env";
import { decryptSecret } from "@/lib/crypto";
import { listCampaigns } from "./campaigns";
import { getInsights, deriveMetrics } from "./insights";
import { createSystemLog } from "@/lib/audit";
import { sql } from "@/lib/db/neon";

const SECRET = () => env.meta.encryptionSecret || env.encryptionKey;

/** Resolve o token de acesso descriptografado de uma organização. */
export async function getMetaToken(
  organizationId: string,
): Promise<string | null> {
  const [conn] = await sql`
    SELECT *
    FROM "MetaConnection"
    WHERE "organizationId" = ${organizationId}
    LIMIT 1
  `;
  if (!conn?.encryptedAccessToken) return null;
  try {
    return decryptSecret(conn.encryptedAccessToken, SECRET());
  } catch {
    return null;
  }
}

/**
 * Sincroniza campanhas + insights das contas selecionadas para o cache.
 * Read-only na Meta. Falha de forma controlada se não houver conexão.
 */
export async function syncMetaCampaigns(organizationId: string) {
  const [connection] = await sql`
    SELECT *
    FROM "MetaConnection"
    WHERE "organizationId" = ${organizationId}
    LIMIT 1
  `;
  if (!connection) throw new Error("Conta Meta não conectada.");

  const token = await getMetaToken(organizationId);
  if (!token) throw new Error("Token Meta indisponível.");

  const selectedAccounts = await sql`
    SELECT *
    FROM "MetaAdAccount"
    WHERE "connectionId" = ${connection.id}
      AND "selected" = true
  `;
  const accounts =
    selectedAccounts.length > 0
      ? selectedAccounts
      : await sql`
          SELECT *
          FROM "MetaAdAccount"
          WHERE "connectionId" = ${connection.id}
        `;

  let synced = 0;
  for (const account of accounts) {
    const campaigns = await listCampaigns(
      account.accountId,
      token,
      organizationId,
    );
    for (const c of campaigns) {
      const [cached] = await sql`
        INSERT INTO "MetaCampaignCache" (
          "id", "adAccountId", "campaignId", "name", "status", "objective",
          "dailyBudget", "raw", "syncedAt"
        )
        VALUES (
          ${crypto.randomUUID()}, ${account.id}, ${c.id}, ${c.name ?? null},
          ${c.status ?? null}, ${c.objective ?? null},
          ${c.daily_budget ? (Number(c.daily_budget) / 100).toFixed(2) : null},
          ${JSON.stringify(c)}::jsonb, NOW()
        )
        ON CONFLICT ("adAccountId", "campaignId")
        DO UPDATE SET
          "name" = EXCLUDED."name",
          "status" = EXCLUDED."status",
          "objective" = EXCLUDED."objective",
          "dailyBudget" = EXCLUDED."dailyBudget",
          "raw" = EXCLUDED."raw",
          "syncedAt" = NOW()
        RETURNING *
      `;

      const insight = await getInsights(
        c.id,
        token,
        "last_7d",
        organizationId,
      ).catch(() => null);
      if (insight) {
        const m = deriveMetrics(insight);
        await sql`
          INSERT INTO "MetaInsightCache" (
            "id", "level", "refId", "campaignId", "dateStart", "dateStop",
            "spend", "impressions", "clicks", "ctr", "cpc", "cpm",
            "conversions", "cpa", "roas", "raw"
          )
          VALUES (
            ${crypto.randomUUID()}, 'campaign', ${c.id}, ${cached.id},
            ${insight.date_start ? new Date(insight.date_start) : new Date()},
            ${insight.date_stop ? new Date(insight.date_stop) : new Date()},
            ${m.spend.toFixed(2)}, ${m.impressions}, ${m.clicks}, ${m.ctr},
            ${m.cpc.toFixed(4)}, ${m.cpm.toFixed(4)}, ${m.conversions},
            ${m.cpa != null ? m.cpa.toFixed(2) : null}, ${m.roas},
            ${JSON.stringify(insight)}::jsonb
          )
        `;
      }
      synced++;
    }
  }

  await sql`
    UPDATE "MetaConnection"
    SET "lastSyncedAt" = NOW(), "lastError" = NULL, "updatedAt" = NOW()
    WHERE "organizationId" = ${organizationId}
  `;
  await createSystemLog({
    organizationId,
    source: "meta",
    message: `Sincronização concluída: ${synced} campanha(s).`,
  });

  return { synced };
}

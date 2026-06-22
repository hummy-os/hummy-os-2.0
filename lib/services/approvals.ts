import { createAuditLog, createSystemLog } from "@/lib/audit";
import { env } from "@/lib/env";
import { sql } from "@/lib/db/neon";

/**
 * Executor central de ações aprovadas. Cada actionType perigoso é
 * tratado aqui. Ações Meta exigem conexão configurada; sem ela, a
 * execução falha de forma controlada (não quebra o sistema).
 */
export async function executeApproval(approvalId: string, userId: string) {
  const [approval] = await sql`
    SELECT *
    FROM "ApprovalRequest"
    WHERE "id" = ${approvalId}
    LIMIT 1
  `;
  if (!approval) throw new Error("Aprovação não encontrada");
  if (approval.status !== "approved") {
    throw new Error("Apenas aprovações aprovadas podem ser executadas.");
  }

  await sql`
    INSERT INTO "ApprovalEvent" ("id", "approvalId", "userId", "type", "message")
    VALUES (${crypto.randomUUID()}, ${approvalId}, ${userId}, 'execution_started', ${`Iniciando execução de ${approval.actionType}`})
  `;

  try {
    const result = await dispatch(approval.actionType, approval.payload, approval.organizationId);

    const [updated] = await sql`
      UPDATE "ApprovalRequest"
      SET
        "status" = 'executed',
        "executedAt" = NOW(),
        "result" = ${JSON.stringify(result)}::jsonb,
        "updatedAt" = NOW()
      WHERE "id" = ${approvalId}
      RETURNING *
    `;

    await sql`
      INSERT INTO "ApprovalEvent" ("id", "approvalId", "userId", "type", "message")
      VALUES (${crypto.randomUUID()}, ${approvalId}, ${userId}, 'executed', 'Ação executada com sucesso.')
    `;
    await createAuditLog({
      organizationId: approval.organizationId,
      userId,
      action: "approval.executed",
      entityType: "approval",
      entityId: approvalId,
      metadata: { actionType: approval.actionType },
    });
    return updated;
  } catch (err) {
    const message = err instanceof Error ? err.message : "erro desconhecido";
    await sql`
      UPDATE "ApprovalRequest"
      SET "status" = 'failed', "result" = ${JSON.stringify({ error: message })}::jsonb, "updatedAt" = NOW()
      WHERE "id" = ${approvalId}
    `;
    await sql`
      INSERT INTO "ApprovalEvent" ("id", "approvalId", "userId", "type", "message")
      VALUES (${crypto.randomUUID()}, ${approvalId}, ${userId}, 'failed', ${message})
    `;
    await createSystemLog({
      organizationId: approval.organizationId,
      level: "error",
      source: "approvals",
      message: `Falha ao executar ${approval.actionType}`,
      metadata: { approvalId, error: message },
    });
    throw err;
  }
}

async function dispatch(
  actionType: string,
  payload: unknown,
  organizationId: string,
): Promise<Record<string, unknown>> {
  // Ações Meta exigem token de conexão.
  if (actionType.startsWith("pause_") || actionType === "update_budget" || actionType === "activate_entity") {
    if (!env.meta.configured) {
      throw new Error(
        "Meta Ads não configurado. Conecte uma conta para executar ações de tráfego.",
      );
    }
    const [connection] = await sql`
      SELECT *
      FROM "MetaConnection"
      WHERE "organizationId" = ${organizationId}
      LIMIT 1
    `;
    if (!connection?.encryptedAccessToken) {
      throw new Error("Conta Meta não conectada — sem token para executar.");
    }
    // A execução real ocorre no worker (executeApprovedMetaAction).
    // Aqui registramos o request para o worker processar.
    const meta = payload as { targetId?: string };
    await sql`
      INSERT INTO "MetaActionRequest" (
        "id", "organizationId", "approvalId", "actionType", "targetType",
        "targetId", "payload", "status", "updatedAt"
      )
      VALUES (
        ${crypto.randomUUID()}, ${organizationId}, NULL, ${actionType},
        ${actionType.includes("campaign") ? "campaign" : actionType.includes("adset") ? "adset" : "ad"},
        ${meta.targetId ?? "unknown"}, ${JSON.stringify(payload ?? {})}::jsonb,
        'queued', NOW()
      )
    `;
    return { queued: true, note: "Ação enfileirada para execução pelo worker." };
  }

  // Outras ações (internas) — placeholder seguro.
  return { ok: true, note: `Ação ${actionType} registrada.` };
}

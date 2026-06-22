import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { agentSchema } from "@/lib/validations";
import { isModelAllowed, modelLabel } from "@/lib/ai/models";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import { createAuditLog } from "@/lib/audit";
import { canManageAgent } from "@/lib/agents/access";
import { sql } from "@/lib/db/neon";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx, "agents:view")) return forbidden();
    const [agent] = await sql`
      SELECT
        a.*,
        oc."name" AS "openClawConnectionName",
        COALESCE(
          json_agg(
            json_build_object(
              'userId', g."userId",
              'canUse', g."canUse",
              'canManage', g."canManage"
            )
          ) FILTER (WHERE g."id" IS NOT NULL),
          '[]'
        ) AS "accessGrants"
      FROM "Agent" a
      LEFT JOIN "OpenClawConnection" oc ON oc."id" = a."openClawConnectionId"
      LEFT JOIN "AgentAccessGrant" g ON g."agentId" = a."id"
      WHERE a."id" = ${params.id}
        AND a."organizationId" = ${ctx.organization.id}
      GROUP BY a."id", oc."name"
      LIMIT 1
    `;
    if (!agent) return fail("Agente não encontrado", 404);
    return ok(agent);
  } catch (err) {
    return handleError(err);
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!(await canManageAgent(ctx, params.id))) return forbidden();

    const [existing] = await sql`
      SELECT *
      FROM "Agent"
      WHERE "id" = ${params.id}
        AND "organizationId" = ${ctx.organization.id}
      LIMIT 1
    `;
    if (!existing) return fail("Agente não encontrado", 404);

    const data = agentSchema.partial().parse(await req.json());

    // Se o modelo está sendo alterado, valida contra a policy do cargo.
    if (
      data.modelName &&
      data.modelName !== existing.modelName &&
      !isModelAllowed(data.modelName, ctx.allowedModels)
    ) {
      return fail(
        `O modelo ${modelLabel(data.modelName)} não está liberado para o seu cargo.`,
        403,
      );
    }

    const [agent] = await sql`
      UPDATE "Agent"
      SET
        "name" = ${data.name ?? existing.name},
        "description" = ${data.description ?? existing.description},
        "systemPrompt" = ${data.systemPrompt ?? existing.systemPrompt},
        "modelProvider" = ${data.modelProvider ?? existing.modelProvider},
        "modelName" = ${data.modelName ?? existing.modelName},
        "openClawConnectionId" = ${data.openClawConnectionId === undefined ? existing.openClawConnectionId : data.openClawConnectionId},
        "temperature" = ${data.temperature ?? existing.temperature},
        "maxTokens" = ${data.maxTokens ?? existing.maxTokens},
        "status" = ${data.status ?? existing.status},
        "requiresApprovalForActions" = ${data.requiresApprovalForActions ?? existing.requiresApprovalForActions},
        "allowedTools" = ${data.allowedTools ? JSON.stringify(data.allowedTools) : JSON.stringify(existing.allowedTools ?? [])}::jsonb,
        "accessMode" = ${data.accessMode ?? existing.accessMode},
        "allowedRoles" = ${data.allowedRoles ? JSON.stringify(data.allowedRoles) : JSON.stringify(existing.allowedRoles ?? [])}::jsonb,
        "managerRoles" = ${data.managerRoles ? JSON.stringify(data.managerRoles) : JSON.stringify(existing.managerRoles ?? [])}::jsonb,
        "updatedAt" = NOW()
      WHERE "id" = ${params.id}
      RETURNING *
    `;
    if (data.allowedUserIds || data.managerUserIds) {
      await syncAgentUserGrants(
        agent.id,
        data.allowedUserIds ?? [],
        data.managerUserIds ?? [],
      );
    }
    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: "agent.updated",
      entityType: "agent",
      entityId: agent.id,
    });
    return ok(agent);
  } catch (err) {
    return handleError(err);
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!(await canManageAgent(ctx, params.id))) return forbidden();

    const [existing] = await sql`
      SELECT "id"
      FROM "Agent"
      WHERE "id" = ${params.id}
        AND "organizationId" = ${ctx.organization.id}
      LIMIT 1
    `;
    if (!existing) return fail("Agente não encontrado", 404);

    await sql`DELETE FROM "Agent" WHERE "id" = ${params.id}`;
    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: "agent.deleted",
      entityType: "agent",
      entityId: params.id,
    });
    return ok({ deleted: true });
  } catch (err) {
    return handleError(err);
  }
}

async function syncAgentUserGrants(
  agentId: string,
  allowedUserIds: string[],
  managerUserIds: string[],
) {
  const userIds = Array.from(new Set([...allowedUserIds, ...managerUserIds]));
  await sql`DELETE FROM "AgentAccessGrant" WHERE "agentId" = ${agentId}`;

  for (const userId of userIds) {
    await sql`
      INSERT INTO "AgentAccessGrant" (
        "id", "agentId", "userId", "canUse", "canManage", "updatedAt"
      )
      VALUES (
        ${crypto.randomUUID()},
        ${agentId},
        ${userId},
        ${allowedUserIds.includes(userId) || managerUserIds.includes(userId)},
        ${managerUserIds.includes(userId)},
        NOW()
      )
    `;
  }
}

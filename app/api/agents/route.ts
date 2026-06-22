import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { agentSchema } from "@/lib/validations";
import { isModelAllowed, modelLabel } from "@/lib/ai/models";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import { slugify } from "@/lib/utils";
import { createAuditLog } from "@/lib/audit";
import { listAccessibleAgents } from "@/lib/agents/access";
import { sql } from "@/lib/db/neon";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx, "agents:view")) return forbidden();

    const agents = await listAccessibleAgents(ctx);
    return ok(agents);
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx, "agents:manage")) return forbidden();

    const data = agentSchema.parse(await req.json());

    // Cargo só pode criar agentes com modelos liberados na sua policy.
    if (!isModelAllowed(data.modelName, ctx.allowedModels)) {
      return fail(
        `O modelo ${modelLabel(data.modelName)} não está liberado para o seu cargo.`,
        403,
      );
    }

    const slug = slugify(data.name) || `agente-${Date.now()}`;

    const [agent] = await sql`
      INSERT INTO "Agent" (
        "id", "organizationId", "name", "slug", "description", "systemPrompt",
        "modelProvider", "modelName", "openClawConnectionId", "temperature",
        "maxTokens", "status", "requiresApprovalForActions", "allowedTools",
        "accessMode", "allowedRoles", "managerRoles", "updatedAt"
      )
      VALUES (
        ${crypto.randomUUID()}, ${ctx.organization.id}, ${data.name}, ${slug},
        ${data.description ?? null}, ${data.systemPrompt}, ${data.modelProvider},
        ${data.modelName}, ${data.openClawConnectionId ?? null},
        ${data.temperature}, ${data.maxTokens}, ${data.status},
        ${data.requiresApprovalForActions}, ${JSON.stringify(data.allowedTools)}::jsonb,
        ${data.accessMode}, ${JSON.stringify(data.allowedRoles)}::jsonb,
        ${JSON.stringify(data.managerRoles)}::jsonb,
        NOW()
      )
      RETURNING *
    `;
    await syncAgentUserGrants(agent.id, data.allowedUserIds, data.managerUserIds);
    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: "agent.created",
      entityType: "agent",
      entityId: agent.id,
    });
    return ok(agent, { status: 201 });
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

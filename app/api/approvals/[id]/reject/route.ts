import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { decideApprovalSchema } from "@/lib/validations";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import { createAuditLog } from "@/lib/audit";
import { sql } from "@/lib/db/neon";

const TRAFFIC_ACTIONS = ["pause_campaign", "pause_adset", "pause_ad", "update_budget", "activate_entity"];

export async function POST(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();

    const [approval] = await sql`
      SELECT *
      FROM "ApprovalRequest"
      WHERE "id" = ${params.id}
        AND "organizationId" = ${ctx.organization.id}
      LIMIT 1
    `;
    if (!approval) return fail("Aprovação não encontrada", 404);
    if (approval.status !== "pending")
      return fail("Esta solicitação já foi decidida.", 409);

    const isTraffic = TRAFFIC_ACTIONS.includes(approval.actionType);
    const allowed =
      hasPermission(ctx.role, "approvals:decide") ||
      (isTraffic && hasPermission(ctx.role, "approvals:decide_traffic"));
    if (!allowed) return forbidden("Você não pode rejeitar esta ação.");

    const { reason } = decideApprovalSchema.parse(
      await req.json().catch(() => ({})),
    );

    const [updated] = await sql`
      UPDATE "ApprovalRequest"
      SET
        "status" = 'rejected',
        "rejectedByUserId" = ${ctx.user.id},
        "reason" = ${reason ?? null},
        "updatedAt" = NOW()
      WHERE "id" = ${params.id}
      RETURNING *
    `;
    await sql`
      INSERT INTO "ApprovalEvent" ("id", "approvalId", "userId", "type", "message")
      VALUES (${crypto.randomUUID()}, ${params.id}, ${ctx.user.id}, 'rejected', ${reason ?? "Rejeitada"})
    `;
    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: "approval.rejected",
      entityType: "approval",
      entityId: params.id,
    });
    return ok(updated);
  } catch (err) {
    return handleError(err);
  }
}

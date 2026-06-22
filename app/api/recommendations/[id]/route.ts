import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import { createAuditLog } from "@/lib/audit";
import { sql } from "@/lib/db/neon";

/**
 * Decide sobre uma recomendação da IA.
 * body: { action: "approve" | "reject" | "convert_to_task" }
 */
export async function POST(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "recommendations:view")) return forbidden();

    const [rec] = await sql`
      SELECT *
      FROM "AiRecommendation"
      WHERE "id" = ${params.id}
        AND "organizationId" = ${ctx.organization.id}
      LIMIT 1
    `;
    if (!rec) return fail("Recomendação não encontrada", 404);

    const { action } = await req.json();

    if (action === "convert_to_task") {
      const [task] = await sql`
        INSERT INTO "Task" (
          "id", "organizationId", "title", "description", "priority",
          "createdByUserId", "relatedEntityType", "relatedEntityId", "updatedAt"
        )
        VALUES (
          ${crypto.randomUUID()}, ${ctx.organization.id}, ${rec.title},
          ${rec.description}, ${rec.severity === "critical" ? "urgent" : "high"},
          ${ctx.user.id}, 'ai_recommendation', ${rec.id}, NOW()
        )
        RETURNING *
      `;
      await sql`
        UPDATE "AiRecommendation"
        SET "status" = 'converted_to_task', "updatedAt" = NOW()
        WHERE "id" = ${rec.id}
      `;
      await createAuditLog({
        organizationId: ctx.organization.id,
        userId: ctx.user.id,
        action: "recommendation.converted_to_task",
        entityType: "ai_recommendation",
        entityId: rec.id,
      });
      return ok({ taskId: task.id });
    }

    const status = action === "approve" ? "approved" : "rejected";
    const [updated] = await sql`
      UPDATE "AiRecommendation"
      SET "status" = ${status}, "updatedAt" = NOW()
      WHERE "id" = ${rec.id}
      RETURNING *
    `;
    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: `recommendation.${status}`,
      entityType: "ai_recommendation",
      entityId: rec.id,
    });
    return ok(updated);
  } catch (err) {
    return handleError(err);
  }
}

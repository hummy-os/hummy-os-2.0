import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { createApprovalSchema } from "@/lib/validations";
import { ok, unauthorized, forbidden, handleError } from "@/lib/http";
import { createAuditLog } from "@/lib/audit";
import { sql } from "@/lib/db/neon";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "approvals:view")) return forbidden();

    const status = new URL(req.url).searchParams.get("status") || null;
    const approvals = await sql`
      SELECT
        a.*,
        CASE
          WHEN u."id" IS NULL THEN NULL
          ELSE jsonb_build_object('name', u."name")
        END AS "requestedBy"
      FROM "ApprovalRequest" a
      LEFT JOIN "User" u ON u."id" = a."requestedByUserId"
      WHERE a."organizationId" = ${ctx.organization.id}
        AND (${status}::text IS NULL OR a."status"::text = ${status})
      ORDER BY a."createdAt" DESC
    `;
    return ok(approvals);
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "approvals:request")) return forbidden();

    const data = createApprovalSchema.parse(await req.json());
    const [approval] = await sql`
      INSERT INTO "ApprovalRequest" (
        "id", "organizationId", "requestedByUserId", "actionType", "title",
        "description", "payload", "riskLevel", "updatedAt"
      )
      VALUES (
        ${crypto.randomUUID()}, ${ctx.organization.id}, ${ctx.user.id},
        ${data.actionType}, ${data.title}, ${data.description ?? null},
        ${JSON.stringify(data.payload)}::jsonb, ${data.riskLevel}, NOW()
      )
      RETURNING *
    `;

    await sql`
      INSERT INTO "ApprovalEvent" ("id", "approvalId", "userId", "type", "message")
      VALUES (${crypto.randomUUID()}, ${approval.id}, ${ctx.user.id}, 'created', ${`Solicitação criada: ${data.actionType}`})
    `;
    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: "approval.created",
      entityType: "approval",
      entityId: approval.id,
    });
    return ok(approval, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}

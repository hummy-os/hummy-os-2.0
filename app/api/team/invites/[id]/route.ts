import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import { createAuditLog } from "@/lib/audit";
import { sql } from "@/lib/db/neon";

/** Cancela um convite pendente. id = inviteId */
export async function DELETE(
  _req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "team:manage")) return forbidden();

    const [invite] = await sql`
      SELECT *
      FROM "Invite"
      WHERE "id" = ${params.id}
        AND "organizationId" = ${ctx.organization.id}
        AND "status" = 'pending'
      LIMIT 1
    `;

    if (!invite) return fail("Convite pendente nao encontrado", 404);

    await sql`
      UPDATE "Invite"
      SET "status" = 'revoked'::"InviteStatus", "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = ${invite.id}
    `;

    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: "invite.revoked",
      entityType: "invite",
      entityId: invite.id,
      metadata: {
        email: invite.email,
        role: invite.role,
      },
    });

    return ok({ revoked: true });
  } catch (err) {
    return handleError(err);
  }
}

import type { Role } from "@/lib/generated/prisma/client";
import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission, ALL_ROLES } from "@/lib/permissions";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import { createAuditLog } from "@/lib/audit";
import { sql } from "@/lib/db/neon";

/** Atualiza papel ou status de um membro da organização. id = membershipId */
export async function PATCH(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "team:manage")) return forbidden();

    const [membership] = await sql`
      SELECT
        m.*,
        jsonb_build_object(
          'id', u."id",
          'email', u."email",
          'name', u."name",
          'status', u."status"
        ) AS "user"
      FROM "OrganizationMember" m
      JOIN "User" u ON u."id" = m."userId"
      WHERE m."id" = ${params.id}
        AND m."organizationId" = ${ctx.organization.id}
      LIMIT 1
    `;
    if (!membership) return fail("Membro não encontrado", 404);

    // Protege o admin_master de ser rebaixado por quem não é admin_master.
    if (
      membership.role === "admin_master" &&
      ctx.role !== "admin_master"
    ) {
      return forbidden("Apenas um Admin Master pode alterar outro.");
    }

    const body = await req.json();
    const updates: { role?: Role } = {};

    if (typeof body.role === "string") {
      if (!ALL_ROLES.includes(body.role)) return fail("Cargo inválido", 422);
      if (body.role === "admin_master" && ctx.role !== "admin_master") {
        return forbidden("Apenas Admin Master concede admin_master.");
      }
      updates.role = body.role as Role;
    }

    if (updates.role) {
      await sql`
        UPDATE "OrganizationMember"
        SET "role" = ${updates.role}::"Role", "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${membership.id}
      `;
    }

    if (typeof body.status === "string") {
      if (membership.userId === ctx.user.id) {
        return fail("Você não pode alterar seu próprio status.", 422);
      }
      if (body.status === "suspended") {
        await sql`
          UPDATE "User"
          SET "status" = 'suspended'::"UserStatus", "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${membership.userId}
        `;
      } else {
        await sql`
          UPDATE "User"
          SET "status" = 'active'::"UserStatus", "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${membership.userId}
        `;
      }
      if (body.status === "suspended") {
        await sql`DELETE FROM "AuthSession" WHERE "userId" = ${membership.userId}`;
      }
    }

    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: "team.member_updated",
      entityType: "membership",
      entityId: membership.id,
      metadata: { role: body.role, status: body.status },
    });

    return ok({ updated: true });
  } catch (err) {
    return handleError(err);
  }
}

/** Remove um membro da organizacao. id = membershipId */
export async function DELETE(
  _req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "team:manage")) return forbidden();

    const [membership] = await sql`
      SELECT
        m.*,
        jsonb_build_object(
          'id', u."id",
          'email', u."email",
          'name', u."name"
        ) AS "user"
      FROM "OrganizationMember" m
      JOIN "User" u ON u."id" = m."userId"
      WHERE m."id" = ${params.id}
        AND m."organizationId" = ${ctx.organization.id}
      LIMIT 1
    `;
    if (!membership) return fail("Membro nao encontrado", 404);

    if (membership.userId === ctx.user.id) {
      return fail("Voce nao pode remover seu proprio acesso.", 422);
    }

    if (membership.role === "admin_master" && ctx.role !== "admin_master") {
      return forbidden("Apenas um Admin Master pode remover outro.");
    }

    if (membership.role === "admin_master") {
      const [adminMasterCountRow] = await sql`
        SELECT COUNT(*) AS "count"
        FROM "OrganizationMember"
        WHERE "organizationId" = ${ctx.organization.id}
          AND "role" = 'admin_master'
      `;

      if (Number(adminMasterCountRow?.count ?? 0) <= 1) {
        return fail("A organizacao precisa manter pelo menos um Admin Master.", 422);
      }
    }

    await sql`DELETE FROM "OrganizationMember" WHERE "id" = ${membership.id}`;
    await sql`DELETE FROM "AuthSession" WHERE "userId" = ${membership.userId}`;
    await sql`
      UPDATE "Invite"
      SET "status" = 'revoked'::"InviteStatus", "updatedAt" = CURRENT_TIMESTAMP
      WHERE "organizationId" = ${ctx.organization.id}
        AND "email" = ${membership.user.email}
        AND "status" = 'pending'::"InviteStatus"
    `;

    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: "team.member_removed",
      entityType: "membership",
      entityId: membership.id,
      metadata: {
        removedUserId: membership.userId,
        email: membership.user.email,
        role: membership.role,
      },
    });

    return ok({ removed: true });
  } catch (err) {
    return handleError(err);
  }
}

import type { Role } from "@/lib/generated/prisma/client";
import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { inviteSchema } from "@/lib/validations";
import { generateToken, hashToken } from "@/lib/crypto";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import { createAuditLog } from "@/lib/audit";
import { env } from "@/lib/env";
import { sql } from "@/lib/db/neon";

const INVITE_TTL_DAYS = 7;

export async function POST(req: Request) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "team:manage")) return forbidden();

    const { email, role } = inviteSchema.parse(await req.json());
    if (role === "admin_master" && ctx.role !== "admin_master") {
      return forbidden("Apenas Admin Master pode convidar outro Admin Master.");
    }

    const [existingMember] = await sql`
      SELECT u."id"
      FROM "User" u
      JOIN "OrganizationMember" m ON m."userId" = u."id"
      WHERE u."email" = ${email.toLowerCase()}
        AND m."organizationId" = ${ctx.organization.id}
      LIMIT 1
    `;
    if (existingMember)
      return fail("Esse e-mail já faz parte da organização.", 409);

    // Revoga convites pendentes anteriores para o mesmo e-mail.
    await sql`
      UPDATE "Invite"
      SET "status" = 'revoked'::"InviteStatus", "updatedAt" = CURRENT_TIMESTAMP
      WHERE "organizationId" = ${ctx.organization.id}
        AND "email" = ${email.toLowerCase()}
        AND "status" = 'pending'::"InviteStatus"
    `;

    const token = generateToken(32);
    const inviteId = generateToken(16);
    const normalizedEmail = email.toLowerCase();
    const expiresAt = new Date(
      Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000,
    );
    const [invite] = await sql`
      INSERT INTO "Invite" (
        "id",
        "organizationId",
        "email",
        "role",
        "tokenHash",
        "invitedById",
        "expiresAt",
        "createdAt",
        "updatedAt"
      )
      VALUES (
        ${inviteId},
        ${ctx.organization.id},
        ${normalizedEmail},
        ${role as Role}::"Role",
        ${hashToken(token)},
        ${ctx.user.id},
        ${expiresAt}::timestamp,
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP
      )
      RETURNING "id"
    `;

    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: "invite.created",
      entityType: "invite",
      entityId: invite.id,
      metadata: { email: normalizedEmail, role },
    });

    // O link de convite é retornado para o admin compartilhar
    // (no MVP não há envio de e-mail automático).
    const inviteUrl = `${requestOrigin(req) ?? env.appUrl}/accept-invite?token=${token}`;
    return ok({ inviteId: invite.id, inviteUrl });
  } catch (err) {
    return handleError(err);
  }
}

function requestOrigin(req: Request) {
  const forwardedHost = req.headers.get("x-forwarded-host");
  const forwardedProto = req.headers.get("x-forwarded-proto") ?? "https";
  if (forwardedHost) return `${forwardedProto}://${forwardedHost}`;

  try {
    return new URL(req.url).origin;
  } catch {
    return null;
  }
}

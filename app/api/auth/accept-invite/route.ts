import { hashPassword } from "@/lib/auth/password";
import { createSession, SESSION_COOKIE } from "@/lib/auth/session";
import { acceptInviteSchema } from "@/lib/validations";
import { generateToken, hashToken } from "@/lib/crypto";
import { ok, fail, handleError, getClientIp } from "@/lib/http";
import { createAuditLog } from "@/lib/audit";
import { sql } from "@/lib/db/neon";

export async function POST(req: Request) {
  try {
    const { token, name, password } = acceptInviteSchema.parse(
      await req.json(),
    );

    const [invite] = await sql`
      SELECT *
      FROM "Invite"
      WHERE "tokenHash" = ${hashToken(token)}
      LIMIT 1
    `;

    if (!invite || invite.status !== "pending")
      return fail("Convite inválido ou já utilizado.", 400);
    if (invite.expiresAt < new Date()) {
      await sql`
        UPDATE "Invite"
        SET "status" = 'expired'::"InviteStatus", "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${invite.id}
      `;
      return fail("Convite expirado. Solicite um novo.", 400);
    }

    const passwordHash = await hashPassword(password);

    const existingRows = await sql`
      SELECT "id"
      FROM "User"
      WHERE "email" = ${invite.email}
      LIMIT 1
    `;
    const existingUser = existingRows[0];
    const userId = existingUser?.id ?? generateToken(16);

    if (existingUser) {
      await sql`
          UPDATE "User"
          SET
            "name" = ${name},
            "passwordHash" = ${passwordHash},
            "status" = 'active'::"UserStatus",
            "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${userId}
        `;
    } else {
      await sql`
          INSERT INTO "User" (
            "id",
            "email",
            "name",
            "passwordHash",
            "status",
            "createdAt",
            "updatedAt"
          )
          VALUES (
            ${userId},
            ${invite.email},
            ${name},
            ${passwordHash},
            'active'::"UserStatus",
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP
          )
        `;
    }

    await sql`
        INSERT INTO "OrganizationMember" (
          "id",
          "userId",
          "organizationId",
          "role",
          "createdAt",
          "updatedAt"
        )
        VALUES (
          ${generateToken(16)},
          ${userId},
          ${invite.organizationId},
          ${invite.role}::"Role",
          CURRENT_TIMESTAMP,
          CURRENT_TIMESTAMP
        )
        ON CONFLICT ("userId", "organizationId")
        DO UPDATE SET "role" = EXCLUDED."role", "updatedAt" = CURRENT_TIMESTAMP
      `;

    await sql`
        UPDATE "Invite"
        SET
          "status" = 'accepted'::"InviteStatus",
          "acceptedAt" = CURRENT_TIMESTAMP,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${invite.id}
      `;

    const user = { id: userId, name };

    const sessionToken = await createSession({
      userId: user.id,
      userAgent: req.headers.get("user-agent"),
      ipAddress: getClientIp(req),
    });

    await createAuditLog({
      organizationId: invite.organizationId,
      userId: user.id,
      action: "invite.accepted",
      entityType: "invite",
      entityId: invite.id,
    });

    const response = ok({ id: user.id, name: user.name });
    response.cookies.set(SESSION_COOKIE, sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 60 * 60,
    });
    return response;
  } catch (err) {
    return handleError(err);
  }
}

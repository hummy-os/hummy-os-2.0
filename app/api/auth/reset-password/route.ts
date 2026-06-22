import { hashPassword } from "@/lib/auth/password";
import { resetPasswordSchema } from "@/lib/validations";
import { hashToken } from "@/lib/crypto";
import { ok, fail, handleError } from "@/lib/http";
import { createAuditLog } from "@/lib/audit";
import { sql } from "@/lib/db/neon";

export async function POST(req: Request) {
  try {
    const { token, password } = resetPasswordSchema.parse(await req.json());

    const [record] = await sql`
      SELECT
        t.*,
        m."organizationId"
      FROM "PasswordResetToken" t
      LEFT JOIN "OrganizationMember" m ON m."userId" = t."userId"
      WHERE t."tokenHash" = ${hashToken(token)}
      ORDER BY m."createdAt" ASC
      LIMIT 1
    `;

    if (!record || record.usedAt || record.expiresAt < new Date())
      return fail("Token inválido ou expirado.", 400);

    const passwordHash = await hashPassword(password);

    await sql`
      UPDATE "User"
      SET "passwordHash" = ${passwordHash}, "updatedAt" = NOW()
      WHERE "id" = ${record.userId}
    `;
    await sql`
      UPDATE "PasswordResetToken"
      SET "usedAt" = NOW()
      WHERE "id" = ${record.id}
    `;
    await sql`DELETE FROM "AuthSession" WHERE "userId" = ${record.userId}`;

    await createAuditLog({
      organizationId: record.organizationId,
      userId: record.userId,
      action: "auth.password_reset",
    });

    return ok({ reset: true });
  } catch (err) {
    return handleError(err);
  }
}

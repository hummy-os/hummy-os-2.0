import { verifyPassword } from "@/lib/auth/password";
import { createSession, setSessionCookie } from "@/lib/auth/session";
import { loginSchema } from "@/lib/validations";
import { ok, fail, handleError, getClientIp } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { sql } from "@/lib/db/neon";
import type { Role, User } from "@/lib/generated/prisma/client";

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req) ?? "unknown";
    const rl = rateLimit(`login:${ip}`, 8, 60_000);
    if (!rl.allowed) {
      return fail(
        `Muitas tentativas. Tente novamente em ${rl.retryAfter}s.`,
        429,
      );
    }

    const body = await req.json();
    const { email, password } = loginSchema.parse(body);

    type LoginRow = {
      id: string;
      name: string;
      email: string;
      passwordHash: string | null;
      status: User["status"];
      membershipId: string | null;
      organizationId: string | null;
      role: Role | null;
    };

    const rows = (await sql`
      SELECT
        u."id",
        u."name",
        u."email",
        u."passwordHash",
        u."status",
        m."id" AS "membershipId",
        m."organizationId" AS "organizationId",
        m."role" AS "role"
      FROM "User" u
      LEFT JOIN "OrganizationMember" m ON m."userId" = u."id"
      WHERE LOWER(u."email") = ${email.toLowerCase()}
      ORDER BY m."createdAt" ASC
    `) as LoginRow[];

    const user = rows[0];

    // Resposta genérica para não vazar existência de conta.
    const invalid = () => fail("Credenciais inválidas", 401);

    if (!user || !user.passwordHash) return invalid();
    if (user.status === "suspended")
      return fail("Conta suspensa. Contate o administrador.", 403);

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) return invalid();

    const memberships = rows.filter((row) => row.membershipId);
    if (memberships.length === 0)
      return fail("Usuário sem organização vinculada.", 403);

    const token = await createSession({
      userId: user.id,
      userAgent: req.headers.get("user-agent"),
      ipAddress: ip,
    });
    setSessionCookie(token);

    await sql`
      UPDATE "User"
      SET "lastLoginAt" = ${new Date()}
      WHERE "id" = ${user.id}
    `;

    await sql`
      INSERT INTO "AuditLog" (
        "id",
        "organizationId",
        "userId",
        "action",
        "metadata",
        "ipAddress"
      )
      VALUES (
        ${crypto.randomUUID()},
        ${memberships[0].organizationId},
        ${user.id},
        ${"auth.login"},
        ${JSON.stringify({})}::jsonb,
        ${ip}
      )
    `;

    return ok({ id: user.id, name: user.name, email: user.email });
  } catch (err) {
    return handleError(err);
  }
}

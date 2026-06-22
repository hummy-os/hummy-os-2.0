import { cookies } from "next/headers";
import { generateToken, hashToken } from "@/lib/crypto";
import { sql } from "@/lib/db/neon";
import type { Organization, Role, User } from "@/lib/generated/prisma/client";

export const SESSION_COOKIE = "hummy_session";
const SESSION_TTL_DAYS = 7;

type CreateSessionInput = {
  userId: string;
  userAgent?: string | null;
  ipAddress?: string | null;
};

/** Cria sessão no banco e devolve o token bruto (vai para o cookie). */
export async function createSession({
  userId,
  userAgent,
  ipAddress,
}: CreateSessionInput): Promise<string> {
  const token = generateToken(32);
  const expiresAt = new Date(
    Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
  );
  await sql`
    INSERT INTO "AuthSession" (
      "id",
      "userId",
      "tokenHash",
      "userAgent",
      "ipAddress",
      "expiresAt"
    )
    VALUES (
      ${crypto.randomUUID()},
      ${userId},
      ${hashToken(token)},
      ${userAgent ?? null},
      ${ipAddress ?? null},
      ${expiresAt}
    )
  `;
  return token;
}

export function setSessionCookie(token: string) {
  cookies().set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60,
  });
}

export function clearSessionCookie() {
  cookies().delete(SESSION_COOKIE);
}

/** Invalida a sessão atual (logout) no banco e limpa o cookie. */
export async function destroyCurrentSession() {
  const token = cookies().get(SESSION_COOKIE)?.value;
  if (token) {
    await sql`
      DELETE FROM "AuthSession"
      WHERE "tokenHash" = ${hashToken(token)}
    `.catch(() => undefined);
  }
  clearSessionCookie();
}

/** Resolve a sessão atual a partir do cookie. Null se inválida/expirada. */
export async function getSessionUser() {
  const token = cookies().get(SESSION_COOKIE)?.value;
  if (!token) return null;

  type SessionRow = {
    sessionId: string;
    expiresAt: Date;
    userId: string;
    name: string;
    email: string;
    passwordHash: string | null;
    avatarUrl: string | null;
    status: User["status"];
    createdAt: Date;
    updatedAt: Date;
    lastLoginAt: Date | null;
    membershipId: string | null;
    role: Role | null;
    organizationId: string | null;
    organizationName: string | null;
    organizationSlug: string | null;
    organizationStatus: Organization["status"] | null;
  };

  const rows = (await sql`
    SELECT
      s."id" AS "sessionId",
      s."expiresAt" AS "expiresAt",
      u."id" AS "userId",
      u."name" AS "name",
      u."email" AS "email",
      u."passwordHash" AS "passwordHash",
      u."avatarUrl" AS "avatarUrl",
      u."status" AS "status",
      u."createdAt" AS "createdAt",
      u."updatedAt" AS "updatedAt",
      u."lastLoginAt" AS "lastLoginAt",
      m."id" AS "membershipId",
      m."role" AS "role",
      o."id" AS "organizationId",
      o."name" AS "organizationName",
      o."slug" AS "organizationSlug",
      o."status" AS "organizationStatus"
    FROM "AuthSession" s
    JOIN "User" u ON u."id" = s."userId"
    LEFT JOIN "OrganizationMember" m ON m."userId" = u."id"
    LEFT JOIN "Organization" o ON o."id" = m."organizationId"
    WHERE s."tokenHash" = ${hashToken(token)}
    ORDER BY m."createdAt" ASC
  `) as SessionRow[];

  const first = rows[0];
  if (!first) return null;
  if (first.expiresAt < new Date()) {
    await sql`
      DELETE FROM "AuthSession"
      WHERE "id" = ${first.sessionId}
    `.catch(() => undefined);
    return null;
  }
  if (first.status === "suspended") return null;

  return {
    id: first.userId,
    name: first.name,
    email: first.email,
    passwordHash: first.passwordHash,
    avatarUrl: first.avatarUrl,
    status: first.status,
    createdAt: first.createdAt,
    updatedAt: first.updatedAt,
    lastLoginAt: first.lastLoginAt,
    memberships: rows
      .filter((row) => row.membershipId && row.organizationId)
      .map((row) => ({
        id: row.membershipId as string,
        role: row.role as Role,
        organization: {
          id: row.organizationId as string,
          name: row.organizationName as string,
          slug: row.organizationSlug as string,
          logoUrl: null,
          status: row.organizationStatus as Organization["status"],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      })),
  };
}

import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { ok, unauthorized, forbidden, handleError } from "@/lib/http";
import { sql } from "@/lib/db/neon";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "logs:view")) return forbidden();

    const url = new URL(req.url);
    const type = url.searchParams.get("type") ?? "audit"; // audit | system | integration
    const take = Math.min(Number(url.searchParams.get("limit") ?? 100), 500);

    if (type === "system") {
      const level = url.searchParams.get("level") || null;
      const source = url.searchParams.get("source") || null;
      const logs = await sql`
        SELECT *
        FROM "SystemLog"
        WHERE "organizationId" = ${ctx.organization.id}
          AND (${level}::text IS NULL OR "level"::text = ${level})
          AND (${source}::text IS NULL OR "source" = ${source})
        ORDER BY "createdAt" DESC
        LIMIT ${take}
      `;
      return ok(logs);
    }

    if (type === "integration") {
      const provider = url.searchParams.get("provider") || null;
      const logs = await sql`
        SELECT *
        FROM "IntegrationLog"
        WHERE "organizationId" = ${ctx.organization.id}
          AND (${provider}::text IS NULL OR "provider" = ${provider})
        ORDER BY "createdAt" DESC
        LIMIT ${take}
      `;
      return ok(logs);
    }

    const userId = url.searchParams.get("userId") || null;
    const action = url.searchParams.get("action") || null;
    const logs = await sql`
      SELECT
        a.*,
        CASE
          WHEN u."id" IS NULL THEN NULL
          ELSE jsonb_build_object('name', u."name")
        END AS "user"
      FROM "AuditLog" a
      LEFT JOIN "User" u ON u."id" = a."userId"
      WHERE a."organizationId" = ${ctx.organization.id}
        AND (${userId}::text IS NULL OR a."userId" = ${userId})
        AND (${action}::text IS NULL OR a."action" = ${action})
      ORDER BY a."createdAt" DESC
      LIMIT ${take}
    `;
    return ok(logs);
  } catch (err) {
    return handleError(err);
  }
}

import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import { checkOpenClawHealth } from "@/lib/openclaw/client";
import { testOpenClawConnection } from "@/lib/openclaw/connections";
import { ensureOpenClawSchema } from "@/lib/openclaw/schema";
import { sql } from "@/lib/db/neon";

export async function POST() {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "integrations:manage")) return forbidden();
    await ensureOpenClawSchema();

    const [defaultConnection] = await sql`
      SELECT "id"
      FROM "OpenClawConnection"
      WHERE "organizationId" = ${ctx.organization.id}
        AND "isDefault" = true
      ORDER BY "createdAt" ASC
      LIMIT 1
    `;

    if (defaultConnection) {
      const result = await testOpenClawConnection(
        defaultConnection.id,
        ctx.organization.id,
      );
      if (!result) return fail("Conexão OpenClaw não encontrada", 404);
      return ok(result);
    }

    const health = await checkOpenClawHealth(ctx.organization.id);

    const status = health.healthy
      ? "connected"
      : health.configured
        ? "error"
        : "not_configured";
    await sql`
      UPDATE "Integration"
      SET "status" = ${status}::"IntegrationStatus", "lastCheckedAt" = NOW(), "updatedAt" = NOW()
      WHERE "organizationId" = ${ctx.organization.id}
        AND "type" = 'openclaw'
    `;

    return ok(health);
  } catch (err) {
    return handleError(err);
  }
}

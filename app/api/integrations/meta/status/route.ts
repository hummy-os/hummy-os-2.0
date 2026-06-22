import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { ok, unauthorized, forbidden, handleError } from "@/lib/http";
import { env } from "@/lib/env";
import { sql } from "@/lib/db/neon";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "meta:view")) return forbidden();

    const [connection] = await sql`
      SELECT *
      FROM "MetaConnection"
      WHERE "organizationId" = ${ctx.organization.id}
      LIMIT 1
    `;
    const adAccounts = connection
      ? await sql`
          SELECT "accountId", "name"
          FROM "MetaAdAccount"
          WHERE "connectionId" = ${connection.id}
          ORDER BY "name" ASC
        `
      : [];

    return ok({
      appConfigured: env.meta.configured,
      status: connection?.status ?? "not_configured",
      businessName: connection?.businessName ?? null,
      lastSyncedAt: connection?.lastSyncedAt ?? null,
      lastError: connection?.lastError ?? null,
      adAccounts,
    });
  } catch (err) {
    return handleError(err);
  }
}

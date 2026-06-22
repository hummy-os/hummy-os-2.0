import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { ok, unauthorized, forbidden, handleError } from "@/lib/http";
import { sql } from "@/lib/db/neon";

export const dynamic = "force-dynamic";

/** Retorna campanhas do cache (read-only). */
export async function GET(req: Request) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "meta:view")) return forbidden();

    const status = new URL(req.url).searchParams.get("status") || null;

    const campaigns = await sql`
      SELECT
        c.*,
        COALESCE(
          jsonb_agg(to_jsonb(i) ORDER BY i."syncedAt" DESC)
            FILTER (WHERE i."id" IS NOT NULL),
          '[]'::jsonb
        ) AS "insights"
      FROM "MetaCampaignCache" c
      JOIN "MetaAdAccount" a ON a."id" = c."adAccountId"
      JOIN "MetaConnection" mc ON mc."id" = a."connectionId"
      LEFT JOIN "MetaInsightCache" i ON i."campaignId" = c."id"
      WHERE mc."organizationId" = ${ctx.organization.id}
        AND (${status}::text IS NULL OR c."status" = ${status})
      GROUP BY c."id"
      ORDER BY c."name" ASC
    `;
    return ok(campaigns);
  } catch (err) {
    return handleError(err);
  }
}

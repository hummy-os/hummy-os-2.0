import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import { executeApproval } from "@/lib/services/approvals";
import { sql } from "@/lib/db/neon";

export async function POST(
  _req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "approvals:decide")) return forbidden();

    const [approval] = await sql`
      SELECT "id"
      FROM "ApprovalRequest"
      WHERE "id" = ${params.id}
        AND "organizationId" = ${ctx.organization.id}
      LIMIT 1
    `;
    if (!approval) return fail("Aprovação não encontrada", 404);

    try {
      const result = await executeApproval(params.id, ctx.user.id);
      return ok(result);
    } catch (err) {
      return fail(
        err instanceof Error ? err.message : "Falha na execução",
        422,
      );
    }
  } catch (err) {
    return handleError(err);
  }
}

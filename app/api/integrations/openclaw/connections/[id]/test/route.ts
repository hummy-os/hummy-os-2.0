import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import { testOpenClawConnection } from "@/lib/openclaw/connections";
import { ensureOpenClawSchema } from "@/lib/openclaw/schema";

export const dynamic = "force-dynamic";

export async function POST(
  _req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "integrations:manage")) return forbidden();
    await ensureOpenClawSchema();

    const result = await testOpenClawConnection(params.id, ctx.organization.id);
    if (!result) return fail("Conexão OpenClaw não encontrada", 404);
    return ok(result);
  } catch (err) {
    return handleError(err);
  }
}

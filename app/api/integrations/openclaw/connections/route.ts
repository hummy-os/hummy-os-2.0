import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { openClawConnectionSchema } from "@/lib/validations";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import {
  listOpenClawConnections,
  upsertOpenClawConnection,
} from "@/lib/openclaw/connections";
import { ensureOpenClawSchema } from "@/lib/openclaw/schema";
import { createAuditLog } from "@/lib/audit";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "integrations:view")) return forbidden();
    await ensureOpenClawSchema();

    return ok(await listOpenClawConnections(ctx.organization.id));
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "integrations:manage")) return forbidden();
    await ensureOpenClawSchema();

    const data = openClawConnectionSchema.parse(await req.json());
    const connection = await upsertOpenClawConnection({
      ...data,
      organizationId: ctx.organization.id,
    });

    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: data.id
        ? "openclaw_connection.updated"
        : "openclaw_connection.created",
      entityType: "openclaw_connection",
      entityId: connection?.id,
    });

    return ok(connection, { status: data.id ? 200 : 201 });
  } catch (err) {
    const friendlyError = getOpenClawConnectionError(err);
    if (friendlyError) return fail(friendlyError.message, friendlyError.status);
    return handleError(err);
  }
}

function getOpenClawConnectionError(err: unknown) {
  if (!(err instanceof Error)) return null;

  const code = (err as Error & { code?: string }).code;
  if (code === "23505") {
    return {
      status: 409,
      message: "Já existe uma conexão OpenClaw com esse nome.",
    };
  }

  if (err.message.includes("Token obrigatorio")) {
    return {
      status: 422,
      message: "Informe o token da conexão OpenClaw.",
    };
  }

  return null;
}

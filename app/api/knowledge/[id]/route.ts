import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import { sql } from "@/lib/db/neon";

export async function PATCH(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "knowledge:manage")) return forbidden();

    const [doc] = await sql`
      SELECT *
      FROM "KnowledgeDocument"
      WHERE "id" = ${params.id}
        AND "organizationId" = ${ctx.organization.id}
      LIMIT 1
    `;
    if (!doc) return fail("Documento não encontrado", 404);

    const body = await req.json();
    const [updated] = await sql`
      UPDATE "KnowledgeDocument"
      SET
        "title" = ${body.title ?? doc.title},
        "content" = ${body.content ?? doc.content},
        "category" = ${body.category ?? doc.category},
        "status" = ${body.status ?? doc.status},
        "agentId" = ${body.agentId ?? doc.agentId},
        "updatedAt" = NOW()
      WHERE "id" = ${params.id}
      RETURNING *
    `;
    return ok(updated);
  } catch (err) {
    return handleError(err);
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "knowledge:manage")) return forbidden();

    const [doc] = await sql`
      SELECT "id"
      FROM "KnowledgeDocument"
      WHERE "id" = ${params.id}
        AND "organizationId" = ${ctx.organization.id}
      LIMIT 1
    `;
    if (!doc) return fail("Documento não encontrado", 404);

    await sql`DELETE FROM "KnowledgeDocument" WHERE "id" = ${params.id}`;
    return ok({ deleted: true });
  } catch (err) {
    return handleError(err);
  }
}

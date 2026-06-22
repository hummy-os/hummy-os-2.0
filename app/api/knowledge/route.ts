import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import { createAuditLog } from "@/lib/audit";
import { sql } from "@/lib/db/neon";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "knowledge:view")) return forbidden();
    const docs = await sql`
      SELECT *
      FROM "KnowledgeDocument"
      WHERE "organizationId" = ${ctx.organization.id}
      ORDER BY "createdAt" DESC
    `;
    return ok(docs);
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "knowledge:manage")) return forbidden();

    const body = await req.json();
    if (!body.title) return fail("Título obrigatório", 422);

    const [doc] = await sql`
      INSERT INTO "KnowledgeDocument" (
        "id", "organizationId", "title", "content", "category", "agentId",
        "status", "updatedAt"
      )
      VALUES (
        ${crypto.randomUUID()}, ${ctx.organization.id}, ${body.title},
        ${body.content ?? null}, ${body.category ?? null}, ${body.agentId ?? null},
        'ready', NOW()
      )
      RETURNING *
    `;
    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: "knowledge.created",
      entityType: "knowledge_document",
      entityId: doc.id,
    });
    return ok(doc, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}

import { getCurrentUser } from "@/lib/auth/context";
import { ok, fail, unauthorized, handleError } from "@/lib/http";
import { sql } from "@/lib/db/neon";

export const dynamic = "force-dynamic";

async function loadOwned(id: string, organizationId: string, userId: string) {
  const rows = (await sql`
    SELECT "id", "title", "pinned", "agentId"
    FROM "Conversation"
    WHERE "id" = ${id}
      AND "organizationId" = ${organizationId}
      AND "userId" = ${userId}
    LIMIT 1
  `) as { id: string; title: string; pinned: boolean; agentId: string | null }[];
  return rows[0] ?? null;
}

export async function GET(
  _req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();

    const conversationRows = (await sql`
      SELECT
        c."id",
        c."title",
        c."pinned",
        c."agentId",
        c."createdAt",
        c."updatedAt",
        CASE
          WHEN a."id" IS NULL THEN NULL
          ELSE json_build_object('id', a."id", 'name', a."name", 'slug', a."slug")
        END AS "agent"
      FROM "Conversation" c
      LEFT JOIN "Agent" a ON a."id" = c."agentId"
      WHERE c."id" = ${params.id}
        AND c."organizationId" = ${ctx.organization.id}
        AND c."userId" = ${ctx.user.id}
      LIMIT 1
    `) as {
      id: string;
      title: string;
      pinned: boolean;
      agentId: string | null;
      createdAt: Date;
      updatedAt: Date;
      agent: { id: string; name: string; slug: string } | null;
    }[];
    const conversation = conversationRows[0];
    if (!conversation) return fail("Conversa não encontrada", 404);

    const messages = (await sql`
      SELECT "id", "role", "content", "createdAt", "metadata"
      FROM "Message"
      WHERE "conversationId" = ${params.id}
      ORDER BY "createdAt" ASC
      LIMIT 200
    `) as {
      id: string;
      role: string;
      content: string;
      createdAt: Date;
      metadata: unknown;
    }[];

    return ok({ ...conversation, messages });
  } catch (err) {
    return handleError(err);
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    const existing = await loadOwned(
      params.id,
      ctx.organization.id,
      ctx.user.id,
    );
    if (!existing) return fail("Conversa não encontrada", 404);

    const body = await req.json();
    const title =
      typeof body.title === "string" ? body.title : existing.title;
    const pinned =
      typeof body.pinned === "boolean" ? body.pinned : existing.pinned;
    const agentId =
      typeof body.agentId === "string" || body.agentId === null
        ? body.agentId
        : existing.agentId;

    const updatedRows = (await sql`
      UPDATE "Conversation"
      SET
        "title" = ${title},
        "pinned" = ${pinned},
        "agentId" = ${agentId},
        "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = ${params.id}
      RETURNING "id", "title", "pinned", "agentId", "updatedAt"
    `) as {
      id: string;
      title: string;
      pinned: boolean;
      agentId: string | null;
      updatedAt: Date;
    }[];
    const updated = updatedRows[0];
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
    const existing = await loadOwned(
      params.id,
      ctx.organization.id,
      ctx.user.id,
    );
    if (!existing) return fail("Conversa não encontrada", 404);

    await sql`
      DELETE FROM "Message"
      WHERE "conversationId" = ${params.id}
    `;
    await sql`
      DELETE FROM "Conversation"
      WHERE "id" = ${params.id}
    `;
    return ok({ deleted: true });
  } catch (err) {
    return handleError(err);
  }
}

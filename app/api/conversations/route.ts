import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { createConversationSchema } from "@/lib/validations";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import { canUseAgent } from "@/lib/agents/access";
import { sql } from "@/lib/db/neon";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();

    const url = new URL(req.url);
    const page = Math.max(1, parseInt(url.searchParams.get("page") ?? "1", 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(url.searchParams.get("limit") ?? "20", 10) || 20));
    const skip = (page - 1) * limit;

    const conversations = (await sql`
      SELECT
        c."id",
        c."title",
        c."pinned",
        c."agentId",
        c."updatedAt",
        CASE
          WHEN a."id" IS NULL THEN NULL
          ELSE json_build_object('name', a."name", 'slug', a."slug")
        END AS "agent"
      FROM "Conversation" c
      LEFT JOIN "Agent" a ON a."id" = c."agentId"
      WHERE c."organizationId" = ${ctx.organization.id}
        AND c."userId" = ${ctx.user.id}
      ORDER BY c."pinned" DESC, c."updatedAt" DESC
      LIMIT ${limit}
      OFFSET ${skip}
    `) as {
      id: string;
      title: string;
      pinned: boolean;
      agentId: string | null;
      updatedAt: Date;
      agent: { name: string; slug: string } | null;
    }[];

    return ok(conversations);
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "chat:use")) return forbidden();

    const { agentId, title } = createConversationSchema.parse(
      await req.json(),
    );

    let resolvedAgentId: string | null = null;
    if (agentId) {
      if (!(await canUseAgent(ctx, agentId))) {
        return fail("Você não tem acesso a este agente.", 403);
      }
      const agents = (await sql`
        SELECT "id"
        FROM "Agent"
        WHERE "id" = ${agentId}
          AND "organizationId" = ${ctx.organization.id}
        LIMIT 1
      `) as { id: string }[];
      resolvedAgentId = agents[0]?.id ?? null;
    }

    const conversationRows = (await sql`
      INSERT INTO "Conversation" (
        "id",
        "organizationId",
        "userId",
        "agentId",
        "title",
        "status",
        "pinned",
        "createdAt",
        "updatedAt"
      )
      VALUES (
        ${crypto.randomUUID()},
        ${ctx.organization.id},
        ${ctx.user.id},
        ${resolvedAgentId},
        ${title || "Nova conversa"},
        'active',
        false,
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP
      )
      RETURNING "id", "title", "pinned", "agentId", "updatedAt", "createdAt"
    `) as {
      id: string;
      title: string;
      pinned: boolean;
      agentId: string | null;
      updatedAt: Date;
      createdAt: Date;
    }[];
    const conversation = conversationRows[0];
    return ok(conversation, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}

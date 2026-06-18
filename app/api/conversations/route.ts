import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { createConversationSchema } from "@/lib/validations";
import { ok, unauthorized, forbidden, handleError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();

    const url = new URL(req.url);
    const page = Math.max(1, parseInt(url.searchParams.get("page") ?? "1", 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(url.searchParams.get("limit") ?? "20", 10) || 20));
    const skip = (page - 1) * limit;

    const [conversations, total] = await Promise.all([
      prisma.conversation.findMany({
        where: { organizationId: ctx.organization.id, userId: ctx.user.id },
        orderBy: [{ pinned: "desc" }, { updatedAt: "desc" }],
        take: limit,
        skip,
        select: {
          id: true,
          title: true,
          pinned: true,
          agentId: true,
          updatedAt: true,
          agent: { select: { name: true, slug: true } },
        },
      }),
      prisma.conversation.count({
        where: { organizationId: ctx.organization.id, userId: ctx.user.id },
      }),
    ]);

    return ok({ data: conversations, total, page, limit, pages: Math.ceil(total / limit) });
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
      const agent = await prisma.agent.findFirst({
        where: { id: agentId, organizationId: ctx.organization.id },
        select: { id: true },
      });
      resolvedAgentId = agent?.id ?? null;
    }

    const conversation = await prisma.conversation.create({
      data: {
        organizationId: ctx.organization.id,
        userId: ctx.user.id,
        agentId: resolvedAgentId,
        title: title || "Nova conversa",
      },
      select: { id: true, title: true, pinned: true, agentId: true, updatedAt: true, createdAt: true },
    });
    return ok(conversation, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}

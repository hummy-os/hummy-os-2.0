import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { sendMessageSchema } from "@/lib/validations";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import { chatComplete, type ChatMessage } from "@/lib/ai/client";
import { recordAiUsage } from "@/lib/ai/usage";
import { createSystemLog } from "@/lib/audit";
import { canUseAgent } from "@/lib/agents/access";
import { getOpenClawConnectionForAgent } from "@/lib/openclaw/connections";
import { sql } from "@/lib/db/neon";

const FAST_CHAT_PROMPT =
  "Modo rapido ativo: responda em portugues do Brasil, no maximo 2 linhas curtas. Sem introducao, sem encerramento generico e sem perguntar 'como posso ajudar'.";
const FAST_CHAT_MAX_TOKENS = 160;
const FAST_CHAT_TEMPERATURE = 0.2;

function buildFastChatPrompt(prompt?: string | null) {
  return [prompt, FAST_CHAT_PROMPT].filter(Boolean).join("\n\n");
}

export async function POST(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "chat:use")) return forbidden();

    const { content } = sendMessageSchema.parse(await req.json());

    const conversationRows = (await sql`
      SELECT
        c."id",
        c."title",
        c."agentId",
        a."systemPrompt" AS "agentSystemPrompt",
        a."modelName" AS "agentModelName",
        a."modelProvider" AS "agentModelProvider",
        a."temperature" AS "agentTemperature",
        a."maxTokens" AS "agentMaxTokens"
      FROM "Conversation" c
      LEFT JOIN "Agent" a ON a."id" = c."agentId"
      WHERE c."id" = ${params.id}
        AND c."organizationId" = ${ctx.organization.id}
        AND c."userId" = ${ctx.user.id}
      LIMIT 1
    `) as {
      id: string;
      title: string;
      agentId: string | null;
      agentSystemPrompt: string | null;
      agentModelName: string | null;
      agentModelProvider: string | null;
      agentTemperature: number | null;
      agentMaxTokens: number | null;
    }[];
    const conversation = conversationRows[0];
    if (!conversation) return fail("Conversa não encontrada", 404);
    if (
      conversation.agentId &&
      !(await canUseAgent(ctx, conversation.agentId))
    ) {
      return fail("Você não tem acesso a este agente.", 403);
    }

    const recentMessages = (await sql`
      SELECT "role", "content"
      FROM "Message"
      WHERE "conversationId" = ${conversation.id}
      ORDER BY "createdAt" DESC
      LIMIT 6
    `) as { role: string; content: string }[];

    const userMessageRows = (await sql`
      INSERT INTO "Message" (
        "id",
        "conversationId",
        "role",
        "content"
      )
      VALUES (
        ${crypto.randomUUID()},
        ${conversation.id},
        'user',
        ${content}
      )
      RETURNING "id", "role", "content", "createdAt"
    `) as {
      id: string;
      role: string;
      content: string;
      createdAt: Date;
    }[];
    const userMessage = userMessageRows[0];

    // Monta o histórico para o modelo.
    const history: ChatMessage[] = [...recentMessages]
      .reverse()
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
    history.push({ role: "user", content });

    let result;
    try {
      const openClaw = await getOpenClawConnectionForAgent(
        conversation.agentId,
        ctx.organization.id,
      );
      result = await chatComplete(history, {
        systemPrompt: buildFastChatPrompt(conversation.agentSystemPrompt),
        model: conversation.agentModelName ?? undefined,
        provider: conversation.agentModelProvider ?? undefined,
        openClaw: openClaw
          ? {
              gatewayUrl: openClaw.gatewayUrl,
              authToken: openClaw.authToken,
              agentId: openClaw.externalAgentId,
              sessionKey: `hummy:${ctx.organization.id}:${ctx.user.id}:${conversation.agentId ?? "default"}`,
            }
          : null,
        temperature: Math.min(
          conversation.agentTemperature ?? FAST_CHAT_TEMPERATURE,
          FAST_CHAT_TEMPERATURE,
        ),
        maxTokens: Math.min(
          conversation.agentMaxTokens ?? FAST_CHAT_MAX_TOKENS,
          FAST_CHAT_MAX_TOKENS,
        ),
      });
    } catch (err) {
      await createSystemLog({
        organizationId: ctx.organization.id,
        level: "error",
        source: "chat",
        message: "Falha ao gerar resposta da IA",
        metadata: { error: err instanceof Error ? err.message : "unknown" },
      });
      return fail("Falha ao gerar resposta da IA. Tente novamente.", 502);
    }

    const assistantMessageRows = (await sql`
      INSERT INTO "Message" (
        "id",
        "conversationId",
        "role",
        "content",
        "metadata"
      )
      VALUES (
        ${crypto.randomUUID()},
        ${conversation.id},
        'assistant',
        ${result.content},
        ${JSON.stringify({
          provider: result.provider,
          model: result.model,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
        })}::jsonb
      )
      RETURNING "id", "role", "content", "createdAt", "metadata"
    `) as {
      id: string;
      role: string;
      content: string;
      createdAt: Date;
      metadata: unknown;
    }[];
    const assistantMessage = assistantMessageRows[0];

    // Atualiza título com a primeira mensagem, se ainda for o padrão.
    const titleUpdate =
      conversation.title === "Nova conversa"
        ? content.slice(0, 48)
        : undefined;
    if (titleUpdate) {
      await sql`
        UPDATE "Conversation"
        SET "title" = ${titleUpdate}, "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${conversation.id}
      `;
    } else {
      await sql`
        UPDATE "Conversation"
        SET "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${conversation.id}
      `;
    }

    await recordAiUsage({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      agentId: conversation.agentId,
      provider: result.provider,
      model: result.model,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
    });

    return ok({ userMessage, assistantMessage });
  } catch (err) {
    return handleError(err);
  }
}

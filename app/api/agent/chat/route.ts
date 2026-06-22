import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { agentChatSchema } from "@/lib/validations";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import { chatComplete, type ChatMessage } from "@/lib/ai/client";
import { recordAiUsage } from "@/lib/ai/usage";
import { createSystemLog } from "@/lib/audit";
import { canUseAgent } from "@/lib/agents/access";
import { getOpenClawConnectionForAgent } from "@/lib/openclaw/connections";
import { sql } from "@/lib/db/neon";

export const dynamic = "force-dynamic";

const VOICE_CONVERSATION_TITLE = "Jarvis por voz";
const DEFAULT_JARVIS_PROMPT =
  "Voce e o Jarvis da HummyOS. Responda em portugues do Brasil, de forma direta, profissional e util para operacoes, trafego, vendas e suporte interno.";
const FAST_VOICE_PROMPT =
  "Modo voz ultrarrapido: responda em no maximo 2 linhas curtas. Sem introducao, sem contexto desnecessario. Se for acao tecnica, diga apenas o status e o proximo passo.";
const FAST_VOICE_MAX_TOKENS = 120;
const FAST_VOICE_TEMPERATURE = 0.2;

function buildVoiceSystemPrompt(prompt?: string | null) {
  return [prompt || DEFAULT_JARVIS_PROMPT, FAST_VOICE_PROMPT].join("\n\n");
}

function compactVoiceAnswer(answer: string) {
  const lines = answer
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  const compact = (lines.length ? lines.slice(0, 2).join("\n") : answer).trim();

  if (compact.length <= 260) return compact;
  return `${compact.slice(0, 257).trimEnd()}...`;
}

async function findJarvisAgent(organizationId: string) {
  const rows = await sql`
    SELECT *
    FROM "Agent"
    WHERE "organizationId" = ${organizationId}
      AND "status" = 'active'::"EntityStatus"
      AND ("slug" = 'jarvis-admin' OR "roleType" = 'admin')
    ORDER BY CASE WHEN "slug" = 'jarvis-admin' THEN 0 ELSE 1 END, "createdAt" ASC
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function GET() {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "chat:use")) return forbidden();

    const conversation = await safeLoadLatestVoiceConversation(
      ctx.organization.id,
      ctx.user.id,
    );

    return ok({ conversation });
  } catch (err) {
    await createSystemLog({
      level: "error",
      source: "voice-chat",
      message: "Erro ao carregar conversa dedicada do Jarvis",
      metadata: { error: err instanceof Error ? err.message : "unknown" },
    });
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "chat:use")) return forbidden();

    const body = agentChatSchema.parse(await req.json());
    const agent = body.agentId
      ? await safeFindAgentById(body.agentId, ctx.organization.id)
      : await safeFindJarvisAgent(ctx.organization.id);
    if (body.agentId && !agent) return fail("Agente não encontrado", 404);
    if (agent?.id && !(await canUseAgent(ctx, agent.id))) {
      return fail("Você não tem acesso a este agente.", 403);
    }

    let conversation: any = body.conversationId
      ? await safeLoadConversation(
          body.conversationId,
          ctx.organization.id,
          ctx.user.id,
        )
      : null;

    if (!conversation) {
      const rows = await safeQuery<{ id: string }>(
        "voice:latestConversation",
        sql`
        SELECT "id"
        FROM "Conversation"
        WHERE "organizationId" = ${ctx.organization.id}
          AND "userId" = ${ctx.user.id}
          AND "title" = ${VOICE_CONVERSATION_TITLE}
          AND "status" = 'active'::"ConversationStatus"
        ORDER BY "updatedAt" DESC
        LIMIT 1
      `,
      );
      conversation = rows[0]
        ? await safeLoadConversation(
            rows[0].id,
            ctx.organization.id,
            ctx.user.id,
          )
        : null;
    }

    if (!conversation) {
      const [created] = await safeQuery<any>(
        "voice:createConversation",
        sql`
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
          ${agent?.id ?? null},
          ${VOICE_CONVERSATION_TITLE},
          'active'::"ConversationStatus",
          false,
          CURRENT_TIMESTAMP,
          CURRENT_TIMESTAMP
        )
        RETURNING *
      `,
      );
      conversation = created
        ? { ...created, agent, messages: [] }
        : { id: null, agent, messages: [] };
    }

    const activeAgent = conversation.agent ?? agent;
    if (activeAgent?.id && !(await canUseAgent(ctx, activeAgent.id))) {
      return fail("Você não tem acesso a este agente.", 403);
    }
    const history: ChatMessage[] = [...conversation.messages]
      .reverse()
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      }));
    history.push({ role: "user", content: body.message });

    const [userMessage] = conversation.id
      ? await safeQuery<any>(
          "voice:createUserMessage",
          sql`
      INSERT INTO "Message" ("id", "conversationId", "role", "content", "metadata")
      VALUES (
        ${crypto.randomUUID()}, ${conversation.id}, 'user'::"MessageRole", ${body.message},
        ${JSON.stringify({
          channel: "voice",
          ...(body.sessionId ? { sessionId: body.sessionId } : {}),
        })}::jsonb
      )
      RETURNING *
    `,
        )
      : [null];

    let result;
    try {
      const openClaw = await getOpenClawConnectionForAgent(
        activeAgent?.id,
        ctx.organization.id,
      );
      result = await chatComplete(history, {
        systemPrompt: buildVoiceSystemPrompt(activeAgent?.systemPrompt),
        model: activeAgent?.modelName,
        provider: activeAgent?.modelProvider,
        openClaw: openClaw
          ? {
              gatewayUrl: openClaw.gatewayUrl,
              authToken: openClaw.authToken,
              agentId: openClaw.externalAgentId,
              sessionKey: `hummy:voice:${ctx.organization.id}:${ctx.user.id}:${activeAgent?.id ?? "default"}`,
            }
          : null,
        temperature: Math.min(
          activeAgent?.temperature ?? FAST_VOICE_TEMPERATURE,
          FAST_VOICE_TEMPERATURE,
        ),
        maxTokens: Math.min(
          activeAgent?.maxTokens ?? FAST_VOICE_MAX_TOKENS,
          FAST_VOICE_MAX_TOKENS,
        ),
      });
      result = { ...result, content: compactVoiceAnswer(result.content) };
    } catch (err) {
      await createSystemLog({
        organizationId: ctx.organization.id,
        level: "error",
        source: "voice-chat",
        message: "Falha ao gerar resposta de voz da IA",
        metadata: { error: err instanceof Error ? err.message : "unknown" },
      });
      return fail("Falha ao gerar resposta da IA. Tente novamente.", 502);
    }

    const [assistantMessage] = conversation.id
      ? await safeQuery<any>(
          "voice:createAssistantMessage",
          sql`
      INSERT INTO "Message" ("id", "conversationId", "role", "content", "metadata")
      VALUES (
        ${crypto.randomUUID()}, ${conversation.id}, 'assistant'::"MessageRole", ${result.content},
        ${JSON.stringify({
          channel: "voice",
          provider: result.provider,
          model: result.model,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
        })}::jsonb
      )
      RETURNING *
    `,
        )
      : [null];

    if (conversation.id && !conversation.agentId && activeAgent?.id) {
      await safeQuery(
        "voice:updateConversationAgent",
        sql`
        UPDATE "Conversation"
        SET "agentId" = ${activeAgent.id}, "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${conversation.id}
      `,
      );
    } else if (conversation.id) {
      await safeQuery(
        "voice:updateConversation",
        sql`
        UPDATE "Conversation"
        SET "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${conversation.id}
      `,
      );
    }

    await recordAiUsage({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      agentId: activeAgent?.id,
      provider: result.provider,
      model: result.model,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
    });

    return ok({
      answer: result.content,
      content: result.content,
      conversationId: conversation.id ?? null,
      userMessage,
      assistantMessage,
    });
  } catch (err) {
    await createSystemLog({
      level: "error",
      source: "voice-chat",
      message: "Erro inesperado no endpoint de voz",
      metadata: { error: err instanceof Error ? err.message : "unknown" },
    });
    return handleError(err);
  }
}

async function safeLoadLatestVoiceConversation(
  organizationId: string,
  userId: string,
) {
  try {
    const rows = await sql`
      SELECT "id"
      FROM "Conversation"
      WHERE "organizationId" = ${organizationId}
        AND "userId" = ${userId}
        AND "title" = ${VOICE_CONVERSATION_TITLE}
        AND "status" = 'active'::"ConversationStatus"
      ORDER BY "updatedAt" DESC
      LIMIT 1
    `;
    const id = rows[0]?.id;
    if (!id) return null;

    return await loadConversationWithMessages(id, organizationId, userId);
  } catch (err) {
    await createSystemLog({
      organizationId,
      level: "error",
      source: "voice-chat",
      message: "Falha ao carregar conversa dedicada do Jarvis",
      metadata: { error: err instanceof Error ? err.message : "unknown" },
    });
    return null;
  }
}

async function safeFindJarvisAgent(organizationId: string) {
  try {
    return await findJarvisAgent(organizationId);
  } catch (err) {
    await createSystemLog({
      organizationId,
      level: "error",
      source: "voice-chat",
      message: "Falha ao buscar agente Jarvis",
      metadata: { error: err instanceof Error ? err.message : "unknown" },
    });
    return null;
  }
}

async function safeFindAgentById(id: string, organizationId: string) {
  try {
    const rows = await sql`
      SELECT *
      FROM "Agent"
      WHERE "id" = ${id}
        AND "organizationId" = ${organizationId}
        AND "status" = 'active'::"EntityStatus"
      LIMIT 1
    `;
    return rows[0] ?? null;
  } catch (err) {
    await createSystemLog({
      organizationId,
      level: "error",
      source: "voice-chat",
      message: "Falha ao buscar agente por id",
      metadata: { error: err instanceof Error ? err.message : "unknown" },
    });
    return null;
  }
}

async function safeLoadConversation(
  id: string,
  organizationId: string,
  userId: string,
) {
  try {
    return await loadConversation(id, organizationId, userId);
  } catch (err) {
    await createSystemLog({
      organizationId,
      level: "error",
      source: "voice-chat",
      message: "Falha ao carregar conversa de voz",
      metadata: { error: err instanceof Error ? err.message : "unknown" },
    });
    return null;
  }
}

async function safeQuery<T = any>(label: string, query: Promise<T[]>) {
  try {
    return await query;
  } catch (err) {
    console.error(`[voice-chat] ${label}`, err);
    return [];
  }
}

async function loadConversation(
  id: string,
  organizationId: string,
  userId: string,
) {
  const rows = await sql`
    SELECT
      c.*,
      CASE
        WHEN a."id" IS NULL THEN NULL
        ELSE to_jsonb(a)
      END AS "agent"
    FROM "Conversation" c
    LEFT JOIN "Agent" a ON a."id" = c."agentId"
    WHERE c."id" = ${id}
      AND c."organizationId" = ${organizationId}
      AND c."userId" = ${userId}
    LIMIT 1
  `;
  const conversation = rows[0];
  if (!conversation) return null;
  const messages = await sql`
    SELECT *
    FROM "Message"
    WHERE "conversationId" = ${id}
    ORDER BY "createdAt" DESC
    LIMIT 6
  `;
  return { ...conversation, messages };
}

async function loadConversationWithMessages(
  id: string,
  organizationId: string,
  userId: string,
) {
  const rows = await sql`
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
    WHERE c."id" = ${id}
      AND c."organizationId" = ${organizationId}
      AND c."userId" = ${userId}
    LIMIT 1
  `;
  const conversation = rows[0];
  if (!conversation) return null;

  const messages = await sql`
    SELECT "id", "role", "content", "createdAt", "metadata"
    FROM "Message"
    WHERE "conversationId" = ${id}
    ORDER BY "createdAt" ASC
    LIMIT 200
  `;

  return { ...conversation, messages };
}

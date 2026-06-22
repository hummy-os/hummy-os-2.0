import "server-only";

import { env } from "@/lib/env";
import { estimateTokens } from "./cost";

export type ChatMessage = {
  role: "user" | "assistant" | "system";
  content: string;
};

export type ChatResult = {
  content: string;
  inputTokens: number;
  outputTokens: number;
  provider: string;
  model: string;
};

type ChatOptions = {
  systemPrompt?: string;
  model?: string;
  provider?: string;
  temperature?: number;
  maxTokens?: number;
  openClaw?: {
    gatewayUrl: string;
    authToken: string;
    agentId?: string | null;
    sessionKey?: string;
  } | null;
};

const OPENCLAW_FAST_DIRECTIVES = [
  "/think off",
  "/fast on",
  "/reasoning off",
  "/verbose off",
];

const OPENCLAW_FAST_INSTRUCTIONS = [
  "Voce e o Jarvis da HummyOS.",
  "Responda em portugues do Brasil.",
  "Seja extremamente direto, rapido e util.",
  "Use no maximo 2 linhas por padrao.",
  "Sem introducao e sem enrolar.",
  "Nao finalize com perguntas genericas como 'Como posso ajudar?'.",
  "Se for tecnico, de o proximo passo pratico.",
].join(" ");

const OPENCLAW_MAX_OUTPUT_TOKENS = 180;
const OPENCLAW_MAX_HISTORY_MESSAGES = 6;
const OPENCLAW_MAX_MESSAGE_CHARS = 1400;
const OPENCLAW_MAX_INSTRUCTION_CHARS = 900;

function truncateForModel(text: string, maxChars: number) {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}...`;
}

/**
 * Cliente de IA unificado.
 * Prioridade:
 * 1. OpenClaw Gateway, se as variaveis do OpenClaw existirem
 * 2. Anthropic
 * 3. OpenAI
 * 4. Fallback local
 */
export async function chatComplete(
  messages: ChatMessage[],
  opts: ChatOptions = {},
): Promise<ChatResult> {
  const provider = opts.provider ?? env.ai.provider;
  const failures: string[] = [];

  if (isOpenClawConfigured(opts.openClaw)) {
    try {
      return await callOpenClaw(messages, opts);
    } catch (err) {
      failures.push(formatProviderError("openclaw", err));
    }
  }

  const providers =
    provider === "openai" ? ["openai", "anthropic"] : ["anthropic", "openai"];

  for (const candidate of providers) {
    try {
      if (candidate === "anthropic" && env.ai.anthropicKey) {
        return await callAnthropic(messages, {
          ...opts,
          model: getModelForProvider("anthropic", opts.model),
        });
      }

      if (candidate === "openai" && env.ai.openaiKey) {
        return await callOpenAI(messages, {
          ...opts,
          model: getModelForProvider("openai", opts.model),
        });
      }
    } catch (err) {
      failures.push(formatProviderError(candidate, err));
    }
  }

  return localFallback(
    messages,
    getModelForProvider(provider, opts.model),
    failures.length ? `${provider}:fallback` : provider,
    failures.length > 0,
  );
}

function getModelForProvider(provider: string, model?: string) {
  if (provider === "openai") {
    return model?.startsWith("gpt-") ? model : "gpt-4o-mini";
  }

  if (provider === "anthropic") {
    return model?.startsWith("claude-") ? model : "claude-opus-4-8";
  }

  return model ?? "openclaw";
}

function formatProviderError(provider: string, err: unknown) {
  const message = err instanceof Error ? err.message : "unknown";
  return `${provider}: ${message.slice(0, 180)}`;
}

async function callOpenClaw(
  messages: ChatMessage[],
  opts: ChatOptions = {},
): Promise<ChatResult> {
  const gatewayUrl = getOpenClawUrl(opts.openClaw);
  const gatewayToken = getOpenClawToken(opts.openClaw);
  const agentId = getOpenClawAgentId(opts.openClaw);

  if (!gatewayUrl || !gatewayToken) {
    throw new Error("OpenClaw nao configurado no ambiente.");
  }

  const systemMessages = [
    opts.systemPrompt,
    ...messages.filter((m) => m.role === "system").map((m) => m.content),
  ]
    .filter(Boolean)
    .map((text) =>
      truncateForModel(String(text), OPENCLAW_MAX_INSTRUCTION_CHARS),
    );

  const conversation = messages
    .filter((m) => m.role !== "system")
    .slice(-OPENCLAW_MAX_HISTORY_MESSAGES)
    .map((m) => {
      const label =
        m.role === "user"
          ? "Usuario"
          : m.role === "assistant"
            ? "Assistente"
            : "Sistema";

      return `${label}: ${truncateForModel(m.content, OPENCLAW_MAX_MESSAGE_CHARS)}`;
    })
    .join("\n\n");

  const instructions = [
    OPENCLAW_FAST_INSTRUCTIONS,
    systemMessages.length
      ? `Contexto fixo resumido, se for relevante:\n${systemMessages.join("\n\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const input = [...OPENCLAW_FAST_DIRECTIVES, "", conversation].join("\n");
  const stableUser = opts.openClaw?.sessionKey ?? "hummy:dashboard:main";
  const maxOutputTokens = Math.min(
    opts.maxTokens ?? OPENCLAW_MAX_OUTPUT_TOKENS,
    OPENCLAW_MAX_OUTPUT_TOKENS,
  );
  const temperature = Math.min(opts.temperature ?? 0.3, 0.3);

  const res = await fetch(`${gatewayUrl}/v1/responses`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${gatewayToken}`,
      "Content-Type": "application/json",
      "ngrok-skip-browser-warning": "true",
      "x-openclaw-agent-id": agentId,
      "x-openclaw-session-key": stableUser,
    },
    body: JSON.stringify({
      model: "openclaw",
      instructions,
      input,
      user: stableUser,
      max_output_tokens: maxOutputTokens,
      temperature,
    }),
  });

  const data = await res.json().catch(async () => ({
    error: { message: await res.text().catch(() => "Resposta invalida") },
  }));

  if (!res.ok || data.status === "failed") {
    throw new Error(
      data?.error?.message || data?.error?.code || "Erro ao chamar o OpenClaw",
    );
  }

  const content = extractOpenClawText(data);

  if (!content.trim()) {
    throw new Error("OpenClaw retornou uma resposta vazia.");
  }

  return {
    content,
    inputTokens:
      data.usage?.input_tokens ?? estimateTokens(`${instructions}\n${input}`),
    outputTokens: data.usage?.output_tokens ?? estimateTokens(content),
    provider: "openclaw",
    model: data.model ?? "openclaw",
  };
}

async function callAnthropic(
  messages: ChatMessage[],
  opts: ChatOptions & { model: string },
): Promise<ChatResult> {
  const body: Record<string, unknown> = {
    model: opts.model,
    max_tokens: opts.maxTokens ?? 350,
    system: opts.systemPrompt,
    messages: messages
      .filter((m) => m.role !== "system")
      .slice(-OPENCLAW_MAX_HISTORY_MESSAGES)
      .map((m) => ({
        role: m.role,
        content: truncateForModel(m.content, OPENCLAW_MAX_MESSAGE_CHARS),
      })),
  };

  if (shouldSendAnthropicTemperature(opts.model, opts.temperature)) {
    body.temperature = opts.temperature;
  }

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env.ai.anthropicKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Anthropic API ${res.status}: ${text.slice(0, 200)}`);
  }

  const data = await res.json();
  const content =
    data.content?.map((c: { text?: string }) => c.text).join("") ?? "";

  if (!content.trim()) {
    throw new Error("Anthropic retornou uma resposta vazia.");
  }

  return {
    content,
    inputTokens: data.usage?.input_tokens ?? 0,
    outputTokens: data.usage?.output_tokens ?? 0,
    provider: "anthropic",
    model: opts.model,
  };
}

async function callOpenAI(
  messages: ChatMessage[],
  opts: ChatOptions & { model: string },
): Promise<ChatResult> {
  const compactMessages = messages
    .slice(-OPENCLAW_MAX_HISTORY_MESSAGES)
    .map((m) => ({
      role: m.role,
      content: truncateForModel(m.content, OPENCLAW_MAX_MESSAGE_CHARS),
    }));
  const finalMessages = opts.systemPrompt
    ? [{ role: "system", content: opts.systemPrompt }, ...compactMessages]
    : compactMessages;

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${env.ai.openaiKey}`,
    },
    body: JSON.stringify({
      model: opts.model,
      temperature: opts.temperature ?? 0.3,
      max_tokens: opts.maxTokens ?? 350,
      messages: finalMessages,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`OpenAI API ${res.status}: ${text.slice(0, 200)}`);
  }

  const data = await res.json();
  const content = data.choices?.[0]?.message?.content ?? "";

  if (!content.trim()) {
    throw new Error("OpenAI retornou uma resposta vazia.");
  }

  return {
    content,
    inputTokens: data.usage?.prompt_tokens ?? 0,
    outputTokens: data.usage?.completion_tokens ?? 0,
    provider: "openai",
    model: opts.model,
  };
}

function getOpenClawUrl(openClaw?: ChatOptions["openClaw"]) {
  if (openClaw?.gatewayUrl) return openClaw.gatewayUrl.replace(/\/$/, "");
  return (
    process.env.OPENCLAW_GATEWAY_URL ||
    process.env.OPENCLAW_BASE_URL ||
    ""
  ).replace(/\/$/, "");
}

function getOpenClawToken(openClaw?: ChatOptions["openClaw"]) {
  if (openClaw?.authToken) return openClaw.authToken;
  return (
    process.env.OPENCLAW_GATEWAY_TOKEN || process.env.OPENCLAW_AUTH_TOKEN || ""
  );
}

function getOpenClawAgentId(openClaw?: ChatOptions["openClaw"]) {
  if (openClaw?.agentId) return openClaw.agentId;
  return (
    process.env.OPENCLAW_AGENT_ID ||
    process.env.OPENCLAW_DEFAULT_AGENT_ID ||
    "main"
  );
}

function isOpenClawConfigured(openClaw?: ChatOptions["openClaw"]) {
  return Boolean(getOpenClawUrl(openClaw) && getOpenClawToken(openClaw));
}

function extractOpenClawText(data: any) {
  if (typeof data.output_text === "string" && data.output_text) {
    return data.output_text;
  }

  const output = Array.isArray(data.output) ? data.output : [];
  return output
    .flatMap((item: { content?: unknown }) =>
      Array.isArray(item.content) ? item.content : [],
    )
    .map((content: { type?: string; text?: string }) => {
      if (content.type === "output_text" && content.text) return content.text;
      return content.text ?? "";
    })
    .filter(Boolean)
    .join("\n")
    .trim();
}

function shouldSendAnthropicTemperature(model: string, temperature?: number) {
  if (temperature === undefined) return false;
  if (/^claude-opus-4-[78](?:$|-)/.test(model)) return false;
  return true;
}

/** Modo local: resposta util sem chamar API externa. */
function localFallback(
  messages: ChatMessage[],
  model: string,
  provider: string,
  hadProviderFailure = false,
): ChatResult {
  const last = [...messages].reverse().find((m) => m.role === "user");

  const content = [
    "Estou em modo local.",
    hadProviderFailure
      ? "A resposta avancada nao esta disponivel agora, mas recebi seu comando."
      : "A configuracao de IA do ambiente nao esta disponivel agora.",
    last
      ? `Comando recebido: "${last.content.slice(0, 280)}".`
      : "Pronto para ajudar a equipe Hummy.",
  ].join("\n");

  const inputTokens = estimateTokens(messages.map((m) => m.content).join(" "));

  return {
    content,
    inputTokens,
    outputTokens: estimateTokens(content),
    provider: `${provider}:local`,
    model,
  };
}

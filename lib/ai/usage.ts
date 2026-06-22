import { sql } from "@/lib/db/neon";
import { estimateCost } from "./cost";

export async function recordAiUsage(input: {
  organizationId: string;
  userId?: string | null;
  agentId?: string | null;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
}) {
  const total = input.inputTokens + input.outputTokens;
  const { usd, brl } = estimateCost(
    input.model,
    input.inputTokens,
    input.outputTokens,
  );
  try {
    await sql`
      INSERT INTO "AiUsageRecord" (
        "id",
        "organizationId",
        "userId",
        "agentId",
        "provider",
        "model",
        "inputTokens",
        "outputTokens",
        "totalTokens",
        "estimatedCostUsd",
        "estimatedCostBrl"
      )
      VALUES (
        ${crypto.randomUUID()},
        ${input.organizationId},
        ${input.userId ?? null},
        ${input.agentId ?? null},
        ${input.provider},
        ${input.model},
        ${input.inputTokens},
        ${input.outputTokens},
        ${total},
        ${usd.toFixed(6)},
        ${brl.toFixed(6)}
      )
    `;
  } catch (err) {
    console.error("[aiUsage] falha ao registrar uso", err);
  }

  return { total, usd, brl };
}

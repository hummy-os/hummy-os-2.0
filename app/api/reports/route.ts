import type { ReportType } from "@/lib/generated/prisma/client";
import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { ok, unauthorized, forbidden, handleError } from "@/lib/http";
import { chatComplete } from "@/lib/ai/client";
import { recordAiUsage } from "@/lib/ai/usage";
import { getDashboardMetrics } from "@/lib/services/dashboard";
import { createAuditLog } from "@/lib/audit";
import { sql } from "@/lib/db/neon";

export const dynamic = "force-dynamic";

const VALID_TYPES: ReportType[] = [
  "daily",
  "weekly",
  "traffic",
  "sales",
  "leads",
  "ai",
  "tasks",
  "custom",
];

export async function GET() {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "reports:view")) return forbidden();
    const reports = await sql`
      SELECT *
      FROM "Report"
      WHERE "organizationId" = ${ctx.organization.id}
      ORDER BY "createdAt" DESC
      LIMIT 50
    `;
    return ok(reports);
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "reports:create")) return forbidden();

    const body = await req.json().catch(() => ({}));
    const type: ReportType = VALID_TYPES.includes(body.type)
      ? body.type
      : "daily";

    const [analista] = await sql`
      SELECT *
      FROM "Agent"
      WHERE "organizationId" = ${ctx.organization.id}
        AND "roleType" = 'analista'
      ORDER BY "createdAt" ASC
      LIMIT 1
    `;
    const metrics = await getDashboardMetrics(ctx.organization.id);

    const dataSummary = {
      vendasHoje: metrics.salesToday,
      leadsHoje: metrics.leadsToday,
      gastoTrafego: metrics.spendToday,
      cpa: metrics.cpa,
      roas: metrics.roas,
      campanhasAtivas: metrics.activeCampaigns,
      tarefasPendentes: metrics.pendingTasks,
      aprovacoesPendentes: metrics.pendingApprovals,
      custoIAmes: metrics.aiCostMonthBrl,
    };

    const prompt = `Gere um relatório ${type} objetivo para a equipe da Hummy com base nestes dados (JSON): ${JSON.stringify(
      dataSummary,
    )}. Inclua: resumo executivo, destaques, pontos de atenção e próximos passos. Seja conciso e prático.`;

    const result = await chatComplete([{ role: "user", content: prompt }], {
      systemPrompt: analista?.systemPrompt,
      model: analista?.modelName,
      provider: analista?.modelProvider,
    });

    await recordAiUsage({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      agentId: analista?.id,
      provider: result.provider,
      model: result.model,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
    });

    const [report] = await sql`
      INSERT INTO "Report" (
        "id", "organizationId", "type", "title", "content", "data",
        "createdByAgentId"
      )
      VALUES (
        ${crypto.randomUUID()}, ${ctx.organization.id}, ${type},
        ${`Relatório ${type} - ${new Date().toLocaleDateString("pt-BR")}`},
        ${result.content}, ${JSON.stringify(dataSummary)}::jsonb,
        ${analista?.id ?? null}
      )
      RETURNING *
    `;

    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: "report.generated",
      entityType: "report",
      entityId: report.id,
      metadata: { type },
    });

    return ok(report, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}

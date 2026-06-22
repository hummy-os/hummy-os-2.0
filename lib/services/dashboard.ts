import { sql } from "@/lib/db/neon";

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function startOfMonth() {
  const d = new Date();
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d;
}

function toNumber(value: unknown) {
  return Number(value ?? 0);
}

async function safeRows<T>(
  label: string,
  query: unknown,
  fallback: T[] = [],
): Promise<T[]> {
  try {
    return await (query as Promise<T[]>);
  } catch (err) {
    console.error(`[dashboard] ${label} query failed`, err);
    return fallback;
  }
}

export type DashboardMetrics = Awaited<ReturnType<typeof getDashboardMetrics>>;

/** Agrega as métricas do dashboard, todas escopadas por organização. */
export async function getDashboardMetrics(organizationId: string) {
  const today = startOfToday();
  const monthStart = startOfMonth();

  const [
    salesTodayRows,
    leadsTodayRows,
    insightsTodayRows,
    activeCampaignRows,
    pendingRecommendations,
    pendingTasksRows,
    pendingApprovalsRows,
    recentConversationRows,
    criticalLogs,
    integrations,
    usageTodayRows,
    usageMonthRows,
  ] = await Promise.all([
    safeRows<{ amount: unknown; count: unknown }>("salesToday", sql`
      SELECT
        COALESCE(SUM("amount"), 0) AS "amount",
        COUNT(*) AS "count"
      FROM "Sale"
      WHERE "organizationId" = ${organizationId}
        AND "createdAt" >= ${today}
        AND "status" = 'paid'
    `),
    safeRows<{ count: unknown }>("leadsToday", sql`
      SELECT COUNT(*) AS "count"
      FROM "Lead"
      WHERE "organizationId" = ${organizationId}
        AND "createdAt" >= ${today}
    `),
    safeRows<{ spend: unknown; conversions: unknown }>("insightsToday", sql`
      SELECT
        COALESCE(SUM(i."spend"), 0) AS "spend",
        COALESCE(SUM(i."conversions"), 0) AS "conversions"
      FROM "MetaInsightCache" i
      JOIN "MetaCampaignCache" c ON c."id" = i."campaignId"
      JOIN "MetaAdAccount" a ON a."id" = c."adAccountId"
      JOIN "MetaConnection" mc ON mc."id" = a."connectionId"
      WHERE mc."organizationId" = ${organizationId}
        AND i."dateStart" >= ${today}
    `),
    safeRows<{ count: unknown }>("activeCampaigns", sql`
      SELECT COUNT(*) AS "count"
      FROM "MetaCampaignCache" c
      JOIN "MetaAdAccount" a ON a."id" = c."adAccountId"
      JOIN "MetaConnection" mc ON mc."id" = a."connectionId"
      WHERE mc."organizationId" = ${organizationId}
        AND c."status" = 'ACTIVE'
    `),
    safeRows<{
      id: string;
      title: string;
      description: string;
      severity: string;
      createdAt: Date;
    }>("pendingRecommendations", sql`
      SELECT "id", "title", "description", "severity", "createdAt"
      FROM "AiRecommendation"
      WHERE "organizationId" = ${organizationId}
        AND "status" = 'pending'
      ORDER BY "createdAt" DESC
      LIMIT 5
    `),
    safeRows<{ count: unknown }>("pendingTasks", sql`
      SELECT COUNT(*) AS "count"
      FROM "Task"
      WHERE "organizationId" = ${organizationId}
        AND "status" IN ('pending', 'in_progress', 'waiting_approval')
    `),
    safeRows<{ count: unknown }>("pendingApprovals", sql`
      SELECT COUNT(*) AS "count"
      FROM "ApprovalRequest"
      WHERE "organizationId" = ${organizationId}
        AND "status" = 'pending'
    `),
    safeRows<{
      id: string;
      title: string;
      updatedAt: Date;
      agentName: string | null;
    }>("recentConversations", sql`
      SELECT
        c."id",
        c."title",
        c."updatedAt",
        a."name" AS "agentName"
      FROM "Conversation" c
      LEFT JOIN "Agent" a ON a."id" = c."agentId"
      WHERE c."organizationId" = ${organizationId}
      ORDER BY c."updatedAt" DESC
      LIMIT 5
    `),
    safeRows<{
      id: string;
      message: string;
      source: string;
      level: string;
      createdAt: Date;
    }>("criticalLogs", sql`
      SELECT "id", "message", "source", "level", "createdAt"
      FROM "SystemLog"
      WHERE "organizationId" = ${organizationId}
        AND "level" IN ('error', 'critical')
      ORDER BY "createdAt" DESC
      LIMIT 5
    `),
    safeRows<{ id: string; name: string; status: string }>("integrations", sql`
      SELECT "id", "name", "status"
      FROM "Integration"
      WHERE "organizationId" = ${organizationId}
      ORDER BY "name" ASC
    `),
    safeRows<{ totalTokens: unknown; estimatedCostBrl: unknown }>("usageToday", sql`
      SELECT
        COALESCE(SUM("totalTokens"), 0) AS "totalTokens",
        COALESCE(SUM("estimatedCostBrl"), 0) AS "estimatedCostBrl"
      FROM "AiUsageRecord"
      WHERE "organizationId" = ${organizationId}
        AND "createdAt" >= ${today}
    `),
    safeRows<{ estimatedCostBrl: unknown; estimatedCostUsd: unknown }>("usageMonth", sql`
      SELECT
        COALESCE(SUM("estimatedCostBrl"), 0) AS "estimatedCostBrl",
        COALESCE(SUM("estimatedCostUsd"), 0) AS "estimatedCostUsd"
      FROM "AiUsageRecord"
      WHERE "organizationId" = ${organizationId}
        AND "createdAt" >= ${monthStart}
    `),
  ]);

  const salesToday = salesTodayRows[0] ?? { amount: 0, count: 0 };
  const insightsToday = insightsTodayRows[0] ?? { spend: 0, conversions: 0 };
  const usageToday = usageTodayRows[0] ?? {
    totalTokens: 0,
    estimatedCostBrl: 0,
  };
  const usageMonth = usageMonthRows[0] ?? {
    estimatedCostBrl: 0,
    estimatedCostUsd: 0,
  };

  const spendToday = toNumber(insightsToday.spend);
  const conversionsToday = toNumber(insightsToday.conversions);
  const salesAmountToday = toNumber(salesToday.amount);

  const cpa = conversionsToday > 0 ? spendToday / conversionsToday : null;
  const roas = spendToday > 0 ? salesAmountToday / spendToday : null;

  return {
    salesToday: salesAmountToday,
    salesCountToday: toNumber(salesToday.count),
    leadsToday: toNumber(leadsTodayRows[0]?.count),
    spendToday,
    cpa,
    roas,
    activeCampaigns: toNumber(activeCampaignRows[0]?.count),
    pendingRecommendations,
    pendingTasks: toNumber(pendingTasksRows[0]?.count),
    pendingApprovals: toNumber(pendingApprovalsRows[0]?.count),
    recentConversations: recentConversationRows.map((conversation) => ({
      id: conversation.id,
      title: conversation.title,
      updatedAt: conversation.updatedAt,
      agent: conversation.agentName ? { name: conversation.agentName } : null,
    })),
    criticalLogs,
    integrations,
    aiTokensToday: toNumber(usageToday.totalTokens),
    aiCostTodayBrl: toNumber(usageToday.estimatedCostBrl),
    aiCostMonthBrl: toNumber(usageMonth.estimatedCostBrl),
    aiCostMonthUsd: toNumber(usageMonth.estimatedCostUsd),
  };
}

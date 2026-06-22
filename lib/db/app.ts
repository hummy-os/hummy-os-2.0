import { sql } from "@/lib/db/neon";

export async function safeQuery<T = any>(
  label: string,
  query: Promise<unknown[]>,
  fallback: T[] = [],
): Promise<T[]> {
  try {
    return (await query) as T[];
  } catch (error) {
    console.error(`[db:${label}] query failed`, error);
    return fallback;
  }
}

export function toNumber(value: unknown) {
  return Number(value ?? 0);
}

export function startOfToday() {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
}

export function startOfMonth() {
  const date = new Date();
  date.setDate(1);
  date.setHours(0, 0, 0, 0);
  return date;
}

export async function getTasksForOrg(organizationId: string) {
  return safeQuery("tasks:list", sql`
    SELECT
      t."id",
      t."title",
      t."description",
      t."status",
      t."priority",
      t."createdAt",
      t."updatedAt",
      t."createdByUserId",
      t."assignedToUserId",
      CASE
        WHEN u."id" IS NULL THEN NULL
        ELSE jsonb_build_object('id', u."id", 'name', u."name")
      END AS "assignedTo"
    FROM "Task" t
    LEFT JOIN "User" u ON u."id" = t."assignedToUserId"
    WHERE t."organizationId" = ${organizationId}
    ORDER BY t."createdAt" DESC
    LIMIT 100
  `);
}

export async function getOrgMembersForSelect(organizationId: string) {
  return safeQuery<{ id: string; name: string }>("members:select", sql`
    SELECT u."id", u."name"
    FROM "OrganizationMember" m
    JOIN "User" u ON u."id" = m."userId"
    WHERE m."organizationId" = ${organizationId}
    ORDER BY u."name" ASC
  `);
}

export async function getLeadsForOrg(organizationId: string) {
  return safeQuery("leads:list", sql`
    SELECT
      l."id",
      l."name",
      l."email",
      l."phone",
      l."status",
      l."createdAt",
      CASE
        WHEN u."id" IS NULL THEN NULL
        ELSE jsonb_build_object('name', u."name")
      END AS "assignedTo"
    FROM "Lead" l
    LEFT JOIN "User" u ON u."id" = l."assignedToUserId"
    WHERE l."organizationId" = ${organizationId}
    ORDER BY l."createdAt" DESC
    LIMIT 100
  `);
}

export async function getSalesPageData(organizationId: string) {
  const today = startOfToday();
  const monthStart = startOfMonth();
  const [sales, todayAgg, monthAgg] = await Promise.all([
    safeQuery("sales:list", sql`
      SELECT *
      FROM "Sale"
      WHERE "organizationId" = ${organizationId}
      ORDER BY "createdAt" DESC
      LIMIT 200
    `),
    safeQuery<{ amount: unknown; count: unknown }>("sales:today", sql`
      SELECT COALESCE(SUM("amount"), 0) AS "amount", COUNT(*) AS "count"
      FROM "Sale"
      WHERE "organizationId" = ${organizationId}
        AND "createdAt" >= ${today}
        AND "status" = 'paid'
    `),
    safeQuery<{ amount: unknown; count: unknown }>("sales:month", sql`
      SELECT COALESCE(SUM("amount"), 0) AS "amount", COUNT(*) AS "count"
      FROM "Sale"
      WHERE "organizationId" = ${organizationId}
        AND "createdAt" >= ${monthStart}
        AND "status" = 'paid'
    `),
  ]);

  return {
    sales,
    todayAgg: todayAgg[0] ?? { amount: 0, count: 0 },
    monthAgg: monthAgg[0] ?? { amount: 0, count: 0 },
  };
}

export async function getAgentsForOrg(organizationId: string) {
  return safeQuery("agents:list", sql`
    SELECT
      a."id",
      a."name",
      a."slug",
      a."description",
      a."status",
      a."modelName",
      a."modelProvider",
      a."roleType",
      a."avatarUrl",
      a."accessMode",
      a."openClawConnectionId",
      oc."name" AS "openClawConnectionName",
      a."createdAt"
    FROM "Agent" a
    LEFT JOIN "OpenClawConnection" oc ON oc."id" = a."openClawConnectionId"
    WHERE a."organizationId" = ${organizationId}
    ORDER BY a."name" ASC
  `);
}

export async function getAgentForOrg(id: string, organizationId: string) {
  const rows = await safeQuery("agents:detail", sql`
    SELECT
      a.*,
      oc."name" AS "openClawConnectionName",
      COALESCE(
        json_agg(
          json_build_object(
            'userId', g."userId",
            'canUse', g."canUse",
            'canManage', g."canManage"
          )
        ) FILTER (WHERE g."id" IS NOT NULL),
        '[]'
      ) AS "accessGrants"
    FROM "Agent" a
    LEFT JOIN "OpenClawConnection" oc ON oc."id" = a."openClawConnectionId"
    LEFT JOIN "AgentAccessGrant" g ON g."agentId" = a."id"
    WHERE a."id" = ${id}
      AND a."organizationId" = ${organizationId}
    GROUP BY a."id", oc."name"
    LIMIT 1
  `);
  return rows[0] ?? null;
}

export async function getApprovalsForOrg(organizationId: string) {
  const approvals = await safeQuery<{
    id: string;
    title: string;
    description: string | null;
    actionType: string;
    riskLevel: string;
    status: string;
    createdAt: Date;
    updatedAt: Date;
    requestedByName: string | null;
  }>("approvals:list", sql`
    SELECT
      a."id",
      a."title",
      a."description",
      a."actionType",
      a."riskLevel",
      a."status",
      a."createdAt",
      a."updatedAt",
      u."name" AS "requestedByName"
    FROM "ApprovalRequest" a
    LEFT JOIN "User" u ON u."id" = a."requestedByUserId"
    WHERE a."organizationId" = ${organizationId}
    ORDER BY a."createdAt" DESC
    LIMIT 50
  `);

  if (approvals.length === 0) return [];
  const events = await safeQuery<{
    id: string;
    approvalId: string;
    userId: string | null;
    type: string;
    message: string | null;
    metadata: unknown;
    createdAt: Date;
  }>("approvals:events", sql`
    SELECT *
    FROM "ApprovalEvent"
    WHERE "approvalId" = ANY(${approvals.map((a) => a.id)})
    ORDER BY "createdAt" ASC
  `);

  return approvals.map((approval) => ({
    id: approval.id,
    title: approval.title,
    description: approval.description,
    actionType: approval.actionType,
    riskLevel: approval.riskLevel,
    status: approval.status,
    createdAt: approval.createdAt,
    updatedAt: approval.updatedAt,
    requestedBy: approval.requestedByName
      ? { name: approval.requestedByName }
      : null,
    events: events.filter((event) => event.approvalId === approval.id),
  }));
}

export async function getTeamPageData(organizationId: string) {
  const [members, invites] = await Promise.all([
    safeQuery("team:members", sql`
      SELECT
        m."id",
        m."userId",
        m."role",
        m."createdAt",
        u."name",
        u."email",
        u."avatarUrl",
        u."status",
        u."lastLoginAt"
      FROM "OrganizationMember" m
      JOIN "User" u ON u."id" = m."userId"
      WHERE m."organizationId" = ${organizationId}
      ORDER BY m."createdAt" ASC
    `),
    safeQuery("team:invites", sql`
      SELECT "id", "email", "role", "createdAt"
      FROM "Invite"
      WHERE "organizationId" = ${organizationId}
        AND "status" = 'pending'
      ORDER BY "createdAt" DESC
    `),
  ]);

  return {
    members: members.map((m: any) => ({
      id: m.id,
      userId: m.userId,
      name: m.name,
      email: m.email,
      imageUrl: m.avatarUrl,
      status: m.status,
      lastLoginAt: m.lastLoginAt,
      role: m.role,
      createdAt: m.createdAt,
    })),
    invites,
  };
}

export async function getIntegrationsPageData(organizationId: string) {
  const [integrations, metaConnectionRows, recentLogs] = await Promise.all([
    safeQuery("integrations:list", sql`
      SELECT *
      FROM "Integration"
      WHERE "organizationId" = ${organizationId}
      ORDER BY "name" ASC
    `),
    safeQuery("integrations:meta", sql`
      SELECT *
      FROM "MetaConnection"
      WHERE "organizationId" = ${organizationId}
      LIMIT 1
    `),
    safeQuery("integrations:logs", sql`
      SELECT *
      FROM "IntegrationLog"
      WHERE "organizationId" = ${organizationId}
      ORDER BY "createdAt" DESC
      LIMIT 10
    `),
  ]);

  return {
    integrations,
    metaConnection: metaConnectionRows[0] ?? null,
    recentLogs,
  };
}

export async function getReportsForOrg(organizationId: string) {
  return safeQuery("reports:list", sql`
    SELECT *
    FROM "Report"
    WHERE "organizationId" = ${organizationId}
    ORDER BY "createdAt" DESC
    LIMIT 50
  `);
}

export async function getLogsPageData(
  organizationId: string,
  filters: { level?: string; source?: string; page?: string },
) {
  const page = Math.max(1, parseInt(filters.page ?? "1", 10) || 1);
  const limit = 50;
  const offset = (page - 1) * limit;
  const level = filters.level || null;
  const source = filters.source || null;

  const [systemLogs, auditLogs, systemTotal, auditTotal] = await Promise.all([
    safeQuery("logs:system", sql`
      SELECT "id", "level", "message", "source", "createdAt"
      FROM "SystemLog"
      WHERE "organizationId" = ${organizationId}
        AND (${level}::text IS NULL OR "level"::text = ${level})
        AND (${source}::text IS NULL OR "source" = ${source})
      ORDER BY "createdAt" DESC
      LIMIT ${limit}
      OFFSET ${offset}
    `),
    safeQuery("logs:audit", sql`
      SELECT
        a."id",
        a."action",
        a."entityType",
        a."createdAt",
        a."userId",
        CASE
          WHEN u."id" IS NULL THEN NULL
          ELSE jsonb_build_object('name', u."name")
        END AS "user"
      FROM "AuditLog" a
      LEFT JOIN "User" u ON u."id" = a."userId"
      WHERE a."organizationId" = ${organizationId}
      ORDER BY a."createdAt" DESC
      LIMIT ${limit}
      OFFSET ${offset}
    `),
    safeQuery<{ count: unknown }>("logs:system-count", sql`
      SELECT COUNT(*) AS "count"
      FROM "SystemLog"
      WHERE "organizationId" = ${organizationId}
        AND (${level}::text IS NULL OR "level"::text = ${level})
        AND (${source}::text IS NULL OR "source" = ${source})
    `),
    safeQuery<{ count: unknown }>("logs:audit-count", sql`
      SELECT COUNT(*) AS "count"
      FROM "AuditLog"
      WHERE "organizationId" = ${organizationId}
    `),
  ]);

  return {
    systemLogs,
    auditLogs,
    systemTotal: toNumber(systemTotal[0]?.count),
    auditTotal: toNumber(auditTotal[0]?.count),
  };
}

export async function getKnowledgeForOrg(organizationId: string) {
  return safeQuery("knowledge:list", sql`
    SELECT *
    FROM "KnowledgeDocument"
    WHERE "organizationId" = ${organizationId}
    ORDER BY "createdAt" DESC
    LIMIT 100
  `);
}

export async function getComplianceChecksForOrg(organizationId: string) {
  return safeQuery("compliance:list", sql`
    SELECT *
    FROM "ComplianceCheck"
    WHERE "organizationId" = ${organizationId}
    ORDER BY "createdAt" DESC
    LIMIT 30
  `);
}

export async function getAdminPageData(organizationId: string) {
  const [users, agents, pendingApprovals, auditCount, recentAudit] =
    await Promise.all([
      safeQuery<{ count: unknown }>("admin:users", sql`
        SELECT COUNT(*) AS "count"
        FROM "OrganizationMember"
        WHERE "organizationId" = ${organizationId}
      `),
      safeQuery<{ count: unknown }>("admin:agents", sql`
        SELECT COUNT(*) AS "count"
        FROM "Agent"
        WHERE "organizationId" = ${organizationId}
      `),
      safeQuery<{ count: unknown }>("admin:approvals", sql`
        SELECT COUNT(*) AS "count"
        FROM "ApprovalRequest"
        WHERE "organizationId" = ${organizationId}
          AND "status" = 'pending'
      `),
      safeQuery<{ count: unknown }>("admin:audit-count", sql`
        SELECT COUNT(*) AS "count"
        FROM "AuditLog"
        WHERE "organizationId" = ${organizationId}
      `),
      safeQuery("admin:recent-audit", sql`
        SELECT
          a."id",
          a."action",
          CASE
            WHEN u."id" IS NULL THEN NULL
            ELSE jsonb_build_object('name', u."name")
          END AS "user"
        FROM "AuditLog" a
        LEFT JOIN "User" u ON u."id" = a."userId"
        WHERE a."organizationId" = ${organizationId}
        ORDER BY a."createdAt" DESC
        LIMIT 12
      `),
    ]);

  return {
    users: toNumber(users[0]?.count),
    agents: toNumber(agents[0]?.count),
    pendingApprovals: toNumber(pendingApprovals[0]?.count),
    auditCount: toNumber(auditCount[0]?.count),
    recentAudit,
  };
}

export async function getAiUsagePageData(organizationId: string) {
  const today = startOfToday();
  const monthStart = startOfMonth();
  const [todayAgg, monthAgg, byAgent, byModel] = await Promise.all([
    safeQuery("ai-usage:today", sql`
      SELECT
        COALESCE(SUM("totalTokens"), 0) AS "totalTokens",
        COALESCE(SUM("estimatedCostBrl"), 0) AS "estimatedCostBrl"
      FROM "AiUsageRecord"
      WHERE "organizationId" = ${organizationId}
        AND "createdAt" >= ${today}
    `),
    safeQuery("ai-usage:month", sql`
      SELECT
        COALESCE(SUM("totalTokens"), 0) AS "totalTokens",
        COALESCE(SUM("estimatedCostBrl"), 0) AS "estimatedCostBrl",
        COALESCE(SUM("estimatedCostUsd"), 0) AS "estimatedCostUsd"
      FROM "AiUsageRecord"
      WHERE "organizationId" = ${organizationId}
        AND "createdAt" >= ${monthStart}
    `),
    safeQuery("ai-usage:by-agent", sql`
      SELECT
        r."agentId",
        COALESCE(SUM(r."totalTokens"), 0) AS "totalTokens",
        COALESCE(SUM(r."estimatedCostBrl"), 0) AS "estimatedCostBrl",
        a."name" AS "agentName"
      FROM "AiUsageRecord" r
      LEFT JOIN "Agent" a ON a."id" = r."agentId"
      WHERE r."organizationId" = ${organizationId}
        AND r."createdAt" >= ${monthStart}
      GROUP BY r."agentId", a."name"
    `),
    safeQuery("ai-usage:by-model", sql`
      SELECT
        "model",
        COALESCE(SUM("totalTokens"), 0) AS "totalTokens",
        COALESCE(SUM("estimatedCostBrl"), 0) AS "estimatedCostBrl"
      FROM "AiUsageRecord"
      WHERE "organizationId" = ${organizationId}
        AND "createdAt" >= ${monthStart}
      GROUP BY "model"
    `),
  ]);

  return {
    todayAgg: todayAgg[0] ?? { totalTokens: 0, estimatedCostBrl: 0 },
    monthAgg: monthAgg[0] ?? {
      totalTokens: 0,
      estimatedCostBrl: 0,
      estimatedCostUsd: 0,
    },
    byAgent,
    byModel,
  };
}

export async function getUsageLimitsForOrg(organizationId: string) {
  return safeQuery("settings:usage-limits", sql`
    SELECT *
    FROM "UsageLimit"
    WHERE "organizationId" = ${organizationId}
    ORDER BY "createdAt" ASC
  `);
}

export async function getCreativesForOrg(organizationId: string) {
  return safeQuery("creatives:list", sql`
    SELECT *
    FROM "Creative"
    WHERE "organizationId" = ${organizationId}
    ORDER BY "createdAt" DESC
    LIMIT 100
  `);
}

export async function getMetaAdsPageData(organizationId: string) {
  const connectionRows = await safeQuery<any>("meta:connection", sql`
    SELECT *
    FROM "MetaConnection"
    WHERE "organizationId" = ${organizationId}
    LIMIT 1
  `);
  const connection = connectionRows[0] ?? null;
  if (!connection) return { connection: null, adAccounts: [], campaigns: [] };

  const [adAccounts, campaigns] = await Promise.all([
    safeQuery("meta:ad-accounts", sql`
      SELECT *
      FROM "MetaAdAccount"
      WHERE "connectionId" = ${connection.id}
      ORDER BY "name" ASC
    `),
    safeQuery("meta:campaigns", sql`
      SELECT
        c.*,
        COALESCE(
          jsonb_agg(
            jsonb_build_object(
              'spend', i."spend",
              'ctr', i."ctr",
              'cpa', i."cpa",
              'roas', i."roas",
              'syncedAt', i."syncedAt"
            )
            ORDER BY i."syncedAt" DESC
          ) FILTER (WHERE i."id" IS NOT NULL),
          '[]'::jsonb
        ) AS "insights"
      FROM "MetaCampaignCache" c
      JOIN "MetaAdAccount" a ON a."id" = c."adAccountId"
      LEFT JOIN "MetaInsightCache" i ON i."campaignId" = c."id"
      WHERE a."connectionId" = ${connection.id}
      GROUP BY c."id"
      ORDER BY c."name" ASC
      LIMIT 100
    `),
  ]);

  return {
    connection: { ...connection, adAccounts },
    adAccounts,
    campaigns,
  };
}

import "server-only";

import type { AuthContext } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { sql } from "@/lib/db/neon";

export function hasGlobalAgentManage(ctx: AuthContext) {
  return hasPermission(ctx.role, "agents:manage");
}

export async function canUseAgent(ctx: AuthContext, agentId: string) {
  if (hasGlobalAgentManage(ctx)) return true;
  const rows = await sql`
    SELECT a."id"
    FROM "Agent" a
    LEFT JOIN "AgentAccessGrant" g
      ON g."agentId" = a."id"
      AND g."userId" = ${ctx.user.id}
    WHERE a."id" = ${agentId}
      AND a."organizationId" = ${ctx.organization.id}
      AND a."status" = 'active'::"EntityStatus"
      AND (
        a."accessMode" = 'all'
        OR (
          a."accessMode" = 'roles'
          AND (
            a."allowedRoles" ? ${ctx.role}
            OR a."managerRoles" ? ${ctx.role}
          )
        )
        OR a."managerRoles" ? ${ctx.role}
        OR COALESCE(g."canUse", false)
        OR COALESCE(g."canManage", false)
      )
    LIMIT 1
  `;
  return rows.length > 0;
}

export async function canManageAgent(ctx: AuthContext, agentId: string) {
  if (hasGlobalAgentManage(ctx)) return true;
  const rows = await sql`
    SELECT a."id"
    FROM "Agent" a
    LEFT JOIN "AgentAccessGrant" g
      ON g."agentId" = a."id"
      AND g."userId" = ${ctx.user.id}
    WHERE a."id" = ${agentId}
      AND a."organizationId" = ${ctx.organization.id}
      AND (
        a."managerRoles" ? ${ctx.role}
        OR COALESCE(g."canManage", false)
      )
    LIMIT 1
  `;
  return rows.length > 0;
}

export async function listAccessibleAgents(ctx: AuthContext) {
  if (hasGlobalAgentManage(ctx)) {
    return sql`
      SELECT
        a."id", a."name", a."slug", a."description", a."status",
        a."modelName", a."modelProvider", a."roleType", a."avatarUrl",
        a."openClawConnectionId", oc."name" AS "openClawConnectionName",
        a."accessMode", a."allowedRoles", a."managerRoles",
        a."createdAt", a."updatedAt"
      FROM "Agent" a
      LEFT JOIN "OpenClawConnection" oc ON oc."id" = a."openClawConnectionId"
      WHERE a."organizationId" = ${ctx.organization.id}
      ORDER BY a."name" ASC
    `;
  }

  return sql`
    SELECT
      a."id", a."name", a."slug", a."description", a."status",
      a."modelName", a."modelProvider", a."roleType", a."avatarUrl",
      a."openClawConnectionId", oc."name" AS "openClawConnectionName",
      a."accessMode", a."allowedRoles", a."managerRoles",
      a."createdAt", a."updatedAt"
    FROM "Agent" a
    LEFT JOIN "OpenClawConnection" oc ON oc."id" = a."openClawConnectionId"
    LEFT JOIN "AgentAccessGrant" g
      ON g."agentId" = a."id"
      AND g."userId" = ${ctx.user.id}
    WHERE a."organizationId" = ${ctx.organization.id}
      AND a."status" = 'active'::"EntityStatus"
      AND (
        a."accessMode" = 'all'
        OR (
          a."accessMode" = 'roles'
          AND (
            a."allowedRoles" ? ${ctx.role}
            OR a."managerRoles" ? ${ctx.role}
          )
        )
        OR a."managerRoles" ? ${ctx.role}
        OR COALESCE(g."canUse", false)
        OR COALESCE(g."canManage", false)
      )
    ORDER BY a."name" ASC
  `;
}

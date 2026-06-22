import "server-only";

import { randomUUID } from "crypto";
import type { Role } from "@/lib/generated/prisma/client";
import { sql } from "@/lib/db/neon";
import {
  PERMISSIONS,
  permissionsForRole,
  type Permission,
} from "@/lib/permissions";
import { MODEL_WILDCARD, resolveAllowedModels } from "@/lib/ai/models";
import { ensureAccessSchema } from "./schema";

export type EffectiveAccess = {
  role: Role;
  permissions: Set<Permission>;
  /** IDs de modelos permitidos já resolvidos (curinga expandido). */
  allowedModels: string[];
  canUseJarvis: boolean;
  /** true quando há uma RoleAccessPolicy salva para o cargo. */
  configured: boolean;
};

export type RoleAccessPolicyRow = {
  role: Role;
  permissions: Permission[];
  allowedModels: string[];
  canUseJarvis: boolean;
  configured: boolean;
};

const VALID_PERMISSIONS = new Set<string>(PERMISSIONS);

function sanitizePermissions(raw: unknown): Permission[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (p): p is Permission => typeof p === "string" && VALID_PERMISSIONS.has(p),
  );
}

function sanitizeModels(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [MODEL_WILDCARD];
  const list = raw.filter((m): m is string => typeof m === "string");
  return list.length ? list : [MODEL_WILDCARD];
}

/** Padrões estáticos do código para um cargo (fallback / pré-preenchimento). */
export function defaultAccessForRole(role: Role): EffectiveAccess {
  const base = new Set<Permission>(permissionsForRole(role));
  return {
    role,
    permissions: base,
    allowedModels: resolveAllowedModels([MODEL_WILDCARD]),
    canUseJarvis: base.has("jarvis:use"),
    configured: false,
  };
}

/**
 * Resolve o acesso efetivo de um cargo numa organização.
 * Sem policy salva = padrões estáticos. admin_master sempre tem tudo.
 */
export async function resolveRoleAccess(
  organizationId: string,
  role: Role,
): Promise<EffectiveAccess> {
  if (role === "admin_master") {
    return {
      role,
      permissions: new Set<Permission>(PERMISSIONS),
      allowedModels: resolveAllowedModels([MODEL_WILDCARD]),
      canUseJarvis: true,
      configured: false,
    };
  }

  await ensureAccessSchema();

  const rows = await sql<{
    permissions: unknown;
    allowedModels: unknown;
    canUseJarvis: boolean;
  }>`
    SELECT "permissions", "allowedModels", "canUseJarvis"
    FROM "RoleAccessPolicy"
    WHERE "organizationId" = ${organizationId} AND "role" = ${role}
    LIMIT 1
  `;

  if (!rows[0]) return defaultAccessForRole(role);

  const permissions = new Set<Permission>(sanitizePermissions(rows[0].permissions));
  const canUseJarvis = Boolean(rows[0].canUseJarvis);
  // canUseJarvis é a fonte da verdade para a permissão jarvis:use.
  if (canUseJarvis) permissions.add("jarvis:use");
  else permissions.delete("jarvis:use");

  return {
    role,
    permissions,
    allowedModels: resolveAllowedModels(sanitizeModels(rows[0].allowedModels)),
    canUseJarvis,
    configured: true,
  };
}

/** Lista as policies de todos os cargos (para o painel admin). */
export async function listRolePolicies(
  organizationId: string,
): Promise<Record<string, RoleAccessPolicyRow>> {
  await ensureAccessSchema();
  const rows = await sql<{
    role: Role;
    permissions: unknown;
    allowedModels: unknown;
    canUseJarvis: boolean;
  }>`
    SELECT "role", "permissions", "allowedModels", "canUseJarvis"
    FROM "RoleAccessPolicy"
    WHERE "organizationId" = ${organizationId}
  `;

  const out: Record<string, RoleAccessPolicyRow> = {};
  for (const row of rows) {
    out[row.role] = {
      role: row.role,
      permissions: sanitizePermissions(row.permissions),
      allowedModels: sanitizeModels(row.allowedModels),
      canUseJarvis: Boolean(row.canUseJarvis),
      configured: true,
    };
  }
  return out;
}

/** Cria ou atualiza a policy de um cargo. */
export async function upsertRolePolicy(
  organizationId: string,
  role: Role,
  input: {
    permissions: string[];
    allowedModels: string[];
    canUseJarvis: boolean;
  },
): Promise<void> {
  await ensureAccessSchema();
  const permissions = sanitizePermissions(input.permissions);
  const allowedModels = sanitizeModels(input.allowedModels);
  const canUseJarvis = Boolean(input.canUseJarvis);

  await sql`
    INSERT INTO "RoleAccessPolicy" (
      "id", "organizationId", "role", "permissions", "allowedModels",
      "canUseJarvis", "createdAt", "updatedAt"
    ) VALUES (
      ${randomUUID()},
      ${organizationId},
      ${role},
      ${JSON.stringify(permissions)}::jsonb,
      ${JSON.stringify(allowedModels)}::jsonb,
      ${canUseJarvis},
      NOW(),
      NOW()
    )
    ON CONFLICT ("organizationId", "role") DO UPDATE SET
      "permissions" = EXCLUDED."permissions",
      "allowedModels" = EXCLUDED."allowedModels",
      "canUseJarvis" = EXCLUDED."canUseJarvis",
      "updatedAt" = NOW()
  `;
}

/** Remove a policy de um cargo (volta aos padrões estáticos). */
export async function deleteRolePolicy(
  organizationId: string,
  role: Role,
): Promise<void> {
  await ensureAccessSchema();
  await sql`
    DELETE FROM "RoleAccessPolicy"
    WHERE "organizationId" = ${organizationId} AND "role" = ${role}
  `;
}

import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission, ALL_ROLES, type Permission } from "@/lib/permissions";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import {
  listRolePolicies,
  upsertRolePolicy,
  deleteRolePolicy,
} from "@/lib/access/policy";
import { createAuditLog } from "@/lib/audit";
import type { Role } from "@/lib/generated/prisma/client";

export const dynamic = "force-dynamic";

const ASSIGNABLE = ALL_ROLES.filter((r) => r !== "admin_master") as [
  Role,
  ...Role[],
];

const policyInputSchema = z.object({
  role: z.enum(ASSIGNABLE),
  permissions: z.array(z.string()),
  allowedModels: z.array(z.string()),
  canUseJarvis: z.boolean(),
});

export async function GET() {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx, "admin:access")) return forbidden();

    return ok(await listRolePolicies(ctx.organization.id));
  } catch (err) {
    return handleError(err);
  }
}

export async function PUT(req: Request) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx, "admin:access")) return forbidden();

    const data = policyInputSchema.parse(await req.json());
    if (data.role === "admin_master") {
      return fail("O Admin Master sempre tem acesso total.", 422);
    }

    await upsertRolePolicy(ctx.organization.id, data.role, {
      permissions: data.permissions as Permission[],
      allowedModels: data.allowedModels,
      canUseJarvis: data.canUseJarvis,
    });

    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: "role_access_policy.updated",
      entityType: "role_access_policy",
      entityId: data.role,
    });

    return ok({ role: data.role });
  } catch (err) {
    return handleError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx, "admin:access")) return forbidden();

    const role = new URL(req.url).searchParams.get("role");
    if (!role || !ASSIGNABLE.includes(role as Role)) {
      return fail("Cargo inválido.", 422);
    }

    await deleteRolePolicy(ctx.organization.id, role as Role);

    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: "role_access_policy.reset",
      entityType: "role_access_policy",
      entityId: role,
    });

    return ok({ role });
  } catch (err) {
    return handleError(err);
  }
}

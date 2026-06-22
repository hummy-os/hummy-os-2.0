import { requirePermission } from "@/lib/auth/context";
import {
  PERMISSIONS,
  ROLE_LABELS,
  ALL_ROLES,
  permissionsForRole,
  type Permission,
} from "@/lib/permissions";
import { MODEL_CATALOG } from "@/lib/ai/models";
import { listRolePolicies } from "@/lib/access/policy";
import { PageHeader } from "@/components/layout/page-header";
import { AccessControlPanel } from "./access-control-panel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Controle de Acesso · Hummy OS" };

// Agrupamento das permissões por setor para a UI.
const PERMISSION_GROUPS: { label: string; permissions: Permission[] }[] = [
  { label: "IA & Jarvis", permissions: ["chat:use", "jarvis:use", "agents:view", "agents:manage"] },
  { label: "Tráfego", permissions: ["meta:view", "meta:sync", "recommendations:view", "recommendations:create", "creatives:view", "creatives:manage", "creatives:approve"] },
  { label: "Aprovações", permissions: ["approvals:view", "approvals:request", "approvals:decide", "approvals:decide_traffic"] },
  { label: "Operação", permissions: ["tasks:view", "tasks:manage", "leads:view", "leads:manage", "sales:view"] },
  { label: "Compliance & Conhecimento", permissions: ["compliance:view", "compliance:override", "knowledge:view", "knowledge:manage"] },
  { label: "Gestão", permissions: ["reports:view", "reports:create", "ai_usage:view", "ai_usage:manage", "team:view", "team:manage", "org:manage"] },
  { label: "Sistema", permissions: ["integrations:view", "integrations:manage", "logs:view", "settings:view", "settings:manage", "admin:access"] },
];

export default async function AccessControlPage() {
  const ctx = await requirePermission("admin:access");
  const policies = await listRolePolicies(ctx.organization.id);

  // Cargos configuráveis (admin_master sempre tem tudo, não aparece para edição).
  const roles = ALL_ROLES.filter((r) => r !== "admin_master").map((role) => {
    const saved = policies[role];
    return {
      role,
      label: ROLE_LABELS[role],
      configured: Boolean(saved),
      permissions: saved
        ? saved.permissions
        : permissionsForRole(role),
      allowedModels: saved ? saved.allowedModels : ["*"],
      canUseJarvis: saved
        ? saved.canUseJarvis
        : permissionsForRole(role).includes("jarvis:use"),
    };
  });

  return (
    <div>
      <PageHeader
        title="Controle de Acesso"
        description="Defina, por cargo, quais setores cada um acessa, quem usa o Jarvis e quais IAs estão liberadas. O Admin Master sempre tem acesso total."
      />
      <AccessControlPanel
        roles={roles}
        permissionGroups={PERMISSION_GROUPS.map((g) => ({
          label: g.label,
          permissions: g.permissions.filter((p) => PERMISSIONS.includes(p)),
        }))}
        models={MODEL_CATALOG.map((m) => ({
          id: m.id,
          label: m.label,
          provider: m.provider,
        }))}
      />
    </div>
  );
}

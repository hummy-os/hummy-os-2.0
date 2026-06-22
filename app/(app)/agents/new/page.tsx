import { requirePermission } from "@/lib/auth/context";
import { listOpenClawConnections } from "@/lib/openclaw/connections";
import { ensureOpenClawSchema } from "@/lib/openclaw/schema";
import { MODEL_CATALOG } from "@/lib/ai/models";
import { ALL_ROLES, ROLE_LABELS } from "@/lib/permissions";
import { PageHeader } from "@/components/layout/page-header";
import { AgentCreateForm } from "./agent-create-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Novo agente · Hummy OS" };

export default async function NewAgentPage() {
  const ctx = await requirePermission("agents:manage");
  await ensureOpenClawSchema();

  const openClawConnections = await listOpenClawConnections(
    ctx.organization.id,
  ).catch(() => []);

  // Modelos liberados para o cargo (curinga já expandido em ctx.allowedModels).
  const models = MODEL_CATALOG.filter((m) =>
    ctx.allowedModels.includes(m.id),
  ).map((m) => ({ id: m.id, label: m.label, provider: m.provider }));

  return (
    <div>
      <PageHeader
        title="Novo agente"
        description="Crie um agente de IA para a sua equipe."
      />
      <AgentCreateForm
        models={models}
        openClawConnections={JSON.parse(JSON.stringify(openClawConnections))}
        roles={ALL_ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))}
      />
    </div>
  );
}

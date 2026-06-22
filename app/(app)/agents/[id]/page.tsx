import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { getAgentForOrg } from "@/lib/db/app";
import { listOpenClawConnections } from "@/lib/openclaw/connections";
import { canManageAgent } from "@/lib/agents/access";
import { sql } from "@/lib/db/neon";
import { PageHeader } from "@/components/layout/page-header";
import { AgentEditor } from "./agent-editor";

export const dynamic = "force-dynamic";

export default async function AgentDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const ctx = await requirePermission("agents:view");
  const agent = await getAgentForOrg(params.id, ctx.organization.id);
  if (!agent) notFound();

  const [openClawConnections, members] = await Promise.all([
    listOpenClawConnections(ctx.organization.id),
    sql`
      SELECT u."id", u."name", u."email", m."role"
      FROM "OrganizationMember" m
      JOIN "User" u ON u."id" = m."userId"
      WHERE m."organizationId" = ${ctx.organization.id}
      ORDER BY u."name" ASC
    `,
  ]);

  const canManage =
    hasPermission(ctx.role, "agents:manage") ||
    (await canManageAgent(ctx, params.id));

  return (
    <div>
      <PageHeader
        title={agent.name}
        description={agent.description ?? "Configuração do agente"}
      />
      <AgentEditor
        agent={JSON.parse(JSON.stringify(agent))}
        canManage={canManage}
        openClawConnections={JSON.parse(JSON.stringify(openClawConnections))}
        members={JSON.parse(JSON.stringify(members))}
      />
    </div>
  );
}

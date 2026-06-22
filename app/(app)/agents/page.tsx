import Link from "next/link";
import { Bot, Plus } from "lucide-react";
import { requirePermission } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { getAgentsForOrg } from "@/lib/db/app";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/states";

export const dynamic = "force-dynamic";
export const metadata = { title: "Agentes IA · Hummy OS" };

export default async function AgentsPage() {
  const ctx = await requirePermission("agents:view");
  const agents = await getAgentsForOrg(ctx.organization.id);
  const canManage = hasPermission(ctx, "agents:manage");

  return ( <div>
      <PageHeader
        title="Agentes IA"
        description="Gerencie os agentes de IA da sua equipe."
        actions={
          canManage ? (
            <Link
              href="/agents/new"
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand px-4 text-sm font-medium text-black transition hover:bg-brand-400"
            >
              <Plus size={16} />
              Novo agente
            </Link>
          ) : undefined
        }
      />
      {agents.length === 0 ? (
        <EmptyState
          title="Nenhum agente criado"
          description={
            canManage
              ? "Crie seu primeiro agente de IA para começar."
              : "Nenhum agente disponível para o seu acesso."
          }
          action={
            canManage ? (
              <Link
                href="/agents/new"
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand px-4 text-sm font-medium text-black transition hover:bg-brand-400"
              >
                <Plus size={16} />
                Novo agente
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {agents.map((agent) => (
            <Link key={agent.id} href={`/agents/${agent.id}`}>
              <Card className="h-full transition-colors hover:bg-bg-elevated">
                <CardContent className="p-5">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand-400">
                      <Bot size={20} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-sm font-semibold text-slate-100">{agent.name}</h3>
                        <StatusBadge value={agent.status} />
                      </div>
                      {agent.description && (
                        <p className="mt-1 line-clamp-2 text-xs text-slate-400">{agent.description}</p>
                      )}
                      <div className="mt-2 flex flex-wrap gap-1">
                        <Badge tone="neutral">{agent.roleType}</Badge>
                        <Badge tone="info">
                          {agent.openClawConnectionName ?? agent.modelName}
                        </Badge>
                        {agent.accessMode !== "all" && (
                          <Badge tone="warning">acesso limitado</Badge>
                        )}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

import Link from "next/link";
import { Bot, ShieldCheck } from "lucide-react";
import { requirePermission } from "@/lib/auth/context";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/states";

export const dynamic = "force-dynamic";
export const metadata = { title: "Agentes IA · Hummy OS" };

export default async function AgentsPage() {
  const ctx = await requirePermission("agents:view");
  const agents = await prisma.agent.findMany({
    where: { organizationId: ctx.organization.id },
    orderBy: { name: "asc" },
    select: { id: true, name: true, slug: true, description: true, status: true, modelName: true, roleType: true, avatarUrl: true, createdAt: true },
  });

  return ( <div>
      <PageHeader title="Agentes IA" description="Gerencie os agentes de IA da sua equipe." />
      {agents.length === 0 ? (
        <EmptyState title="Nenhum agente criado" description="Crie seu primeiro agente de IA para começar." />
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
                        {agent.modelName && <Badge tone="info">{agent.modelName}</Badge>}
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

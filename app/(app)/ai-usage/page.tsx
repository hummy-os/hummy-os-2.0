import { requirePermission } from "@/lib/auth/context";
import { getAiUsagePageData, toNumber } from "@/lib/db/app";
import { formatBRL, formatCompact } from "@/lib/utils";
import { PageHeader } from "@/components/layout/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TR, TH, TD } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/states";
import { Coins } from "lucide-react";

export const dynamic = "force-dynamic";
export const metadata = { title: "Uso de IA · Hummy OS" };

export default async function AiUsagePage() {
  const ctx = await requirePermission("ai_usage:view");
  const { todayAgg, monthAgg, byAgent, byModel } =
    await getAiUsagePageData(ctx.organization.id);

  return (
    <div>
      <PageHeader
        title="Uso e custos de IA"
        description="Acompanhe tokens e custo estimado por agente, modelo e período."
      />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Tokens hoje"
          value={formatCompact(toNumber(todayAgg.totalTokens))}
          icon={<Coins size={18} />}
        />
        <StatCard
          label="Custo hoje"
          value={formatBRL(toNumber(todayAgg.estimatedCostBrl))}
        />
        <StatCard
          label="Tokens no mês"
          value={formatCompact(toNumber(monthAgg.totalTokens))}
        />
        <StatCard
          label="Custo no mês"
          value={formatBRL(toNumber(monthAgg.estimatedCostBrl))}
          hint={`≈ US$ ${toNumber(monthAgg.estimatedCostUsd).toFixed(2)}`}
          tone="brand"
        />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Uso por agente (mês)</CardTitle>
          </CardHeader>
          <CardContent>
            {byAgent.length === 0 ? (
              <EmptyState title="Sem uso registrado" />
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH>Agente</TH>
                    <TH>Tokens</TH>
                    <TH>Custo</TH>
                  </TR>
                </THead>
                <tbody>
                  {byAgent.map((a) => (
                    <TR key={a.agentId ?? "none"}>
                      <TD>{a.agentName ?? "Sem agente"}</TD>
                      <TD>{formatCompact(toNumber(a.totalTokens))}</TD>
                      <TD>{formatBRL(toNumber(a.estimatedCostBrl))}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Uso por modelo (mês)</CardTitle>
          </CardHeader>
          <CardContent>
            {byModel.length === 0 ? (
              <EmptyState title="Sem uso registrado" />
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH>Modelo</TH>
                    <TH>Tokens</TH>
                    <TH>Custo</TH>
                  </TR>
                </THead>
                <tbody>
                  {byModel.map((m) => (
                    <TR key={m.model}>
                      <TD className="font-mono text-xs">{m.model}</TD>
                      <TD>{formatCompact(toNumber(m.totalTokens))}</TD>
                      <TD>{formatBRL(toNumber(m.estimatedCostBrl))}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

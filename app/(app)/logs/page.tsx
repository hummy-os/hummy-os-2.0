import { requirePermission } from "@/lib/auth/context";
import { prisma } from "@/lib/prisma";
import { formatDateTime } from "@/lib/utils";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/states";

export const dynamic = "force-dynamic";
export const metadata = { title: "Logs · Hummy OS" };

export default async function LogsPage({
  searchParams,
}: {
  searchParams: { level?: string; source?: string; page?: string };
}) {
  const ctx = await requirePermission("logs:view");
  const page = Math.max(1, parseInt(searchParams.page ?? "1", 10) || 1);
  const limit = 50;
  const skip = (page - 1) * limit;

  const whereSystem = {
    organizationId: ctx.organization.id,
    level: (searchParams.level as never) || undefined,
    source: searchParams.source || undefined,
  };

  const whereAudit = { organizationId: ctx.organization.id };

  const [systemLogs, auditLogs, systemTotal, auditTotal] = await Promise.all([
    prisma.systemLog.findMany({
      where: whereSystem,
      orderBy: { createdAt: "desc" },
      take: limit,
      skip,
      select: { id: true, level: true, message: true, source: true, createdAt: true },
    }),
    prisma.auditLog.findMany({
      where: whereAudit,
      orderBy: { createdAt: "desc" },
      take: limit,
      skip,
      select: { id: true, action: true, entityType: true, createdAt: true, userId: true, user: { select: { name: true } } },
    }),
    prisma.systemLog.count({ where: whereSystem }),
    prisma.auditLog.count({ where: whereAudit }),
  ]);

  return (
    <div>
      <PageHeader
        title="Logs"
        description="Registro de eventos do sistema e ações da equipe."
      />
      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Sistema ({systemTotal} registros)</CardTitle>
        </CardHeader>
        <CardContent>
          {systemLogs.length === 0 ? (
            <EmptyState title="Nenhum log de sistema encontrado" />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Nível</TH>
                  <TH>Origem</TH>
                  <TH>Mensagem</TH>
                  <TH>Data</TH>
                </TR>
              </THead>
              <tbody>
                {systemLogs.map((l) => (
                  <TR key={l.id}>
                    <TD>
                      <StatusBadge value={l.level as never} />
                    </TD>
                    <TD className="font-mono text-xs">{l.source}</TD>
                    <TD className="max-w-xs truncate">{l.message}</TD>
                    <TD className="text-xs text-slate-400">
                      {formatDateTime(l.createdAt)}
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Auditoria ({auditTotal} registros)</CardTitle>
        </CardHeader>
        <CardContent>
          {auditLogs.length === 0 ? (
            <EmptyState title="Nenhum log de auditoria encontrado" />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Usuário</TH>
                  <TH>Ação</TH>
                  <TH>Entidade</TH>
                  <TH>Data</TH>
                </TR>
              </THead>
              <tbody>
                {auditLogs.map((l) => (
                  <TR key={l.id}>
                    <TD>{l.user?.name ?? "—"}</TD>
                    <TD>{l.action}</TD>
                    <TD className="font-mono text-xs">{l.entityType}</TD>
                    <TD className="text-xs text-slate-400">
                      {formatDateTime(l.createdAt)}
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

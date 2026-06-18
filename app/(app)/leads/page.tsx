import { requirePermission } from "@/lib/auth/context";
import { prisma } from "@/lib/prisma";
import { formatDateTime } from "@/lib/utils";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Table, THead, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/states";
import { UserPlus } from "lucide-react";

export const dynamic = "force-dynamic";
export const metadata = { title: "Leads · Hummy OS" };

const STATUSES = ["new", "contacted", "hot", "cold", "won", "lost"];

export default async function LeadsPage() {
  const ctx = await requirePermission("leads:view");
  const leads = await prisma.lead.findMany({
    where: { organizationId: ctx.organization.id },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      status: true,
      createdAt: true,
      assignedTo: { select: { name: true } },
    },
  });

  const counts = STATUSES.map((s) => ({
    status: s,
    count: leads.filter((l) => l.status === s).length,
  }));

  return (
    <div>
      <PageHeader
        title="Leads"
        description="Acompanhe leads capturados pelos criativos e campanhas."
      />
      <div className="mb-4 flex flex-wrap gap-2">
        {counts.map((c) => (
          <Card key={c.status} className="flex items-center gap-2 px-4 py-3">
            <StatusBadge value={c.status as never} />
            <span className="text-sm font-semibold text-slate-100">{c.count}</span>
          </Card>
        ))}
      </div>
      <Card>
        <CardContent className="p-0">
          {leads.length === 0 ? (
            <div className="py-12">
              <EmptyState
                icon={<UserPlus size={28} />}
                title="Nenhum lead capturado ainda"
                description="Leads aparecerão aqui quando houverem conversões."
              />
            </div>
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Nome</TH>
                  <TH>Email</TH>
                  <TH>Telefone</TH>
                  <TH>Status</TH>
                  <TH>Responsável</TH>
                  <TH>Data</TH>
                </TR>
              </THead>
              <tbody>
                {leads.map((l) => (
                  <TR key={l.id}>
                    <TD className="font-medium text-slate-100">{l.name}</TD>
                    <TD>{l.email}</TD>
                    <TD>{l.phone ?? "—"}</TD>
                    <TD><StatusBadge value={l.status as never} /></TD>
                    <TD>{l.assignedTo?.name ?? "—"}</TD>
                    <TD className="text-xs text-slate-400">{formatDateTime(l.createdAt)}</TD>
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

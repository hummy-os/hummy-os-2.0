import { requirePermission } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { getTeamPageData } from "@/lib/db/app";
import { PageHeader } from "@/components/layout/page-header";
import { TeamManager } from "./team-manager";

export const dynamic = "force-dynamic";
export const metadata = { title: "Equipe · Hummy OS" };

export default async function TeamPage() {
  const ctx = await requirePermission("team:view");

  const { members, invites } = await getTeamPageData(ctx.organization.id);

  const canManage = hasPermission(ctx.role, "team:manage");

  return (
    <div>
      <PageHeader
        title="Equipe"
        description="Gerencie membros, cargos e convites. Cadastro é apenas por convite."
      />
      <TeamManager
        canManage={canManage}
        isAdminMaster={ctx.role === "admin_master"}
        currentUserId={ctx.user.id}
        members={JSON.parse(JSON.stringify(members))}
        invites={JSON.parse(JSON.stringify(invites))}
      />
    </div>
  );
}

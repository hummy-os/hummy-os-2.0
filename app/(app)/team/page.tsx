import { requirePermission } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { formatDateTime } from "@/lib/utils";
import { PageHeader } from "@/components/layout/page-header";
import { TeamManager } from "./team-manager";

export const dynamic = "force-dynamic";
export const metadata = { title: "Equipe · Hummy OS" };

export default async function TeamPage() {
  const ctx = await requirePermission("team:view");

  const [members, invites] = await Promise.all([
    prisma.organizationMember.findMany({
      where: { organizationId: ctx.organization.id },
      select: {
        id: true,
        userId: true,
        role: true,
        createdAt: true,
        user: { select: { id: true, name: true, email: true, avatarUrl: true, status: true, lastLoginAt: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.invite.findMany({
      where: { organizationId: ctx.organization.id, status: "pending" },
      orderBy: { createdAt: "desc" },
      select: { id: true, email: true, role: true, createdAt: true },
    }),
  ]);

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
        members={JSON.parse(JSON.stringify(members.map((m) => ({
          id: m.id,
          userId: m.userId,
          name: m.user.name,
          email: m.user.email,
          imageUrl: m.user.avatarUrl,
          status: m.user.status,
          lastLoginAt: m.user.lastLoginAt,
          role: m.role,
          createdAt: m.createdAt,
        }))))}
        invites={JSON.parse(JSON.stringify(invites))}
      />
    </div>
  );
}

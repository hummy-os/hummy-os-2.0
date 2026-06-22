import { requirePermission } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { getOrgMembersForSelect, getTasksForOrg } from "@/lib/db/app";
import { PageHeader } from "@/components/layout/page-header";
import { TasksBoard } from "./tasks-board";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tarefas · Hummy OS" };

export default async function TasksPage() {
  const ctx = await requirePermission("tasks:view");
  const [tasks, members] = await Promise.all([
    getTasksForOrg(ctx.organization.id),
    getOrgMembersForSelect(ctx.organization.id),
  ]);

  const canManage = hasPermission(ctx.role, "tasks:manage");

  return (
    <div>
      <PageHeader
        title="Tarefas"
        description="Tarefas criadas por humanos ou pela IA, organizadas por status."
      />
      <TasksBoard
        initialTasks={JSON.parse(JSON.stringify(tasks))}
        members={members}
        canManage={canManage}
      />
    </div>
  );
}

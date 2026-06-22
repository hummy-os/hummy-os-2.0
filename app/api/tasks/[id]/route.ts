import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { updateTaskSchema } from "@/lib/validations";
import { ok, fail, unauthorized, forbidden, handleError } from "@/lib/http";
import { createAuditLog } from "@/lib/audit";
import { sql } from "@/lib/db/neon";

export async function PATCH(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "tasks:manage")) return forbidden();

    const [existing] = await sql`
      SELECT "id"
      FROM "Task"
      WHERE "id" = ${params.id}
        AND "organizationId" = ${ctx.organization.id}
      LIMIT 1
    `;
    if (!existing) return fail("Tarefa não encontrada", 404);

    const data = updateTaskSchema.parse(await req.json());
    const [current] = await sql`SELECT * FROM "Task" WHERE "id" = ${params.id} LIMIT 1`;
    const [task] = await sql`
      UPDATE "Task"
      SET
        "title" = ${data.title ?? current.title},
        "description" = ${data.description ?? current.description},
        "status" = ${data.status ?? current.status},
        "priority" = ${data.priority ?? current.priority},
        "assignedToUserId" = ${data.assignedToUserId === undefined ? current.assignedToUserId : data.assignedToUserId},
        "dueDate" = ${data.dueDate === undefined ? current.dueDate : data.dueDate ? new Date(data.dueDate) : null},
        "updatedAt" = NOW()
      WHERE "id" = ${params.id}
      RETURNING *
    `;

    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: "task.updated",
      entityType: "task",
      entityId: task.id,
      metadata: { changes: data },
    });
    return ok(task);
  } catch (err) {
    return handleError(err);
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "tasks:manage")) return forbidden();

    const [existing] = await sql`
      SELECT "id"
      FROM "Task"
      WHERE "id" = ${params.id}
        AND "organizationId" = ${ctx.organization.id}
      LIMIT 1
    `;
    if (!existing) return fail("Tarefa não encontrada", 404);

    await sql`DELETE FROM "Task" WHERE "id" = ${params.id}`;
    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: "task.deleted",
      entityType: "task",
      entityId: params.id,
    });
    return ok({ deleted: true });
  } catch (err) {
    return handleError(err);
  }
}

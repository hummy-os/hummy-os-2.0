import { getCurrentUser } from "@/lib/auth/context";
import { hasPermission } from "@/lib/permissions";
import { createTaskSchema } from "@/lib/validations";
import { ok, unauthorized, forbidden, handleError } from "@/lib/http";
import { createAuditLog } from "@/lib/audit";
import { sql } from "@/lib/db/neon";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "tasks:view")) return forbidden();

    const url = new URL(req.url);
    const status = url.searchParams.get("status") || null;
    const priority = url.searchParams.get("priority") || null;
    const assignedToUserId = url.searchParams.get("assignedTo") || null;

    const tasks = await sql`
      SELECT
        t."id", t."title", t."description", t."status", t."priority",
        t."createdAt", t."updatedAt", t."createdByUserId", t."assignedToUserId",
        CASE
          WHEN u."id" IS NULL THEN NULL
          ELSE jsonb_build_object('name', u."name")
        END AS "assignedTo"
      FROM "Task" t
      LEFT JOIN "User" u ON u."id" = t."assignedToUserId"
      WHERE t."organizationId" = ${ctx.organization.id}
        AND (${status}::text IS NULL OR t."status"::text = ${status})
        AND (${priority}::text IS NULL OR t."priority"::text = ${priority})
        AND (${assignedToUserId}::text IS NULL OR t."assignedToUserId" = ${assignedToUserId})
      ORDER BY t."createdAt" DESC
      LIMIT 100
    `;
    return ok(tasks);
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await getCurrentUser();
    if (!ctx) return unauthorized();
    if (!hasPermission(ctx.role, "tasks:manage")) return forbidden();

    const data = createTaskSchema.parse(await req.json());
    const [task] = await sql`
      INSERT INTO "Task" (
        "id", "organizationId", "title", "description", "priority", "status",
        "assignedToUserId", "dueDate", "createdByUserId", "updatedAt"
      )
      VALUES (
        ${crypto.randomUUID()}, ${ctx.organization.id}, ${data.title},
        ${data.description ?? null}, ${data.priority}, ${data.status},
        ${data.assignedToUserId ?? null},
        ${data.dueDate ? new Date(data.dueDate) : null},
        ${ctx.user.id}, NOW()
      )
      RETURNING *
    `;

    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: "task.created",
      entityType: "task",
      entityId: task.id,
    });

    return ok(task, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}

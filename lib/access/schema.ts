import "server-only";

import { randomUUID } from "crypto";
import { sql } from "@/lib/db/neon";

const MIGRATION_NAME = "20260622170000_role_access_policy";
const MIGRATION_CHECKSUM =
  "a1c4e8f2b6d0497a5e3c9f1b8d2a47e60c5f93a1d7b2e8c4f06a93d5b1e74c28";

let ensured = false;

/**
 * Garante a tabela RoleAccessPolicy (controle de acesso configurável por cargo).
 * Idempotente, mesmo padrão de ensureOpenClawSchema.
 *
 * Sem linha para um (organizationId, role) = usa os padrões estáticos do código
 * (lib/permissions.ts). Zero quebra para o estado atual.
 */
export async function ensureAccessSchema() {
  if (ensured) return;

  await sql`
    CREATE TABLE IF NOT EXISTS "RoleAccessPolicy" (
      "id" TEXT NOT NULL,
      "organizationId" TEXT NOT NULL,
      "role" "Role" NOT NULL,
      "permissions" JSONB NOT NULL DEFAULT '[]',
      "allowedModels" JSONB NOT NULL DEFAULT '["*"]',
      "canUseJarvis" BOOLEAN NOT NULL DEFAULT false,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "RoleAccessPolicy_pkey" PRIMARY KEY ("id")
    )
  `;

  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS "RoleAccessPolicy_organizationId_role_key"
    ON "RoleAccessPolicy"("organizationId", "role")
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS "RoleAccessPolicy_organizationId_idx"
    ON "RoleAccessPolicy"("organizationId")
  `;

  await sql`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'RoleAccessPolicy_organizationId_fkey'
      ) THEN
        ALTER TABLE "RoleAccessPolicy"
        ADD CONSTRAINT "RoleAccessPolicy_organizationId_fkey"
        FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
      END IF;
    END $$;
  `;

  await markMigrationApplied();
  ensured = true;
}

async function markMigrationApplied() {
  const rows = await sql`
    SELECT to_regclass('_prisma_migrations') AS "tableName"
  `;
  if (!rows[0]?.tableName) return;

  await sql`
    INSERT INTO "_prisma_migrations" (
      "id",
      "checksum",
      "finished_at",
      "migration_name",
      "logs",
      "rolled_back_at",
      "started_at",
      "applied_steps_count"
    )
    SELECT
      ${randomUUID()},
      ${MIGRATION_CHECKSUM},
      NOW(),
      ${MIGRATION_NAME},
      NULL,
      NULL,
      NOW(),
      1
    WHERE NOT EXISTS (
      SELECT 1 FROM "_prisma_migrations"
      WHERE "migration_name" = ${MIGRATION_NAME}
    )
  `;
}

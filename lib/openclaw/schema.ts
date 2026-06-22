import "server-only";

import { randomUUID } from "crypto";
import { sql } from "@/lib/db/neon";

const MIGRATION_NAME = "20260622120000_multi_openclaw_agents";
const MIGRATION_CHECKSUM =
  "4f74d71943505d51fd0f2f5266ff8c6d8aadc973ce97dec2a5f0ed475280d207";

let ensured = false;

export async function ensureOpenClawSchema() {
  if (ensured) return;

  await sql`
    CREATE TABLE IF NOT EXISTS "OpenClawConnection" (
      "id" TEXT NOT NULL,
      "organizationId" TEXT NOT NULL,
      "name" TEXT NOT NULL,
      "gatewayUrl" TEXT NOT NULL,
      "encryptedAuthToken" TEXT NOT NULL,
      "externalAgentId" TEXT NOT NULL DEFAULT 'main',
      "status" "IntegrationStatus" NOT NULL DEFAULT 'not_configured',
      "isDefault" BOOLEAN NOT NULL DEFAULT false,
      "lastCheckedAt" TIMESTAMP(3),
      "lastError" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "OpenClawConnection_pkey" PRIMARY KEY ("id")
    )
  `;

  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS "OpenClawConnection_organizationId_name_key"
    ON "OpenClawConnection"("organizationId", "name")
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS "OpenClawConnection_organizationId_idx"
    ON "OpenClawConnection"("organizationId")
  `;

  await sql`
    ALTER TABLE "Agent"
    ADD COLUMN IF NOT EXISTS "openClawConnectionId" TEXT,
    ADD COLUMN IF NOT EXISTS "accessMode" TEXT NOT NULL DEFAULT 'all',
    ADD COLUMN IF NOT EXISTS "allowedRoles" JSONB NOT NULL DEFAULT '[]',
    ADD COLUMN IF NOT EXISTS "managerRoles" JSONB NOT NULL DEFAULT '[]'
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS "Agent_openClawConnectionId_idx"
    ON "Agent"("openClawConnectionId")
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS "AgentAccessGrant" (
      "id" TEXT NOT NULL,
      "agentId" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "canUse" BOOLEAN NOT NULL DEFAULT true,
      "canManage" BOOLEAN NOT NULL DEFAULT false,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "AgentAccessGrant_pkey" PRIMARY KEY ("id")
    )
  `;
  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS "AgentAccessGrant_agentId_userId_key"
    ON "AgentAccessGrant"("agentId", "userId")
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS "AgentAccessGrant_userId_idx"
    ON "AgentAccessGrant"("userId")
  `;

  await sql`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'OpenClawConnection_organizationId_fkey'
      ) THEN
        ALTER TABLE "OpenClawConnection"
        ADD CONSTRAINT "OpenClawConnection_organizationId_fkey"
        FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'Agent_openClawConnectionId_fkey'
      ) THEN
        ALTER TABLE "Agent"
        ADD CONSTRAINT "Agent_openClawConnectionId_fkey"
        FOREIGN KEY ("openClawConnectionId") REFERENCES "OpenClawConnection"("id")
        ON DELETE SET NULL ON UPDATE CASCADE;
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'AgentAccessGrant_agentId_fkey'
      ) THEN
        ALTER TABLE "AgentAccessGrant"
        ADD CONSTRAINT "AgentAccessGrant_agentId_fkey"
        FOREIGN KEY ("agentId") REFERENCES "Agent"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'AgentAccessGrant_userId_fkey'
      ) THEN
        ALTER TABLE "AgentAccessGrant"
        ADD CONSTRAINT "AgentAccessGrant_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id")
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

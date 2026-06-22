-- Multiple OpenClaw connections per organization.
CREATE TABLE "OpenClawConnection" (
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
);

CREATE UNIQUE INDEX "OpenClawConnection_organizationId_name_key" ON "OpenClawConnection"("organizationId", "name");
CREATE INDEX "OpenClawConnection_organizationId_idx" ON "OpenClawConnection"("organizationId");

ALTER TABLE "OpenClawConnection"
ADD CONSTRAINT "OpenClawConnection_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Agent"
ADD COLUMN "openClawConnectionId" TEXT,
ADD COLUMN "accessMode" TEXT NOT NULL DEFAULT 'all',
ADD COLUMN "allowedRoles" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN "managerRoles" JSONB NOT NULL DEFAULT '[]';

CREATE INDEX "Agent_openClawConnectionId_idx" ON "Agent"("openClawConnectionId");

ALTER TABLE "Agent"
ADD CONSTRAINT "Agent_openClawConnectionId_fkey"
FOREIGN KEY ("openClawConnectionId") REFERENCES "OpenClawConnection"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "AgentAccessGrant" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "canUse" BOOLEAN NOT NULL DEFAULT true,
    "canManage" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentAccessGrant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AgentAccessGrant_agentId_userId_key" ON "AgentAccessGrant"("agentId", "userId");
CREATE INDEX "AgentAccessGrant_userId_idx" ON "AgentAccessGrant"("userId");

ALTER TABLE "AgentAccessGrant"
ADD CONSTRAINT "AgentAccessGrant_agentId_fkey"
FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AgentAccessGrant"
ADD CONSTRAINT "AgentAccessGrant_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

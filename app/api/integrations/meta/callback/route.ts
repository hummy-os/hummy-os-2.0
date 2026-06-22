import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getCurrentUser } from "@/lib/auth/context";
import { env } from "@/lib/env";
import {
  exchangeCodeForToken,
  exchangeForLongLivedToken,
} from "@/lib/meta/oauth";
import { encryptSecret } from "@/lib/crypto";
import { createSystemLog, createAuditLog } from "@/lib/audit";
import { sql } from "@/lib/db/neon";

const SECRET = () => env.meta.encryptionSecret || env.encryptionKey;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookieState = cookies().get("meta_oauth_state")?.value;

  const ctx = await getCurrentUser();
  if (!ctx) return NextResponse.redirect(`${env.appUrl}/login`);

  if (!code || !state || state !== cookieState) {
    return NextResponse.redirect(
      `${env.appUrl}/integrations?error=meta_state_mismatch`,
    );
  }
  if (!state.startsWith(ctx.organization.id)) {
    return NextResponse.redirect(`${env.appUrl}/integrations?error=meta_org`);
  }

  try {
    const short = await exchangeCodeForToken(code);
    const long = await exchangeForLongLivedToken(short.accessToken).catch(
      () => short,
    );

    await sql`
      INSERT INTO "MetaConnection" (
        "id", "organizationId", "status", "encryptedAccessToken",
        "tokenExpiresAt", "lastError", "updatedAt"
      )
      VALUES (
        ${crypto.randomUUID()}, ${ctx.organization.id}, 'connected',
        ${encryptSecret(long.accessToken, SECRET())},
        ${long.expiresIn ? new Date(Date.now() + long.expiresIn * 1000) : null},
        NULL, NOW()
      )
      ON CONFLICT ("organizationId")
      DO UPDATE SET
        "status" = 'connected',
        "encryptedAccessToken" = EXCLUDED."encryptedAccessToken",
        "tokenExpiresAt" = EXCLUDED."tokenExpiresAt",
        "lastError" = NULL,
        "updatedAt" = NOW()
    `;

    await sql`
      UPDATE "Integration"
      SET "status" = 'connected', "lastCheckedAt" = NOW(), "updatedAt" = NOW()
      WHERE "organizationId" = ${ctx.organization.id}
        AND "type" = 'meta_ads'
    `;

    await createAuditLog({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      action: "meta.connected",
    });

    const res = NextResponse.redirect(
      `${env.appUrl}/integrations?connected=meta`,
    );
    res.cookies.delete("meta_oauth_state");
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : "erro desconhecido";
    await sql`
      UPDATE "MetaConnection"
      SET "status" = 'error', "lastError" = ${message}, "updatedAt" = NOW()
      WHERE "organizationId" = ${ctx.organization.id}
    `;
    await createSystemLog({
      organizationId: ctx.organization.id,
      level: "error",
      source: "meta",
      message: "Falha no callback OAuth da Meta",
      metadata: { error: message },
    });
    return NextResponse.redirect(
      `${env.appUrl}/integrations?error=meta_oauth_failed`,
    );
  }
}

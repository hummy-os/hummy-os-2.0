"use client";

import { useState } from "react";
import { Plug, Bot, Megaphone, Webhook, Github, Mail, MessageCircle, Plus } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/states";

type OpenClaw = {
  configured: boolean;
  baseUrl: string;
  tokenMasked: string;
  status: string;
  lastCheckedAt: string | null;
  connections: {
    id: string;
    name: string;
    gatewayUrl: string;
    externalAgentId: string;
    status: string;
    isDefault: boolean;
    tokenMasked: string;
    lastCheckedAt: string | null;
    lastError: string | null;
  }[];
};
type Meta = {
  appConfigured: boolean;
  status: string;
  lastSyncedAt: string | null;
  lastError: string | null;
};
type Other = { id: string; name: string; status: string };
type Log = {
  id: string;
  provider: string;
  level: string;
  action: string;
  message: string | null;
  createdAt: string;
};

const ICONS: Record<string, React.ReactNode> = {
  WhatsApp: <MessageCircle size={18} />,
  Webhook: <Webhook size={18} />,
  GitHub: <Github size={18} />,
  "E-mail": <Mail size={18} />,
};

export function IntegrationsGrid({
  canManage,
  openclaw,
  meta,
  others,
  recentLogs,
}: {
  canManage: boolean;
  openclaw: OpenClaw;
  meta: Meta;
  others: Other[];
  recentLogs: Log[];
}) {
  const [ocStatus, setOcStatus] = useState(openclaw.status);
  const [connections, setConnections] = useState(openclaw.connections);
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState<string | null>(null);

  async function testOpenClaw() {
    setTesting(true);
    setTestMsg(null);
    const res = await fetch("/api/integrations/openclaw/test", {
      method: "POST",
    });
    const json = await readApiJson(res);
    if (json.ok) {
      setOcStatus(
        json.data.healthy
          ? "connected"
          : json.data.configured
            ? "error"
            : "not_configured",
      );
      setTestMsg(
        json.data.healthy
          ? "Conexão OK."
          : json.data.configured
            ? "Configurado, mas sem resposta saudável."
            : "OpenClaw não configurado (defina as variáveis de ambiente).",
      );
    } else {
      setTestMsg(json.error ?? "Falha no teste");
    }
    setTesting(false);
  }

  async function saveConnection(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setTesting(true);
    setTestMsg(null);
    const formElement = e.currentTarget;
    const form = new FormData(formElement);

    try {
      const res = await fetch("/api/integrations/openclaw/connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.get("name"),
          gatewayUrl: form.get("gatewayUrl"),
          authToken: form.get("authToken"),
          externalAgentId: form.get("externalAgentId") || "main",
          isDefault: form.get("isDefault") === "on",
        }),
      });
      const json = await readApiJson(res);
      if (json.ok) {
        const list = await fetch("/api/integrations/openclaw/connections");
        const listJson = await readApiJson(list);
        if (listJson.ok) setConnections(listJson.data);
        setTestMsg("Conexão salva.");
        formElement.reset();
      } else {
        setTestMsg(json.error ?? "Falha ao salvar conexão.");
      }
    } catch (error) {
      setTestMsg(
        error instanceof Error
          ? error.message
          : "Falha ao salvar conexão.",
      );
    } finally {
      setTesting(false);
    }
  }

  async function testConnection(id: string) {
    setTesting(true);
    setTestMsg(null);
    const res = await fetch(`/api/integrations/openclaw/connections/${id}/test`, {
      method: "POST",
    });
    const json = await readApiJson(res);
    setTestMsg(
      json.ok
        ? json.data.healthy
          ? "Conexão OK."
          : json.data.lastError ?? "Conexão com erro."
        : json.error ?? "Falha no teste.",
    );
    const list = await fetch("/api/integrations/openclaw/connections");
    const listJson = await readApiJson(list);
    if (listJson.ok) setConnections(listJson.data);
    setTesting(false);
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        {/* OpenClaw */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bot size={18} className="text-brand-400" />
                <CardTitle>OpenClaw</CardTitle>
              </div>
              <StatusBadge value={ocStatus} />
            </div>
          </CardHeader>
          <CardContent className="space-y-2 text-xs text-slate-400">
            <Row label="Base URL" value={openclaw.baseUrl} />
            <Row label="Token" value={openclaw.tokenMasked} />
            <Row
              label="Último teste"
              value={openclaw.lastCheckedAt ?? "nunca"}
            />
            <p className="pt-1 text-[11px] text-slate-500">
              Configurado por variáveis de ambiente: OPENCLAW_BASE_URL,
              OPENCLAW_AUTH_TOKEN, OPENCLAW_DEFAULT_AGENT_ID.
            </p>
            <div className="space-y-2 pt-2">
              {connections.length === 0 ? (
                <p className="rounded-lg border border-border-subtle bg-bg-base p-3 text-xs text-slate-500">
                  Nenhuma conexão OpenClaw cadastrada no sistema.
                </p>
              ) : (
                connections.map((connection) => (
                  <div
                    key={connection.id}
                    className="rounded-lg border border-border-subtle bg-bg-base p-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-200">
                          {connection.name}
                        </p>
                        <p className="truncate text-[11px] text-slate-500">
                          {connection.gatewayUrl} · agente {connection.externalAgentId}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Token {connection.tokenMasked}
                          {connection.isDefault ? " · padrão" : ""}
                        </p>
                        {connection.lastError && (
                          <p className="text-[11px] text-red-300">
                            {connection.lastError}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <StatusBadge value={connection.status} />
                        {canManage && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => testConnection(connection.id)}
                            loading={testing}
                          >
                            Testar
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
            {canManage && (
              <div className="flex flex-col gap-3 pt-2">
                <Button size="sm" onClick={testOpenClaw} loading={testing}>
                  Testar padrão legado
                </Button>
                <form
                  onSubmit={saveConnection}
                  className="grid grid-cols-1 gap-2 rounded-lg border border-border-subtle bg-bg-base p-3 md:grid-cols-2"
                >
                  <input
                    name="name"
                    required
                    placeholder="Nome da conexão"
                    className="rounded-lg border border-border-subtle bg-bg-surface px-3 py-2 text-xs text-slate-200"
                  />
                  <input
                    name="gatewayUrl"
                    required
                    placeholder="https://openclaw.exemplo.com"
                    className="rounded-lg border border-border-subtle bg-bg-surface px-3 py-2 text-xs text-slate-200"
                  />
                  <p className="md:col-span-2 text-[11px] text-slate-500">
                    Use uma URL acessível pela Cloudflare, como túnel HTTPS. IP local ou localhost não responde no deploy.
                  </p>
                  <input
                    name="authToken"
                    required
                    placeholder="Token"
                    type="password"
                    className="rounded-lg border border-border-subtle bg-bg-surface px-3 py-2 text-xs text-slate-200"
                  />
                  <input
                    name="externalAgentId"
                    placeholder="Agent ID no OpenClaw, ex: main"
                    className="rounded-lg border border-border-subtle bg-bg-surface px-3 py-2 text-xs text-slate-200"
                  />
                  <label className="flex items-center gap-2 text-[11px] text-slate-400">
                    <input name="isDefault" type="checkbox" className="accent-brand" />
                    Usar como padrão
                  </label>
                  <Button size="sm" type="submit" loading={testing}>
                    <Plus size={14} /> Salvar OpenClaw
                  </Button>
                </form>
                {testMsg && <span className="text-xs">{testMsg}</span>}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Meta Ads */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Megaphone size={18} className="text-brand-400" />
                <CardTitle>Meta Ads</CardTitle>
              </div>
              <StatusBadge value={meta.status} />
            </div>
          </CardHeader>
          <CardContent className="space-y-2 text-xs text-slate-400">
            <Row
              label="App configurado"
              value={meta.appConfigured ? "Sim" : "Não"}
            />
            <Row
              label="Última sincronização"
              value={meta.lastSyncedAt ?? "nunca"}
            />
            {meta.lastError && (
              <Row label="Último erro" value={meta.lastError} />
            )}
            {!meta.appConfigured ? (
              <p className="pt-1 text-[11px] text-slate-500">
                Configure META_APP_ID, META_APP_SECRET, META_REDIRECT_URI e
                META_ENCRYPTION_SECRET no .env para habilitar a conexão OAuth.
              </p>
            ) : (
              canManage && (
                <a
                  href="/api/integrations/meta/connect"
                  className="mt-2 inline-flex rounded-lg bg-brand px-3 py-1.5 text-xs font-medium text-black"
                >
                  Conectar conta Meta
                </a>
              )
            )}
          </CardContent>
        </Card>

        {/* Outras */}
        <Card>
          <CardHeader>
            <CardTitle>Outras integrações</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-3">
              {others.map((o) => (
                <div
                  key={o.id}
                  className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-base p-3"
                >
                  <div className="flex items-center gap-2 text-sm text-slate-200">
                    {ICONS[o.name] ?? <Plug size={18} />}
                    {o.name}
                  </div>
                  <StatusBadge value={o.status} />
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-slate-500">
              Estrutura pronta. Conecte conforme as credenciais forem
              configuradas.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Logs recentes */}
      <Card>
        <CardHeader>
          <CardTitle>Logs de integração</CardTitle>
        </CardHeader>
        <CardContent>
          {recentLogs.length === 0 ? (
            <EmptyState title="Sem chamadas registradas" />
          ) : (
            <ul className="space-y-2">
              {recentLogs.map((l) => (
                <li
                  key={l.id}
                  className="rounded-lg border border-border-subtle bg-bg-base p-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-300">
                      {l.provider}
                    </span>
                    <StatusBadge value={l.level} />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">{l.action}</p>
                  {l.message && (
                    <p className="text-[11px] text-slate-500">{l.message}</p>
                  )}
                  <p className="mt-0.5 text-[10px] text-slate-600">
                    {l.createdAt}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

async function readApiJson(res: Response) {
  return res.json().catch(() => ({
    ok: false,
    error: `Resposta inválida do servidor (${res.status}).`,
  }));
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-slate-500">{label}</span>
      <span className="truncate text-slate-300">{value}</span>
    </div>
  );
}

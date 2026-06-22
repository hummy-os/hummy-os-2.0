"use client";

import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type RoleConfig = {
  role: string;
  label: string;
  configured: boolean;
  permissions: string[];
  allowedModels: string[];
  canUseJarvis: boolean;
};

type PermissionGroup = { label: string; permissions: string[] };
type ModelOption = { id: string; label: string; provider: string };

const PERMISSION_LABELS: Record<string, string> = {
  "org:manage": "Gerenciar organização",
  "team:view": "Ver equipe",
  "team:manage": "Gerenciar equipe",
  "agents:view": "Ver agentes",
  "agents:manage": "Gerenciar agentes",
  "chat:use": "Usar chat IA",
  "jarvis:use": "Usar Jarvis",
  "meta:view": "Ver Meta Ads",
  "meta:sync": "Sincronizar Meta Ads",
  "recommendations:view": "Ver recomendações",
  "recommendations:create": "Criar recomendações",
  "approvals:view": "Ver aprovações",
  "approvals:request": "Solicitar aprovações",
  "approvals:decide": "Decidir aprovações",
  "approvals:decide_traffic": "Decidir aprovações de tráfego",
  "tasks:view": "Ver tarefas",
  "tasks:manage": "Gerenciar tarefas",
  "creatives:view": "Ver criativos",
  "creatives:manage": "Gerenciar criativos",
  "creatives:approve": "Aprovar criativos",
  "compliance:view": "Ver compliance",
  "compliance:override": "Sobrescrever compliance",
  "leads:view": "Ver leads",
  "leads:manage": "Gerenciar leads",
  "sales:view": "Ver vendas",
  "knowledge:view": "Ver conhecimento",
  "knowledge:manage": "Gerenciar conhecimento",
  "integrations:view": "Ver integrações",
  "integrations:manage": "Gerenciar integrações",
  "logs:view": "Ver logs",
  "reports:view": "Ver relatórios",
  "reports:create": "Criar relatórios",
  "ai_usage:view": "Ver uso de IA",
  "ai_usage:manage": "Gerenciar uso de IA",
  "settings:view": "Ver configurações",
  "settings:manage": "Gerenciar configurações",
  "admin:access": "Acesso admin",
};

export function AccessControlPanel({
  roles,
  permissionGroups,
  models,
}: {
  roles: RoleConfig[];
  permissionGroups: PermissionGroup[];
  models: ModelOption[];
}) {
  const [configs, setConfigs] = useState<RoleConfig[]>(roles);
  const [activeRole, setActiveRole] = useState<string>(roles[0]?.role ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const active = useMemo(
    () => configs.find((c) => c.role === activeRole) ?? configs[0],
    [configs, activeRole],
  );

  const allModelsAllowed = active
    ? active.allowedModels.includes("*") || active.allowedModels.length === 0
    : true;

  function update(role: string, patch: Partial<RoleConfig>) {
    setConfigs((prev) =>
      prev.map((c) => (c.role === role ? { ...c, ...patch } : c)),
    );
  }

  function togglePermission(perm: string) {
    if (!active) return;
    const has = active.permissions.includes(perm);
    const next = has
      ? active.permissions.filter((p) => p !== perm)
      : [...active.permissions, perm];
    update(active.role, { permissions: next });
  }

  function toggleModel(id: string) {
    if (!active) return;
    const current = allModelsAllowed ? models.map((m) => m.id) : active.allowedModels;
    const has = current.includes(id);
    const next = has ? current.filter((m) => m !== id) : [...current, id];
    update(active.role, { allowedModels: next.length ? next : [] });
  }

  function setAllModels(all: boolean) {
    if (!active) return;
    update(active.role, { allowedModels: all ? ["*"] : [] });
  }

  async function save() {
    if (!active) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/access", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: active.role,
          permissions: active.permissions,
          allowedModels: allModelsAllowed ? ["*"] : active.allowedModels,
          canUseJarvis: active.canUseJarvis,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({ type: "err", text: data?.error || "Falha ao salvar." });
      } else {
        update(active.role, { configured: true });
        setMessage({ type: "ok", text: `Acesso de ${active.label} salvo.` });
      }
    } catch {
      setMessage({ type: "err", text: "Erro de rede ao salvar." });
    } finally {
      setSaving(false);
    }
  }

  async function reset() {
    if (!active) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch(
        `/api/admin/access?role=${encodeURIComponent(active.role)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setMessage({ type: "err", text: data?.error || "Falha ao restaurar." });
      } else {
        update(active.role, { configured: false });
        setMessage({
          type: "ok",
          text: `${active.label} voltou aos padrões. Recarregue para ver os valores padrão.`,
        });
      }
    } catch {
      setMessage({ type: "err", text: "Erro de rede ao restaurar." });
    } finally {
      setSaving(false);
    }
  }

  if (!active) return null;

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-[220px_1fr]">
      {/* Seletor de cargo */}
      <Card className="h-fit">
        <CardHeader>
          <CardTitle>Cargos</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1">
          {configs.map((c) => (
            <button
              key={c.role}
              onClick={() => {
                setActiveRole(c.role);
                setMessage(null);
              }}
              className={cn(
                "flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition",
                c.role === activeRole
                  ? "bg-brand text-black font-medium"
                  : "text-slate-300 hover:bg-bg-elevated",
              )}
            >
              <span>{c.label}</span>
              {c.configured && (
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    c.role === activeRole ? "bg-black/60" : "bg-brand",
                  )}
                  title="Personalizado"
                />
              )}
            </button>
          ))}
        </CardContent>
      </Card>

      {/* Editor do cargo ativo */}
      <div className="space-y-4">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>
              {active.label}{" "}
              {active.configured ? (
                <Badge tone="brand">Personalizado</Badge>
              ) : (
                <Badge tone="neutral">Padrão</Badge>
              )}
            </CardTitle>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={reset} disabled={saving}>
                Restaurar padrão
              </Button>
              <Button size="sm" onClick={save} loading={saving}>
                Salvar
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {message && (
              <div
                className={cn(
                  "mb-3 rounded-lg px-3 py-2 text-xs",
                  message.type === "ok"
                    ? "bg-emerald-500/10 text-emerald-300"
                    : "bg-red-500/10 text-red-300",
                )}
              >
                {message.text}
              </div>
            )}

            {/* Jarvis */}
            <label className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-base px-3 py-2.5">
              <div>
                <p className="text-sm font-medium text-slate-100">Acesso ao Jarvis</p>
                <p className="text-xs text-slate-500">
                  Libera a página e o assistente de voz Jarvis para este cargo.
                </p>
              </div>
              <input
                type="checkbox"
                checked={active.canUseJarvis}
                onChange={(e) =>
                  update(active.role, { canUseJarvis: e.target.checked })
                }
                className="h-5 w-5 accent-brand"
              />
            </label>
          </CardContent>
        </Card>

        {/* Modelos de IA */}
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>IAs permitidas</CardTitle>
            <label className="flex items-center gap-2 text-xs text-slate-400">
              <input
                type="checkbox"
                checked={allModelsAllowed}
                onChange={(e) => setAllModels(e.target.checked)}
                className="h-4 w-4 accent-brand"
              />
              Todas as IAs
            </label>
          </CardHeader>
          <CardContent>
            <div className="grid gap-2 sm:grid-cols-2">
              {models.map((m) => {
                const checked =
                  allModelsAllowed || active.allowedModels.includes(m.id);
                return (
                  <label
                    key={m.id}
                    className={cn(
                      "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm",
                      allModelsAllowed
                        ? "border-border-subtle opacity-60"
                        : "border-border-subtle",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={allModelsAllowed}
                      onChange={() => toggleModel(m.id)}
                      className="h-4 w-4 accent-brand"
                    />
                    <span className="text-slate-200">{m.label}</span>
                    <span className="ml-auto text-[10px] uppercase tracking-wide text-slate-500">
                      {m.provider}
                    </span>
                  </label>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* Permissões por setor */}
        <Card>
          <CardHeader>
            <CardTitle>Setores e permissões</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {permissionGroups.map((group) => (
              <div key={group.label}>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                  {group.label}
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {group.permissions.map((perm) => (
                    <label
                      key={perm}
                      className="flex items-center gap-2 rounded-lg border border-border-subtle bg-bg-base px-3 py-2 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={active.permissions.includes(perm)}
                        onChange={() => togglePermission(perm)}
                        className="h-4 w-4 accent-brand"
                      />
                      <span className="text-slate-200">
                        {PERMISSION_LABELS[perm] ?? perm}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

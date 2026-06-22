"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";

type ModelOption = { id: string; label: string; provider: string };
type OpenClawConnection = { id: string; name: string; status: string };
type RoleOption = { value: string; label: string };

export function AgentCreateForm({
  models,
  openClawConnections,
  roles,
}: {
  models: ModelOption[];
  openClawConnections: OpenClawConnection[];
  roles: RoleOption[];
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const form = new FormData(e.currentTarget);

    const modelId = String(form.get("modelName") || "");
    const provider =
      models.find((m) => m.id === modelId)?.provider ?? "anthropic";

    const res = await fetch("/api/agents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.get("name"),
        description: form.get("description") || undefined,
        systemPrompt: form.get("systemPrompt") || "",
        modelProvider: provider,
        modelName: modelId,
        openClawConnectionId: form.get("openClawConnectionId") || null,
        temperature: Number(form.get("temperature")),
        maxTokens: Number(form.get("maxTokens")),
        status: form.get("status"),
        requiresApprovalForActions: form.get("requiresApproval") === "on",
        accessMode: form.get("accessMode"),
        allowedRoles: form.getAll("allowedRoles"),
        managerRoles: form.getAll("managerRoles"),
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok !== false) {
      const id = json.data?.id ?? json.id;
      router.push(id ? `/agents/${id}` : "/agents");
      router.refresh();
      return;
    }
    setError(json.error ?? "Falha ao criar o agente.");
    setSaving(false);
  }

  return (
    <form onSubmit={create} className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Prompt do sistema</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label htmlFor="systemPrompt">Instruções do agente (system prompt)</Label>
            <Textarea
              id="systemPrompt"
              name="systemPrompt"
              rows={14}
              placeholder="Você é um agente especialista em..."
              className="font-mono text-xs"
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Configuração</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label htmlFor="name">Nome</Label>
            <Input id="name" name="name" required placeholder="Ex: Analista de Tráfego" />
          </div>
          <div>
            <Label htmlFor="description">Descrição</Label>
            <Textarea id="description" name="description" rows={2} />
          </div>
          <div>
            <Label htmlFor="modelName">Modelo de IA</Label>
            {models.length === 0 ? (
              <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
                Nenhum modelo liberado para o seu cargo. Ajuste em Controle de Acesso.
              </p>
            ) : (
              <Select id="modelName" name="modelName" defaultValue={models[0]?.id}>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} ({m.provider})
                  </option>
                ))}
              </Select>
            )}
          </div>
          <div>
            <Label htmlFor="openClawConnectionId">Conexão OpenClaw</Label>
            <Select id="openClawConnectionId" name="openClawConnectionId" defaultValue="">
              <option value="">Usar padrão/global</option>
              {openClawConnections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.status})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="temperature">Temperatura</Label>
              <Input
                id="temperature"
                name="temperature"
                type="number"
                step="0.1"
                min="0"
                max="2"
                defaultValue={0.7}
              />
            </div>
            <div>
              <Label htmlFor="maxTokens">Máx. tokens</Label>
              <Input
                id="maxTokens"
                name="maxTokens"
                type="number"
                defaultValue={2048}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="status">Status</Label>
            <Select id="status" name="status" defaultValue="active">
              <option value="active">Ativo</option>
              <option value="inactive">Inativo</option>
              <option value="draft">Rascunho</option>
              <option value="archived">Arquivado</option>
            </Select>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              name="requiresApproval"
              defaultChecked
              className="accent-brand"
            />
            Exige aprovação humana para ações
          </label>

          <div className="space-y-3 rounded-lg border border-border-subtle bg-bg-base p-3">
            <div>
              <Label htmlFor="accessMode">Acesso ao agente</Label>
              <Select id="accessMode" name="accessMode" defaultValue="all">
                <option value="all">Todos com chat</option>
                <option value="roles">Somente cargos</option>
                <option value="users">Somente usuários escolhidos</option>
              </Select>
            </div>
            <CheckList title="Cargos que podem usar" name="allowedRoles" options={roles} />
            <CheckList title="Cargos que podem mexer" name="managerRoles" options={roles} />
            <p className="text-[11px] text-slate-500">
              O acesso por usuários específicos pode ser ajustado após criar o agente.
            </p>
          </div>

          {error && <p className="text-xs text-red-300">{error}</p>}
          <Button
            type="submit"
            loading={saving}
            disabled={models.length === 0}
            className="w-full"
          >
            Criar agente
          </Button>
        </CardContent>
      </Card>
    </form>
  );
}

function CheckList({
  title,
  name,
  options,
}: {
  title: string;
  name: string;
  options: { value: string; label: string }[];
}) {
  return (
    <div>
      <p className="mb-2 text-xs font-medium text-slate-300">{title}</p>
      <div className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-border-subtle p-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex items-center gap-2 text-[11px] text-slate-400"
          >
            <input
              type="checkbox"
              name={name}
              value={option.value}
              className="accent-brand"
            />
            <span className="truncate">{option.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

/**
 * Catálogo central de modelos de IA disponíveis no HummyOS.
 * Usado para o seletor de modelo (chat / editor de agente) e para o
 * controle de acesso por cargo (allowedModels na RoleAccessPolicy).
 */

export type ModelProvider = "anthropic" | "openai" | "openclaw";

export type ModelCatalogItem = {
  /** Identificador estável usado em Agent.modelName e allowedModels. */
  id: string;
  label: string;
  provider: ModelProvider;
  /** Descrição curta para a UI. */
  description?: string;
};

export const MODEL_CATALOG: ModelCatalogItem[] = [
  {
    id: "claude-opus-4-8",
    label: "Claude Opus 4.8",
    provider: "anthropic",
    description: "Mais capaz. Tarefas complexas e raciocínio.",
  },
  {
    id: "claude-sonnet-4-6",
    label: "Claude Sonnet 4.6",
    provider: "anthropic",
    description: "Equilíbrio entre custo e capacidade.",
  },
  {
    id: "claude-haiku-4-5",
    label: "Claude Haiku 4.5",
    provider: "anthropic",
    description: "Rápido e econômico.",
  },
  {
    id: "gpt-4o",
    label: "GPT-4o",
    provider: "openai",
    description: "OpenAI multimodal.",
  },
  {
    id: "gpt-4o-mini",
    label: "GPT-4o mini",
    provider: "openai",
    description: "OpenAI rápido e econômico.",
  },
  {
    id: "openclaw",
    label: "OpenClaw (agente conectado)",
    provider: "openclaw",
    description: "Roteia para um agente OpenClaw configurado.",
  },
];

export const ALL_MODEL_IDS: string[] = MODEL_CATALOG.map((m) => m.id);

/** Curinga: cargo pode usar qualquer modelo. */
export const MODEL_WILDCARD = "*";

export function isKnownModel(id: string): boolean {
  return ALL_MODEL_IDS.includes(id);
}

export function modelLabel(id: string): string {
  return MODEL_CATALOG.find((m) => m.id === id)?.label ?? id;
}

export function providerForModel(id: string): ModelProvider | null {
  return MODEL_CATALOG.find((m) => m.id === id)?.provider ?? null;
}

/**
 * Resolve a lista efetiva de modelos a partir de uma allowedModels salva.
 * `["*"]` ou vazio = todos os modelos do catálogo.
 */
export function resolveAllowedModels(allowed: string[] | null | undefined): string[] {
  if (!allowed || allowed.length === 0) return ALL_MODEL_IDS;
  if (allowed.includes(MODEL_WILDCARD)) return ALL_MODEL_IDS;
  return allowed.filter((id) => isKnownModel(id));
}

export function isModelAllowed(
  modelId: string,
  allowed: string[] | null | undefined,
): boolean {
  return resolveAllowedModels(allowed).includes(modelId);
}

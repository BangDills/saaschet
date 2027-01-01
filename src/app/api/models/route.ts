import { NextResponse } from "next/server";
import {
  defaultModels,
  vendorOrder,
  isAgentCapable,
  isMultimodal,
  PROVIDER_ENV_KEYS,
} from "@/lib/chat/models";
import type { ModelInfo } from "@/lib/chat/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Cache the model list for an hour at the edge.
export const revalidate = 3600;

const FIREWORKS_BASE_URL =
  process.env.FIREWORKS_BASE_URL ?? "https://api.fireworks.ai/inference/v1";

type DOModelEntry = {
  id: string;
  object?: string;
  owned_by?: string;
  supports_chat?: boolean;
  supports_image_input?: boolean;
  kind?: string;
};

type DOModelListResponse = {
  data?: DOModelEntry[];
};

/**
 * Best-effort vendor label from the model id.
 */
function vendorFromId(id: string): string {
  const lower = id.toLowerCase();
  if (lower.includes("claude") || lower.startsWith("anthropic"))
    return "Anthropic";
  if (lower.includes("gpt") || lower.startsWith("openai") || lower.startsWith("o1") || lower.startsWith("o3"))
    return "OpenAI";
  if (lower.includes("deepseek")) return "DeepSeek";
  if (lower.includes("gemma") || lower.includes("gemini")) return "Google";
  if (lower.includes("llama") || lower.includes("maverick")) return "Meta";
  if (lower.includes("qwen")) return "Qwen";
  if (lower.includes("kimi")) return "Kimi";
  if (lower.includes("minimax") || lower.includes("abab")) return "MiniMax";
  if (lower.includes("mistral") || lower.includes("codestral") || lower.includes("mixtral"))
    return "Mistral";
  if (lower.includes("glm")) return "GLM";
  if (lower.includes("arcee") || lower.includes("trinity")) return "Arcee";
  if (lower.includes("phi")) return "Microsoft";
  if (lower.includes("jamba")) return "AI21";
  if (lower.includes("command") || lower.includes("cohere")) return "Cohere";
  if (lower.includes("falcon")) return "TII";
  return "Other";
}

function prettyLabel(id: string): string {
  return id
    .replace(/^accounts\/fireworks\/models\//, "")
    .replace(/^anthropic-/, "")
    .replace(/^openai-/, "")
    .replace(/-instruct$/, "")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** True when the model's provider has an API key configured on the server. */
function isConfigured(m: ModelInfo): boolean {
  return !!process.env[PROVIDER_ENV_KEYS[m.provider ?? "fireworks"]];
}

/**
 * Static catalog limited to configured providers. Gateway providers
 * (OpenCode Go, Command Code) expose a fixed DeepSeek-only list, so their
 * entries come from defaultModels rather than a live /models fetch.
 */
function configuredStatic(): ModelInfo[] {
  const configured = defaultModels.filter(isConfigured);
  // Never return an empty selector: if nothing is configured, show the
  // Fireworks catalog so /api/chat can surface the missing-key error.
  return configured.length > 0
    ? configured
    : defaultModels.filter((m) => (m.provider ?? "fireworks") === "fireworks");
}

/** Sort: known vendors first (by vendorOrder), then alphabetical. */
function sortByVendor(a: ModelInfo, b: ModelInfo): number {
  const ai = vendorOrder.indexOf(a.vendor as (typeof vendorOrder)[number]);
  const bi = vendorOrder.indexOf(b.vendor as (typeof vendorOrder)[number]);
  const aIdx = ai === -1 ? vendorOrder.length : ai;
  const bIdx = bi === -1 ? vendorOrder.length : bi;
  if (aIdx !== bIdx) return aIdx - bIdx;
  return a.label.localeCompare(b.label);
}

const OPENROUTER_BASE_URL =
  process.env.OPENROUTER_BASE_URL ?? "https://openrouter.ai/api/v1";

const ALLOWED_FIREWORKS_MODELS = new Set([
  "accounts/fireworks/models/glm-5p2",
  "accounts/fireworks/models/kimi-k2p7-code",
  "accounts/fireworks/models/kimi-k3",
  "accounts/fireworks/models/minimax-m3",
  "accounts/fireworks/models/deepseek-v4-flash",
  "accounts/fireworks/models/deepseek-v4-flash-0731",
  "accounts/fireworks/models/deepseek-v4-pro",
  "accounts/fireworks/models/qwen3p7-plus",
]);

type OpenRouterModelEntry = {
  id: string;
  name?: string;
};

async function fetchFireworksModels(apiKey: string): Promise<{
  models: ModelInfo[];
  live: boolean;
}> {
  const fireworksStatic = defaultModels.filter(
    (m) => (m.provider ?? "fireworks") === "fireworks",
  );
  const staticById = new Map(fireworksStatic.map((m) => [m.id, m]));

  try {
    const res = await fetch(`${FIREWORKS_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      next: { revalidate: 3600 },
    });
    if (!res.ok) return { models: fireworksStatic, live: false };

    const json = (await res.json()) as DOModelListResponse;
    const items = json.data ?? [];
    const live: ModelInfo[] = items
      .filter(
        (m) => ALLOWED_FIREWORKS_MODELS.has(m.id) && m.supports_chat !== false,
      )
      .map((m) => {
        const known = staticById.get(m.id);
        return {
          id: m.id,
          label: known?.label ?? prettyLabel(m.id),
          tag: known?.tag,
          vendor: vendorFromId(m.id),
          agentCapable: known?.agentCapable ?? isAgentCapable(m.id),
          multimodal: known?.multimodal ?? isMultimodal(m.id),
          provider: "fireworks",
        } satisfies ModelInfo;
      });

    const liveIds = new Set(live.map((m) => m.id));
    return {
      models: [...live, ...fireworksStatic.filter((m) => !liveIds.has(m.id))],
      live: true,
    };
  } catch {
    return { models: fireworksStatic, live: false };
  }
}

async function fetchOpenRouterFreeModels(apiKey: string): Promise<{
  models: ModelInfo[];
  live: boolean;
}> {
  const autoRouter = defaultModels.find(
    (m) => m.id === "openrouter/openrouter/free",
  );
  const fallback = defaultModels.filter((m) => m.provider === "openrouter");

  try {
    const res = await fetch(`${OPENROUTER_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      next: { revalidate: 3600 },
    });
    if (!res.ok) return { models: fallback, live: false };

    const json = (await res.json()) as { data?: OpenRouterModelEntry[] };
    const items = json.data ?? [];

    const liveDeepSeek: ModelInfo[] = items
      .filter(
        (m) => m.id.startsWith("deepseek/") && m.id.endsWith(":free"),
      )
      .map((m) => {
        const cleanName = (m.name ?? m.id)
          .replace(/^DeepSeek:\s*/i, "")
          .replace(/\s*\(free\)$/i, "")
          .trim();
        return {
          id: `openrouter/${m.id}`,
          label: `${cleanName} · OpenRouter`,
          vendor: "DeepSeek",
          tag: "OpenRouter Free",
          agentCapable: true,
          free: true,
          provider: "openrouter",
        } satisfies ModelInfo;
      });

    return {
      models: autoRouter ? [autoRouter, ...liveDeepSeek] : liveDeepSeek,
      live: true,
    };
  } catch {
    return { models: fallback, live: false };
  }
}

export async function GET() {
  const fireworksKey = process.env.FIREWORKS_API_KEY;
  const openrouterKey = process.env.OPENROUTER_API_KEY;

  if (!fireworksKey && !openrouterKey) {
    return NextResponse.json({
      models: configuredStatic().sort(sortByVendor),
      source: "fallback",
    });
  }

  const [fw, or] = await Promise.all([
    fireworksKey ? fetchFireworksModels(fireworksKey) : Promise.resolve(null),
    openrouterKey
      ? fetchOpenRouterFreeModels(openrouterKey)
      : Promise.resolve(null),
  ]);

  const merged = [...(fw?.models ?? []), ...(or?.models ?? [])];
  const anyLive = Boolean(fw?.live || or?.live);

  return NextResponse.json({
    models: (merged.length > 0 ? merged : configuredStatic()).sort(sortByVendor),
    source: anyLive ? "live" : "fallback",
  });
}

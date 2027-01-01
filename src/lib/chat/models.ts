import type { ModelInfo } from "./types";

/**
 * Vendor display order in the model selector.
 */
export const vendorOrder = [
  "OpenAI",
  "DeepSeek",
  "GLM",
  "Qwen",
  "Kimi",
  "MiniMax",
] as const;

/**
 * Model IDs that are NOT chat models and should be excluded from the
 * selector. Embedding, image-gen, TTS, reranker, video, and router models.
 */
const NON_CHAT_PATTERNS = [
  "embedding",
  "reranker",
  "gpt-image",
  "stable-diffusion",
  "wan2",
  "tts",
  "router:",
  "all-mini-lm",
  "bge-",
  "e5-large",
  "gte-large",
  "multi-qa",
  "gpt-oss-",    // fine-tuning base models, not chat
];

/** Returns true when the model id is NOT a chat model. */
export function isNonChatModel(id: string): boolean {
  const lower = id.toLowerCase();
  return NON_CHAT_PATTERNS.some((p) => lower.includes(p));
}

/**
 * Model IDs that are known to handle tool-calling well and are suitable
 * for Agent Mode (multi-step coding tasks with GitHub + sandbox tools).
 *
 * Criteria: strong reasoning, reliable tool calling, large output window,
 * good at code generation and understanding.
 */
export const agentCapableModels = new Set([
  // Fireworks AI — all support function-calling per Fireworks docs (verified)
  "accounts/fireworks/models/glm-5p2",
  "accounts/fireworks/models/kimi-k2p7-code",
  "accounts/fireworks/models/kimi-k3",
  "accounts/fireworks/models/minimax-m3",
  "accounts/fireworks/models/deepseek-v4-flash",
  "accounts/fireworks/models/deepseek-v4-flash-0731",
  "accounts/fireworks/models/deepseek-v4-pro",
  "accounts/fireworks/models/qwen3p7-plus",
  // OpenRouter free tier (auto-router + any live DeepSeek :free model)
  "openrouter/openrouter/free",
  "openrouter/deepseek/deepseek-chat:free",
]);

/** Check if a model is suitable for agent mode (tool calling). */
export function isAgentCapable(modelId: string): boolean {
  if (agentCapableModels.has(modelId)) return true;
  return isAllowedOpenRouterModel(modelId);
}

/**
 * Dynamic allowlist check for OpenRouter models so live `:free` DeepSeek
 * models discovered by `/api/models` are accepted by `/api/chat` even when
 * OpenRouter rotates its `:free` slugs.
 */
export function isAllowedOpenRouterModel(modelId: string): boolean {
  if (modelId === "openrouter/openrouter/free") return true;
  return (
    modelId.startsWith("openrouter/deepseek/") && modelId.endsWith(":free")
  );
}

/**
 * Model IDs that support vision/multimodal input.
 */
export const multimodalModels = new Set([
  "accounts/fireworks/models/qwen3p7-plus",
  "accounts/fireworks/models/minimax-m3",
  "accounts/fireworks/models/kimi-k2p7-code",
  "accounts/fireworks/models/kimi-k3",
]);

/** Check if a model supports vision/multimodal input. */
export function isMultimodal(modelId: string): boolean {
  return multimodalModels.has(modelId);
}

/* ─────────────────────────────────────────────────────────────────────────
 * Provider routing helpers.
 *
 * Fireworks is the default provider. Its model IDs include the
 * "accounts/fireworks/models/" path; resolveProvider detects them by it.
 *
 * OpenRouter is an OpenAI-compatible gateway. Its catalog IDs carry an
 * app-local prefix ("openrouter/") so routing is unambiguous;
 * stripProviderPrefix removes it to get the upstream slug (e.g.
 * "deepseek/deepseek-v4.1-flash-1214:free"). Only DeepSeek :free models
 * are exposed from OpenRouter.
 * ────────────────────────────────────────────────────────────────────── */

export type ProviderName = "fireworks" | "openrouter";

const PROVIDER_PREFIXES: Record<string, ProviderName> = {
  "openrouter/": "openrouter",
};

/** Resolve which provider a model routes through. */
export function resolveProvider(modelId: string): ProviderName {
  if (modelId.startsWith("accounts/fireworks/")) return "fireworks";
  for (const [prefix, provider] of Object.entries(PROVIDER_PREFIXES)) {
    if (modelId.startsWith(prefix)) return provider;
  }
  return "fireworks";
}

/** Strip the provider prefix to get the raw model ID for the API. */
export function stripProviderPrefix(modelId: string): string {
  for (const prefix of Object.keys(PROVIDER_PREFIXES)) {
    if (modelId.startsWith(prefix)) return modelId.slice(prefix.length);
  }
  return modelId;
}

/** Base URLs for each provider (override with `<PROVIDER>_BASE_URL`). */
export const PROVIDER_BASE_URLS: Record<ProviderName, string> = {
  fireworks: "https://api.fireworks.ai/inference/v1",
  openrouter: "https://openrouter.ai/api/v1",
};

/**
 * Per-model max output tokens, from provider docs. A request whose
 * max_tokens exceeds the model's cap is rejected or clamped, so we cap
 * our requested maxOutputTokens to these values.
 */
export const MODEL_MAX_OUTPUT_TOKENS: Record<string, number> = {
  "accounts/fireworks/models/glm-5p2": 131072,
  "accounts/fireworks/models/deepseek-v4-flash": 131072,
  "accounts/fireworks/models/deepseek-v4-flash-0731": 131072,
  "accounts/fireworks/models/deepseek-v4-pro": 131072,
  "accounts/fireworks/models/kimi-k2p7-code": 32768,
  "accounts/fireworks/models/kimi-k3": 131072,
  "accounts/fireworks/models/minimax-m3": 64000,
  "accounts/fireworks/models/qwen3p7-plus": 4000,
  "openrouter/openrouter/free": 32768,
  "openrouter/deepseek/deepseek-chat:free": 32768,
};

/** Max output tokens for a model, clamped to the model's documented cap. */
export function maxOutputFor(
  modelId: string,
  /** Requested tokens for this turn (agent vs chat default). */
  requested: number,
): number {
  const cap = MODEL_MAX_OUTPUT_TOKENS[modelId];
  return cap ? Math.min(requested, cap) : requested;
}

/** Environment variable names for each provider's API key. */
export const PROVIDER_ENV_KEYS: Record<ProviderName, string> = {
  fireworks: "FIREWORKS_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
};

/** Extra request headers per provider (OpenRouter app attribution). */
export function providerHeaders(
  provider: ProviderName,
): Record<string, string> | undefined {
  if (provider === "openrouter") {
    return {
      "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL || "https://celiuz.id",
      "X-OpenRouter-Title": "Celiuz AI",
      "X-Title": "Celiuz AI",
    };
  }
  return undefined;
}

/**
 * Curated default model catalog for Fireworks AI.
 *
 * The full live list is fetched at runtime from /api/models, which proxies
 * GET https://api.fireworks.ai/inference/v1/models. This static list is shown
 * immediately while the live fetch is in flight (and serves as a fallback
 * if the upstream is down). Fireworks models are listed first so the default
 * model is not the auth-gated Codex entry.
 */
export const defaultModels: ModelInfo[] = [
  // ── Fireworks AI (default provider) ──
  {
    id: "accounts/fireworks/models/glm-5p2",
    label: "GLM 5.2",
    vendor: "GLM",
    tag: "Agent · Default",
    agentCapable: true,
    provider: "fireworks",
  },
  {
    id: "accounts/fireworks/models/kimi-k2p7-code",
    label: "Kimi 2.7 Code",
    vendor: "Kimi",
    tag: "Strong Coder",
    agentCapable: true,
    multimodal: true,
    provider: "fireworks",
  },
  {
    id: "accounts/fireworks/models/kimi-k3",
    label: "Kimi K3",
    vendor: "Kimi",
    tag: "Strong Coder",
    agentCapable: true,
    multimodal: true,
    provider: "fireworks",
  },
  {
    id: "accounts/fireworks/models/minimax-m3",
    label: "MiniMax M3",
    vendor: "MiniMax",
    tag: "Balanced",
    agentCapable: true,
    multimodal: true,
    provider: "fireworks",
  },
  {
    id: "accounts/fireworks/models/deepseek-v4-flash",
    label: "DeepSeek V4 Flash",
    vendor: "DeepSeek",
    tag: "Fast",
    agentCapable: true,
    provider: "fireworks",
  },
  {
    id: "accounts/fireworks/models/deepseek-v4-flash-0731",
    label: "DeepSeek V4 Flash 0731",
    vendor: "DeepSeek",
    tag: "Fast",
    agentCapable: true,
    provider: "fireworks",
  },
  {
    id: "accounts/fireworks/models/deepseek-v4-pro",
    label: "DeepSeek V4 Pro",
    vendor: "DeepSeek",
    tag: "Reasoning Pro",
    agentCapable: true,
    provider: "fireworks",
  },
  {
    id: "accounts/fireworks/models/qwen3p7-plus",
    label: "Qwen 3.7 Plus",
    vendor: "Qwen",
    tag: "Speed & Quality",
    agentCapable: true,
    multimodal: true,
    provider: "fireworks",
  },
  // ── OpenRouter (Free tier; shown only when OPENROUTER_API_KEY is set) ──
  {
    id: "openrouter/openrouter/free",
    label: "OpenRouter Free · Auto",
    vendor: "DeepSeek",
    tag: "Free Auto-Router",
    agentCapable: true,
    free: true,
    provider: "openrouter",
  },
  {
    id: "openrouter/deepseek/deepseek-chat:free",
    label: "DeepSeek V3 · OpenRouter",
    vendor: "DeepSeek",
    tag: "OpenRouter Free",
    agentCapable: true,
    free: true,
    provider: "openrouter",
  },
];

export const defaultModelId = defaultModels[0].id;

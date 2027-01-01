import assert from "node:assert/strict";
import {
  defaultModels,
  isAgentCapable,
  isAllowedOpenRouterModel,
  maxOutputFor,
  PROVIDER_BASE_URLS,
  PROVIDER_ENV_KEYS,
  providerHeaders,
  resolveProvider,
  stripProviderPrefix,
} from "./models";

// 1. Provider resolution
assert.equal(resolveProvider("accounts/fireworks/models/glm-5p2"), "fireworks");
assert.equal(resolveProvider("openrouter/openrouter/free"), "openrouter");
assert.equal(
  resolveProvider("openrouter/deepseek/deepseek-chat:free"),
  "openrouter",
);

// 2. Prefix stripping
assert.equal(
  stripProviderPrefix("accounts/fireworks/models/deepseek-v4-flash"),
  "accounts/fireworks/models/deepseek-v4-flash",
);
assert.equal(
  stripProviderPrefix("openrouter/openrouter/free"),
  "openrouter/free",
);
assert.equal(
  stripProviderPrefix("openrouter/deepseek/deepseek-chat:free"),
  "deepseek/deepseek-chat:free",
);

// 3. Env keys and base URLs
assert.equal(PROVIDER_ENV_KEYS.openrouter, "OPENROUTER_API_KEY");
assert.equal(PROVIDER_BASE_URLS.openrouter, "https://openrouter.ai/api/v1");

// 4. OpenRouter attribution headers
assert.equal(providerHeaders("fireworks"), undefined);
const orHeaders = providerHeaders("openrouter");
assert.ok(orHeaders);
assert.equal(orHeaders["X-OpenRouter-Title"], "Celiuz AI");
assert.equal(orHeaders["X-Title"], "Celiuz AI");
assert.ok(orHeaders["HTTP-Referer"]);

// 5. Dynamic OpenRouter allowlist (only openrouter/free or deepseek/*:free)
assert.equal(isAllowedOpenRouterModel("openrouter/openrouter/free"), true);
assert.equal(
  isAllowedOpenRouterModel("openrouter/deepseek/deepseek-chat:free"),
  true,
);
assert.equal(
  isAllowedOpenRouterModel("openrouter/deepseek/deepseek-v4.1-flash-1214"),
  false,
);
assert.equal(
  isAllowedOpenRouterModel("openrouter/openai/gpt-4o:free"),
  false,
);

// 6. Gateway catalog policy: OpenRouter only exposes free models
const openrouterModels = defaultModels.filter(
  (m) => m.provider === "openrouter",
);
assert.equal(openrouterModels.length, 2);
for (const model of openrouterModels) {
  assert.equal(model.vendor, "DeepSeek");
  assert.equal(model.free, true);
  assert.equal(isAgentCapable(model.id), true);
  assert.ok(maxOutputFor(model.id, 131072) <= 32768);
}

console.log("models.selfcheck.ts: PASS");

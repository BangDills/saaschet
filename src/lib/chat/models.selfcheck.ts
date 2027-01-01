import assert from "node:assert/strict";
import {
  defaultModels,
  isAgentCapable,
  maxOutputFor,
  PROVIDER_BASE_URLS,
  PROVIDER_ENV_KEYS,
  providerHeaders,
  resolveProvider,
  stripProviderPrefix,
} from "./models";

// 1. Provider resolution
assert.equal(resolveProvider("accounts/fireworks/models/glm-5p2"), "fireworks");
assert.equal(
  resolveProvider("openrouter/deepseek/deepseek-v4.1-flash-1214:free"),
  "openrouter",
);
assert.equal(
  resolveProvider("openrouter/deepseek/deepseek-v4.1-flash-1017:free"),
  "openrouter",
);

// 2. Prefix stripping
assert.equal(
  stripProviderPrefix("accounts/fireworks/models/deepseek-v4-flash"),
  "accounts/fireworks/models/deepseek-v4-flash",
);
assert.equal(
  stripProviderPrefix("openrouter/deepseek/deepseek-v4.1-flash-1214:free"),
  "deepseek/deepseek-v4.1-flash-1214:free",
);
assert.equal(
  stripProviderPrefix("openrouter/deepseek/deepseek-v4.1-flash-1017:free"),
  "deepseek/deepseek-v4.1-flash-1017:free",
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

// 5. Gateway catalog policy: OpenRouter only exposes DeepSeek :free models
const openrouterModels = defaultModels.filter(
  (m) => m.provider === "openrouter",
);
assert.equal(openrouterModels.length, 2);
for (const model of openrouterModels) {
  assert.equal(model.vendor, "DeepSeek");
  assert.equal(model.free, true);
  assert.ok(model.id.endsWith(":free"));
  assert.equal(isAgentCapable(model.id), true);
  assert.ok(maxOutputFor(model.id, 131072) <= 131072);
}

console.log("models.selfcheck.ts: PASS");

import assert from "node:assert/strict";
import {
  APP_USER_AGENT,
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
assert.equal(resolveProvider("opencode/deepseek-v4.1-flash"), "opencode");
assert.equal(
  resolveProvider("commandcode/deepseek/deepseek-v4.1-flash"),
  "commandcode",
);

// 2. Prefix stripping
assert.equal(
  stripProviderPrefix("accounts/fireworks/models/deepseek-v4-flash"),
  "accounts/fireworks/models/deepseek-v4-flash",
);
assert.equal(
  stripProviderPrefix("opencode/deepseek-v4.1-flash"),
  "deepseek-v4.1-flash",
);
assert.equal(
  stripProviderPrefix("commandcode/deepseek/deepseek-v4.1-flash"),
  "deepseek/deepseek-v4.1-flash",
);

// 3. Env keys and base URLs
assert.equal(PROVIDER_ENV_KEYS.opencode, "OPENCODE_API_KEY");
assert.equal(PROVIDER_ENV_KEYS.commandcode, "COMMANDCODE_API_KEY");
assert.equal(PROVIDER_BASE_URLS.opencode, "https://opencode.ai/inference/go/v1");
assert.equal(
  PROVIDER_BASE_URLS.commandcode,
  "https://api.commandcode.ai/provider/v1",
);

// 4. Per-conversation gateway headers
assert.equal(providerHeaders("fireworks", "conv-123"), undefined);
assert.deepEqual(providerHeaders("opencode", "conv-123"), {
  "User-Agent": APP_USER_AGENT,
  "x-opencode-session": "conv-123",
});
assert.deepEqual(providerHeaders("commandcode", "conv-123"), {
  "User-Agent": APP_USER_AGENT,
  "CommandCode-Session-Id": "conv-123",
});

// 5. Gateway catalog policy: OpenCode & Command Code only expose DeepSeek models
const gatewayModels = defaultModels.filter(
  (m) => m.provider === "opencode" || m.provider === "commandcode",
);
assert.equal(gatewayModels.length, 2);
for (const model of gatewayModels) {
  assert.equal(model.vendor, "DeepSeek");
  assert.equal(isAgentCapable(model.id), true);
  assert.ok(maxOutputFor(model.id, 131072) <= 131072);
}

console.log("models.selfcheck.ts: PASS");

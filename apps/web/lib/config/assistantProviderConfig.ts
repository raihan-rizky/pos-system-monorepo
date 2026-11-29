import { unifiedConfig } from "./unifiedConfig";

function requireSetting(value: string | undefined, name: string): string {
  if (!value?.trim()) {
    throw new Error(`${name} is not configured for the POS assistant.`);
  }
  return value.trim();
}

export function getAssistantProviderConfig() {
  const provider = process.env.AI_ASSISTANT_PROVIDER?.trim() || "nebius";
  switch (provider) {
    case "nebius":
      return {
        provider,
        apiKey: requireSetting(unifiedConfig.ai.nebiusApiKey, "NEBIUS_API_KEY"),
        model: requireSetting(unifiedConfig.ai.nebiusModel, "NEBIUS_MODEL"),
      };
    case "9router":
      return {
        provider,
        apiKey: requireSetting(process.env.NINEROUTER_API_KEY, "NINEROUTER_API_KEY"),
        model: requireSetting(process.env.NINEROUTER_MODEL, "NINEROUTER_MODEL"),
        baseURL: requireSetting(process.env.NINEROUTER_BASE_URL, "NINEROUTER_BASE_URL"),
      };
    default:
      throw new Error("AI_ASSISTANT_PROVIDER must be nebius or 9router.");
  }
}

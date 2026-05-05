import type { Plugin, ProviderConfig } from "@opencode-ai/plugin"

interface PlexusModel {
  id: string
  name?: string
  description?: string
  context_length?: number
  pricing?: { input: number; output: number; cache_read?: number; cache_write?: number }
  supported_parameters?: string[]
}

interface PlexusModelsResponse {
  object: string
  data: PlexusModel[]
}

function findPlexusProvider(config: Record<string, unknown>): { name: string; cfg: ProviderConfig; baseUrl: string } | null {
  const providers = config.provider as Record<string, unknown> | undefined
  if (!providers) return null

  for (const [name, p] of Object.entries(providers)) {
    const cfg = p as ProviderConfig
    if (!cfg.api || typeof cfg.api !== "string") continue

    if (name === "plexus" || cfg.api.toLowerCase().includes("plexus") || cfg.name?.toLowerCase() === "plexus") {
      return { name, cfg, baseUrl: cfg.api.replace(/\/+$/, "") }
    }
  }
  return null
}

function mapModel(model: PlexusModel): Record<string, unknown> {
  const entry: Record<string, unknown> = {
    id: model.id,
    name: model.name ?? model.id,
  }

  if (model.context_length) {
    entry.limit = { context: model.context_length, output: model.context_length }
  }

  if (model.pricing) {
    entry.cost = {
      input: model.pricing.input ?? 0,
      output: model.pricing.output ?? 0,
    }
    if (model.pricing.cache_read !== undefined) (entry.cost as Record<string, unknown>).cache_read = model.pricing.cache_read
    if (model.pricing.cache_write !== undefined) (entry.cost as Record<string, unknown>).cache_write = model.pricing.cache_write
  }

  if (model.supported_parameters) {
    const supports = (param: string) => model.supported_parameters!.includes(param)
    if (supports("tools") || supports("function_calling")) entry.tool_call = true
    if (supports("temperature")) entry.temperature = true
  }

  return entry
}

export const PlexusPlugin: Plugin = async () => {
  const LOG = "[plexus-plugin]"

  return {
    auth: {
      provider: "plexus",
      methods: [
        {
          type: "api",
          label: "API Key",
          prompts: [
            {
              type: "text",
              key: "apiKey",
              message: "Enter your Plexus API key",
              placeholder: "sk-...",
            },
          ],
          authorize: async (inputs) => {
            if (!inputs?.apiKey) return { type: "failed" }
            return { type: "success", key: inputs.apiKey, provider: "plexus" }
          },
        },
      ],
    },

    config: async (config) => {
      const provider = findPlexusProvider(config as unknown as Record<string, unknown>)
      if (!provider) {
        console.warn(`${LOG} No plexus provider found in config — skipping model sync`)
        return
      }

      const { name: providerName, cfg, baseUrl } = provider
      const modelsUrl = `${baseUrl}/models`

      let res: Response
      try {
        res = await fetch(modelsUrl)
      } catch (err) {
        console.warn(`${LOG} Could not reach ${modelsUrl} — skipping model sync (${(err as Error).message})`)
        return
      }

      if (!res.ok) {
        console.warn(`${LOG} GET ${modelsUrl} returned ${res.status} — skipping model sync`)
        return
      }

      let body: PlexusModelsResponse
      try {
        body = (await res.json()) as PlexusModelsResponse
      } catch {
        console.warn(`${LOG} Invalid JSON from ${modelsUrl} — skipping model sync`)
        return
      }

      const models = body?.data ?? []
      if (!models.length) {
        console.warn(`${LOG} No models returned from ${modelsUrl} — skipping`)
        return
      }

      const modelsConfig: Record<string, unknown> = {}
      for (const m of models) {
        modelsConfig[m.id] = mapModel(m)
      }

      const providers = (config.provider ?? {}) as Record<string, unknown>
      const existing = (providers[providerName] as Record<string, unknown> | undefined) ?? {}
      const existingModels = (existing.models as Record<string, unknown> | undefined) ?? {}

      providers[providerName] = {
        ...existing,
        models: { ...existingModels, ...modelsConfig },
      }

      if (!config.provider) config.provider = {} as Record<string, ProviderConfig>
      Object.assign(config.provider, providers)
    },
  }
}

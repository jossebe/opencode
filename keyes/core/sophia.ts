import { Effect, Schema } from "effect"
import { createLocalProviderPlugin } from "./local.js"

// Sophia (KEYES / NRB): passerelle souveraine compatible OpenAI. Les modèles sont découverts via /v1/models.
// Fichier ajouté par le fork KEYES (keyes/core/sophia.ts), copié par keyes/apply.ts.
const RemoteModel = Schema.Struct({ id: Schema.String })

const Response = Schema.Struct({ data: Schema.Array(RemoteModel) })

export const make = createLocalProviderPlugin({
  id: "keyes.provider.sophia",
  providerID: "sophia",
  name: "Sophia (KEYES)",
  origin: "https://ai-gateway.sophia.nrb.be",
  keepIntegration: true,
  keyEnv: "SOPHIA_API_KEY",
  discover: (client) =>
    Effect.gen(function* () {
      const response = yield* client.getJson("/v1/models", Response)
      return response.data.filter((model) => model.id.length > 0).toSorted((a, b) => a.id.localeCompare(b.id))
    }),
  // La passerelle ne publie pas les capacités des modèles: l'usage d'outils est supposé disponible.
  model: (item) => ({ id: item.id, tools: true }),
})

export const SophiaPlugin = make("https://ai-gateway.sophia.nrb.be")

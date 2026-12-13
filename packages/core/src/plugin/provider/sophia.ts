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
  // La passerelle répond en moins d'une seconde; sans VPN elle ne répond pas du tout: l'erreur s'affiche après 5 s.
  requestTimeout: "5 seconds",
  discover: (client) =>
    Effect.gen(function* () {
      const response = yield* client.getJson("/v1/models", Response)
      return response.data.filter((model) => model.id.length > 0).toSorted((a, b) => a.id.localeCompare(b.id))
    }),
  // Message affiché sur la connexion quand la passerelle ne répond pas comme attendu (la clé n'est pas vérifiée à la saisie).
  describeError: (cause) => {
    const status = httpStatus(cause)
    if (status === 401 || status === 403) return "Clé Sophia refusée : vérifiez la clé saisie."
    if (status !== undefined) return `Passerelle Sophia indisponible (erreur ${status}). Réessayez plus tard.`
    return "Passerelle Sophia injoignable : vérifiez votre connexion VPN."
  },
  // La passerelle ne publie pas les capacités des modèles: l'usage d'outils est supposé disponible.
  model: (item) => ({ id: item.id, tools: true }),
})

export const SophiaPlugin = make("https://ai-gateway.sophia.nrb.be")

// Code HTTP d'une erreur du client HTTP, s'il y en a un (absent pour une panne réseau ou un délai dépassé).
function httpStatus(cause: unknown) {
  if (typeof cause !== "object" || cause === null || !("response" in cause)) return undefined
  const response = cause.response
  if (typeof response !== "object" || response === null || !("status" in response)) return undefined
  return typeof response.status === "number" ? response.status : undefined
}

// Fork KEYES (keyes/app/connection-watch.ts, copié par keyes/apply.ts dans packages/app/src/providers/connect/).
// Suit l'état des connexions des fournisseurs listés et l'annonce: passerelle perdue (VPN coupé, clé refusée), puis de
// nouveau disponible. L'état vient du serveur (problème signalé sur la connexion par le plugin du fournisseur).
import { createEffect, onCleanup } from "solid-js"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useLanguage } from "@/runtime/i18n/language"
import { useData } from "@/runtime/server/current"
import { providerAccounts } from "@/settings/providers/accounts"
import { showToast } from "@/shell/notifications/toast"

/** Fournisseurs dont le dialogue de connexion vérifie la clé en ce moment: il annonce lui-même le résultat. */
export const verifying = new Set<string>()

/** « none »: pas de connexion; « ok »: connexion sans problème; sinon le message du problème. */
type State = string

export function createConnectionWatch(ids: readonly string[]) {
  const language = useLanguage()
  const data = useData()
  const integrations = useIntegrations(() => undefined)
  const previous = new Map<string, State>()

  createEffect(() => {
    if (!integrations.ready()) return

    ids.forEach((id) => {
      const integration = integrations.list().find((item) => item.id === id)
      const account = providerAccounts(integration)[0]
      const next = account ? (account.status?.message ?? "ok") : "none"
      const before = previous.get(id)

      previous.set(id, next)

      // Premier état connu, rien de changé, ou vérification en cours dans le dialogue: pas de message.
      if (before === undefined || before === next || verifying.has(id)) return

      const name = integration?.name ?? id

      if (next === "ok" && before !== "none") {
        showToast({
          variant: "success",
          icon: "circle-check",
          title: language.t("provider.connect.toast.restored.title", { provider: name }),
          description: language.t("provider.connect.toast.connected.description", { provider: name }),
        })

        return
      }

      if (next !== "ok" && next !== "none")
        showToast({
          variant: "error",
          title: language.t("provider.connect.toast.failed.title", { provider: name }),
          description: next,
        })
    })
  })

  // Tant qu'un problème est signalé, l'état est relu toutes les 15 s, au cas où un événement serait manqué.
  const timer = setInterval(() => {
    if (![...previous.values()].some((state) => state !== "ok" && state !== "none")) return

    const location = data.location.default()

    data.location.integration.invalidate(location)
    void data.location.integration.sync(location).catch(() => undefined)
  }, 15_000)

  onCleanup(() => clearInterval(timer))
}

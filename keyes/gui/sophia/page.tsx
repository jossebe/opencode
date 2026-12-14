import { createSignal, ErrorBoundary, For, onCleanup, onMount, Show, type Accessor } from "solid-js"
import { usePlugin, type ServerRef } from "@opencode/plugin/gui"
import { KeyesPortalRpc } from "@opencode/schema/keyes-portal"
import type definition from "./index"

type Catalog = typeof KeyesPortalRpc.Catalog.Type

type Both = {
  readonly portal: typeof KeyesPortalRpc.Portal.Type
  readonly agents: Catalog
  readonly skills: Catalog
  readonly builtin: Catalog["items"]
  readonly local: readonly (Catalog["items"][number] & { readonly path: string })[]
}

/** Réglages SophIA: les agents et skills du Sophia Portal, chacun avec son interrupteur. */
export default function SophiaPage(props: { server: Accessor<ServerRef | undefined> }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  // `undefined` tant que le moteur n'a pas répondu, `null` s'il est injoignable.
  const [catalog, setCatalog] = createSignal<Both | null | undefined>(undefined)
  const [failed, setFailed] = createSignal(false)
  // Adresse en cours de saisie; `undefined` tant que l'utilisateur n'a rien tapé (le champ montre l'adresse utilisée).
  const [draft, setDraft] = createSignal<string | undefined>(undefined)
  const [urlError, setUrlError] = createSignal(false)
  const [refreshing, setRefreshing] = createSignal(false)
  const controller = new AbortController()

  onCleanup(() => controller.abort())

  // Le client est relu à chaque appel: un serveur redémarré reçoit un nouveau client sous le même id.
  const rpc = () => props.server()?.client.rpc(KeyesPortalRpc.Definition)

  const load = (): void => {
    const client = rpc()

    if (!client) {
      setCatalog(null)

      return
    }

    void client
      .catalog({}, { signal: controller.signal })
      .then((next) => setCatalog(next))
      .catch(() => {
        if (!controller.signal.aborted) setCatalog(null)
      })
  }

  onMount(() => {
    load()

    // Sans réponse du moteur après 10 s (plugin pas chargé, moteur bloqué), l'écran le dit au lieu de rester vide.
    const timer = setTimeout(() => {
      if (catalog() === undefined) setCatalog(null)
    }, 10_000)

    onCleanup(() => clearTimeout(timer))

    const stop = rpc()?.events.on("changed", load)

    if (stop) onCleanup(stop)
  })

  const toggle = (kind: "agent" | "skill", id: string, enabled: boolean) => {
    setFailed(false)

    const client = rpc()

    if (!client) {
      setFailed(true)

      return
    }

    void client
      .setEnabled({ kind, id, enabled }, { signal: controller.signal })
      .then((result) => {
        if (!result.ok) setFailed(true)

        load()
      })
      .catch(() => {
        if (controller.signal.aborted) return

        setFailed(true)
        load()
      })
  }

  const savePortal = (url: string, dev: boolean) => {
    setUrlError(false)

    const client = rpc()

    if (!client) {
      setFailed(true)

      return
    }

    void client
      .setPortal({ url, dev }, { signal: controller.signal })
      .then((result) => {
        if (result.error === "invalid-url") {
          setUrlError(true)

          return
        }

        if (!result.ok) setFailed(true)

        setDraft(undefined)
        load()
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
  }

  const refresh = () => {
    const client = rpc()

    if (!client) {
      setFailed(true)

      return
    }

    setFailed(false)
    setRefreshing(true)
    void client
      .refresh({}, { signal: controller.signal })
      .then(() => load())
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
      .finally(() => setRefreshing(false))
  }

  const portalSection = (both: Both) => {
    // Une adresse égale à celle par défaut n'est pas enregistrée: l'application suivra les changements de défaut.
    const target = () => {
      const value = (draft() ?? both.portal.url).trim().replace(/\/+$/, "")

      return value === both.portal.defaultUrl ? "" : value
    }

    return (
      <ui.SettingsSection
        title={ctx.t("portal.title")}
        footer={
          <Show when={urlError()}>
            <p class="text-text-danger-base" role="alert">
              {ctx.t("portal.invalid")}
            </p>
          </Show>
        }
      >
        <ui.SettingsRow
          id="sophia-portal-url"
          title={ctx.t("portal.url")}
          description={
            // Le champ et ses boutons occupent toute la largeur de la ligne, sous le texte: la colonne de contrôle à
            // droite est trop étroite pour eux.
            <div class="flex flex-col gap-3">
              <span>{ctx.t("portal.url.description", { url: both.portal.defaultUrl })}</span>
              <div class="flex w-full items-center gap-2">
                <div class="min-w-0 flex-1">
                  <ui.TextInput
                    type="url"
                    label={ctx.t("portal.url")}
                    value={draft() ?? both.portal.url}
                    invalid={urlError()}
                    onInput={setDraft}
                    onSubmit={() => savePortal(target(), both.portal.dev)}
                  />
                </div>
                <ui.Button size="small" onClick={() => savePortal(target(), both.portal.dev)}>
                  {ctx.t("portal.save")}
                </ui.Button>
                <Show when={both.portal.url !== both.portal.defaultUrl}>
                  <ui.Button size="small" variant="ghost" onClick={() => savePortal("", both.portal.dev)}>
                    {ctx.t("portal.reset")}
                  </ui.Button>
                </Show>
              </div>
            </div>
          }
        />
        <ui.SettingsRow
          id="sophia-portal-refresh"
          title={ctx.t("portal.refresh")}
          description={ctx.t("portal.refresh.description")}
        >
          <ui.Button size="small" disabled={refreshing()} onClick={refresh}>
            {ctx.t(refreshing() ? "portal.refreshing" : "portal.refresh.action")}
          </ui.Button>
        </ui.SettingsRow>
        <ui.SettingsRow id="sophia-portal-dev" title={ctx.t("portal.dev")} description={ctx.t("portal.dev.description")}>
          <ui.Switch
            label={ctx.t("portal.dev")}
            hideLabel
            checked={both.portal.dev}
            onChange={(dev) => savePortal(both.portal.url === both.portal.defaultUrl ? "" : both.portal.url, dev)}
          />
        </ui.SettingsRow>
      </ui.SettingsSection>
    )
  }

  const section = (kind: "agent" | "skill", list: Catalog, title: string, empty: string) => (
    <ui.SettingsSection
      title={title}
      footer={
        <Show when={kind === "agent" && list.source !== "portal"}>
          <p class="text-text-weak">{ctx.t(list.source === "cache" ? "source.cache" : "source.none")}</p>
        </Show>
      }
    >
      <Show
        when={list.items.length > 0}
        fallback={
          <ui.SettingsRow id={`sophia-${kind}s-list`} title={empty}>
            <span />
          </ui.SettingsRow>
        }
      >
        <For each={list.items}>
          {(item) => (
            <ui.SettingsRow id={`${kind}-${item.id}`} title={item.name} description={item.description}>
              <div class="flex items-center gap-3">
                <Show when={item.status === "DEV"}>
                  <span class="text-11-regular text-v2-text-text-muted">{ctx.t("dev")}</span>
                </Show>
                <Show when={item.required}>
                  <span class="text-11-regular text-v2-text-text-muted">{ctx.t("required")}</span>
                </Show>
                <ui.Switch
                  label={item.name}
                  hideLabel
                  checked={item.enabled}
                  disabled={item.required}
                  onChange={(enabled) => toggle(kind, item.id, enabled)}
                />
              </div>
            </ui.SettingsRow>
          )}
        </For>
      </Show>
    </ui.SettingsSection>
  )

  return (
    <ui.SettingsLayout title={ctx.t("title")} description={ctx.t("description")}>
      <Show when={catalog() !== null} fallback={unavailable()}>
        <Show when={catalog()} fallback={<p class="text-text-weak">{ctx.t("loading")}</p>}>
          {(both) => (
            // Un moteur plus ancien que l'interface peut renvoyer un catalogue incomplet: message plutôt qu'écran vide.
            <ErrorBoundary fallback={unavailable("outdated")}>
              <Show when={both().portal}>{portalSection(both())}</Show>
              <Show when={failed()}>
                <p class="text-text-danger-base" role="alert">
                  {ctx.t("error")}
                </p>
              </Show>
              {section(
                "agent",
                both().agents,
                `${ctx.t("agents.title")} (${ctx.t(both().agents.status === "DEV" ? "status.DEV" : "status.PUBLISHED")})`,
                ctx.t("agents.empty"),
              )}
              {section("skill", both().skills, ctx.t("skills.title"), ctx.t("skills.empty"))}
              <Show when={(both().local ?? []).length > 0}>
                <ui.SettingsSection title={ctx.t("local.title")} footer={<p class="text-text-weak">{ctx.t("local.description")}</p>}>
                  <For each={both().local ?? []}>
                    {(item) => (
                      <ui.SettingsRow id={`local-${item.id}`} title={item.name} description={item.path}>
                        <ui.Switch
                          label={item.name}
                          hideLabel
                          checked={item.enabled}
                          onChange={(enabled) => toggle("skill", item.id, enabled)}
                        />
                      </ui.SettingsRow>
                    )}
                  </For>
                </ui.SettingsSection>
              </Show>
              {section(
                "agent",
                { source: "portal", status: "PUBLISHED", items: both().builtin ?? [] },
                ctx.t("builtin.title"),
                ctx.t("builtin.empty"),
              )}
            </ErrorBoundary>
          )}
        </Show>
      </Show>
    </ui.SettingsLayout>
  )

  function unavailable(reason?: "outdated") {
    return (
      <ui.SettingsSection
        footer={
          <ui.Button size="small" variant="ghost" onClick={load}>
            {ctx.t("retry")}
          </ui.Button>
        }
      >
        <ui.SettingsRow title={ctx.t(reason === "outdated" ? "outdated" : "unavailable")}>
          <span />
        </ui.SettingsRow>
      </ui.SettingsSection>
    )
  }
}

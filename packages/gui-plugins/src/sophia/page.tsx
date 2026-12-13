import { createSignal, For, onCleanup, onMount, Show, type Accessor } from "solid-js"
import { usePlugin, type ServerRef } from "@opencode/plugin/gui"
import { KeyesPortalRpc } from "@opencode/schema/keyes-portal"
import type definition from "./index"

type Catalog = typeof KeyesPortalRpc.Catalog.Type

type Both = {
  readonly agents: Catalog
  readonly skills: Catalog
  readonly builtin: Catalog["items"]
}

/** Réglages SophIA: les agents et skills du Sophia Portal, chacun avec son interrupteur. */
export default function SophiaPage(props: { server: Accessor<ServerRef | undefined> }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  // `undefined` tant que le moteur n'a pas répondu, `null` s'il est injoignable.
  const [catalog, setCatalog] = createSignal<Both | null | undefined>(undefined)
  const [failed, setFailed] = createSignal(false)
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
        <Show when={catalog()}>
          {(both) => (
            <>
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
              {section(
                "agent",
                { source: "portal", status: "PUBLISHED", items: both().builtin },
                ctx.t("builtin.title"),
                ctx.t("builtin.empty"),
              )}
            </>
          )}
        </Show>
      </Show>
    </ui.SettingsLayout>
  )

  function unavailable() {
    return (
      <ui.SettingsSection
        footer={
          <ui.Button size="small" variant="ghost" onClick={load}>
            {ctx.t("retry")}
          </ui.Button>
        }
      >
        <ui.SettingsRow title={ctx.t("unavailable")}>
          <span />
        </ui.SettingsRow>
      </ui.SettingsSection>
    )
  }
}

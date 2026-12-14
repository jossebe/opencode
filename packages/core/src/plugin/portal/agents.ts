// Plugin "agents" du Sophia Portal: charge les agents publiés (ou en développement) auxquels l'utilisateur a droit.
// Le Portal décide des droits; le plugin n'applique que ce qu'il reçoit, puis les préférences de l'utilisateur.
export * as KeyesPortalAgents from "./agents.js"

import path from "path"
import { define } from "@opencode/plugin/effect/plugin"
import { Duration, Effect, Schedule } from "effect"
import { Agent } from "../../agent.js"
import { FSUtil } from "@opencode/util/fs-util"
import { Global } from "@opencode/util/global"
import { KeyesPortal } from "./portal.js"

type Effect_ = "allow" | "ask" | "deny"
type Item = {
  readonly id: string
  readonly name: string
  readonly description?: string
  readonly mode: "primary" | "subagent" | "all"
  readonly color?: string
  readonly system?: string
  readonly steps?: number
  readonly permissions: readonly { readonly action: string; readonly resource: string; readonly effect: Effect_ }[]
  /** Un agent `required` ne peut pas être désactivé par l'utilisateur. */
  readonly required: boolean
  readonly status: "PUBLISHED" | "DEV"
}

export const Plugin = define({
  id: "keyes.portal.agents",
  effect: Effect.fn(function* (ctx) {
    // Relu à chaque rafraîchissement: l'adresse et le mode choisis dans les réglages s'appliquent sans redémarrer.
    const settings = { current: yield* KeyesPortal.loadSettings() }
    const portal = yield* KeyesPortal.make(ctx, () => settings.current)
    const state = {
      catalog: { source: "none", items: [], reason: "not-loaded" } as KeyesPortal.Catalog<Item>,
      prefs: { disabledAgents: [], disabledSkills: [] } as KeyesPortal.Prefs,
      hash: "",
    }

    // Agent par défaut: embarqué dans l'application, remplacé par la version du Portal dès la première connexion, puis
    // gardé sans limite de durée (le cache du catalogue, lui, expire). Mis à jour à chaque réponse du Portal.
    const fs = yield* FSUtil.Service
    const persistentFile = path.join((yield* Global.Service).data, "keyes-portal-persistent-agents.json")
    const persisted = {
      items: ((yield* fs.readJson(persistentFile).pipe(Effect.orElseSucceed(() => []))) as unknown[]).flatMap(
        (item) => parse(item) ?? [],
      ),
    }

    // Cache d'abord: les agents du dernier catalogue s'affichent tout de suite, même sans réseau, puis le Portal fait foi.
    state.catalog = (yield* portal.cached("agents", settings.current.agents.status, parse)) ?? state.catalog
    state.prefs = yield* KeyesPortal.readPrefs()

    yield* ctx.agent.transform((editor) => {
      // Si le Portal a répondu (ou refuse l'accès), il fait foi: les agents de repli embarqués qu'il ne liste pas disparaissent.
      // Sans réponse exploitable (VPN coupé, cache expiré), les agents embarqués restent disponibles.
      const authoritative =
        state.catalog.source === "portal" ||
        (state.catalog.source === "none" && (state.catalog.reason === "http-401" || state.catalog.reason === "http-403"))
      const listed = new Set(state.catalog.items.map((item) => item.id))
      if (authoritative)
        settings.current.agents.fallback.filter((id) => !listed.has(id)).forEach((id) => editor.remove(Agent.ID.make(id)))

      const required = new Set(state.catalog.items.filter((item) => item.required).map((item) => item.id))
      state.prefs.disabledAgents
        .filter((id) => !required.has(id))
        .forEach((id) => editor.remove(Agent.ID.make(id)))

      // Sans le catalogue (Portal injoignable et cache expiré), la dernière version reçue de l'agent par défaut.
      const kept = persisted.items.filter((item) => !listed.has(item.id))
      ;[...state.catalog.items, ...kept]
        .filter((item) => item.required || !state.prefs.disabledAgents.includes(item.id))
        .forEach((item) =>
          editor.update(Agent.ID.make(item.id), (agent) => {
            agent.name = Agent.Name.make(item.name)
            agent.description = item.description
            agent.mode = item.mode
            agent.hidden = false
            agent.color = item.color
            agent.steps = item.steps as typeof agent.steps
            if (item.system) agent.system = item.system
            // Le Portal restreint (ask, deny) mais n'élargit pas, sauf réglage explicite.
            agent.permissions.push(
              ...item.permissions.filter((rule) => settings.current.portalMayAllow || rule.effect !== "allow"),
            )
          }),
        )
    })

    const refresh = Effect.fn("KeyesPortalAgents.refresh")(function* () {
      settings.current = yield* KeyesPortal.loadSettings()
      const catalog = yield* portal.catalog("agents", settings.current.agents.status, parse)
      const prefs = yield* KeyesPortal.readPrefs()
      const hash = JSON.stringify([catalog, prefs, settings.current.url, settings.current.agents.status])
      if (catalog.source === "portal") {
        const items = catalog.items.filter((item) => settings.current.agents.persistent.includes(item.id))
        if (items.length > 0 && JSON.stringify(items) !== JSON.stringify(persisted.items)) {
          persisted.items = items
          yield* fs.writeJson(persistentFile, items).pipe(Effect.ignore)
        }
      }
      if (hash === state.hash) return
      state.catalog = catalog
      state.prefs = prefs
      state.hash = hash
      yield* ctx.agent.reload()
    })

    const services = yield* Effect.context<FSUtil.Service | Global.Service>()
    const registration: KeyesPortal.Registration = {
      snapshot: () => ({
        source: state.catalog.source,
        status: settings.current.agents.status,
        items: state.catalog.items,
        disabled: state.prefs.disabledAgents,
        builtin: Object.entries(settings.current.agents.builtin).map(([id, name]) => ({ id, name, required: false })),
      }),
      refresh: refresh().pipe(Effect.ignore, Effect.provide(services)),
    }
    KeyesPortal.registrations.agents.add(registration)
    yield* Effect.addFinalizer(() => Effect.sync(() => KeyesPortal.registrations.agents.delete(registration)))

    yield* refresh().pipe(
      Effect.ignore,
      Effect.repeat(Schedule.spaced(Duration.minutes(settings.current.refreshMinutes))),
      Effect.forkScoped({ startImmediately: true }),
    )
  }),
})

function parse(input: unknown): Item | undefined {
  if (typeof input !== "object" || input === null) return undefined
  const item = input as Record<string, unknown>
  if (typeof item.id !== "string" || !/^[a-z0-9][a-z0-9_-]*$/i.test(item.id)) return undefined
  const mode = item.mode === "subagent" || item.mode === "all" ? item.mode : "primary"
  return {
    id: item.id,
    name: typeof item.name === "string" && item.name ? item.name : item.id,
    description: typeof item.description === "string" ? item.description : undefined,
    mode,
    color: typeof item.color === "string" ? item.color : undefined,
    system: typeof item.system === "string" ? item.system : undefined,
    steps: typeof item.steps === "number" && item.steps > 0 ? Math.floor(item.steps) : undefined,
    permissions: Array.isArray(item.permissions) ? item.permissions.flatMap(rule) : [],
    required: item.required === true,
    status: item.status === "DEV" ? "DEV" : "PUBLISHED",
  }
}

function rule(input: unknown): Item["permissions"] {
  if (typeof input !== "object" || input === null) return []
  const item = input as Record<string, unknown>
  if (typeof item.action !== "string" || typeof item.resource !== "string") return []
  if (item.effect !== "allow" && item.effect !== "ask" && item.effect !== "deny") return []
  return [{ action: item.action, resource: item.resource, effect: item.effect }]
}

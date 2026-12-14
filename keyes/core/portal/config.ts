// Plugin "configuration" du Sophia Portal: consignes et permissions envoyées par KEYES, relues à chaque démarrage de
// SophIA et sur le bouton « Actualiser ». Elles remplacent celles embarquées dans l'application (contrat: API.md).
export * as KeyesPortalConfig from "./config.js"

import path from "path"
import { define } from "@opencode/plugin/effect/plugin"
import { FSUtil } from "@opencode/util/fs-util"
import { Global } from "@opencode/util/global"
import { Effect } from "effect"
import { KeyesPortal } from "./portal.js"

type Rule = { readonly action: string; readonly resource: string; readonly effect: "allow" | "ask" | "deny" }
type Remote = { readonly instructions?: string; readonly permissions: readonly Rule[] }

/** Première ligne des consignes gérées par KEYES: un AGENTS.md sans elle appartient à l'utilisateur et n'est pas touché. */
export const marker = "<!-- SophIA: fichier géré par KEYES, remplacé à chaque démarrage (configuration du Sophia Portal ou de l'application). -->"

export const Plugin = define({
  id: "keyes.portal.config",
  effect: Effect.fn(function* (ctx) {
    const fs = yield* FSUtil.Service
    const global = yield* Global.Service
    const settings = { current: yield* KeyesPortal.loadSettings() }
    const portal = yield* KeyesPortal.make(ctx, () => settings.current)
    const cacheFile = path.join(global.data, "keyes-portal-config.json")
    // Relu par l'application au démarrage suivant pour écrire AGENTS.md avant même que le Portal réponde.
    const instructionsCache = path.join(global.data, "keyes-portal-instructions.md")
    const target = path.join(global.config, "AGENTS.md")
    const state = { remote: parse(yield* fs.readJson(cacheFile).pipe(Effect.orElseSucceed(() => undefined))), hash: "" }

    // Les permissions du Portal passent après toutes les autres: la dernière règle qui correspond l'emporte.
    yield* ctx.agent.transform((editor) => {
      const rules = state.remote?.permissions ?? []
      if (rules.length === 0) return
      editor.list().forEach((agent) => editor.update(agent.id, (item) => item.permissions.push(...rules)))
    })

    const refresh = Effect.fn("KeyesPortalConfig.refresh")(function* () {
      settings.current = yield* KeyesPortal.loadSettings()
      const result = yield* portal.get("/api/config")
      const remote = result.ok ? parse(result.body) : undefined
      if (remote) {
        state.remote = remote
        yield* fs.writeJson(cacheFile, result.ok ? result.body : {}).pipe(Effect.ignore)
        if (remote.instructions)
          yield* fs.writeWithDirs(instructionsCache, `${marker}\n${remote.instructions}`).pipe(Effect.ignore)
      }
      // Consignes: remplacent AGENTS.md seulement s'il est géré par KEYES (OpenCode le recharge dès qu'il change).
      const instructions = state.remote?.instructions
      if (instructions) {
        const current = yield* fs.readFileStringSafe(target).pipe(Effect.orElseSucceed(() => undefined))
        const next = `${marker}\n${instructions}`
        if ((current === undefined || current.startsWith("<!-- SophIA:")) && current !== next)
          yield* fs.writeWithDirs(target, next).pipe(Effect.ignore)
      }
      const hash = JSON.stringify(state.remote?.permissions ?? [])
      if (hash === state.hash) return
      state.hash = hash
      yield* ctx.agent.reload()
    })

    const services = yield* Effect.context<FSUtil.Service | Global.Service>()
    const registration = { refresh: refresh().pipe(Effect.ignore, Effect.provide(services)) }
    KeyesPortal.registrations.config.add(registration)
    yield* Effect.addFinalizer(() => Effect.sync(() => KeyesPortal.registrations.config.delete(registration)))

    yield* registration.refresh.pipe(Effect.forkScoped({ startImmediately: true }))
  }),
})

function parse(input: unknown): Remote | undefined {
  if (typeof input !== "object" || input === null) return undefined
  const body = input as Record<string, unknown>
  return {
    instructions: typeof body.instructions === "string" && body.instructions.trim() ? body.instructions : undefined,
    permissions: Array.isArray(body.permissions) ? body.permissions.flatMap(rule) : [],
  }
}

function rule(input: unknown): Rule[] {
  if (typeof input !== "object" || input === null) return []
  const item = input as Record<string, unknown>
  if (typeof item.action !== "string" || typeof item.resource !== "string") return []
  if (item.effect !== "allow" && item.effect !== "ask" && item.effect !== "deny") return []
  return [{ action: item.action, resource: item.resource, effect: item.effect }]
}

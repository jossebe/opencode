// Plugin "réglages" du Sophia Portal: répond à l'écran de réglages SophIA (catalogue, activation d'un agent ou d'un skill).
export * as KeyesPortalSettings from "./settings.js"

import { define } from "@opencode/plugin/effect/plugin"
import { KeyesPortalRpc } from "@opencode/schema/keyes-portal"
import { FSUtil } from "@opencode/util/fs-util"
import { Global } from "@opencode/util/global"
import { Effect } from "effect"
import { KeyesPortal } from "./portal.js"

export const Plugin = define({
  id: "keyes.portal.settings",
  effect: Effect.fn(function* (ctx) {
    const services = yield* Effect.context<FSUtil.Service | Global.Service>()

    const view = (kind: "agents" | "skills") => {
      const snapshot = [...KeyesPortal.registrations[kind]][0]?.snapshot()
      return {
        source: snapshot?.source ?? "none",
        status: snapshot?.status ?? "PUBLISHED",
        items: (snapshot?.items ?? []).map((item) => ({
          id: item.id,
          name: item.name,
          description: item.description,
          required: item.required,
          status: item.status,
          enabled: item.required || !snapshot?.disabled.includes(item.id),
        })),
      }
    }

    // Skills locaux (hors Portal), avec leur dossier.
    const local = () => {
      const snapshot = [...KeyesPortal.registrations.skills][0]?.snapshot()
      return (snapshot?.local ?? []).map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        path: item.path,
        required: false,
        enabled: !snapshot?.disabled.includes(item.id),
      }))
    }

    const changed = { emit: Effect.void as Effect.Effect<void> }

    // Agents d'origine d'OpenCode (Build, Plan…): l'utilisateur choisit de les garder ou non.
    const builtin = () => {
      const snapshot = [...KeyesPortal.registrations.agents][0]?.snapshot()
      return (snapshot?.builtin ?? []).map((item) => ({
        id: item.id,
        name: item.name,
        required: false,
        enabled: !snapshot?.disabled.includes(item.id),
      }))
    }

    const rpc = yield* ctx.rpc
      .register(KeyesPortalRpc.Definition, {
        catalog: () =>
          KeyesPortal.loadSettings().pipe(
            Effect.map((settings) => ({
              portal: { url: settings.url, defaultUrl: settings.defaultUrl, dev: settings.agents.status === "DEV" },
              agents: view("agents"),
              skills: view("skills"),
              builtin: builtin(),
              local: local(),
            })),
            Effect.provide(services),
            Effect.orDie,
          ),
        // Relit tout de suite les agents et les skills du Portal (bouton « Actualiser » des réglages).
        refresh: () =>
          Effect.gen(function* () {
            const all = [
              ...KeyesPortal.registrations.config,
              ...KeyesPortal.registrations.agents,
              ...KeyesPortal.registrations.skills,
            ]
            yield* Effect.forEach(all, (registration) => registration.refresh, { discard: true })
            yield* changed.emit
            return { ok: true }
          }),
        setPortal: (input) =>
          Effect.gen(function* () {
            if (!KeyesPortal.validUrl(input.url)) return { ok: false, error: "invalid-url" as const }
            yield* KeyesPortal.saveUserSettings(input)
            const all = [
              ...KeyesPortal.registrations.config,
              ...KeyesPortal.registrations.agents,
              ...KeyesPortal.registrations.skills,
            ]
            yield* Effect.forEach(all, (registration) => registration.refresh, { discard: true })
            yield* changed.emit
            return { ok: true }
          }).pipe(
            Effect.provide(services),
            Effect.catch(() => Effect.succeed({ ok: false, error: "failed" as const })),
          ),
        setEnabled: (input) =>
          Effect.gen(function* () {
            const kind = input.kind === "agent" ? "agents" : "skills"
            // Un élément imposé par le Portal ne se désactive pas.
            if (!input.enabled && view(kind).items.some((item) => item.id === input.id && item.required))
              return { ok: false }
            yield* KeyesPortal.setEnabled(input.kind, input.id, input.enabled)
            yield* Effect.forEach(KeyesPortal.registrations[kind], (registration) => registration.refresh, {
              discard: true,
            })
            yield* changed.emit
            return { ok: true }
          }).pipe(
            Effect.provide(services),
            Effect.catch(() => Effect.succeed({ ok: false })),
          ),
      })
      .pipe(Effect.orDie)
    changed.emit = rpc.events.emit("changed", {}).pipe(Effect.ignore)

    // Les autres fenêtres ouvertes suivent un changement fait ailleurs (rafraîchissement périodique compris).
    yield* Effect.forever(
      Effect.sleep("30 seconds").pipe(
        Effect.andThen(changed.emit),
      ),
    ).pipe(Effect.forkScoped({ startImmediately: true }))
  }),
})

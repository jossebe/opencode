// Plugin "skills" du Sophia Portal: expose les skills publiés auxquels l'utilisateur a droit.
// Le contenu (SKILL.md et fichiers annexes) n'est téléchargé qu'à l'usage, puis gardé en mémoire par empreinte.
export * as KeyesPortalSkills from "./skills.js"

import { define } from "@opencode/plugin/effect/plugin"
import { Duration, Effect, Schedule } from "effect"
import { AbsolutePath } from "../../schema.js"
import { Skill } from "../../skill.js"
import { FSUtil } from "@opencode/util/fs-util"
import { Global } from "@opencode/util/global"
import { KeyesPortal } from "./portal.js"

type Item = {
  readonly id: string
  readonly name: string
  readonly description?: string
  readonly digest: string
  readonly autoinvoke?: boolean
  readonly files: readonly string[]
  readonly required: boolean
  readonly status: "PUBLISHED" | "DEV"
}

type Detail = { readonly content: string; readonly files: Readonly<Record<string, string>> }

export const Plugin = define({
  id: "keyes.portal.skills",
  effect: Effect.fn(function* (ctx) {
    // Relu à chaque rafraîchissement: l'adresse et le mode choisis dans les réglages s'appliquent sans redémarrer.
    const settings = { current: yield* KeyesPortal.loadSettings() }
    const portal = yield* KeyesPortal.make(ctx, () => settings.current)
    const skills = yield* Skill.Service
    const state = {
      catalog: { source: "none", items: [], reason: "not-loaded" } as KeyesPortal.Catalog<Item>,
      prefs: { disabledAgents: [], disabledSkills: [] } as KeyesPortal.Prefs,
      hash: "",
    }
    const details = new Map<string, Detail>()

    // Cache d'abord: les skills du dernier catalogue sont listés tout de suite, même sans réseau, puis le Portal fait foi.
    state.catalog = (yield* portal.cached("skills", settings.current.skills.status, parse)) ?? state.catalog
    state.prefs = yield* KeyesPortal.readPrefs()

    const detail = (item: Item, file: string) =>
      Effect.gen(function* () {
        const key = `${item.id}@${item.digest}`
        const cached = details.get(key)
        if (cached) return cached
        const result = yield* portal.get(`/api/skills/${encodeURIComponent(item.id)}`)
        const body = result.ok ? parseDetail(result.body) : undefined
        if (!body)
          return yield* new Skill.LoadError({
            skill: item.id,
            reason: { _tag: "Unavailable", file: file as Skill.FilePath, detail: result.ok ? "invalid-response" : result.reason },
          })
        details.set(key, body)
        return body
      })

    // Le Portal est la source: la transformation reçoit le catalogue courant et ne garde que les skills activés.
    yield* skills.transform((editor) => {
      state.catalog.items
        .filter((item) => item.required || !state.prefs.disabledSkills.includes(item.id))
        .forEach((item) =>
          editor.add(
            {
              id: Skill.ID.make(item.id),
              name: Skill.Name.make(item.name),
              description: item.description,
              autoinvoke: item.autoinvoke,
              path: AbsolutePath.make(`skill://portal/${item.id}/SKILL.md`),
              content: detail(item, Skill.manifest).pipe(Effect.map((body) => body.content)),
            },
            Object.fromEntries(
              item.files.map((file) => [
                file,
                detail(item, file).pipe(
                  Effect.flatMap((body) =>
                    body.files[file] === undefined
                      ? Effect.fail(
                          new Skill.LoadError({
                            skill: item.id,
                            reason: { _tag: "Unavailable", file: file as Skill.FilePath, detail: "file-missing" },
                          }),
                        )
                      : Effect.succeed(Buffer.from(body.files[file], "base64") as Uint8Array),
                  ),
                ),
              ]),
            ),
          ),
        )
    })

    const refresh = Effect.fn("KeyesPortalSkills.refresh")(function* () {
      settings.current = yield* KeyesPortal.loadSettings()
      const catalog = yield* portal.catalog("skills", settings.current.skills.status, parse)
      const prefs = yield* KeyesPortal.readPrefs()
      const hash = JSON.stringify([catalog, prefs, settings.current.url, settings.current.agents.status])
      if (hash === state.hash) return
      state.catalog = catalog
      state.prefs = prefs
      state.hash = hash
      yield* ctx.skill.reload()
    })

    const services = yield* Effect.context<FSUtil.Service | Global.Service>()
    const registration: KeyesPortal.Registration = {
      snapshot: () => ({
        source: state.catalog.source,
        status: settings.current.skills.status,
        items: state.catalog.items,
        disabled: state.prefs.disabledSkills,
      }),
      refresh: refresh().pipe(Effect.ignore, Effect.provide(services)),
    }
    KeyesPortal.registrations.skills.add(registration)
    yield* Effect.addFinalizer(() => Effect.sync(() => KeyesPortal.registrations.skills.delete(registration)))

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
  return {
    id: item.id,
    name: typeof item.name === "string" && item.name ? item.name : item.id,
    description: typeof item.description === "string" ? item.description : undefined,
    digest: typeof item.digest === "string" ? item.digest : String(item.version ?? "0"),
    autoinvoke: typeof item.autoinvoke === "boolean" ? item.autoinvoke : undefined,
    // Noms des fichiers annexes (chemins relatifs sûrs uniquement).
    files: Array.isArray(item.files)
      ? item.files.filter((file): file is string => typeof file === "string" && !file.startsWith("/") && !file.split("/").includes(".."))
      : [],
    required: item.required === true,
    status: item.status === "DEV" ? "DEV" : "PUBLISHED",
  }
}

function parseDetail(input: unknown): Detail | undefined {
  if (typeof input !== "object" || input === null) return undefined
  const body = input as Record<string, unknown>
  if (typeof body.content !== "string") return undefined
  const files = typeof body.files === "object" && body.files !== null ? (body.files as Record<string, unknown>) : {}
  return {
    content: body.content,
    files: Object.fromEntries(Object.entries(files).filter((entry): entry is [string, string] => typeof entry[1] === "string")),
  }
}

// Plugin "skills" du Sophia Portal: expose les skills publiés auxquels l'utilisateur a droit.
// Chaque skill est installé sur disque (SKILL.md et fichiers annexes, templates et scripts compris), une fois par
// empreinte: l'agent peut copier un template ou lancer un script du skill, et le skill reste utilisable hors ligne.
export * as KeyesPortalSkills from "./skills.js"

import path from "path"
import { define } from "@opencode/plugin/effect/plugin"
import { Duration, Effect, Schedule } from "effect"
import { AbsolutePath } from "../../schema.js"
import { Skill } from "../../skill.js"
import { FSUtil } from "@opencode/util/fs-util"
import { Global } from "@opencode/util/global"
import { KeyesPortal } from "./portal.js"
import reportContent from "./report.md" with { type: "text" }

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
    const fs = yield* FSUtil.Service
    const global = yield* Global.Service
    const root = path.join(global.data, "keyes-portal-skills")
    // Skills installés, par id: chemin du SKILL.md sur disque et corps du skill.
    const installed = new Map<string, { readonly path: string; readonly content: string }>()

    // Cache d'abord: les skills du dernier catalogue sont listés tout de suite, même sans réseau, puis le Portal fait foi.
    state.catalog = (yield* portal.cached("skills", settings.current.skills.status, parse)) ?? state.catalog
    state.prefs = yield* KeyesPortal.readPrefs()

    // Installe un skill dans <data>/keyes-portal-skills/<id>/<empreinte>/; une version déjà installée est réutilisée.
    const install = Effect.fn("KeyesPortalSkills.install")(function* (item: Item) {
      const directory = path.join(root, item.id, item.digest.replace(/[^a-zA-Z0-9._-]/g, "_"))
      const manifest = path.join(directory, "SKILL.md")
      const body = yield* fs.readFileStringSafe(path.join(directory, ".content.md")).pipe(Effect.orElseSucceed(() => undefined))
      if (body !== undefined) {
        installed.set(item.id, { path: manifest, content: body })
        return
      }
      const result = yield* portal.get(`/api/skills/${encodeURIComponent(item.id)}`)
      const detail = result.ok ? parseDetail(result.body) : undefined
      if (!detail) return yield* Effect.logWarning("failed to install Sophia Portal skill", { skill: item.id })
      // Les versions précédentes du skill sont retirées.
      yield* fs.remove(path.join(root, item.id), { recursive: true }).pipe(Effect.ignore)
      yield* Effect.forEach(
        Object.entries(detail.files).filter(([file]) => safe(file)),
        ([file, data]) => fs.writeWithDirs(path.join(directory, file), Buffer.from(data, "base64")),
        { discard: true },
      )
      const front = ["---", `name: ${JSON.stringify(item.name)}`, `description: ${JSON.stringify(item.description ?? "")}`, "---", ""]
      yield* fs.writeWithDirs(manifest, [...front, detail.content].join("\n"))
      // Écrit en dernier: sa présence signale une installation complète.
      yield* fs.writeWithDirs(path.join(directory, ".content.md"), detail.content)
      installed.set(item.id, { path: manifest, content: detail.content })
    })

    // Skills ajoutés par OpenCode depuis des dossiers de ce poste (configuration, .opencode/skills, .claude/skills…),
    // relevés à chaque passage pour que l'écran de réglages les montre et permette de les désactiver.
    const local = { items: [] as { id: string; name: string; description?: string; required: boolean; path: string }[] }

    // Le Portal est la source: la transformation reçoit le catalogue courant et ne garde que les skills activés et installés.
    yield* skills.transform((editor) => {
      // Skills intégrés à OpenCode qui n'ont pas leur place dans SophIA (documentation et rapport de bug d'OpenCode).
      settings.current.skills.hidden.forEach((id) => editor.remove(Skill.ID.make(id)))
      // Report SophIA (Lab): remplace celui d'OpenCode (rapport de bug à l'équipe OpenCode) tant que le Portal n'en
      // fournit pas un. La première ligne du fichier est la description.
      if (!state.catalog.items.some((item) => item.id === "report"))
        editor.add({
          id: Skill.ID.make("report"),
          name: Skill.Name.make("Report (Lab)"),
          description: reportContent.split("\n")[0],
          path: AbsolutePath.make("skill://keyes/report/SKILL.md"),
          content: reportContent.slice(reportContent.indexOf("\n") + 1).trim(),
        })
      local.items = editor
        .list()
        .filter((skill) => path.isAbsolute(skill.path) && !skill.path.startsWith(root))
        .map((skill) => ({
          id: skill.id,
          name: skill.name,
          description: skill.description,
          required: false,
          path: path.dirname(skill.path),
        }))
      local.items.filter((item) => state.prefs.disabledSkills.includes(item.id)).forEach((item) => editor.remove(item.id))

      state.catalog.items
        .filter((item) => item.required || !state.prefs.disabledSkills.includes(item.id))
        .forEach((item) => {
          const local = installed.get(item.id)
          if (!local) return
          editor.add({
            id: Skill.ID.make(item.id),
            name: Skill.Name.make(item.name),
            description: item.description,
            autoinvoke: item.autoinvoke,
            path: AbsolutePath.make(local.path),
            content: local.content,
          })
        })
    })

    const refresh = Effect.fn("KeyesPortalSkills.refresh")(function* () {
      settings.current = yield* KeyesPortal.loadSettings()
      const catalog = yield* portal.catalog("skills", settings.current.skills.status, parse)
      const prefs = yield* KeyesPortal.readPrefs()
      // Installe ce qui manque (un échec réseau sera retenté au prochain rafraîchissement).
      yield* Effect.forEach(
        catalog.items.filter((item) => item.required || !prefs.disabledSkills.includes(item.id)),
        (item) => install(item).pipe(Effect.ignore),
        { discard: true },
      )
      const hash = JSON.stringify([catalog, prefs, settings.current.url, [...installed.entries()]])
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
        local: local.items,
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

function safe(file: string) {
  return file.length > 0 && !file.startsWith("/") && !file.includes("\\") && !file.split("/").includes("..")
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

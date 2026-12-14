// Sophia Portal: socle commun aux plugins agents et skills (réglages, client HTTP, cache disque, préférences).
// Fichier ajouté par le fork KEYES (keyes/core/portal/), copié par keyes/apply.ts dans packages/core/src/plugin/portal/.
// Contrat d'API: voir keyes/portal/API.md.
export * as KeyesPortal from "./portal.js"

import path from "path"
import { Effect } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import type { Context } from "@opencode/plugin/effect/plugin"
import { Global } from "@opencode/util/global"
import { FSUtil } from "@opencode/util/fs-util"
import { activeCredential } from "../provider/credential-settings.js"

/** Mode d'affichage: PUBLISHED = agents publiés seulement; DEV = agents publiés et agents en développement. */
export type Status = "PUBLISHED" | "DEV"

export type Settings = {
  /** Racine du Portal, sans slash final. */
  readonly url: string
  /** Intégration dont la clé sert à s'authentifier auprès du Portal (par défaut la clé Sophia). */
  readonly credentialFrom: string
  readonly agents: {
    readonly status: Status
    /** Agents embarqués dans l'application: retirés si le Portal répond et ne les liste pas. */
    readonly fallback: readonly string[]
    /** Agents dont la dernière version reçue du Portal est gardée sans limite de durée (l'agent par défaut). */
    readonly persistent: readonly string[]
    /** Agents d'origine d'OpenCode que l'utilisateur peut désactiver: id -> libellé. Tous actifs par défaut. */
    readonly builtin: Readonly<Record<string, string>>
  }
  readonly skills: {
    readonly status: Status
    /** Skills intégrés à OpenCode retirés de SophIA (aide sur OpenCode, rapport de bug à OpenCode). */
    readonly hidden: readonly string[]
  }
  readonly refreshMinutes: number
  /** Durée pendant laquelle le dernier catalogue connu reste utilisable sans réponse du Portal. */
  readonly offlineTtlDays: number
  /** Le Portal peut-il accorder des permissions (effet "allow")? Par défaut il ne peut que les restreindre. */
  readonly portalMayAllow: boolean
}

export const defaults: Settings = {
  url: "https://sophia-portal.ai.nrb.be",
  credentialFrom: "sophia",
  agents: { status: "PUBLISHED", fallback: [], persistent: ["assistant"], builtin: { build: "Build", plan: "Plan" } },
  skills: { status: "PUBLISHED", hidden: ["opencode", "report"] },
  refreshMinutes: 10,
  offlineTtlDays: 7,
  portalMayAllow: false,
}

const isStatus = (value: unknown): value is Status => value === "PUBLISHED" || value === "DEV"
const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
const strings = (value: unknown): string[] | undefined =>
  Array.isArray(value) && value.every((item) => typeof item === "string") ? (value as string[]) : undefined

const labels = (value: unknown): Record<string, string> | undefined => {
  const item = record(value)
  return item && Object.values(item).every((label) => typeof label === "string") ? (item as Record<string, string>) : undefined
}

/** Fusionne un fichier de réglages partiel (valeurs invalides ignorées) dans les réglages courants. */
export function merge(base: Settings, input: unknown): Settings {
  const file = record(input)
  if (!file) return base
  const agents = record(file.agents)
  const skills = record(file.skills)
  return {
    url: typeof file.url === "string" && file.url ? file.url.replace(/\/+$/, "") : base.url,
    credentialFrom: typeof file.credentialFrom === "string" && file.credentialFrom ? file.credentialFrom : base.credentialFrom,
    agents: {
      status: isStatus(agents?.status) ? agents.status : base.agents.status,
      fallback: strings(agents?.fallback) ?? base.agents.fallback,
      persistent: strings(agents?.persistent) ?? base.agents.persistent,
      builtin: labels(agents?.builtin) ?? base.agents.builtin,
    },
    skills: {
      status: isStatus(skills?.status) ? skills.status : base.skills.status,
      hidden: strings(skills?.hidden) ?? base.skills.hidden,
    },
    refreshMinutes:
      typeof file.refreshMinutes === "number" && file.refreshMinutes >= 1 ? file.refreshMinutes : base.refreshMinutes,
    offlineTtlDays:
      typeof file.offlineTtlDays === "number" && file.offlineTtlDays >= 0 ? file.offlineTtlDays : base.offlineTtlDays,
    portalMayAllow: typeof file.portalMayAllow === "boolean" ? file.portalMayAllow : base.portalMayAllow,
  }
}

/**
 * Réglages effectifs, du moins prioritaire au plus prioritaire:
 * valeurs par défaut, fichier embarqué (KEYES_PORTAL_CONFIG), fichier utilisateur (<config>/keyes-portal.json),
 * variables d'environnement SOPHIA_PORTAL_URL et SOPHIA_PORTAL_AGENTS_STATUS.
 */
export const loadSettings = Effect.fn("KeyesPortal.settings")(function* () {
  const fs = yield* FSUtil.Service
  const read = (file: string | undefined) =>
    file ? fs.readJson(file).pipe(Effect.orElseSucceed(() => undefined)) : Effect.succeed(undefined)
  const base = merge(defaults, yield* read(process.env.KEYES_PORTAL_CONFIG))
  const user = yield* read(yield* userSettingsFile())
  const env = process.env
  const settings = merge(merge(base, user), {
    url: env.SOPHIA_PORTAL_URL,
    agents: { status: env.SOPHIA_PORTAL_AGENTS_STATUS },
    skills: { status: env.SOPHIA_PORTAL_SKILLS_STATUS },
  })
  return { ...settings, defaultUrl: base.url }
})

/** Fichier des réglages propres à l'utilisateur, écrit par l'écran « Agents SophIA ». */
export const userSettingsFile = Effect.fn("KeyesPortal.userSettingsFile")(function* () {
  return path.join((yield* Global.Service).config, "keyes-portal.json")
})

/**
 * Enregistre l'adresse du Portal et le mode (publiés ou publiés + développement) choisis par l'utilisateur.
 * Une adresse vide revient à l'adresse par défaut. Les autres clés du fichier sont conservées.
 */
export const saveUserSettings = Effect.fn("KeyesPortal.saveUserSettings")(function* (input: {
  readonly url: string
  readonly dev: boolean
}) {
  const fs = yield* FSUtil.Service
  const file = yield* userSettingsFile()
  const current = record(yield* fs.readJson(file).pipe(Effect.orElseSucceed(() => undefined))) ?? {}
  const url = input.url.trim().replace(/\/+$/, "")
  const { url: _previous, ...rest } = current
  const status = input.dev ? "DEV" : "PUBLISHED"
  yield* fs.writeJson(file, {
    ...rest,
    ...(url ? { url } : {}),
    agents: { ...record(current.agents), status },
    skills: { ...record(current.skills), status },
  })
})

/** Adresse http(s) valide, ou vide (adresse par défaut). */
export const validUrl = (value: string) => {
  const url = value.trim()
  if (!url) return true
  if (!URL.canParse(url)) return false
  const protocol = new URL(url).protocol
  return protocol === "http:" || protocol === "https:"
}

// ---- Préférences utilisateur (activation / désactivation) ----

export type Prefs = { readonly disabledAgents: readonly string[]; readonly disabledSkills: readonly string[] }
const emptyPrefs: Prefs = { disabledAgents: [], disabledSkills: [] }

export const prefsFile = Effect.fn("KeyesPortal.prefsFile")(function* () {
  return path.join((yield* Global.Service).data, "keyes-portal-prefs.json")
})

export const readPrefs = Effect.fn("KeyesPortal.readPrefs")(function* () {
  const fs = yield* FSUtil.Service
  const raw = record(yield* fs.readJson(yield* prefsFile()).pipe(Effect.orElseSucceed(() => undefined)))
  return {
    disabledAgents: strings(raw?.disabledAgents) ?? emptyPrefs.disabledAgents,
    disabledSkills: strings(raw?.disabledSkills) ?? emptyPrefs.disabledSkills,
  } satisfies Prefs
})

/** Active ou désactive un agent (ou un skill) pour l'utilisateur. Les agents `required` restent actifs quoi qu'il arrive. */
export const setEnabled = Effect.fn("KeyesPortal.setEnabled")(function* (kind: "agent" | "skill", id: string, enabled: boolean) {
  const fs = yield* FSUtil.Service
  const prefs = yield* readPrefs()
  const key = kind === "agent" ? "disabledAgents" : "disabledSkills"
  const next = new Set(prefs[key])
  if (enabled) next.delete(id)
  else next.add(id)
  yield* fs.writeJson(yield* prefsFile(), { ...prefs, [key]: [...next].toSorted() })
})

// ---- Cache disque ----

type Cached = { readonly fetchedAt: number; readonly status: string; readonly items: readonly unknown[] }
/** Une entrée par type et par statut ("agents:PUBLISHED"), pour que basculer PUBLISHED / DEV ne perde pas le cache. */
type CacheFile = Record<string, Cached | undefined>

const cacheFile = Effect.fn("KeyesPortal.cacheFile")(function* () {
  return path.join((yield* Global.Service).data, "keyes-portal-cache.json")
})

const readCache = Effect.fn("KeyesPortal.readCache")(function* () {
  const fs = yield* FSUtil.Service
  return ((yield* fs.readJson(yield* cacheFile()).pipe(Effect.orElseSucceed(() => ({})))) ?? {}) as CacheFile
})

const writeCache = Effect.fn("KeyesPortal.writeCache")(function* (key: string, value: Cached) {
  const fs = yield* FSUtil.Service
  const current = yield* readCache()
  yield* fs.writeJson(yield* cacheFile(), { ...current, [key]: value }).pipe(Effect.ignore)
})

// ---- Registre des plugins (lu par le plugin de réglages) ----

/** Un agent ou un skill du catalogue, tel que l'écran de réglages l'affiche. */
export type Entry = {
  readonly id: string
  readonly name: string
  readonly description?: string
  readonly required: boolean
  /** DEV: élément en cours de développement, visible seulement en mode DEV. */
  readonly status?: Status
}

/** Ce qu'un plugin (agents ou skills) expose à l'écran de réglages: son catalogue courant et un rafraîchissement. */
export type Registration = {
  readonly snapshot: () => {
    readonly source: "portal" | "cache" | "none"
    readonly status: Status
    readonly items: readonly Entry[]
    readonly disabled: readonly string[]
    /** Agents d'origine d'OpenCode que l'utilisateur peut désactiver (agents seulement). */
    readonly builtin?: readonly Entry[]
    /** Skills trouvés sur ce poste hors du Portal, avec leur dossier (skills seulement). */
    readonly local?: readonly (Entry & { readonly path: string })[]
  }
  readonly refresh: Effect.Effect<void>
}

// Un plugin existe par Location: chacun s'inscrit ici et se retire à sa fermeture.
export const registrations = {
  agents: new Set<Registration>(),
  skills: new Set<Registration>(),
  /** Configuration (consignes et permissions) envoyée par le Portal. */
  config: new Set<{ readonly refresh: Effect.Effect<void> }>(),
}

// ---- Client ----

export type Catalog<T> =
  | { readonly source: "portal"; readonly items: readonly T[] }
  | { readonly source: "cache"; readonly items: readonly T[]; readonly reason: string }
  | { readonly source: "none"; readonly items: readonly []; readonly reason: string }

// Le Portal répond vite; sans VPN il ne répond pas: on conclut après 6 s plutôt que de faire attendre l'écran.
const timeout = "6 seconds"

type Reply = { readonly ok: true; readonly body: unknown } | { readonly ok: false; readonly reason: string; readonly status?: number }

/** Client du Portal, authentifié par la clé de l'intégration `credentialFrom` (Bearer). Ne lève jamais d'erreur. */
export const make = Effect.fn("KeyesPortal.make")(function* (ctx: Context, current: () => Settings) {
  const http = yield* HttpClient.HttpClient

  const token = Effect.fn("KeyesPortal.token")(function* () {
    const active = yield* activeCredential(ctx, current().credentialFrom)
    return active.credential?.type === "key" ? active.credential.key : undefined
  })

  const get = Effect.fn("KeyesPortal.get")(function* (route: string, query?: Record<string, string>) {
    const key = yield* token()
    if (!key) return { ok: false, reason: "no-key" } satisfies Reply
    const url = new URL(`${current().url}${route}`)
    for (const [name, value] of Object.entries(query ?? {})) url.searchParams.set(name, value)
    const request = HttpClientRequest.get(url.toString()).pipe(
      HttpClientRequest.acceptJson,
      HttpClientRequest.bearerToken(key),
    )
    const reply: Effect.Effect<Reply> = http.execute(request).pipe(
      Effect.flatMap((response): Effect.Effect<Reply, unknown> =>
        response.status >= 200 && response.status < 300
          ? response.json.pipe(Effect.map((body): Reply => ({ ok: true, body })))
          : Effect.succeed({ ok: false, reason: `http-${response.status}`, status: response.status }),
      ),
      Effect.timeout(timeout),
      Effect.catch((cause) => Effect.succeed<Reply>({ ok: false, reason: `unreachable: ${String(cause)}` })),
    )
    return yield* reply
  })

  /** Liste les éléments publiés: Portal d'abord, puis dernier catalogue en cache s'il est assez récent. */
  const catalog = Effect.fn("KeyesPortal.catalog")(function* <T>(
    kind: "agents" | "skills",
    status: Status,
    parse: (item: unknown) => T | undefined,
  ) {
    // DEV = agents publiés ET en développement: le mode DEV ne fait jamais perdre les agents publiés.
    const result = yield* get(`/api/${kind}`, { status: status === "DEV" ? "PUBLISHED,DEV" : "PUBLISHED" })
    if (result.ok) {
      const body = result.body
      const list = Array.isArray(body) ? body : record(body)?.items
      if (Array.isArray(list)) {
        yield* writeCache(`${kind}:${status}:${current().url}`, { fetchedAt: Date.now(), status, items: list })
        return { source: "portal", items: list.flatMap((item) => parse(item) ?? []) } as Catalog<T>
      }
      return yield* fallback(kind, status, parse, "invalid-response")
    }
    // 401/403: l'accès a été retiré ou la clé est refusée. On ne sert pas le cache, pour que la révocation soit effective.
    if (result.status === 401 || result.status === 403)
      return { source: "none", items: [], reason: result.reason } as Catalog<T>
    return yield* fallback(kind, status, parse, result.reason)
  })

  const fallback = Effect.fn("KeyesPortal.fallback")(function* <T>(
    kind: "agents" | "skills",
    status: Status,
    parse: (item: unknown) => T | undefined,
    reason: string,
  ) {
    // Le cache est propre à chaque adresse: celui d'un Portal de test ne sert jamais pour la production.
    const cached = (yield* readCache())[`${kind}:${status}:${current().url}`]
    const fresh = cached && cached.status === status && Date.now() - cached.fetchedAt < current().offlineTtlDays * 86_400_000
    if (!cached || !fresh) return { source: "none", items: [], reason } as Catalog<T>
    return { source: "cache", items: cached.items.flatMap((item) => parse(item) ?? []), reason } as Catalog<T>
  })

  /** Dernier catalogue connu, lu sans réseau pour afficher les agents dès le démarrage (valide `offlineTtlDays` jours). */
  const cached = Effect.fn("KeyesPortal.cached")(function* <T>(
    kind: "agents" | "skills",
    status: Status,
    parse: (item: unknown) => T | undefined,
  ) {
    const found = yield* fallback(kind, status, parse, "startup")
    return found.source === "cache" ? found : undefined
  })

  return { get, catalog, cached }
})

export type Client = Effect.Success<ReturnType<typeof make>>

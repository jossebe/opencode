#!/usr/bin/env bun
// Applique la personnalisation KEYES sur un arbre OpenCode propre. Idempotent: peut être relancé après chaque
// synchronisation avec le dépôt amont. Si un fichier amont a changé au point que l'ancre n'est plus trouvée,
// le script s'arrête en nommant le fichier à regarder.
//
// Usage (depuis la racine du dépôt): bun keyes/apply.ts
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import path from "node:path"

const here = import.meta.dir
const root = path.resolve(here, "..")
const brand = await Bun.file(path.join(here, "brand.json")).json()

const abs = (...parts: string[]) => path.join(root, ...parts)

// ---- 1. Fichiers ajoutés (aucun conflit possible avec l'amont) -------------------------------------------------

await cp(abs("keyes/ui/sophia-wordmark.tsx"), abs("packages/ui/src/components/sophia-wordmark.tsx"))
await cp(abs("keyes/core/sophia.ts"), abs("packages/core/src/plugin/provider/sophia.ts"))
await mkdir(abs("packages/core/src/plugin/portal"), { recursive: true })
await cp(abs("keyes/core/portal"), abs("packages/core/src/plugin/portal"), { recursive: true })
await cp(abs("keyes/schema/keyes-portal.ts"), abs("packages/schema/src/keyes-portal.ts"))
await rm(abs("packages/app/src/providers/connect/connection-watch.ts"), { force: true })
await cp(abs("keyes/app/connection-watch.tsx"), abs("packages/app/src/providers/connect/connection-watch.tsx"))
await mkdir(abs("packages/gui-plugins/src/sophia"), { recursive: true })
await cp(abs("keyes/gui/sophia"), abs("packages/gui-plugins/src/sophia"), { recursive: true })
await writeFile(
  abs("packages/desktop/src/main/keyes.ts"),
  (await readFile(abs("keyes/desktop/keyes.ts"), "utf8")).replaceAll("__PRODUCT_NAME__", brand.productName),
)
await mkdir(abs("packages/desktop/resources/keyes"), { recursive: true })
await cp(abs("keyes/config/opencode.json"), abs("packages/desktop/resources/keyes/opencode.json"))
await cp(abs("keyes/config/portal.json"), abs("packages/desktop/resources/keyes/portal.json"))
await cp(abs("keyes/config/AGENTS.md"), abs("packages/desktop/resources/keyes/AGENTS.md"))
await cp(abs("keyes/icons"), abs("packages/desktop/icons/prod"), { recursive: true })

// ---- 2. Retouches minimales de fichiers amont --------------------------------------------------------------------

type Edit = { from: string; to: string }

async function patch(file: string, edits: Edit[]) {
  const target = abs(file)
  let text = await readFile(target, "utf8")
  for (const edit of edits) {
    if (edit.to && text.includes(edit.to)) continue
    if (!text.includes(edit.from) && edit.to === "") continue
    if (!text.includes(edit.from))
      throw new Error(`Ancre introuvable dans ${file}: ${edit.from.slice(0, 80)}\nL'amont a changé: adapter keyes/apply.ts.`)
    text = text.replace(edit.from, edit.to)
  }
  await writeFile(target, text)
}

// Plugins du Sophia Portal (agents et skills), exécutés après la config pour que le Portal et les préférences priment.
await patch("packages/core/src/plugin/internal.ts", [
  {
    from: `import { AgentPlugin } from "./agent.js"\n`,
    to: `import { AgentPlugin } from "./agent.js"\nimport { KeyesPortalAgents } from "./portal/agents.js"\nimport { KeyesPortalSkills } from "./portal/skills.js"\nimport { KeyesPortalSettings } from "./portal/settings.js"\nimport { KeyesPortalConfig } from "./portal/config.js"\n`,
  },
  {
    from: `  ConfigSkillPlugin.Plugin,\n  McpSkillPlugin.Plugin,\n`,
    to: `  ConfigSkillPlugin.Plugin,\n  McpSkillPlugin.Plugin,\n  KeyesPortalAgents.Plugin,\n  KeyesPortalSkills.Plugin,\n  KeyesPortalSettings.Plugin,\n  KeyesPortalConfig.Plugin,\n`,
  },
])

// Page de réglages SophIA (agents et skills): plugin d'interface intégré, déclaré côté fenêtre et côté principal.
await patch("packages/gui-plugins/src/renderer.ts", [
  { from: `import goal from "./goal"\n`, to: `import goal from "./goal"\nimport sophia from "./sophia"\nimport sophiaRenderer from "./sophia/renderer"\n` },
  { from: `  "mcp-app": { ...mcpApp, windowEntry: eager(mcpAppRenderer) },\n`, to: `  "mcp-app": { ...mcpApp, windowEntry: eager(mcpAppRenderer) },\n  sophia: { ...sophia, windowEntry: eager(sophiaRenderer) },\n` },
])
await patch("packages/gui-plugins/src/main.ts", [
  { from: `import goal from "./goal"\n`, to: `import goal from "./goal"\nimport sophia from "./sophia"\n` },
  { from: `  "mcp-app": mcpApp,\n`, to: `  "mcp-app": mcpApp,\n  sophia,\n` },
])

// Le guide des plugins intégrés reproduit ces deux listes; `bun run lint` (hook pre-push) exige qu'il reste identique.
await patch("packages/gui-plugins/README.md", [
  { from: `  "mcp-app": { ...mcpApp, windowEntry: eager(mcpAppRenderer) },\n`, to: `  "mcp-app": { ...mcpApp, windowEntry: eager(mcpAppRenderer) },\n  sophia: { ...sophia, windowEntry: eager(sophiaRenderer) },\n` },
  { from: `  "mcp-app": mcpApp,\n`, to: `  "mcp-app": mcpApp,\n  sophia,\n` },
])

// Langue: anglais par défaut (et non celle du système); le choix fait dans Réglages > Preferences reste prioritaire.
await patch("packages/app/src/runtime/i18n/language.tsx", [
  {
    from: `  return detectDesktopNativeLocale(navigator.languages?.length ? navigator.languages : [navigator.language])`,
    to: `  return detectDesktopNativeLocale(["en"])`,
  },
])

// Fournisseur Sophia dans la liste des fournisseurs internes.
await patch("packages/core/src/plugin/provider.ts", [
  {
    from: `import { VLLMPlugin } from "./provider/vllm.js"\n`,
    to: `import { VLLMPlugin } from "./provider/vllm.js"\nimport { SophiaPlugin } from "./provider/sophia.js"\n`,
  },
  { from: `  VLLMPlugin,\n`, to: `  VLLMPlugin,\n  SophiaPlugin,\n` },
])

// Sophia exige une clé. Le fabricant de plugins locaux est fait pour des serveurs sans clé: il retire l'intégration
// et active le fournisseur d'office. Avec keepIntegration, Sophia se comporte comme un fournisseur à clé: elle est
// proposée dans « Popular providers », la clé se saisit avec « + », et elle ne devient « connectée » qu'ensuite.
await patch("packages/core/src/plugin/provider/local.ts", [
  {
    from: `  readonly model: (item: NoInfer<Discovered>) => LocalModel\n}) {`,
    to: `  readonly model: (item: NoInfer<Discovered>) => LocalModel\n  readonly keepIntegration?: boolean\n  readonly keyEnv?: string\n  readonly describeError?: (cause: unknown) => string\n  readonly requestTimeout?: Duration.Input\n}) {`,
  },
  {
    from: `          if (loaded.models.length === 0 || loaded.connected) return\n          integrations.remove`,
    to: `          if (input.keepIntegration) {
            integrations.method.update({
              integrationID: input.providerID,
              method: { type: "key", label: "Manually enter API Key" },
            })
            if (input.keyEnv)
              integrations.method.update({ integrationID: input.providerID, method: { type: "env", names: [input.keyEnv] } })
            integrations.update(input.providerID, (integration) => {
              integration.name = input.name
            })
            return
          }
          if (loaded.models.length === 0 || loaded.connected) return\n          integrations.remove`,
  },
  {
    from: `            provider.activation = "enabled"\n            provider.package`,
    to: `            if (!input.keepIntegration) provider.activation = "enabled"\n            provider.package`,
  },
  {
    from: `if (!loaded.connected) provider.integrationID = undefined`,
    to: `if (!loaded.connected && !input.keepIntegration) provider.integrationID = undefined`,
  },
  // Un échec de découverte (VPN coupé, certificat, 401) doit toujours laisser une trace dans le journal.
  {
    from: `|| !current.explicit || loaded.failing`,
    to: `|| (!current.explicit && !input.keepIntegration) || loaded.failing`,
  },
  // La clé est enregistrée sans vérification: le résultat de la découverte (passerelle injoignable, clé refusée)
  // est reporté sur la connexion, que la page des fournisseurs affiche à la place de « Connecté ».
  {
    from: `        const attempt = Effect.suspend(() => {\n`,
    to: `        const reported = { message: undefined as string | undefined }
        const report = (message: string | undefined) =>
          Effect.gen(function* () {
            if (!input.describeError || reported.message === message) return
            const active = yield* activeCredential(ctx, input.providerID)
            if (!active.connection) return
            reported.message = message
            yield* ctx.integration.connection.status({
              integrationID: input.providerID,
              connection: active.connection,
              status: message ? { status: "needs_auth", message } : undefined,
            })
          }).pipe(Effect.ignore)
        const attempt = Effect.suspend(() => {\n`,
  },
  {
    from: `          return refresh().pipe(\n            Effect.catch((cause) => {\n`,
    to: `          return refresh().pipe(\n            Effect.tapError((cause) => report(input.describeError?.(cause))),\n            Effect.catch((cause) => {\n`,
  },
  {
    from: `          const result = yield* discover()\n          loaded.failing = false\n`,
    to: `          const result = yield* discover()\n          loaded.failing = false\n          if (result?.models) yield* report(undefined)\n`,
  },
])

// Délai de réponse propre au fournisseur (Sophia: 5 s). Sans VPN, la passerelle ne répond pas du tout: attendre les
// 15 s génériques retardait d'autant le message d'erreur affiché à l'utilisateur.
await patch("packages/core/src/plugin/provider/local.ts", [
  {
    from: `input.discover(createClient(http, current.root, apiKey, current.endpoint))`,
    to: `input.discover(createClient(http, current.root, apiKey, current.endpoint, input.requestTimeout))`,
  },
  {
    from: `  endpoint: (path: string) => string,\n) {`,
    to: `  endpoint: (path: string) => string,\n  timeout: Duration.Input = requestTimeout,\n) {`,
  },
])
{
  const file = abs("packages/core/src/plugin/provider/local.ts")
  const text = await readFile(file, "utf8")
  const start = text.indexOf("function createClient(")
  await writeFile(file, text.slice(0, start) + text.slice(start).replaceAll("Effect.timeout(requestTimeout)", "Effect.timeout(timeout)"))
}

// Page des fournisseurs: le message du problème de connexion s'affiche en clair (et non « Connexion requise »).
await patch("packages/app/src/settings/providers/providers.tsx", [
  {
    from: `                              onClick={() => connect(item.id)}
                            >
                              {language.t("dialog.provider.needsSignIn")}`,
    to: `                              onClick={() => connect(item.id)}
                            >
                              {status().message || language.t("dialog.provider.needsSignIn")}`,
  },
])

// Suivi global de la connexion Sophia: message à la perte de la passerelle et à son retour.
// Le cadre de l'application est hors du contexte du serveur: le composant s'y place lui-même (voir connection-watch.tsx).
await patch("packages/app/src/shell/shell.tsx", [
  {
    from: `import { createTipToasts } from "@/tips/model"\n`,
    to: `import { createTipToasts } from "@/tips/model"\nimport { ConnectionWatch } from "@/providers/connect/connection-watch"\n`,
  },
  {
    from: `      <ToastRegion />\n      <UploadToastHost />\n`,
    to: `      <ToastRegion />\n      <UploadToastHost />\n      <ConnectionWatch ids={[${JSON.stringify(brand.provider.id)}]} />\n`,
  },
])

// Toast de connexion: une clé est enregistrée sans être vérifiée. Si aucun modèle n'est encore disponible, on attend
// la vérification du fournisseur (modèles chargés, ou problème signalé sur la connexion) avant d'annoncer le résultat.
await patch("packages/app/src/providers/connect/controller.ts", [
  {
    from: `import { showToast } from "@/shell/notifications/toast"\n`,
    to: `import { showToast } from "@/shell/notifications/toast"\nimport { verifying } from "./connection-watch"\n`,
  },
  {
    from: `    if (effect.type === "toast.connected") {
      const name = providerName()
      showToast({`,
    to: `    if (effect.type === "toast.connected") {
      const name = providerName()

      if (connectionModels().length === 0) return verifyConnection(effect.provider, name)

      showToast({`,
  },
  {
    from: `  const runConnect = (input: Extract<ProviderDialogEffect, { type: "connect.effect" }>) => {`,
    to: `  // KEYES: lit les modèles et l'état de la connexion depuis les données du serveur, qui survivent à la fermeture du
  // dialogue, jusqu'à ce que le fournisseur ait vérifié la clé (25 secondes au plus).
  const verifyConnection = (provider: string, name: string) => {
    const started = Date.now()

    verifying.add(provider)

    const done = () => {
      verifying.delete(provider)
    }

    const models = () =>
      (data.location.model.list(location) ?? []).filter((model) => model.providerID === provider && model.enabled)

    const check = (): void => {
      if (models().length > 0) {
        showToast({
          variant: "success",
          icon: "circle-check",
          title: language.t("provider.connect.toast.connected.title", { provider: name }),
          description: language.t("provider.connect.toast.connected.description", { provider: name }),
        })
        done()

        return
      }

      const problem = serverAccounts(provider)[0]?.status?.message

      if (problem || Date.now() - started > 25_000) {
        showToast({
          variant: "error",
          title: language.t("provider.connect.toast.failed.title", { provider: name }),
          description: problem ?? language.t("provider.connect.toast.failed.noModels"),
        })
        done()

        return
      }

      data.location.integration.invalidate(location)
      void data.location.integration
        .sync(location)
        .catch(() => undefined)
        .finally(() => setTimeout(check, 1500))
    }

    check()
  }

  const runConnect = (input: Extract<ProviderDialogEffect, { type: "connect.effect" }>) => {`,
  },
])
await patch("packages/app/src/runtime/i18n/en.ts", [
  {
    from: `  "provider.connect.toast.connected.description": "{{provider}} models are now available to use.",\n`,
    to: `  "provider.connect.toast.connected.description": "{{provider}} models are now available to use.",\n  "provider.connect.toast.failed.title": "{{provider}} is not available",\n  "provider.connect.toast.restored.title": "{{provider}} is available again",\n  "provider.connect.toast.failed.noModels": "The key was saved, but no model answered. Check your network or VPN connection.",\n`,
  },
])
await patch("packages/app/src/runtime/i18n/fr.ts", [
  {
    from: `  "provider.connect.toast.connected.description": "Les modèles {{provider}} sont maintenant disponibles.",\n`,
    to: `  "provider.connect.toast.connected.description": "Les modèles {{provider}} sont maintenant disponibles.",\n  "provider.connect.toast.failed.title": "{{provider}} n'est pas disponible",\n  "provider.connect.toast.restored.title": "{{provider}} est de nouveau disponible",\n  "provider.connect.toast.failed.noModels": "La clé est enregistrée, mais aucun modèle n'a répondu. Vérifiez votre réseau ou votre VPN.",\n`,
  },
])

// Sophia en tête de « Popular providers » (réglages et dialogue de connexion).
await patch("packages/app/src/providers/catalog/order.ts", [
  { from: `export const popularProviders = [\n`, to: `export const popularProviders = [\n  "sophia",\n` },
])

// Identité de l'application, icône sans Icon Composer, configuration embarquée, mises à jour coupées.
await patch("packages/desktop/electron-builder.config.ts", [
  { from: `prod: "ai.opencode.desktop",`, to: `prod: "${brand.appId}",` },
  { from: `productName: "OpenCode",`, to: `productName: "${brand.productName}",` },
  {
    from: `protocols: { name: "OpenCode", schemes: ["opencode"] },`,
    to: `protocols: { name: "${brand.productName}", schemes: ["opencode"] },`,
  },
  // Un paquet Icon Composer devient Assets.car, que macOS préfère à icon.icns: on garde le .icns KEYES.
  { from: `mac: { ...base.mac, icon: "resources/icons/icon.icon" },`, to: `mac: { ...base.mac, icon: "resources/icons/icon.icns" },` },
  { from: `publish: updateFeed("latest"),`, to: `publish: null,` },
  {
    from: `filter: ["opencode-cli", "opencode-cli.exe", "opencode-cli.version"],`,
    to: `filter: ["opencode-cli", "opencode-cli.exe", "opencode-cli.version", "keyes/**/*"],`,
  },
])

// Le dossier de l'application est fixé par configureApplication() (APP_ID d'OpenCode), après notre import: c'est là
// que SophIA partageait le dossier d'un OpenCode officiel (moteur copié, fenêtres, verrou d'instance). On le remplace.
await patch("packages/desktop/src/main/lifecycle/configure.ts", [
  {
    from: `path.join(app.getPath("appData"), APP_ID)`,
    to: `path.join(app.getPath("appData"), "${brand.productName}")`,
  },
  {
    from: `import { APP_ID, APP_NAME, APP_USER_MODEL_ID, CHANNEL } from "../constants"`,
    to: `import { APP_NAME, APP_USER_MODEL_ID, CHANNEL } from "../constants"`,
  },
])

// Le moteur copié dans le dossier de l'application était réutilisé dès que le numéro de version existait déjà.
// Une copie plus ancienne (autre build, OpenCode officiel) restait alors active: on exige la même taille.
await patch("packages/desktop/src/main/service/desktop-cli.ts", [
  { from: `import { existsSync, readFileSync } from "node:fs"`, to: `import { existsSync, readFileSync, statSync } from "node:fs"` },
  {
    from: `  if (existsSync(destination)) {`,
    to: `  if (existsSync(destination) && statSync(destination).size === statSync(source).size) {`,
  },
])

// Données séparées et configuration embarquée: importé juste après le premier import du point d'entrée.
await patch("packages/desktop/src/main/index.ts", [
  { from: `import { app } from "electron"\n`, to: `import "./keyes"\nimport { app } from "electron"\n` },
])

// Thème KEYES par défaut: les couleurs du plugin keyes-theme sont fusionnées dans le thème par défaut (oc-2),
// ce qui évite tout plugin à installer. Le CSS d'accents est ajouté une seule fois à la feuille de styles de l'UI.
{
  const keyes = await Bun.file(abs("keyes/theme/keyes-desktop.json")).json()
  const file = abs("packages/ui/src/theme/themes/oc-2.json")
  const theme = JSON.parse(await readFile(file, "utf8"))
  theme.name = brand.uiName
  for (const mode of ["light", "dark"]) {
    Object.assign(theme[mode].palette, keyes[mode].palette)
    theme[mode].v2Overrides = { ...theme[mode].v2Overrides, ...keyes[mode].v2Overrides }
  }
  await writeFile(file, JSON.stringify(theme, null, 2) + "\n")

  const marker = "/* KEYES theme accents */"
  const css = abs("packages/ui/src/styles/index.css")
  const current = await readFile(css, "utf8")
  if (!current.includes(marker)) {
    const accents = await readFile(abs("keyes/theme/keyes.css"), "utf8")
    await writeFile(css, current.trimEnd() + "\n\n" + marker + "\n" + accents)
  }
}

await patch("packages/ui/src/theme/context.tsx", [{ from: `"oc-2": "OpenCode",`, to: `"oc-2": "${brand.uiName}",` }])

// Premier affichage avant le chargement du thème: fond beige KEYES (clair) et noir KEYES (sombre).
await patch("packages/app/public/oc-theme-preload.js", [
  { from: `(isDark ? "#080808" : "#fafafa")`, to: `(isDark ? "#1D1D1B" : "#F1EDE9")` },
])

// Logo de la page de nouvelle session: le dessin « opencode » et son animation (jeu de briques, personnage dans
// le dernier « e ») sont remplacés par le logo statique SophIA.
await patch("packages/app/src/new-session/view.tsx", [
  {
    from: `            <NewSessionWordmark
              ref={setLogo}
              state={wordmark}
              onEvent={dispatchWordmark}
              play
              sound={settings.sounds.interfaceEnabled}
            />\n`,
    to: `            <SophiaWordmark />\n`,
  },
  {
    from: `import { NewSessionPinBoard } from "./pin-board"\nimport { NewSessionWordmark } from "./wordmark"\n`,
    to: `import { NewSessionPinBoard } from "./pin-board"\nimport { SophiaWordmark } from "@opencode/ui/sophia-wordmark"\n`,
  },
  // Sans le logo animé, le tableau d'épingles n'a plus d'ancre: il reste masqué.
  { from: `const [logo, setLogo] = createSignal<HTMLDivElement>()`, to: `const [logo] = createSignal<HTMLDivElement>()` },
])

// Le test du fond de premier affichage suit la nouvelle couleur.
{
  const file = abs("packages/app/src/theme-preload.test.ts")
  const text = await readFile(file, "utf8")
  await writeFile(file, text.replaceAll(`"#fafafa"`, `"#F1EDE9"`).replaceAll(`"#080808"`, `"#1D1D1B"`))
}

// Écran du premier démarrage et titres de fenêtre: logo SophIA à la place du tracé « opencode ».
await patch("packages/desktop/src/renderer/startup/splash.tsx", [
  { from: `import { Wordmark } from "@opencode/ui/wordmark"\n`, to: `import { SophiaWordmark } from "@opencode/ui/sophia-wordmark"\n` },
  {
    from: `              <Wordmark
                outline
                fade={false}
                muted={false}
                class="mx-auto block h-auto w-4/5 text-v2-icon-icon-faint opacity-50"
              />`,
    to: `              <div class="opacity-50">
                <SophiaWordmark />
              </div>`,
  },
])
{
  const file = abs("packages/desktop/src/renderer/startup/splash.css")
  const text = await readFile(file, "utf8")
  if (!text.includes("sophia-wordmark-in")) await writeFile(file, text.trimEnd() + "\n" + (await readFile(abs("keyes/ui/sophia-splash.css"), "utf8")))
}
await patch("packages/desktop/src/main/windows/early.ts", [{ from: `title: "OpenCode",`, to: `title: "${brand.uiName}",` }])
await patch("packages/desktop/src/renderer/index.html", [{ from: `<title data-sm>OpenCode</title>`, to: `<title data-sm>${brand.uiName}</title>` }])

// Pairing: l'onglet est retiré des réglages (l'accès distant est aussi interdit par une règle dans config/opencode.json).
await patch("packages/app/src/settings/shell.tsx", [
  {
    from: `          // Pairing is a built-in plugin page, but it belongs with Servers rather than with other plugins' pages.
          ...pluginTabs((page) => page.id === "pairing"),\n`,
    to: ``,
  },
])

// Réglages par défaut de SophIA (ceux de l'équipe): onglets latéraux, regroupés, nouvelle chronologie, médias, panneau
// latéral partagé. Un utilisateur peut toujours les changer dans les réglages.
await patch("packages/app/src/settings/model.tsx", [
  { from: `() => store.general?.newTimeline, false)`, to: `() => store.general?.newTimeline, true)` },
  { from: `() => store.general?.sharedSidePanel, false)`, to: `() => store.general?.sharedSidePanel, true)` },
  { from: `() => store.general?.transcriptMedia, false)`, to: `() => store.general?.transcriptMedia, true)` },
  {
    from: `      import.meta.env.DEV && import.meta.env.VITE_OPENCODE_TEST_FIXTURES !== "1",\n    )\n\n    const showCustomAgents`,
    to: `      true,\n    )\n\n    const showCustomAgents`,
  },
  { from: `sidebarOrganize: "list",\n    mobileTitlebarPosition`, to: `sidebarOrganize: "customize",\n    mobileTitlebarPosition` },
  { from: `tabLayout: "horizontal", reduceMotion`, to: `tabLayout: "vertical", reduceMotion` },
  // Utilisateurs métier: la conversation montre les réponses seules (préréglage « texte seul »: ni commandes, ni
  // modifications de fichiers, ni raisonnement). Réglable dans Réglages > Preferences.
  { from: `timelineDetail: { ...timelinePresets[2].value },`, to: `timelineDetail: { ...timelinePresets[4].value },` },
  // Profil SophIA: réglages d'interface enregistrés sous une clé propre. Un poste qui a déjà fait tourner une version
  // précédente repart une fois des défauts de SophIA (dont « Messages only »); les choix faits ensuite sont gardés.
  // Incrémenter la clé pour imposer un nouveau profil par défaut à tous les postes.
  { from: `{ key: "settings.v3", sync: true },`, to: `{ key: "settings.sophia1", sync: true },` },
])

// Premier démarrage: tant qu'aucun fournisseur n'est connecté, la fenêtre « Connecter un fournisseur » s'ouvre d'elle-même
// (une fois par lancement). Sophia y est en tête de « Popular providers ». L'astuce discrète en bas de page reste.
await patch("packages/app/src/providers/connect/tip.tsx", [
  {
    from: `import { createMemo, createSignal, Show, type Accessor } from "solid-js"`,
    to: `import { createEffect, createMemo, createSignal, Show, type Accessor } from "solid-js"`,
  },
  {
    from: `const dismissalDuration = 30 * 24 * 60 * 60 * 1000\n`,
    to: `const dismissalDuration = 30 * 24 * 60 * 60 * 1000\n\nlet prompted = false\n`,
  },
  {
    from: `  const dismiss = () => {\n    if (!props.tip.visible()) return\n    props.tip.dismiss()\n  }\n`,
    to: `  createEffect(() => {\n    if (!props.tip.visible() || prompted) return\n    prompted = true\n    open()\n  })\n\n  const dismiss = () => {\n    if (!props.tip.visible()) return\n    props.tip.dismiss()\n  }\n`,
  },
])

// ---- 3. Marque: OpenCode devient SophIA (fichier global keyes/branding.json) ------------------------------------

const branding: {
  replace: Record<string, string>
  keep: string[]
  translations: string[]
  overrides: Record<string, Record<string, string>>
  code: { file: string; from: string; to: string }[]
  prompts: { files: string; replace: Record<string, string> }
} = await Bun.file(abs("keyes/branding.json")).json()

const keep = new RegExp(branding.keep.join("|"))
// Élisions françaises devant un nom commençant par une consonne: « d'SophIA » devient « de SophIA ».
const elide = (line: string) =>
  Object.values(branding.replace).reduce(
    (text, name) => text.replace(new RegExp(`\\b(qu|d)['’]${name}`, "gi"), (_, prefix: string) => `${prefix}e ${name}`),
    line,
  )
const scan = async (pattern: string) =>
  Array.fromAsync(new Bun.Glob(pattern).scan({ cwd: root, onlyFiles: true }))

// Traductions: toutes les langues de tous les paquets d'interface (sauf les tests).
const translations = (await Promise.all(branding.translations.map(scan))).flat().filter((file) => !file.includes(".test."))
await Promise.all(
  translations.map(async (file) => {
    const target = abs(file)
    const locale = path.basename(file, ".ts")
    const source = await readFile(target, "utf8")
    const replaced = source
      .split("\n")
      .map((line) =>
        keep.test(line)
          ? line
          : elide(Object.entries(branding.replace).reduce((text, [from, to]) => text.replaceAll(from, to), line)),
      )
      .join("\n")
    // Textes imposés: une clé présente dans le fichier reçoit le texte de sa langue.
    const overridden = Object.entries({ ...branding.overrides["*"], ...branding.overrides[locale] }).reduce(
      (text, [key, value]) =>
        text.replace(
          new RegExp(`(${JSON.stringify(key).replaceAll(".", "\\.")}:\\s*)"(?:[^"\\\\\n]|\\\\.)*"`),
          (_, prefix: string) => `${prefix}${JSON.stringify(value)}`,
        ),
      replaced,
    )
    if (overridden !== source) await writeFile(target, overridden)
  }),
)

// Code: titres et nom de l'application (menus macOS, demandes du trousseau).
for (const edit of branding.code) await patch(edit.file, [{ from: edit.from, to: edit.to }])

// Consignes de base lues par le modèle: il se sait dans SophIA, pas dans OpenCode.
for (const file of await scan(branding.prompts.files)) {
  const target = abs(file)
  const source = await readFile(target, "utf8")
  const next = Object.entries(branding.prompts.replace).reduce((text, [from, to]) => text.replaceAll(from, to), source)
  if (next !== source) await writeFile(target, next)
}

console.log("KEYES: personnalisation appliquée.")

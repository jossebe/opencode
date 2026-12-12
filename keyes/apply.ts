#!/usr/bin/env bun
// Applique la personnalisation KEYES sur un arbre OpenCode propre. Idempotent: peut être relancé après chaque
// synchronisation avec le dépôt amont. Si un fichier amont a changé au point que l'ancre n'est plus trouvée,
// le script s'arrête en nommant le fichier à regarder.
//
// Usage (depuis la racine du dépôt): bun keyes/apply.ts
import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"

const here = import.meta.dir
const root = path.resolve(here, "..")
const brand = await Bun.file(path.join(here, "brand.json")).json()

const abs = (...parts: string[]) => path.join(root, ...parts)

// ---- 1. Fichiers ajoutés (aucun conflit possible avec l'amont) -------------------------------------------------

await cp(abs("keyes/core/sophia.ts"), abs("packages/core/src/plugin/provider/sophia.ts"))
await cp(abs("keyes/desktop/keyes.ts"), abs("packages/desktop/src/main/keyes.ts"))
await mkdir(abs("packages/desktop/resources/keyes"), { recursive: true })
await cp(abs("keyes/config/opencode.json"), abs("packages/desktop/resources/keyes/opencode.json"))
await cp(abs("keyes/icons"), abs("packages/desktop/icons/prod"), { recursive: true })

// ---- 2. Retouches minimales de fichiers amont --------------------------------------------------------------------

type Edit = { from: string; to: string }

async function patch(file: string, edits: Edit[]) {
  const target = abs(file)
  let text = await readFile(target, "utf8")
  for (const edit of edits) {
    if (text.includes(edit.to)) continue
    if (!text.includes(edit.from))
      throw new Error(`Ancre introuvable dans ${file}: ${edit.from.slice(0, 80)}\nL'amont a changé: adapter keyes/apply.ts.`)
    text = text.replace(edit.from, edit.to)
  }
  await writeFile(target, text)
}

// Fournisseur Sophia dans la liste des fournisseurs internes.
await patch("packages/core/src/plugin/provider.ts", [
  {
    from: `import { VLLMPlugin } from "./provider/vllm.js"\n`,
    to: `import { VLLMPlugin } from "./provider/vllm.js"\nimport { SophiaPlugin } from "./provider/sophia.js"\n`,
  },
  { from: `  VLLMPlugin,\n`, to: `  VLLMPlugin,\n  SophiaPlugin,\n` },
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

// Données séparées et configuration embarquée: importé juste après le premier import du point d'entrée.
await patch("packages/desktop/src/main/index.ts", [
  { from: `import { app } from "electron"\n`, to: `import "./keyes"\nimport { app } from "electron"\n` },
])

// ---- 3. Textes d'interface: OpenCode devient SophIA ---------------------------------------------------------------

// Lignes qui parlent des services d'OpenCode lui-même (Go, Console, Free, marque, appairage): inchangées.
const keep = /OpenCode (Go|Console|Free|Zen)\b|Anomaly|trademark|opencode pair|pairing|OpenCode V2|OpenCode \{\{version\}\}/
const locales = [
  "packages/app/src/runtime/i18n/en.ts",
  "packages/app/src/runtime/i18n/fr.ts",
  "packages/ui/src/i18n/en.ts",
  "packages/ui/src/i18n/fr.ts",
  "packages/app/src/runtime/i18n/desktop-native.ts",
]

// Élisions françaises devant un nom commençant par une consonne: « d'SophIA » devient « de SophIA ».
const elide = (line: string, name: string) =>
  line.replace(new RegExp(`\\b(qu|d)['’]${name}`, "gi"), (_, prefix: string) => `${prefix}e ${name}`)

await Promise.all(
  locales.map(async (file) => {
    const target = abs(file)
    if (!(await Bun.file(target).exists())) return
    const lines = (await readFile(target, "utf8")).split("\n")
    await writeFile(
      target,
      lines
        .map((line) => (keep.test(line) ? line : elide(line.replaceAll("OpenCode", brand.uiName), brand.uiName)))
        .join("\n"),
    )
  }),
)

// Description de la page « À propos »: elle cite la base open source (licence MIT) au lieu de prétendre à une marque.
const about: Record<string, string> = {
  "packages/app/src/runtime/i18n/en.ts": `${brand.uiName}, the KEYES AI agent, built on the open source OpenCode (MIT)`,
  "packages/app/src/runtime/i18n/fr.ts": `${brand.uiName}, l'agent IA de KEYES, basé sur OpenCode (open source, MIT)`,
}
await Promise.all(
  Object.entries(about).map(async ([file, text]) => {
    const target = abs(file)
    if (!(await Bun.file(target).exists())) return
    const source = await readFile(target, "utf8")
    await writeFile(
      target,
      source.replace(/("settings\.about\.description":\s*)"[^"\n]*"/, (_, key: string) => `${key}${JSON.stringify(text)}`),
    )
  }),
)

console.log("KEYES: personnalisation appliquée.")

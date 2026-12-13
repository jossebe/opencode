import { Plugin } from "@opencode/plugin/gui"
import { builtinCatalog } from "@opencode/plugin/gui/builtin"
import en from "./i18n/en"

// Page de réglages SophIA: agents et skills du Sophia Portal, activables un par un.
// Fichier ajouté par le fork KEYES (keyes/gui/sophia/), copié par keyes/apply.ts dans packages/gui-plugins/src/sophia/.
export default Plugin.define({
  i18n: builtinCatalog({ en, fr: () => import("./i18n/fr") }),
})

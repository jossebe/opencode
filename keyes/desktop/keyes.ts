// Fork KEYES: données séparées d'un OpenCode installé par ailleurs, et configuration d'entreprise embarquée.
// Importé en premier par src/main/index.ts (voir keyes/apply.ts). Ne s'applique qu'à l'application empaquetée.
import { app } from "electron"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

if (app.isPackaged) {
  // Chemin fixe: le nom par défaut dépend des métadonnées du paquet et peut rester celui d'OpenCode.
  const data = path.join(app.getPath("appData"), "__PRODUCT_NAME__")
  app.setPath("userData", data)

  // Le service d'arrière-plan, la base de sessions et la config utilisateur vivent dans le dossier de l'application,
  // pas dans ~/.config/opencode, ~/.local/share/opencode et ~/.local/state/opencode utilisés par OpenCode.
  process.env.XDG_CONFIG_HOME = path.join(data, "config")
  process.env.XDG_DATA_HOME = path.join(data, "data")
  process.env.XDG_STATE_HOME = path.join(data, "state")
  process.env.XDG_CACHE_HOME = path.join(data, "cache")

  // Configuration d'entreprise: Sophia, liste blanche des fournisseurs, permissions, agents métier.
  process.env.OPENCODE_CONFIG = path.join(process.resourcesPath, "keyes", "opencode.json")

  // Réglages du Sophia Portal (agents et skills): statut publié ou développement, durée hors-ligne, etc.
  process.env.KEYES_PORTAL_CONFIG = path.join(process.resourcesPath, "keyes", "portal.json")

  // Consignes SophIA (AGENTS.md global de l'application), réécrites à chaque démarrage tant que le fichier est géré par
  // KEYES. Le plugin du Sophia Portal le remplace ensuite par la version du Portal. Sa présence empêche aussi OpenCode de
  // charger ~/.claude/CLAUDE.md à la place.
  const instructions = path.join(process.env.XDG_CONFIG_HOME, "opencode", "AGENTS.md")

  const managed = !existsSync(instructions) || readFileSync(instructions, "utf8").startsWith("<!-- SophIA:")

  if (managed) {
    mkdirSync(path.dirname(instructions), { recursive: true })

    const cached = path.join(process.env.XDG_DATA_HOME, "opencode", "keyes-portal-instructions.md")
    // Dernière version reçue du Portal si elle existe, sinon celle de l'application.
    const source = existsSync(cached) ? cached : path.join(process.resourcesPath, "keyes", "AGENTS.md")
    writeFileSync(instructions, readFileSync(source, "utf8"))
  }
}

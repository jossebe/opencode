// Fork KEYES: données séparées d'un OpenCode installé par ailleurs, et configuration d'entreprise embarquée.
// Importé en premier par src/main/index.ts (voir keyes/apply.ts). Ne s'applique qu'à l'application empaquetée.
import { app } from "electron"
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
}

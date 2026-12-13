# SophIA (fork d'OpenCode)

Tout ce qui est propre à KEYES est dans ce dossier. Le reste du dépôt reste identique à l'amont, à quelques lignes près
que `apply.ts` réécrit à chaque fois. Cela permet de suivre les nouvelles versions d'OpenCode sans refaire le travail.

## Contenu

| Fichier | Rôle |
| --- | --- |
| `brand.json` | Nom du produit (`SophIA`), identifiant d'application, nom affiché dans l'interface (`SophIA`), passerelle Sophia |
| `config/opencode.json` | Configuration d'entreprise embarquée dans l'application (voir ci-dessous) |
| `core/sophia.ts` | Fournisseur Sophia avec découverte automatique des modèles (`/v1/models`) |
| `desktop/keyes.ts` | Données séparées d'un OpenCode installé par ailleurs, et chargement de la configuration embarquée |
| `icons/` | Icône KEYES (le `.icns` remplace le paquet Icon Composer qui masquait l'icône) |
| `apply.ts` | Applique tout ce qui précède sur un arbre OpenCode propre. Peut être relancé sans risque |

## Ce que fait la configuration embarquée

- Sophia est le seul fournisseur utilisable (`policies`: tout refusé sauf `sophia`), ce qui masque aussi les modèles gratuits d'OpenCode.
- La recherche web est refusée; les écritures de fichiers, commandes shell et lectures web demandent une confirmation.
- Partage de sessions désactivé, mises à jour automatiques désactivées (l'app ne va jamais chercher OpenCode officiel).
- Agents métier: `assistant` (par défaut), `finance`, `rh`, `business-review`. Leurs consignes sont dans `config/opencode.json`.

Pour changer une règle ou une consigne, modifier `config/opencode.json` puis relancer la construction.

## Clé d'accès Sophia

Deux voies, à tester dans cet ordre:

1. Dans l'application: connecter le fournisseur Sophia et coller la clé.
2. En secours, créer le fichier `~/Library/Application Support/SophIA/config/opencode/opencode.json` (sous Windows: `%APPDATA%\SophIA\config\opencode\opencode.json`) avec:

```json
{ "providers": { "sophia": { "settings": { "apiKey": "COLLER_LA_CLE_ICI" } } } }
```

## Construire l'application

Onglet **Actions** du dépôt GitHub, workflow **SophIA macOS**, **Run workflow**. Le zip est dans **Artifacts** à la fin de l'exécution.
L'application n'est pas signée: au premier lancement, Réglages Système > Confidentialité et sécurité > **Ouvrir quand même**.

## Suivre une nouvelle version d'OpenCode

```bash
git remote add upstream https://github.com/anomalyco/opencode.git   # une seule fois
git fetch upstream dev
git merge upstream/dev            # en cas de conflit sur un fichier retouché par apply.ts:
git checkout upstream/dev -- <fichier en conflit>
bun keyes/apply.ts                # réapplique les retouches

# Après un changement de brand.json (nom du produit): les ancres sont déjà remplacées, il faut d'abord
# restaurer les fichiers amont retouchés, puis relancer apply.ts:
git checkout upstream/dev -- packages/core/src/plugin/provider.ts packages/core/src/plugin/provider/local.ts \
  packages/desktop/electron-builder.config.ts packages/desktop/src/main/index.ts packages/app/src/new-session/view.tsx \
  packages/app/src/runtime/i18n packages/ui/src/i18n packages/ui/src/theme packages/ui/src/styles/index.css \
  packages/app/public/oc-theme-preload.js packages/app/src/theme-preload.test.ts
bun keyes/apply.ts
git add -A && git commit
```

Si `apply.ts` dit qu'une ancre est introuvable, le fichier amont nommé a changé: adapter l'ancre dans `apply.ts`.

## Points à connaître

- Les tests de l'amont qui vérifient le nom `OpenCode` ou l'identifiant `ai.opencode.desktop` échouent dans ce fork; ils ne sont pas lancés par le workflow KEYES.
- Les données de l'application sont dans `~/Library/Application Support/SophIA/` (Windows: `%APPDATA%\SophIA\`) et non dans `~/.config/opencode`. Le build Windows n'existe pas encore (seul le workflow macOS est fourni). Un OpenCode déjà installé n'est pas touché.
- OpenCode est une marque déposée d'Anomaly Innovations, Inc. Le produit s'appelle SophIA; la licence MIT d'origine (`LICENSE`) est conservée et la page « À propos » cite la base open source.
- Pour un verrouillage plus strict que la configuration embarquée (un utilisateur averti peut ajouter sa propre config), déployer les mêmes `policies` par MDM dans `/Library/Application Support/opencode`.

## Ce que `apply.ts` change dans l'interface

- Thème KEYES par défaut (couleurs de `theme/keyes-desktop.json` fusionnées dans le thème `oc-2`, accents dans `theme/keyes.css`). `theme/keyes-tui.json` est le thème terminal, non branché.
- Logo SophIA statique sur la page de nouvelle session (`app/sophia-wordmark.tsx`), à la place du logo animé « opencode ».
- Sophia reste toujours connectable par clé (`keepIntegration` dans le plugin de fournisseur local) et la liste « Connecter un fournisseur » est limitée à Sophia (`integration.connect` dans `config/opencode.json`).

## Sophia Portal (agents et skills)

Deux plugins (`keyes/core/portal/`, copiés dans `packages/core/src/plugin/portal/` par `apply.ts`) chargent les agents et
skills publiés depuis le Sophia Portal. Les droits sont décidés par le Portal. Contrat d'API: `keyes/portal/API.md`.
Réglages: `keyes/config/portal.json` (dont `agents.status` = `PUBLISHED` ou `DEV`). Adresse par défaut: `https://sophia-portal.ai.nrb.be`. Test sans Portal: `python3 keyes/portal/mock_portal.py`, mode
d'emploi dans `keyes/portal/TESTER.md`.

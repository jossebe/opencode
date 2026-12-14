# Contrat d'API du Sophia Portal (version proposée)

Ce contrat est celui que SophIA attend. L'API n'existe pas encore côté Portal: elle est définie ici, et le mock
(`mock-server.ts`) l'implémente pour tester. Tout écart côté Portal se corrige dans `keyes/core/portal/`.

## Principes

- **Les droits sont décidés par le Portal.** Il ne renvoie que les agents et skills auxquels l'utilisateur a droit.
  SophIA n'effectue aucun filtrage de droits.
- **Authentification** : `Authorization: Bearer <clé Sophia de l'utilisateur>` (la clé saisie à la connexion du
  fournisseur Sophia). À confirmer avec l'équipe du Portal: si un autre jeton est retenu, seul `portal.ts` change.
- **401 ou 403** : accès refusé ou retiré. SophIA retire les agents de repli et ne sert pas son cache (révocation effective).
- **Panne ou VPN coupé** : SophIA utilise le dernier catalogue reçu, pendant `offlineTtlDays` jours (7 par défaut).

## Agents

`GET /api/agents?status=PUBLISHED` ou `GET /api/agents?status=PUBLISHED,DEV`

`status` accepte une ou plusieurs valeurs séparées par une virgule. Réponse: `{ "items": [...], "nextCursor": null }`
(un tableau simple est aussi accepté).

| Champ | Type | Rôle |
|---|---|---|
| `id` | string | Identifiant stable (lettres, chiffres, `-`, `_`), identique en DEV et en production |
| `name` | string | Nom affiché (ex. « RH ») |
| `description` | string | Texte du sélecteur d'agents |
| `version` | number | Version de la définition renvoyée |
| `status` | `PUBLISHED` \| `DEV` | Statut de la version renvoyée |
| `publishedVersion` | number \| null | Pour un élément `DEV`: version actuellement publiée du même agent, `null` s'il est nouveau |
| `updatedAt` | ISO 8601 | Dernière modification |
| `mode` | `primary` \| `subagent` \| `all` | Défaut: `primary` |
| `color` | string | Couleur d'accent (ex. `#FF6300`) |
| `system` | string | Consignes de l'agent (remplacent le prompt système) |
| `steps` | number | Nombre maximal d'étapes |
| `permissions` | `[{action, resource, effect}]` | `effect`: `allow`, `ask`, `deny`. SophIA ignore `allow` par défaut: le Portal restreint, il n'élargit pas |
| `required` | boolean | `true`: l'utilisateur ne peut pas désactiver cet agent |

## Mode DEV: API idéale

Le mode DEV permet à des développeurs d'agents de tester leurs agents dans SophIA avant publication. Il est choisi
dans les réglages de SophIA (`agents.status`: `PUBLISHED` ou `DEV`). Ce que SophIA attend du Portal:

1. **Une seule requête, plusieurs statuts.** En mode DEV, SophIA appelle `?status=PUBLISHED,DEV`: l'utilisateur voit ses
   agents publiés **et** les agents en développement auxquels il a droit. Passer en DEV ne lui fait jamais perdre un
   agent publié. En mode normal, SophIA appelle `?status=PUBLISHED`.
2. **Droit d'accès distinct pour DEV.** Seuls les utilisateurs ayant le droit `agents:dev` (ou appartenant à un groupe
   « développeurs d'agents ») reçoivent des éléments `DEV`. Pour les autres, ils sont **omis sans erreur** (réponse 200,
   uniquement les publiés): un utilisateur sans ce droit qui active le toggle n'obtient rien de plus, et rien n'est cassé.
   Le droit peut aussi être limité par agent (un agent DEV visible de son équipe seulement).
3. **Précédence.** Si un agent existe en version publiée et en version DEV, la réponse ne contient que la version `DEV`
   (avec `publishedVersion` renseigné). SophIA la substitue à la version publiée pour cet utilisateur uniquement.
4. **Cycle de vie.** `DRAFT` (invisible de SophIA) → `DEV` (testable par les développeurs) → `PUBLISHED` (tous les
   utilisateurs autorisés) → `ARCHIVED` (retiré). Un agent conserve son `id` à travers ces états.
5. **Capacités de l'utilisateur** (optionnel, pour n'afficher le toggle DEV qu'aux personnes concernées):
   `GET /api/me` renvoie `{ "id": "...", "displayName": "...", "features": { "devAgents": true } }`.
6. **Mises à jour sans coût** (souhaité, pas encore utilisé par SophIA). Chaque liste porte un `ETag`; SophIA enverra
   `If-None-Match` et attendra un `304` si rien n'a changé (rafraîchissement toutes les 10 minutes).
7. **Erreurs.** Format `{ "message": "...", "statusCode": 401 }`. `401`: clé absente ou invalide. `403`: accès retiré
   (SophIA retire alors les agents de repli embarqués et ne sert pas son cache). Les limites de débit restent exposées
   par `x-ratelimit-*` (100 requêtes par minute actuellement, très au-dessus de l'usage de SophIA).

## Skills

`GET /api/skills?status=PUBLISHED` ou `?status=PUBLISHED,DEV`: liste (sans contenu), mêmes règles DEV que pour les agents.

| Champ | Type | Rôle |
|---|---|---|
| `id`, `name`, `description` | string | Identité du skill |
| `digest` | string | Empreinte du contenu (clé de cache) |
| `autoinvoke` | boolean | Le modèle peut l'invoquer seul |
| `files` | string[] | Chemins relatifs des fichiers annexes |
| `required` | boolean | Non désactivable par l'utilisateur |
| `status` | `PUBLISHED` \| `DEV` | Statut de la version renvoyée |

`GET /api/skills/{id}`: contenu, chargé à l'usage.

```json
{ "content": "<corps du SKILL.md>", "files": { "reference/regles.md": "<contenu en base64>" } }
```

## Configuration SophIA

`GET /api/config`: consignes et permissions appliquées à tous les utilisateurs, relues par SophIA à chaque démarrage et
sur le bouton « Actualiser » des réglages. Elles remplacent celles embarquées dans l'application. Sans réponse du Portal,
SophIA garde la dernière configuration reçue, ou à défaut celle de l'application.

```json
{
  "instructions": "# SophIA\n\nYou are SophIA, the AI assistant of KEYES...",
  "permissions": [
    { "action": "edit", "resource": "*", "effect": "allow" },
    { "action": "webfetch", "resource": "*", "effect": "allow" },
    { "action": "shell", "resource": "rm *", "effect": "deny" }
  ]
}
```

| Champ | Type | Rôle |
|---|---|---|
| `instructions` | string (Markdown) | Consignes générales de l'assistant (fichier AGENTS.md global de SophIA). Un AGENTS.md écrit par l'utilisateur, sans la ligne de marquage KEYES, n'est jamais remplacé |
| `permissions` | `[{action, resource, effect}]` | Ajoutées après toutes les autres règles, à tous les agents: elles l'emportent. `effect`: `allow`, `ask`, `deny`. Actions courantes: `read`, `edit`, `shell`, `webfetch`, `external_directory` |

Ce canal est celui de l'administrateur KEYES: contrairement aux permissions portées par un agent, ses `allow` sont
appliqués. La réponse est la même pour tous les utilisateurs autorisés.

## Réglages SophIA

Fichier embarqué `keyes/config/portal.json`, surchargé par `<dossier config SophIA>/keyes-portal.json`, puis par les
variables `SOPHIA_PORTAL_URL`, `SOPHIA_PORTAL_AGENTS_STATUS` et `SOPHIA_PORTAL_SKILLS_STATUS`.

- `agents.status`: `PUBLISHED` (défaut) ou `DEV` (publiés + en développement). C'est le toggle publié / développement.
- `agents.builtin`: agents d'origine d'OpenCode que l'utilisateur peut désactiver (Build et Plan par défaut), avec leur libellé. Ils sont actifs tant que l'utilisateur ne les désactive pas, et se règlent dans la section « Agents de base d'OpenCode » de l'écran de réglages.
- `agents.fallback`: agents embarqués retirés quand le Portal répond sans les lister.
- `url`: adresse du Sophia Portal. Défaut: `https://sophia-portal.ai.nrb.be` (production). Pour l'environnement de développement: `https://sophia-portal.dev.ai.nrb.be`.
- `refreshMinutes`, `offlineTtlDays`, `portalMayAllow`, `credentialFrom`.

## Désactivation par l'utilisateur

Fichier `<dossier data SophIA>/keyes-portal-prefs.json`:

```json
{ "disabledAgents": ["business-review"], "disabledSkills": [] }
```

Les agents et skills `required` ignorent cette liste. L'écran « Agents SophIA » (Réglages) écrit ce fichier: un interrupteur par agent et par skill.

# Tester SophIA avec le faux Sophia Portal

Le serveur `mock_portal.py` imite le Sophia Portal (contrat: `API.md`) sur votre Mac. Aucune installation: Python 3
suffit (fourni avec les outils de développement d'Apple; macOS propose de les installer au premier `python3`).

## 1. Lancer le serveur

```sh
python3 mock_portal.py
```

Ouvrir http://localhost:4010/ : la page d'administration permet de

- choisir le scénario: normal, clé refusée (401), accès retiré (403), Portal en panne (503);
- donner ou retirer le droit DEV (agents en développement);
- modifier la liste des agents servis (JSON);
- voir les requêtes envoyées par SophIA.

Toute clé est acceptée: SophIA envoie la clé Sophia déjà saisie, que le serveur n'affiche ni n'enregistre.

## 2. Pointer SophIA sur le serveur

Créer le fichier `~/Library/Application Support/SophIA/config/opencode/keyes-portal.json`:

```json
{
  "url": "http://localhost:4010",
  "agents": { "status": "DEV" },
  "refreshMinutes": 1
}
```

En une commande:

```sh
mkdir -p ~/Library/Application\ Support/SophIA/config/opencode && cat > ~/Library/Application\ Support/SophIA/config/opencode/keyes-portal.json <<'EOF'
{ "url": "http://localhost:4010", "agents": { "status": "DEV" }, "refreshMinutes": 1 }
EOF
```

`refreshMinutes: 1` fait relire le Portal chaque minute (10 minutes par défaut). Retirer `"agents"` pour le mode
publié seul. Relancer SophIA après création ou modification du fichier.

## 3. Ce qu'il faut vérifier

| Action sur la page d'administration | Attendu dans SophIA (dans la minute) |
|---|---|
| Scénario normal | Assistant, Finance, RH, Agent test dans le sélecteur d'agents |
| Décocher le droit DEV | Agent test disparaît, les agents publiés restent |
| Supprimer un agent du JSON | Il disparaît du sélecteur et de Réglages > Agents SophIA |
| Accès retiré (403) | Les agents du Portal disparaissent, le cache n'est pas utilisé |
| Portal en panne (503), ou serveur arrêté | Les agents restent (dernier catalogue en cache) |
| Réglages > Agents SophIA, désactiver Finance | Finance disparaît du sélecteur; Assistant (obligatoire) ne se désactive pas |
| Réglages > Agents SophIA, désactiver Build ou Plan | L'agent d'origine d'OpenCode disparaît |

## 4. Revenir au vrai Portal

Supprimer `keyes-portal.json`: SophIA reprend l'adresse par défaut, `https://sophia-portal.ai.nrb.be`.

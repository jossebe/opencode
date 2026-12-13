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

Dans SophIA: Réglages > Agents SophIA > section « Sophia Portal ».

- Adresse du Portal: `http://localhost:4010`, puis Enregistrer. Pris en compte immédiatement, sans redémarrer.
- Agents en développement: activer pour voir aussi les agents DEV (si le droit DEV est coché sur la page du serveur).

Le choix est enregistré dans `~/Library/Application Support/SophIA/config/opencode/keyes-portal.json`. On peut y
ajouter `"refreshMinutes": 1` pour que SophIA relise le Portal chaque minute (10 minutes par défaut; un changement
fait dans SophIA est, lui, appliqué tout de suite).

## 3. Skills

Le serveur sert les skills du dossier `skills/` placé à côté de `mock_portal.py` (ou du dossier passé en second
argument): un sous-dossier par skill, avec un `SKILL.md` (en-tête `name:` et `description:`) et ses fichiers.
Le paquet fourni contient `skills/keyes-pptx` (template KEYES, règles de design, scripts de construction et de contrôle).

SophIA installe chaque skill sur disque, dans `~/Library/Application Support/SophIA/data/opencode/keyes-portal-skills/`,
une fois par version: l'agent peut copier le template et lancer les scripts, et le skill reste disponible hors ligne.
Modifier un fichier du skill change son empreinte: SophIA installe la nouvelle version au rafraîchissement suivant.

Prérequis sur le Mac pour la skill PPTX: Python 3 avec python-pptx (`python3 -m pip install --user python-pptx`).
LibreOffice est facultatif: s'il est installé, `check.py --render` produit un rendu PNG de contrôle.

Test: dans SophIA, demander par exemple « Fais-moi un deck KEYES de 4 slides sur la performance Q3 de Data & AI ».

## 4. Ce qu'il faut vérifier

| Action sur la page d'administration | Attendu dans SophIA (dans la minute) |
|---|---|
| Scénario normal | Assistant, Finance, RH, Agent test dans le sélecteur d'agents |
| Décocher le droit DEV | Agent test disparaît, les agents publiés restent |
| Supprimer un agent du JSON | Il disparaît du sélecteur et de Réglages > Agents SophIA |
| Accès retiré (403) | Les agents du Portal disparaissent, le cache n'est pas utilisé |
| Portal en panne (503), ou serveur arrêté | Les agents restent (dernier catalogue en cache) |
| Réglages > Agents SophIA, désactiver Finance | Finance disparaît du sélecteur; Assistant (obligatoire) ne se désactive pas |
| Réglages > Agents SophIA, désactiver Build ou Plan | L'agent d'origine d'OpenCode disparaît |

## 5. Revenir au vrai Portal

Bouton « Par défaut » à côté de l'adresse: SophIA reprend `https://sophia-portal.ai.nrb.be`.

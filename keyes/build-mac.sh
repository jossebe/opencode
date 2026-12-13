#!/usr/bin/env bash
# Construit SophIA (OpenCode Desktop personnalisé KEYES) en local sur un Mac Apple Silicon.
#
# Usage:
#   bash build-mac.sh              # met à jour le code (branche dev), construit, ouvre le dossier out
#   bash build-mac.sh --install    # idem, puis installe l'app dans /Applications
#
# Variables optionnelles:
#   SOPHIA_DIR=~/sophia-build      dossier de travail (clone du dépôt)
#   SOPHIA_BRANCH=dev              branche à construire
#   SOPHIA_TARGET=darwin-arm64     darwin-arm64 (M1/M2/M3…) ou darwin-x64 (Mac Intel)
#   SOPHIA_REFRESH_MODELS=1        retélécharger le catalogue de modèles
set -euo pipefail

REPO_URL="https://github.com/jossebe/opencode.git"
DIR="${SOPHIA_DIR:-$HOME/sophia-build}"
BRANCH="${SOPHIA_BRANCH:-dev}"
TARGET="${SOPHIA_TARGET:-darwin-arm64}"
BUN_VERSION="1.4.4"
INSTALL=0
[[ "${1:-}" == "--install" ]] && INSTALL=1

step() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
fail() { printf '\n\033[1;31mErreur: %s\033[0m\n' "$*" >&2; exit 1; }

# ---- Prérequis --------------------------------------------------------------------------------------------------
step "Vérification des prérequis"
[[ "$(uname -s)" == "Darwin" ]] || fail "ce script tourne uniquement sur macOS."
command -v git >/dev/null || fail "git manquant: lance 'xcode-select --install'."
command -v bun >/dev/null || fail "bun manquant: lance 'curl -fsSL https://bun.sh/install | bash -s bun-v$BUN_VERSION' puis rouvre le terminal."
[[ "$(bun --version)" == "$BUN_VERSION" ]] || echo "Attention: bun $(bun --version) installé, le build est prévu pour $BUN_VERSION ('bun upgrade' ou réinstaller bun-v$BUN_VERSION si ça échoue)."

# Certificats racine du Mac (dont celui du proxy d'entreprise) pour que bun accepte le HTTPS intercepté.
CA="$HOME/sophia-ca.pem"
security find-certificate -a -p /Library/Keychains/System.keychain \
  /System/Library/Keychains/SystemRootCertificates.keychain > "$CA" 2>/dev/null || true
[[ -s "$CA" ]] && export NODE_EXTRA_CA_CERTS="$CA"

# ---- Code -------------------------------------------------------------------------------------------------------
if [[ -d "$DIR/.git" ]]; then
  step "Mise à jour de $DIR sur origin/$BRANCH"
  # apply.ts modifie des fichiers suivis: on réaligne exactement sur la branche puis on le relance.
  git -C "$DIR" fetch --depth 1 origin "$BRANCH"
  git -C "$DIR" reset --hard FETCH_HEAD
else
  step "Clonage de $REPO_URL ($BRANCH) dans $DIR"
  git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$DIR"
fi
cd "$DIR"
echo "Commit: $(git log --oneline -1)"

step "Installation des dépendances"
case "$TARGET" in
  darwin-arm64) bun install --frozen-lockfile --os=darwin --cpu=arm64 ;;
  darwin-x64) bun install --frozen-lockfile --os=darwin --cpu=x64 ;;
  *) fail "cible inconnue: $TARGET (darwin-arm64 ou darwin-x64)" ;;
esac

step "Personnalisation KEYES"
bun keyes/apply.ts

MODELS="$DIR/.cache/models-catalog/api.json"
if [[ ! -s "$MODELS" || "${SOPHIA_REFRESH_MODELS:-}" == "1" ]]; then
  step "Téléchargement du catalogue de modèles"
  bun packages/core/script/update-models-snapshot.ts .cache/models-catalog/api.json
fi

# ---- Build ------------------------------------------------------------------------------------------------------
export OPENCODE_TARGET="$TARGET" OPENCODE_CHANNEL=latest BUN_COMPILE_RELEASE="bun-v$BUN_VERSION" \
  NODE_OPTIONS=--max-old-space-size=4096 OPENCODE_MODELS_SNAPSHOT="$MODELS"
OPENCODE_VERSION="$(bun -e "console.log(require('./packages/desktop/package.json').version)")"
export OPENCODE_VERSION
echo "Version: $OPENCODE_VERSION / cible: $OPENCODE_TARGET"

rm -rf packages/cli/dist dist/desktop out

step "Build de la CLI"
(cd packages/cli && bun run build && rm -rf dist/.bun)

step "Build de l'application desktop"
(cd packages/desktop && bun run build)

step "Packaging"
(cd packages/desktop && bun run pack)

step "Signature ad hoc"
mkdir -p out
tar -xf dist/desktop/opencode-desktop-mac-*.app.tar -C out
APP="$(cd out && ls -d *.app | head -1)"
codesign --force --deep --sign - "out/$APP"
codesign --verify --deep "out/$APP"

# ---- Installation -----------------------------------------------------------------------------------------------
if [[ "$INSTALL" == "1" ]]; then
  step "Installation dans /Applications/$APP"
  osascript -e "quit app \"${APP%.app}\"" >/dev/null 2>&1 || true
  sleep 2
  rm -rf "/Applications/$APP"
  ditto "out/$APP" "/Applications/$APP"
  xattr -dr com.apple.quarantine "/Applications/$APP" 2>/dev/null || true
  open "/Applications/$APP"
  printf '\n\033[1;32mSophIA %s installée et lancée.\033[0m\n' "$OPENCODE_VERSION"
else
  open out
  printf '\n\033[1;32mTerminé: %s/out/%s\033[0m\nGlisse-la dans Applications, ou relance avec --install.\n' "$DIR" "$APP"
fi

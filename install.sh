#!/bin/bash
# claude-kit installer for macOS. Run in Terminal:  bash install.sh ["Prénom"]
set -euo pipefail

SRC="$(cd "$(dirname "$0")" && pwd)"
KIT="$HOME/.claude/kit"
REPO_URL="https://github.com/Maxou9595/claude-kit.git"

step() { printf '\n\033[36m==> %s\033[0m\n' "$1"; }
have() { command -v "$1" >/dev/null 2>&1; }

echo "============================================="
echo "  Installation du kit Claude Code (VS Code)"
echo "============================================="
# First name: first argument (when Claude runs the script), otherwise asked.
PRENOM="${1:-}"
[ -n "$PRENOM" ] || [ ! -t 0 ] || read -r -p "Ton prénom (Claude t'appellera comme ça) : " PRENOM

step "Logiciels nécessaires : Homebrew, Git, Node.js, GitHub CLI, VS Code, Chrome"
if ! have brew; then
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  if [ -x /opt/homebrew/bin/brew ]; then eval "$(/opt/homebrew/bin/brew shellenv)"; else eval "$(/usr/local/bin/brew shellenv)"; fi
fi
for pkg in git node gh; do
  if have "$pkg"; then echo "  OK  $pkg déjà installé"; else brew install "$pkg"; fi
done
[ -d "/Applications/Visual Studio Code.app" ] || brew install --cask visual-studio-code
[ -d "/Applications/Google Chrome.app" ] || brew install --cask google-chrome

step "Serveur de langage TypeScript (plugin typescript-lsp)"
have typescript-language-server || npm install -g typescript-language-server typescript --silent

step "Claude Code (programme officiel Anthropic)"
if [ -x "$HOME/.local/bin/claude" ]; then echo "  OK  Claude Code déjà installé"; else curl -fsSL https://claude.ai/install.sh | bash; fi
export PATH="$HOME/.local/bin:$PATH"

step "Connexion à GitHub (facultative : sert au MCP GitHub)"
if ! gh auth status >/dev/null 2>&1 && [ -t 0 ]; then
  echo "  Le navigateur va s'ouvrir : recopie le code affiché."
  gh auth login --hostname github.com --git-protocol https --web || true
fi
if gh auth status >/dev/null 2>&1; then echo "  OK  connecté à GitHub"; else echo "  Ignoré pour l'instant. Plus tard : « gh auth login --web », puis relancer l'installeur."; fi

step "Récupération du kit (mises à jour automatiques)"
export GIT_TERMINAL_PROMPT=0
if [ -d "$KIT/.git" ]; then
  git -C "$KIT" pull --ff-only --quiet || true
else
  TMP="$(mktemp -d)/claude-kit"
  if git clone --quiet "$REPO_URL" "$TMP"; then
    rm -rf "$KIT"; mv "$TMP" "$KIT"
  else
    echo "  ATTENTION : GitHub injoignable, installation depuis ce dossier, sans mise à jour automatique."
    if [ "$SRC" != "$KIT" ]; then rm -rf "$KIT"; mkdir -p "$KIT"; cp -R "$SRC"/. "$KIT"/; fi
  fi
fi
[ -d "$KIT/.git" ] && echo "  OK  kit synchronisé avec GitHub"

step "Configuration de Claude (règles, réglages, MCP, plugins, VS Code)"
node "$KIT/lib/apply.mjs" --install "--prenom=$PRENOM"

echo
echo "============================================="
echo "  Terminé. Il reste à faire :"
echo "============================================="
echo "  1. Recharger VS Code (Cmd+Shift+P, puis « Developer: Reload Window »)."
echo "  2. Double-cliquer « Chrome-MCP » sur le bureau quand Claude doit piloter le navigateur."
echo "  3. Dans Claude, taper /mcp et connecter Vercel, Supabase, etc. au moment où il en a besoin."

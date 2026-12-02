# Kit Claude Code

Configuration Claude Code partagée : règles de travail (CLAUDE.md), réglages, garde-fous,
serveurs MCP, plugins et réglages VS Code. Une installation, puis mises à jour automatiques.

## Installer (une seule fois, ~10 min)

Prérequis : VS Code avec l'extension « Claude Code » connectée à son propre compte Claude
(offre Max conseillée, Pro au minimum).

**Le plus simple : demander à Claude.** Coller dans Claude :

> Installe le kit Claude Code de Maxime. Demande-moi mon prénom, puis exécute (délai 15 min) :
> Windows : `powershell -NoProfile -ExecutionPolicy Bypass -Command "& ([scriptblock]::Create((irm https://raw.githubusercontent.com/Maxou9595/claude-kit/main/bootstrap.ps1))) -Prenom '<prénom>'"`
> Mac : `curl -fsSL https://raw.githubusercontent.com/Maxou9595/claude-kit/main/bootstrap.sh | bash -s -- "<prénom>"`

**À la main** : télécharger le zip du dépôt, puis double-cliquer `INSTALLER-WINDOWS.cmd`
(Windows) ou lancer `bash install.sh` dans le Terminal (Mac).

L'installeur :

1. installe ce qui manque : Git, Node.js, GitHub CLI, VS Code, Chrome, Claude Code ;
2. connecte GitHub si on le lance à la main (facultatif, sert au MCP GitHub) ;
3. clone ce dépôt dans `~/.claude/kit` (mises à jour automatiques) ;
4. pose le CLAUDE.md, les réglages, les hooks, les MCP, les 16 plugins et les réglages VS Code ;
5. dépose un raccourci « Chrome-MCP » sur le bureau.

Ensuite, une seule fois :

- ouvrir VS Code → icône Claude → se connecter avec **son** compte Claude ;
- double-cliquer « Chrome-MCP » quand Claude doit piloter le navigateur ;
- dans Claude, `/mcp` pour connecter Vercel, Supabase, Stripe, Notion, Sentry au moment où on
  en a besoin (connexion par le navigateur, chacun avec ses propres comptes).

## Ce qui est installé

| Élément | Détail |
|---|---|
| Règles (CLAUDE.md) | autonomie, ce qui exige une confirmation, vérifier avant d'affirmer, questions cliquables, git, déploiement, navigateur |
| Réglages | Opus par défaut, réponses en français, mode bypass (Claude agit sans demander), effort élevé |
| Garde-fous (hooks) | rappel « vérifier avant d'affirmer » + contrôle du français à chaque message ; mise à jour du kit au démarrage |
| MCP | chrome-devtools (Chrome 9222), context7 (doc à jour des librairies), data.gouv.fr, GitHub |
| Plugins | Vercel, Supabase, Stripe, Resend, Notion, Sentry, TypeScript LSP, code-review, code-simplifier, pr-review-toolkit, commit-commands, claude-md-management, frontend-design, Lovable, Expo, SEO |
| VS Code | Claude en panneau, mode bypass dès l'ouverture |

Rien n'écrase la config existante : le CLAUDE.md garde tout ce qui est hors des balises
`claude-kit`, les réglages et hooks personnels sont conservés, une sauvegarde
`*.bak-claude-kit` est faite au premier passage.

## Mises à jour

À chaque ouverture d'une session Claude (au plus toutes les 30 min), le kit fait un
`git pull` et réapplique ce qui a changé. Pour forcer : `node ~/.claude/kit/lib/apply.mjs --install`.

Côté mainteneur : modifier les fichiers de `kit/`, commit, push. C'est tout.

| Fichier | Rôle |
|---|---|
| `kit/CLAUDE.md` | règles (`{{PRENOM}}` remplacé par le prénom saisi à l'installation) |
| `kit/settings.json` | clés imposées dans `~/.claude/settings.json` |
| `kit/mcp.json` | serveurs MCP (portée utilisateur) |
| `kit/plugins.json` | marketplaces et plugins |
| `kit/vscode-settings.json` | réglages VS Code |
| `scripts/verify_guard.mjs` | hook rappel + contrôle de langue |
| `lib/apply.mjs` | applique le tout (`--install`, `--sync`, `--only=claudemd,settings,vscode,chrome,mcp,plugins`) |

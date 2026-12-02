#!/bin/bash
# One-command claude-kit install for macOS: downloads the kit from GitHub and runs it.
#   curl -fsSL https://raw.githubusercontent.com/Maxou9595/claude-kit/main/bootstrap.sh | bash -s -- "Prénom"
set -euo pipefail
DIR="$(mktemp -d)"
curl -fsSL https://github.com/Maxou9595/claude-kit/archive/refs/heads/main.tar.gz | tar -xz -C "$DIR"
bash "$DIR/claude-kit-main/install.sh" "${1:-}" </dev/null

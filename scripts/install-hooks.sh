#!/usr/bin/env bash
# Active les verrous anti-fuite de ce dépôt (à lancer une fois après un clone).
# Annuler : git config --unset core.hooksPath
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
chmod +x scripts/hooks/* tools/*.sh
git config core.hooksPath scripts/hooks
echo "✓ Verrous actifs (pre-commit, pre-push)."

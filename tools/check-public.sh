#!/usr/bin/env bash
# Verrou anti-fuite : rien de personnel ne doit partir sur GitHub.
#   tools/check-public.sh            fichiers suivis par Git (état actuel)
#   tools/check-public.sh --staged   ce qui va être commité (hook pre-commit)
#   tools/check-public.sh --history  tout l'historique (hook pre-push)
# Deux contrôles (mots entiers, sans tenir compte des majuscules) :
#   1. liste noire personnelle (hors dépôt) : ~/.config/homelab/blacklist.txt, ou $BLACKLIST
#   2. gitleaks : clés, jetons, mots de passe
set -euo pipefail

mode="${1:-tree}"
cd "$(git rev-parse --show-toplevel)"
blacklist="${BLACKLIST:-$HOME/.config/homelab/blacklist.txt}"
fail=0

# 1. liste noire (une valeur par ligne, # = commentaire)
if [[ -f "$blacklist" ]]; then
  terms="$(mktemp)"
  trap 'rm -f "$terms"' EXIT
  grep -v -e '^[[:space:]]*#' -e '^[[:space:]]*$' "$blacklist" > "$terms" || true
  if [[ -s "$terms" ]]; then
    case "$mode" in
      --staged)  hits="$(git grep --cached -n -I -i -w -F -f "$terms" || true)" ;;
      --history) hits="$(git log --all -p --no-color | LC_ALL=C grep -n -i -w -F -f "$terms" | cut -c1-200 || true)" ;;
      *)         hits="$(git grep -n -I -i -w -F -f "$terms" || true)" ;;
    esac
    if [[ -n "$hits" ]]; then
      echo "✗ Liste noire : valeur personnelle trouvée (fichier:ligne) :" >&2
      echo "$hits" | cut -d: -f1,2 | sort -u >&2
      fail=1
    fi
  fi
else
  echo "ℹ Pas de liste noire ($blacklist) : contrôle sauté." >&2
fi

# 2. gitleaks
if command -v gitleaks >/dev/null; then
  case "$mode" in
    --staged)  gitleaks git --pre-commit --staged --redact --no-banner -v . >/dev/null 2>&1 || { echo "✗ gitleaks : secret probable dans les fichiers commités." >&2; fail=1; } ;;
    --history) gitleaks git --redact --no-banner . >/dev/null 2>&1 || { echo "✗ gitleaks : secret probable dans l'historique (gitleaks git -v pour voir)." >&2; fail=1; } ;;
    *)         gitleaks dir --redact --no-banner . >/dev/null 2>&1 || { echo "✗ gitleaks : secret probable dans les fichiers (gitleaks dir -v pour voir)." >&2; fail=1; } ;;
  esac
else
  echo "✗ gitleaks n'est pas installé (Arch : sudo pacman -S gitleaks)." >&2
  fail=1
fi

if [[ $fail -ne 0 ]]; then
  echo "Bloqué. Corrige, puis recommence." >&2
  exit 1
fi
echo "✓ Verrou anti-fuite : rien de personnel trouvé ($mode)."

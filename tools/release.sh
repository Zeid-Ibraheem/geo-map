#!/usr/bin/env bash
# Publier une version : tools/release.sh patch|minor|major, puis git push --follow-tags origin main
# - vérifie (tests Python et JavaScript) avant de toucher à quoi que ce soit
# - version écrite uniquement dans VERSION
# - la section « Non publié » du CHANGELOG devient la nouvelle version
# - l'étiquette vX.Y.Z déclenche la publication sur GitHub Pages (pages.yml)
# Annuler avant le push : git tag -d vX.Y.Z && git reset --hard HEAD~1
set -euo pipefail

bump="${1:-}"
[[ "$bump" =~ ^(patch|minor|major)$ ]] || { echo "Usage : tools/release.sh patch|minor|major" >&2; exit 1; }
cd "$(git rev-parse --show-toplevel)"

[[ -z "$(git status --porcelain)" ]] || { echo "✗ Des modifications ne sont pas commitées." >&2; exit 1; }
[[ "$(git branch --show-current)" == "main" ]] || { echo "✗ Il faut être sur la branche main." >&2; exit 1; }
grep -q '^## \[Non publié\]' CHANGELOG.md || { echo "✗ CHANGELOG.md : section « ## [Non publié] » absente." >&2; exit 1; }
[[ "$(cat VERSION)" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "✗ VERSION illisible." >&2; exit 1; }

echo "→ Vérification (tests)…"
python3 -m unittest discover -s tests -q
node --test tests/*.test.mjs >/dev/null

IFS=. read -r major minor patch < VERSION
case "$bump" in
  major) version="$((major + 1)).0.0" ;;
  minor) version="$major.$((minor + 1)).0" ;;
  patch) version="$major.$minor.$((patch + 1))" ;;
esac
git rev-parse -q --verify "refs/tags/v$version" >/dev/null && { echo "✗ L'étiquette v$version existe déjà." >&2; exit 1; }

today="$(date +%F)"
echo "$version" > VERSION
sed -i "s/^## \[Non publié\]/## [Non publié]\n\n## [$version] - $today/" CHANGELOG.md

git add VERSION CHANGELOG.md
git commit -q -m "Version $version"
git tag -a "v$version" -m "Version $version"
echo "✓ Version $version prête. Envoie-la avec : git push --follow-tags origin main"

#!/bin/bash
# Publishes the version in server/Cargo.toml on GitHub, where dashboards find it.
#   bash installer/release.sh "What's new, one line for each"
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(sed -n 's/^version = "\(.*\)"$/\1/p' server/Cargo.toml | head -1)
[[ -n "${1:-}" ]] || { echo "Say what's new"; exit 1; }
[[ -z "$(git status --porcelain)" ]] || { echo "Commit first"; exit 1; }
git fetch -q origin main
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] || { echo "Push first"; exit 1; }
bash installer/build.sh
[[ "$(docker run --rm gateway-dashboard:latest version)" == "$version" ]] || { echo "The image isn't version $version"; exit 1; }
gh release create "v$version" gateway-install.sh --target "$(git rev-parse HEAD)" --title "$version" --notes "$1"

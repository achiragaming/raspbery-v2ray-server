#!/bin/bash
# Builds the dashboard and packs it with install.sh into one file: gateway-install.sh
#   --full       also packs Clash and Pi-hole, for a computer that can't reach Docker's servers
#   --no-build   uses the dashboard image that is already there
set -euo pipefail
cd "$(dirname "$0")/.."
[[ " $* " == *" --no-build "* ]] || docker build -t gateway-dashboard:latest .
files=$(mktemp -d); trap 'rm -rf "$files"' EXIT
docker save gateway-dashboard:latest > "$files/image.tar"
if [[ " $* " == *" --full "* ]]; then
  for image in metacubex/mihomo:latest pihole/pihole:latest; do
    docker image inspect $image &>/dev/null || docker pull $image
  done
  docker save metacubex/mihomo:latest pihole/pihole:latest > "$files/more.tar"
fi
tr -d '\r' < installer/seccomp.json > "$files/seccomp.json"
{ tr -d '\r' < installer/install.sh; tar -C "$files" -czf - .; } > gateway-install.sh
ls -lh gateway-install.sh

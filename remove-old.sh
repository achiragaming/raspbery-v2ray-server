#!/bin/bash
# Takes the old setup (setup.sh, /opt/clash-stack) off this machine, before gateway-install.sh. Run as root.
#   bash remove-old.sh          remove it. Nodes, rules and Pi-hole's data are kept for the new setup
#   bash remove-old.sh undo     put it back
#   bash remove-old.sh clean    delete what undo needs, once the new setup works
set -uo pipefail
OLD=/opt/clash-stack; NEW=/opt/gateway; KEEP=/root/gateway-old
NAMES="pihole-clash-sync pihole clash"
IMAGES="pihole-clash-sync pihole-custom clash-mihomo"

say() { echo "  $*"; }
stop() { echo "  $*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || stop "Run this as root"
me=$(readlink -f "$0")
# The folder this was started from may be the one that goes away.
cd /
data() { docker volume inspect -f '{{.Mountpoint}}' pihole_pihole_data; }

case "${1:-}" in
"")
  [[ -d $OLD ]] || stop "There is no old setup in $OLD"
  [[ ! -e $KEEP ]] || stop "$KEEP is still there from last time. Run undo or clean first"
  echo
  say "This stops Clash, Pi-hole and DHCP. Devices have no internet until the new setup runs."
  if [[ -t 0 ]]; then read -rp "  Remove the old setup? [y/N] " answer; [[ "$answer" == [Yy]* ]] || exit 0; fi

  mkdir -m 700 $KEEP
  say "Stopping"
  docker stop $NAMES >/dev/null || true
  say "Keeping a copy in $KEEP"
  cp -a $OLD $KEEP/stack && tar -C "$(data)" -cf $KEEP/pihole.tar . || {
    docker start clash pihole pihole-clash-sync >/dev/null; rm -rf $KEEP; stop "Couldn't make a copy, so nothing was removed"
  }
  docker rm -f $NAMES >/dev/null
  docker network rm clash_net pihole_net apps_net sync_sync_bridge &>/dev/null
  rm -f /etc/systemd/network/10-macvlan-*.{netdev,network}
  for card in macvlan-pihole macvlan-clash macvlan-apps; do ip link del $card 2>/dev/null; done
  mkdir -p $NEW/profiles
  cp $OLD/clash/profiles/*.yml $NEW/profiles/
  # Left behind by the old sync service.
  sed -i '/ BACKUP$/{/docker\./d}' $NEW/profiles/*.yml
  rm -rf $OLD
  echo
  say "The old setup is gone. Now run: bash gateway-install.sh"
  say "To put it back instead: bash $me undo"
  echo
  ;;
undo)
  [[ -d $KEEP/stack ]] || stop "There is nothing to put back"
  docker rm -f gateway-dashboard clash pihole &>/dev/null
  docker network rm clash_net pihole_net &>/dev/null
  rm -f /etc/systemd/network/10-macvlan-*.{netdev,network}
  for card in macvlan-pihole macvlan-clash; do ip link del $card 2>/dev/null; done
  [[ ! -d $NEW ]] || mv $NEW "$NEW-$(date +%s)"
  cp -a $KEEP/stack $OLD
  tar -C "$(data)" -xf $KEEP/pihole.tar
  . $OLD/.env
  for name in pihole clash apps; do
    ip link add macvlan-$name link "$HOST_IFACE" type macvlan mode bridge && ip link set macvlan-$name up
    printf '[NetDev]\nName=%s\nKind=macvlan\n\n[MACVLAN]\nMode=bridge\n' macvlan-$name > /etc/systemd/network/10-macvlan-$name.netdev
  done
  route() { ip route replace "$2" dev "$1" metric 10; printf '[Match]\nName=%s\n\n[Network]\n\n[Route]\nDestination=%s\nMetric=10\n' "$1" "$2" > "/etc/systemd/network/10-$1.network"; }
  route macvlan-pihole "$PIHOLE_IP/32"; route macvlan-clash "$CLASH_IP/32"; route macvlan-apps "$APPS_RANGE"
  printf '[Match]\nName=%s\n\n[Network]\nMACVLAN=macvlan-pihole\nMACVLAN=macvlan-clash\nMACVLAN=macvlan-apps\n' "$HOST_IFACE" > /etc/systemd/network/10-macvlan-parent.network
  docker network create -d macvlan --subnet "$LAN_SUBNET" --ip-range "$PIHOLE_RANGE" -o parent=macvlan-pihole pihole_net >/dev/null
  docker network create -d macvlan --subnet "$LAN_SUBNET" --ip-range "$CLASH_RANGE" -o parent=macvlan-clash clash_net >/dev/null
  for c in clash pihole sync; do docker compose -f $OLD/docker-compose.$c.yml up -d --no-build || stop "$c didn't start"; done
  rm -rf $KEEP
  say "The old setup runs again."
  ;;
clean)
  rm -rf $KEEP
  for image in $IMAGES; do docker images -q $image | xargs -r docker rmi -f >/dev/null; done
  docker volume rm pihole_pihole_dnsmasq sync_clash_sync_state &>/dev/null
  say "Everything of the old setup is deleted."
  ;;
*) stop "Use it without anything, with undo or with clean" ;;
esac
exit 0

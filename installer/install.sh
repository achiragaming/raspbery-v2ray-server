#!/bin/bash
# Installs the gateway on Debian or Ubuntu, or upgrades it. Run as root.
#   bash gateway-install.sh           install or upgrade
#   bash gateway-install.sh remove    take it off again, settings stay in /opt/gateway
# It asks for the dashboard's address and password. The rest is set up in the browser.
set -euo pipefail

DIR=/opt/gateway
IMAGE=gateway-dashboard:latest
CARDS="macvlan-pihole macvlan-clash"

say() { echo "  $*"; }
stop() { echo "  $*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || stop "Run this as root"
me=$(readlink -f "$0")
cd /

if [[ "${1:-}" == remove ]]; then
  docker rm -f gateway-dashboard gateway-dashboard-old gateway-tunnel clash pihole &>/dev/null || true
  docker network ls -q --filter name=^gateway-line- | xargs -r docker network rm >/dev/null || true
  docker network rm clash_net pihole_net &>/dev/null || true
  docker rmi $IMAGE &>/dev/null || true
  systemctl disable --now fq-codel.service &>/dev/null || true
  rm -f /etc/systemd/system/fq-codel.service /etc/systemd/network/10-macvlan-{pihole,clash}.{netdev,network} /etc/systemd/network/10-macvlan-parent.network /etc/sysctl.d/99-gateway.conf
  for card in $CARDS; do ip link del "$card" 2>/dev/null || true; done
  say "Removed. Turn DHCP on your router back on."
  say "Settings are still in $DIR, and Pi-hole's data in the volume pihole_pihole_data."
  exit 0
fi

# ---- Settings: what was chosen before, then what was given, then what the network looks like
given=$(for v in HOST_IFACE LAN_SUBNET LAN_GATEWAY WEB_IP DASHBOARD_PORT TZ; do [[ -z "${!v:-}" ]] || printf '%s=%q\n' $v "${!v}"; done)
mkdir -p "$DIR"/{data,clash,profiles}
fresh=yes
for f in "$DIR/.env" "$DIR/data/addresses"; do
  # The second has the addresses that were changed on the dashboard.
  if [[ -f $f ]]; then fresh=no; . "$f"; fi
done
eval "$given"

HOST_IFACE=${HOST_IFACE:-$(ip route show default | sed -n 's/.* dev \([^ ]*\).*/\1/p' | head -1)}
[[ -n "$HOST_IFACE" ]] || stop "No network connection found"
LAN_GATEWAY=${LAN_GATEWAY:-$(ip route show default | sed -n 's/^default via \([^ ]*\).*/\1/p' | head -1)}
LAN_SUBNET=${LAN_SUBNET:-$(ip route show dev "$HOST_IFACE" proto kernel scope link | sed -n 's/^\([0-9./]*\) .*/\1/p' | head -1)}
MY_IP=$(ip -4 -o addr show dev "$HOST_IFACE" | awk '{split($4, a, "/"); print a[1]; exit}')
DASHBOARD_PORT=${DASHBOARD_PORT:-8088}
TZ=${TZ:-$(cat /etc/timezone 2>/dev/null || timedatectl show -p Timezone --value 2>/dev/null || echo UTC)}

number() { local a b c d; IFS=. read -r a b c d <<< "$1"; echo $(( (a << 24) + (b << 16) + (c << 8) + d )); }
address() { echo "$(( $1 >> 24 & 255 )).$(( $1 >> 16 & 255 )).$(( $1 >> 8 & 255 )).$(( $1 & 255 ))"; }
size=$(( 1 << (32 - ${LAN_SUBNET#*/}) )); first=$(number "${LAN_SUBNET%/*}")

problem() { # address: why the dashboard can't have it
  [[ "$1" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || { echo "That isn't an address like $MY_IP"; return; }
  local ip; ip=$(number "$1")
  if [[ "$1" == "$MY_IP" ]]; then return
  elif (( ip <= first || ip >= first + size - 1 )); then echo "$1 isn't in your network, $LAN_SUBNET"
  elif [[ "$1" == "$LAN_GATEWAY" ]]; then echo "$1 is your router"
  elif ping -c 1 -W 1 "$1" &>/dev/null; then echo "$1 is taken by another device"
  fi
}

asking=yes; [[ "${1:-}" != -y ]] && { : </dev/tty; } 2>/dev/null || asking=no
if [[ $fresh == yes ]]; then
  command -v ping &>/dev/null || { apt-get update -qq; apt-get install -y -qq iputils-ping >/dev/null; }
  echo
  while true; do
    if [[ $asking == yes ]]; then read -rp "  IP address for the dashboard [${WEB_IP:-$MY_IP}]: " answer </dev/tty; WEB_IP=${answer:-${WEB_IP:-$MY_IP}}; fi
    why=$(problem "${WEB_IP:-$MY_IP}")
    [[ -n "$why" ]] || break
    [[ $asking == yes ]] || stop "$why"
    say "$why"; WEB_IP=
  done
fi
if [[ ! -f "$DIR/data/login" ]]; then
  while [[ $asking == yes ]]; do
    read -rsp "  Password for the dashboard: " PASSWORD </dev/tty; echo
    if (( ${#PASSWORD} < 8 )); then say "Use at least 8 characters"; continue; fi
    read -rsp "  Once more: " again </dev/tty; echo
    [[ "$PASSWORD" != "$again" ]] || break
    say "They aren't the same"
  done
  [[ -z "${PASSWORD:-}" ]] || (umask 077; printf %s "$PASSWORD" > "$DIR/data/login.first-password")
  echo
fi

WEB_IP=${WEB_IP:-$MY_IP}

# ---- Docker
if ! command -v docker &>/dev/null; then
  say "Installing Docker"
  command -v curl &>/dev/null || { apt-get update -qq; apt-get install -y -qq curl ca-certificates >/dev/null; }
  curl -fsSL https://get.docker.com | sh >/dev/null 2>&1 || stop "Docker couldn't be installed. Check the internet connection"
  systemctl enable --now docker &>/dev/null
fi

# ---- One virtual card each, so that both have their own address on the home network
say "Setting up the network"
for card in $CARDS; do
  ip link show "$card" &>/dev/null || ip link add "$card" link "$HOST_IFACE" type macvlan mode bridge
  ip link set "$card" up
  printf '[NetDev]\nName=%s\nKind=macvlan\n\n[MACVLAN]\nMode=bridge\n' "$card" > "/etc/systemd/network/10-$card.netdev"
  printf '[Match]\nName=%s\n\n[Network]\n' "$card" > "/etc/systemd/network/10-$card.network"
done
parent=/etc/systemd/network/10-macvlan-parent.network
[[ -f $parent ]] || { printf '[Match]\nName=%s\n\n[Network]\n' "$HOST_IFACE"; for c in $CARDS; do echo "MACVLAN=$c"; done; } > $parent
systemctl enable --now systemd-networkd &>/dev/null || true

# Docker wants a range of its own for each. The dashboard gives both containers a fixed address, so nothing is taken from there.
network() { # name, card, addresses from the end
  docker network inspect "$1" &>/dev/null ||
    docker network create --driver macvlan --subnet "$LAN_SUBNET" --ip-range "$(address $(( first + size - $3 )))/30" --opt parent="$2" "$1" >/dev/null
}
network pihole_net macvlan-pihole 8
network clash_net macvlan-clash 4

modprobe tun 2>/dev/null || true
printf 'tun\ntcp_bbr\n' > /etc/modules-load.d/gateway.conf
echo net.ipv4.ip_forward=1 > /etc/sysctl.d/99-gateway.conf
if modprobe tcp_bbr 2>/dev/null; then
  # One big upload no longer slows down everyone else. Clash's container takes this over from the machine.
  printf 'net.ipv4.tcp_congestion_control=bbr\nnet.ipv4.tcp_notsent_lowat=131072\n' >> /etc/sysctl.d/99-gateway.conf
fi
sysctl -q -p /etc/sysctl.d/99-gateway.conf

# Shares the line fairly between devices.
cat > /etc/systemd/system/fq-codel.service <<EOF
[Unit]
Description=Fair queuing on $HOST_IFACE
After=network.target

[Service]
Type=oneshot
ExecStart=$(command -v tc) qdisc replace dev $HOST_IFACE root fq_codel
RemainAfterExit=yes

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now fq-codel.service &>/dev/null || true

# The dashboard does this itself from now on.
[[ "$WEB_IP" == "$MY_IP" ]] || ip addr replace "$WEB_IP/32" dev "$HOST_IFACE"

# ---- Dashboard
cat > "$DIR/.env.new" <<EOF
HOST_IFACE=$HOST_IFACE
LAN_SUBNET=$LAN_SUBNET
LAN_GATEWAY=$LAN_GATEWAY
LAN_DNS=${LAN_DNS:-$LAN_GATEWAY}
MACHINE_IP=$MY_IP
WEB_IP=$WEB_IP
PIHOLE_IP=${PIHOLE_IP:-}
CLASH_IP=${CLASH_IP:-}
CLASH_PORT=${CLASH_PORT:-9090}
CLASH_SECRET=${CLASH_SECRET:-}
PIHOLE_PASSWORD=${PIHOLE_PASSWORD:-}
VPS_PROFILE_NAME=${VPS_PROFILE_NAME:-}
DHCP_START=${DHCP_START:-}
DHCP_END=${DHCP_END:-}
DHCP_LEASE_TIME=${DHCP_LEASE_TIME:-24h}
DHCP_DOMAIN=${DHCP_DOMAIN:-lan}
DASHBOARD_PORT=$DASHBOARD_PORT
TZ=$TZ
EOF
chmod 600 "$DIR/.env.new"; mv "$DIR/.env.new" "$DIR/.env"

say "Starting the dashboard"
here=$(mktemp -d); trap 'rm -rf "$here"' EXIT
sed '1,/^__FILES__$/d' "$me" | tar -xzf - -C "$here" || stop "This file is damaged. Copy it again"
before=$(docker image inspect -f '{{.Id}}' $IMAGE 2>/dev/null || true)
docker load -q -i "$here/image.tar" >/dev/null
[[ $fresh == no || ! -f "$here/more.tar" ]] || docker load -q -i "$here/more.tar" >/dev/null
cp "$here/seccomp.json" "$DIR/seccomp.json"
# The old one waits until the new one works.
docker rm -f gateway-dashboard-old &>/dev/null || true
if docker rename gateway-dashboard gateway-dashboard-old 2>/dev/null; then docker stop gateway-dashboard-old >/dev/null; fi
ports=(-p "$DASHBOARD_PORT:8088"); url=$WEB_IP:$DASHBOARD_PORT
if [[ -z "$(ss -Hltn 'sport = :80')" ]]; then ports+=(-p 80:8088); url=$WEB_IP; fi
# Docker's socket gives control over the machine. The dashboard limits itself to its own containers.
docker run -d --name gateway-dashboard --restart unless-stopped --env-file "$DIR/.env" "${ports[@]}" \
  -v /var/run/docker.sock:/var/run/docker.sock -v "$DIR/data:/data" -v "$DIR/clash:/clash" -v "$DIR/profiles:/profiles:ro" \
  --read-only --cap-drop ALL --security-opt no-new-privileges:true --security-opt seccomp="$DIR/seccomp.json" \
  --log-opt max-size=5m --log-opt max-file=2 $IMAGE >/dev/null || true

works() { docker exec gateway-dashboard /gateway-dashboard health &>/dev/null; }
for _ in $(seq 40); do works && break; sleep 0.5; done
if ! works; then
  docker logs --tail 40 gateway-dashboard || true
  docker inspect gateway-dashboard-old &>/dev/null || stop "The dashboard didn't start"
  docker rm -f gateway-dashboard &>/dev/null || true
  docker rename gateway-dashboard-old gateway-dashboard
  [[ -z "$before" ]] || docker tag "$before" $IMAGE
  docker start gateway-dashboard >/dev/null
  stop "The new dashboard didn't start, so the old one is back"
fi
docker rm -f gateway-dashboard-old &>/dev/null || true
[[ -z "$before" || "$before" == "$(docker image inspect -f '{{.Id}}' $IMAGE)" ]] || docker rmi "$before" &>/dev/null || true
echo
say "Dashboard      http://$url"
code=$(docker logs gateway-dashboard 2>&1 | sed -n 's/.*SETUP CODE: \([0-9A-F]*\).*/\1/p' | tail -1)
[[ -f "$DIR/data/login" || -z "$code" ]] || say "Setup code     $code"
if [[ $fresh == yes ]]; then
  echo
  say "Open it to finish the setup."
fi
echo
exit 0
__FILES__

#!/bin/bash
# Installs the gateway on Debian or Ubuntu, or upgrades it. Run as root.
#   bash gateway-install.sh           install or upgrade
#   bash gateway-install.sh remove    take it off again, settings stay in /opt/gateway
# The dashboard then sets up Clash and Pi-hole.
# Any value below can be set beforehand, for example: PIHOLE_IP=192.168.1.10 bash gateway-install.sh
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
  docker rm -f gateway-dashboard clash pihole &>/dev/null || true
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
given=$(for v in HOST_IFACE LAN_SUBNET LAN_GATEWAY WEB_IP PIHOLE_IP CLASH_IP DHCP_START DHCP_END DASHBOARD_PORT TZ; do [[ -z "${!v:-}" ]] || printf '%s=%q\n' $v "${!v}"; done)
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
NET=${LAN_SUBNET%.*}
DHCP_START=${DHCP_START:-$NET.150}
DHCP_END=${DHCP_END:-$NET.200}
DASHBOARD_PORT=${DASHBOARD_PORT:-8088}
TZ=${TZ:-$(cat /etc/timezone 2>/dev/null || timedatectl show -p Timezone --value 2>/dev/null || echo UTC)}

# The four addresses around one, which keeps the two Docker networks apart.
around() { echo "${1%.*}.$(( ${1##*.} / 4 * 4 ))/30"; }

number() { local a b c d; IFS=. read -r a b c d <<< "$1"; echo $(( (a << 24) + (b << 16) + (c << 8) + d )); }
problem() { # address: why it can't be used
  [[ "$1" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || { echo "That isn't an address like $NET.202"; return; }
  local ip mask; ip=$(number "$1"); mask=$(( 0xffffffff << (32 - ${LAN_SUBNET#*/}) & 0xffffffff ))
  if (( (ip & mask) != ($(number "${LAN_SUBNET%/*}") & mask) )); then echo "$1 isn't in your network, $LAN_SUBNET"
  elif [[ "$1" == "$LAN_GATEWAY" || "$1" == "$MY_IP" ]]; then echo "$1 is your router or this computer"
  elif (( ip >= $(number "$DHCP_START") && ip <= $(number "$DHCP_END") )); then echo "$DHCP_START to $DHCP_END are given out to devices. Choose one outside"
  elif ping -c 1 -W 1 "$1" &>/dev/null; then echo "$1 is taken by another device"
  fi
}
choose() { # variable, name, suggestion
  local ip why
  while true; do
    ip=${!1:-$3}
    if [[ $asking == yes ]]; then read -rp "  Address for $2 [$ip]: " why </dev/tty; ip=${why:-$ip}; fi
    why=
    [[ "$1" == WEB_IP && "$ip" == "$MY_IP" ]] || why=$(problem "$ip")
    [[ "$1" == WEB_IP || "$ip" != "$WEB_IP" ]] || why="$ip is the dashboard's"
    [[ -n "$why" || "$1" != CLASH_IP || "$(around "$ip")" != "$(around "$PIHOLE_IP")" ]] || why="$ip is too close to Pi-hole's $PIHOLE_IP. Leave at least 4 between them"
    [[ -n "$why" ]] || break
    [[ $asking == yes ]] || stop "$why"
    say "$why"
  done
  printf -v "$1" %s "$ip"
}

if [[ $fresh == yes ]]; then
  asking=yes; [[ "${1:-}" != -y ]] && { : </dev/tty; } 2>/dev/null || asking=no
  command -v ping &>/dev/null || { apt-get update -qq; apt-get install -y -qq iputils-ping >/dev/null; }
  echo
  say "Network card   $HOST_IFACE, $MY_IP"
  say "Router         $LAN_GATEWAY"
  echo
  choose WEB_IP "the dashboard" "$MY_IP"
  choose PIHOLE_IP Pi-hole "$NET.202"
  choose CLASH_IP Clash "$NET.206"
  echo
  if [[ $asking == yes ]]; then read -rp "  Install? [Y/n] " answer </dev/tty; [[ "${answer:-y}" == [Yy]* ]] || exit 0; fi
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
card() { # name, address
  ip link show "$1" &>/dev/null || ip link add "$1" link "$HOST_IFACE" type macvlan mode bridge
  ip link set "$1" up
  ip route replace "$2/32" dev "$1" metric 10
  printf '[NetDev]\nName=%s\nKind=macvlan\n\n[MACVLAN]\nMode=bridge\n' "$1" > "/etc/systemd/network/10-$1.netdev"
  printf '[Match]\nName=%s\n\n[Network]\n\n[Route]\nDestination=%s/32\nMetric=10\n' "$1" "$2" > "/etc/systemd/network/10-$1.network"
}
card macvlan-pihole "$PIHOLE_IP"
card macvlan-clash "$CLASH_IP"
parent=/etc/systemd/network/10-macvlan-parent.network
[[ -f $parent ]] || { printf '[Match]\nName=%s\n\n[Network]\n' "$HOST_IFACE"; for c in $CARDS; do echo "MACVLAN=$c"; done; } > $parent
systemctl enable --now systemd-networkd &>/dev/null || true

network() { # name, card, address
  docker network inspect "$1" &>/dev/null ||
    docker network create --driver macvlan --subnet "$LAN_SUBNET" --ip-range "$(around "$3")" --opt parent="$2" "$1" >/dev/null
}
network pihole_net macvlan-pihole "$PIHOLE_IP"
network clash_net macvlan-clash "$CLASH_IP"

echo net.ipv4.ip_forward=1 > /etc/sysctl.d/99-gateway.conf
sysctl -q -p /etc/sysctl.d/99-gateway.conf
modprobe tun 2>/dev/null || true
echo tun > /etc/modules-load.d/gateway.conf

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
PIHOLE_IP=$PIHOLE_IP
CLASH_IP=$CLASH_IP
CLASH_PORT=${CLASH_PORT:-9090}
CLASH_SECRET=${CLASH_SECRET:-}
PIHOLE_PASSWORD=${PIHOLE_PASSWORD:-}
VPS_PROFILE_NAME=${VPS_PROFILE_NAME:-}
DHCP_START=$DHCP_START
DHCP_END=$DHCP_END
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
docker rm -f gateway-dashboard &>/dev/null || true
ports=(-p "$DASHBOARD_PORT:8088"); url=$WEB_IP:$DASHBOARD_PORT
if [[ -z "$(ss -Hltn 'sport = :80')" ]]; then ports+=(-p 80:8088); url=$WEB_IP; fi
# Docker's socket gives control over the machine. The dashboard limits itself to its own containers.
docker run -d --name gateway-dashboard --restart unless-stopped --env-file "$DIR/.env" "${ports[@]}" \
  -v /var/run/docker.sock:/var/run/docker.sock -v "$DIR/data:/data" -v "$DIR/clash:/clash" -v "$DIR/profiles:/profiles:ro" \
  --read-only --cap-drop ALL --security-opt no-new-privileges:true --security-opt seccomp="$DIR/seccomp.json" \
  --log-opt max-size=5m --log-opt max-file=2 $IMAGE >/dev/null
[[ -z "$before" || "$before" == "$(docker image inspect -f '{{.Id}}' $IMAGE)" ]] || docker rmi "$before" &>/dev/null || true

for _ in $(seq 20); do docker logs gateway-dashboard 2>&1 | grep -q listening && break; sleep 0.5; done
docker logs gateway-dashboard 2>&1 | grep -q listening || { docker logs gateway-dashboard; stop "The dashboard didn't start"; }
echo
say "Dashboard      http://$url"
code=$(docker logs gateway-dashboard 2>&1 | sed -n 's/.*SETUP CODE: \([0-9A-F]*\).*/\1/p' | tail -1)
[[ -z "$code" ]] || say "Setup code     $code"
if [[ $fresh == yes ]]; then
  echo
  say "Open it to finish the setup."
fi
echo
exit 0
__FILES__

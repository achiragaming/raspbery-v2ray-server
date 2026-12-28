set -e
# With a second network card attached, the main one isn't always eth0.
main=$(ip -o -4 addr show | awk -v ip="${LINE_IP:-$CLASH_IP}" '{split($4, a, "/"); if (a[1] == ip) {print $2; exit}}')
ip route replace default via "$GATEWAY_IP" dev "${main:-eth0}"

# DNS questions to any other server go to Pi-hole, and its answers come back this way.
for p in udp tcp; do
  iptables -t nat -A PREROUTING -p $p --dport 53 ! -d "$PIHOLE_IP" ! -s "$PIHOLE_IP" -j DNAT --to-destination "$PIHOLE_IP:53"
  iptables -t nat -A POSTROUTING -p $p -d "$PIHOLE_IP" --dport 53 -j MASQUERADE
done

# Only the dashboard, and this container itself, may control Clash.
if [ -n "$DASHBOARD_IP" ]; then
  for port in $PRIVATE_PORTS; do
    iptables -A INPUT -p tcp --dport $port ! -i lo ! -s "$DASHBOARD_IP" -j DROP
  done
fi

# The devices have a card of their own.
if [ -n "$LINE_IP" ]; then
  card=$main
  @GUARD@
fi

exec /mihomo -d /root/.config/mihomo

# Home gateway

Pi-hole, Clash (mihomo) and one dashboard for both. All devices at home go through it.

```
device -> Pi-hole (blocks ads, gives out addresses) -> Clash (decides the route) -> VPN or direct
```

## You need

- A computer that stays on, with Debian 12 or newer or Ubuntu 24.04 or newer (kernel 6.1 or newer), connected by cable. 1 GB of memory and 4 GB of disk are enough.
- Two free addresses on your network. By default the ones ending in `.202` (Pi-hole) and `.206` (Clash).
- An internet connection that reaches Docker's servers, or an install file made with `--full`.

## Replace the old setup

Only if the computer still runs the version with `setup.sh`. Devices have no internet between steps 2 and 3, so have both files on the computer first.

1. Copy `remove-old.sh` and `gateway-install.sh` to the computer.
2. `sudo bash remove-old.sh`. It keeps your nodes, rules and Pi-hole's data for the new setup.
3. Go on with Install below. Use the same addresses as before, so devices don't notice.
4. When everything works: `sudo bash remove-old.sh clean`. If it doesn't: `sudo bash remove-old.sh undo` puts the old setup back.

## Install

1. Copy `gateway-install.sh` to the computer and run it as root:

   ```sh
   sudo bash gateway-install.sh
   ```

   It finds your network and asks which addresses the dashboard, Pi-hole and Clash should get. Press Enter to take the suggestion. `-y` skips the questions, and anything else can be put in front:

   ```sh
   sudo DHCP_START=192.168.1.50 DHCP_END=192.168.1.150 bash gateway-install.sh
   ```

   | Setting | Default |
   | --- | --- |
   | `HOST_IFACE` | the network card with the internet connection |
   | `LAN_SUBNET`, `LAN_GATEWAY` | read from that card |
   | `WEB_IP` | the computer's own address |
   | `PIHOLE_IP`, `CLASH_IP` | `.202`, `.206` |
   | `DHCP_START`, `DHCP_END` | `.150`, `.200` |
   | `DASHBOARD_PORT` | `8088` |

2. Open the address it prints, enter the setup code it prints and choose a password.

3. The dashboard asks for a VPN link, which is optional, and then downloads Clash and Pi-hole and connects them. This takes a few minutes.

4. When both are running, turn off DHCP on your router. Devices move over when they reconnect to the network.

## Update

- **Clash and Pi-hole**: Settings, Containers, Update. The download uses the computer's main network card, not the VPN. If the new version doesn't work, the old one comes back.
- **Dashboard**: run a newer `gateway-install.sh`. Settings stay.

## Dashboard

| Tab | What it has |
| --- | --- |
| Overview | Traffic, nodes, containers, events |
| Common | Devices (route, DNS, pause), schedules, site lookup, internet lines, system config |
| Clash | Traffic by node, line, device and site, connections, logs, and configs, each with its own diagram, nodes, groups, rules, services and rule sets |
| Pi-hole | Activity, sites by device, query log, logs, lists, domains, clients, local records, DHCP |
| Settings | Passwords, addresses, containers, backups, restart and shut down |

A change that leaves no working VPN node is undone. Older versions are under Settings, Backups.

What connects Pi-hole and Clash is applied on top of every config and can't be changed by one: ports, DNS, and the rules for the local network, local DNS records and the VPN servers.

The three addresses can be changed later under Settings, Addresses.

## A second internet line

Put in a second network card, connect it to the other router and add it under Common, Internet lines. The two routers need different address ranges. Clash then shares connections between the lines, or keeps one as a backup.

## Problems

| Problem | What to do |
| --- | --- |
| Forgot the password | `rm /opt/gateway/data/login && docker restart gateway-dashboard`, then `docker logs gateway-dashboard` shows a new setup code |
| The dashboard doesn't open | `docker logs gateway-dashboard` |
| No internet on any device | Turn DHCP on the router back on and reconnect the devices |

Everything is in `/opt/gateway`. The dashboard uses the Docker socket, which amounts to root on the computer, so don't open its port to the internet.

## Remove

```sh
sudo bash gateway-install.sh remove
```

Turn DHCP on the router back on first.

## Build the install file

```sh
./make-installer.sh
```

This needs Docker. It builds the dashboard and writes `gateway-install.sh`. With `--full`, Clash and Pi-hole are in the file too, for a computer that can't reach Docker's servers before the VPN runs.

```sh
cd dashboard && cargo test
cd dashboard/ui && npm ci && npm run build && npm run lint
```


# Home gateway

Pi-hole, Clash (mihomo) and one dashboard for both. All devices at home go through it.

![Overview](docs/overview.png)

```
device -> Pi-hole (blocks ads, gives out addresses) -> Clash (decides the route) -> VPN or direct
```

### It tells you who is slowing things down

![A phone's backup is slowing down the internet, with a button to pause it](docs/slow.png)

### Every device, and what it is doing

![Devices with their route and traffic, and a pause menu on each](docs/devices.png)

| One device up close | Protection for the whole network |
| --- | --- |
| ![One device: what it is, its apps and its lookups](docs/device.png) | ![Switches that protect every device](docs/protection.png) |

### See where everything goes

![Diagram of the network, rules, groups, nodes and internet lines](docs/diagram.png)

| Traffic by node, line, device and site | What every device looks up, and what is blocked |
| --- | --- |
| ![Traffic](docs/traffic.png) | ![Pi-hole activity](docs/pihole.png) |

## You need

- A computer that stays on, with Debian 12 or newer or Ubuntu 24.04 or newer (kernel 6.1 or newer), connected by cable. 1 GB of memory and 4 GB of disk are enough.
- Two free addresses on your network, one for Clash and one for Pi-hole.
- An internet connection that reaches Docker's servers, or an install file made with `--full`.

## Install

1. Copy `gateway-install.sh` to the computer and run it as root:

   ```sh
   sudo bash gateway-install.sh
   ```

   It asks for the dashboard's IP address (press Enter to use the computer's own) and a password.

2. Open the address it prints and sign in. The website then takes you through the rest:

   | Step | What it asks |
   | --- | --- |
   | Download | Nothing. Clash and Pi-hole come over the computer's main network card |
   | Clash | The gateway address for your devices, DNS servers and a VPN link, which is optional |
   | Pi-hole | The DNS address for your devices and the DHCP range |
   | Start | Nothing |

3. When both are running, turn off DHCP on your router. Devices move over when they reconnect to the network.

Without questions: `sudo WEB_IP=192.168.1.5 PASSWORD=... bash gateway-install.sh -y`. `HOST_IFACE`, `LAN_SUBNET`, `LAN_GATEWAY`, `DASHBOARD_PORT` (8088) and `TZ` can be set the same way.

Pi-hole's own website is off, and Clash's control port answers only the dashboard. Everything is managed on the dashboard.

## Update

- **Clash and Pi-hole**: Settings, Containers, Update. The download uses the computer's main network card, not the VPN. If the new version doesn't work, the old one comes back.
- **Dashboard**: run a newer `gateway-install.sh`. Settings stay.

## Dashboard

| Tab | What it has |
| --- | --- |
| Overview | What is slowing the internet down, traffic, nodes, containers, events |
| Common | All devices, schedules, site lookup, system config |
| Clash | Traffic by node, line, device and site, devices (route, pause the internet), protection, connections, internal network (what Clash, Pi-hole and the tunnel do themselves), logs, internet lines, and configs, each with its own diagram, nodes, groups, rules, services and rule sets |
| Pi-hole | Activity, devices (filter, pause DNS, sites), query log, internal network, logs, lists, domains, clients, local records, DHCP |
| Settings | Passwords, addresses, remote access, containers, backups, restart and shut down |

A change that leaves no working VPN node is undone. Older versions are under Settings, Backups.

What connects Pi-hole and Clash is applied on top of every config and can't be changed by one: ports, DNS, and the rules for the local network, local DNS records and the VPN servers.

The three addresses can be changed later under Settings, Addresses.

## From outside your home

Settings, Remote access opens the dashboard through a Cloudflare tunnel. Nothing has to be opened on the router. Take a quick link, which needs no account and changes whenever Pi-hole restarts, or an address on your own domain. The tunnel goes to the internet through Clash, like Pi-hole. It works only with a dashboard password. An address that guesses wrong five times has to wait 15 minutes, and every sign-in from outside is listed on the overview.

## A second internet line

Put in a second network card, connect it to the other router and add it under Clash, Internet lines. The two routers need different address ranges. There you also choose how the lines are used:

| Choice | What it does |
| --- | --- |
| Share the load | Spreads connections over all lines, in the proportion you set |
| Share, one line per site | The same, but a device stays on one line for each site |
| Fastest line | Everything uses the line with the lowest ping |
| Backup | One line does everything, the others take over when it fails |

## Problems

| Problem | What to do |
| --- | --- |
| Forgot the password | `rm /opt/gateway/data/login && docker restart gateway-dashboard`, then open the dashboard. `docker logs gateway-dashboard` shows the setup code it asks for |
| The dashboard doesn't open | `docker logs gateway-dashboard` |
| No internet on any device | Turn DHCP on the router back on and reconnect the devices |

Everything is in `/opt/gateway`. The dashboard uses the Docker socket, which amounts to root on the computer, so don't open its port to the internet.

## Remove

```sh
sudo bash gateway-install.sh remove
```

Turn DHCP on the router back on first.

## Code

| Folder | What it has |
| --- | --- |
| `server` | The dashboard's server, in Rust |
| `ui` | The website, in React with TanStack Start. Every page is prebuilt, so it needs no Node server |
| `installer` | The scripts behind `gateway-install.sh` |

## Build the install file

```sh
./installer/build.sh
```

This needs Docker. It builds the dashboard and writes `gateway-install.sh`. With `--full`, Clash and Pi-hole are in the file too, for a computer that can't reach Docker's servers before the VPN runs.

```sh
cd server && cargo fmt --check && cargo clippy --all-targets && cargo test
cd ui && npm ci && npm run lint && npm run build
```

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
- Two free addresses on your network, one for Clash and one for Pi-hole. With a second network card your devices can have a network of their own instead.
- An internet connection that reaches Docker's servers, or an install file made with `--full`.

## Install

1. Download the newest version on that computer and run it as root:

   ```sh
   wget https://github.com/achiragaming/raspbery-v2ray-server/releases/latest/download/gateway-install.sh
   sudo bash gateway-install.sh
   ```

   It asks which network card the dashboard should be on, if there are several, then for its IP address (press Enter for the suggested one) and a password.

2. Open the address it prints and sign in. The website then takes you through the rest:

   | Step | What it asks |
   | --- | --- |
   | Download | Nothing. Clash and Pi-hole come over the computer's main network card |
   | Internet | Nothing with one router, which is already found. Routers on other network cards can be added |
   | Home network | The network card your devices are on, the addresses of Clash (their gateway) and Pi-hole (their DNS server), and the DHCP range |
   | VPN | VPN links or a Clash config, which are optional, and DNS servers |
   | Start | Nothing |

3. When both are running, turn off DHCP on your router. Devices move over when they reconnect to the network. If your devices have a network card of their own, leave the router as it is and connect them to that card.

Without questions: `sudo WEB_IP=192.168.1.5 PASSWORD=... bash gateway-install.sh -y`. `WEB_CARD` (the dashboard's network card), `HOST_IFACE` (the router's), `LAN_SUBNET`, `LAN_GATEWAY`, `DASHBOARD_PORT` (8088) and `TZ` can be set the same way.

Pi-hole's own website is off, and Clash's control port answers only the dashboard. Everything is managed on the dashboard.

## Update

- **Clash and Pi-hole**: Settings, Containers, Update. The download uses the computer's main network card, not the VPN. If the new version doesn't work, the old one comes back.
- **Dashboard**: Settings, Updates. It looks at the releases here on GitHub only when you open that page, downloads over the normal internet and not the VPN, and checks the file against GitHub's checksum. If the new version doesn't start, the old one comes back. Running a newer `gateway-install.sh` yourself does the same.

## Dashboard

| Tab | What it has |
| --- | --- |
| Overview | What is slowing the internet down, the internet lines with their share of the traffic, the address websites see and where it is, traffic, devices, sites, containers, events |
| Common | All devices, home network and DHCP, schedules, site lookup, system config |
| Clash | Traffic by node, line, device and site, devices (route, pause or block the internet, their own blocked and allowed websites), protection, connections, internal network (what Clash, Pi-hole and the tunnel do themselves), logs, internet lines, and configs, each with its own diagram, nodes, groups, rules, DNS, services and rule sets |
| Pi-hole | Activity, devices (filter, pause DNS, sites, groups with their rules), query log, internal network, logs, lists, domains, clients, local records, DHCP leases |
| Settings | Passwords, two-step sign-in and signed-in browsers, the dashboard's address, remote access, containers, updates, backups, restart and shut down |

A change that leaves no working VPN node is undone. The dashboard's settings are saved before every change and Pi-hole's once a day. Both are under Settings, Backups.

What connects Pi-hole and Clash is applied on top of every config and can't be changed by one: ports, DNS, and the rules for the local network, local DNS records and the VPN servers.

DNS lookups go through the VPN unless you pick another way under Clash, DNS. With Direct, sites that don't use the VPN keep opening while it is down, but your internet provider can see which DNS servers you use.

The addresses of the VPN servers are looked up through the VPN and remembered, so the VPN also connects when your data plan has run out and nothing else gets through. Your router is asked only the first time, or when no node has worked for a while.

The addresses of Clash and Pi-hole can be changed later under Common, Home network, and the dashboard's under Settings, Addresses.

## Internet on one card, devices on another

With two network cards the computer sits between your router and your devices. The router is on one card, and a switch or a Wi-Fi access point with your devices is on the other, with an address range of its own. Nothing on the router's side can reach your devices, and no device can go around the gateway.

Pick the card of your devices during the setup, or later under Common, Home network. When the range changes, names, rules, schedules, filters and reserved addresses move along. An old router works as the access point if its own DHCP server is off and the cable is in one of its LAN ports.

## Protection

Everything here is off until you turn it on, under Clash, Protection.

| Switch | What it does |
| --- | --- |
| No way around Pi-hole | Blocks other DNS servers, encrypted ones too |
| No other VPNs or Tor | Blocks their sites and usual ports. Wi-Fi calling needs two of those ports |
| Malware, throwaway addresses, devices reporting on you | Block lists by HaGeZi, in Pi-hole |
| Websites can't reach into your home | Drops answers from the internet that point at a device at home |
| Torrents, worm ports | Blocks their trackers and usual ports |
| Forget visited sites | Pi-hole and the dashboard delete them after a day, and Clash stops writing down connections |
| New devices | They wait until you approve them under Clash, Devices, or only approved ones get online |

A device's page has its own list of websites, and a switch that blocks everything else on it.

## From outside your home

Settings, Remote access opens the dashboard through a Cloudflare tunnel. Nothing has to be opened on the router. Take a quick link, which needs no account and changes whenever Pi-hole restarts, or an address on your own domain. The tunnel goes to the internet through Clash, like Pi-hole. It works only with a dashboard password. An address that guesses wrong five times has to wait 15 minutes, and every sign-in is listed on the overview. Turn on two-step sign-in too, under Settings, Sign-in: a stolen password alone then opens nothing.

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
| Forgot the password, or lost the phone and the recovery codes | `rm -f /opt/gateway/data/login /opt/gateway/data/login.second && docker restart gateway-dashboard`, then open the dashboard. `docker logs gateway-dashboard` shows the setup code it asks for |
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

This needs Docker. It builds the dashboard and writes `gateway-install.sh`. With `--full`, Clash and Pi-hole are in the file too, for a computer that can't reach Docker's servers before the VPN runs. `./installer/release.sh "What's new"` publishes the version in `server/Cargo.toml` as a release.

```sh
cd server && cargo fmt --check && cargo clippy --all-targets && cargo test
cd ui && npm ci && npm run lint && npm run build
```

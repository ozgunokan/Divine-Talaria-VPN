# Divine-Talaria VPN

An OpenWrt VPN client built on [shoes](https://github.com/cfal/shoes), a proxy
written in Rust. It carries the traffic of your LAN to your own server through a
TUN device, with nothing to set up on the devices themselves, and comes with a
LuCI interface in English and Turkish.

This repository is an OpenWrt feed of its own.

| Package | What it is |
|---|---|
| [divine-talaria](divine-talaria/) | shoes (unmodified release binary), procd service, UCI → shoes config generator, policy routing, fw4 zone, WAN watchdog |
| [luci-app-divine-talaria](luci-app-divine-talaria/) | LuCI app: Status, Traffic, Servers, Groups, Rules, Settings, Log, About |

## Features

- **Protocols** — VLESS, VMess and Trojan over TCP, WebSocket or XHTTP, with TLS
  or REALITY and XTLS Vision; Shadowsocks (including 2022); Hysteria2 (Salamander,
  port hopping); TUIC v5. Servers are added by pasting share links.
- **Modes** — TUN (transparent: the whole LAN, only selected devices, or all but
  selected devices), a Mixed HTTP + SOCKS5 proxy, or both.
- **Groups** — several servers as one: the fastest healthy one with failover
  (url-test), or in turn (round-robin).
- **Rules** — per domain, IP range and port: through the VPN, direct, or blocked.
- **DNS** through the tunnel, and optionally the router's own traffic too.
- **Traffic page** — live speed chart, usage per hour, day and month, live
  connections with device and site names, latency test.
- **ChaCha20 on CPUs without AES** — picked automatically for REALITY and VMess
  servers when the CPU has no AES instructions (MIPS, most 32-bit ARM,
  Raspberry Pi 4).
- **WAN watchdog** — restarts a mobile WAN whose modem dropped its data session
  while the interface still looks up.

IPv4 only for now.

## Install

From [Releases](https://github.com/ozgunokan/Divine-Talaria-VPN/releases) take
the `divine-talaria` package for your router's architecture, plus
`luci-app-divine-talaria` (and `luci-i18n-divine-talaria-tr` for Turkish), which
fit every architecture. The architecture is in `/etc/os-release`
(`OPENWRT_ARCH`).

OpenWrt 25.12 and later (`apk`):

```sh
apk add --allow-untrusted ./divine-talaria-*_<arch>.apk \
	./luci-app-divine-talaria-*.apk ./luci-i18n-divine-talaria-tr-*.apk
```

`--allow-untrusted` is needed because the packages are not signed with your
firmware's key.

OpenWrt 24.10 and earlier (`opkg`):

```sh
opkg update
opkg install ./divine-talaria_*_<arch>.ipk \
	./luci-app-divine-talaria_*_all.ipk ./luci-i18n-divine-talaria-tr_*_all.ipk
```

Then open **VPN → Divine-Talaria** in LuCI, paste a share link on the Servers
page and press Connect.

| Architecture | For example |
|---|---|
| `aarch64_cortex-a53` | MediaTek MT7981/MT7986 (filogic), Qualcomm IPQ50xx/IPQ60xx/IPQ807x |
| `aarch64_cortex-a72` | Raspberry Pi 4 |
| `aarch64_cortex-a76` | Raspberry Pi 5 |
| `aarch64_generic` | ARM servers, virtual machines |
| `arm_cortex-a7_neon-vfpv4` | Qualcomm IPQ40xx, Raspberry Pi 2 |
| `arm_cortex-a7` | MediaTek MT7629 |
| `arm_cortex-a9_vfpv3-d16` | Marvell Armada 38x (mvebu) |
| `arm_cortex-a15_neon-vfpv4` | Qualcomm IPQ806x |
| `x86_64` | PCs, mini PCs, virtual machines |
| `mips_24kc` | Atheros/Qualcomm (ath79) |

Not available: `mipsel_24kc` (MediaTek MT7621, MT76x8): shoes publishes no
binary for it.

## Build

Add the feed to an OpenWrt build tree or SDK:

```
src-git talaria https://github.com/ozgunokan/Divine-Talaria-VPN.git
```

```sh
./scripts/feeds update talaria luci
./scripts/feeds install -a -p talaria
make menuconfig    # Network → VPN → divine-talaria, LuCI → Applications → luci-app-divine-talaria
make package/divine-talaria/compile package/luci-app-divine-talaria/compile
```

Or let `tools/sdk-build.sh` fetch the official SDK for one target and build
both packages (`SDK_TARGET=qualcommax/ipq50xx` by default).
`tools/release-build.sh` builds the release set: every architecture above, for
OpenWrt 25.12 (`.apk`) and 24.10 (`.ipk`).

Releases are built by GitHub Actions: pushing a tag `vX.Y.Z` (matching
`PKG_VERSION` in both Makefiles) builds all packages and publishes them as the
release of that tag. Running the Release workflow by hand builds them without
publishing.

`tools/` also holds helpers for working without a build tree: `i18n-scan.py` collects
the translatable strings and checks the `.po` files, `po2lmo.py` compiles a
`.po` into LuCI's `.lmo`.

## License

MIT, see [LICENSE](LICENSE). shoes is by cfal, also under the MIT license.

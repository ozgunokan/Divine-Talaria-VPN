Divine-Talaria VPN @VERSION@: an OpenWrt VPN client built on [shoes](https://github.com/cfal/shoes), with a LuCI interface in English and Turkish.

## Which files

| OpenWrt | Package format | Files |
|---|---|---|
| 25.12 and later | `.apk` | `divine-talaria-@VERSION@-r*_<arch>.apk`, `luci-app-divine-talaria-@VERSION@-r*.apk`, `luci-i18n-divine-talaria-tr-@VERSION@-r*.apk` |
| 24.10 and earlier | `.ipk` | `divine-talaria_@VERSION@-r*_<arch>.ipk`, `luci-app-divine-talaria_@VERSION@-r*_all.ipk`, `luci-i18n-divine-talaria-tr_@VERSION@-r*_all.ipk` |

Your architecture is `OPENWRT_ARCH` in `/etc/os-release`. The LuCI and Turkish packages fit every architecture.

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

Not available: `mipsel_24kc` (MediaTek MT7621, MT76x8), because shoes publishes no binary for it.

## Install

OpenWrt 25.12 (`apk`):

```sh
apk update
apk add --allow-untrusted ./divine-talaria-*_<arch>.apk \
	./luci-app-divine-talaria-*.apk ./luci-i18n-divine-talaria-tr-*.apk
```

OpenWrt 24.10 (`opkg`):

```sh
opkg update
opkg install ./divine-talaria_*_<arch>.ipk \
	./luci-app-divine-talaria_*_all.ipk ./luci-i18n-divine-talaria-tr_*_all.ipk
```

Then open **VPN → Divine-Talaria** in LuCI, paste a share link on the Servers page and press Connect.

`SHA256SUMS` lists the checksums of all files. Built by GitHub Actions from the tagged commit.

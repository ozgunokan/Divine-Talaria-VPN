# divine-talaria (Faz 1)

cfal/shoes (v0.3.8, değiştirilmemiş musl ikilisi) tabanlı OpenWrt VPN istemcisi.
Arayüzü: [luci-app-divine-talaria](../luci-app-divine-talaria/).

## Dosyalar

| Kaynak | Router'da |
|---|---|
| `Makefile` | OpenWrt paketi; shoes'u GitHub release'inden indirir (aarch64/armv7/x86_64/mips) |
| `files/divine-talaria.config` | `/etc/config/divine-talaria` |
| `files/divine-talaria.init` | `/etc/init.d/divine-talaria` (procd) |
| `files/divine-talaria.defaults` | `/etc/uci-defaults/90-divine-talaria` → fw4 `talaria` zone (tun0) + `lan→talaria` |
| `files/gen.uc` | UCI → shoes config (JSON = geçerli YAML) |
| `files/run.sh` | procd'nin izlediği sarmalayıcı: shoes'u başlatır, tun0 hazır olunca `route.sh up`, TERM'de `down` |
| `files/route.sh` | nft işaretleme + `ip rule` 100–103 + tablo 100 |

## Nasıl çalışır

- **LAN:** `br-lan`'dan gelen IPv4 paketleri `lan_mode`'a göre (`all` / `include` / `exclude` + `lan_host` listesi)
  nft ile `0x100` işaretlenir → `fwmark` kuralı → tablo 100 → `tun0`. `suppress_prefixlength 0` LAN içi trafiği dışarıda tutar.
- **DNS (`dns_mode tunnel`):** dnsmasq kullanıcısının (uid) trafiği `uidrange` kuralıyla tun0'a gider;
  shoes `dns_hijack` ile yakalayıp `dns_server` listesine (varsayılan tcp://1.1.1.1, 8.8.8.8) tünelden sorar.
- **Router'ın kendi trafiği (`proxy_router 1`):** `iif lo` kurallarıyla (105/106) tun0'a gider. shoes'un sunucu
  ve doğrudan bağlantıları WAN cihazına bağlanır (`bind_interface`), `oif <wan>` kuralı (104) onları main tabloda
  tutar; böylece döngü olmaz. WAN cihazı `ip route` ile bulunur, `/etc/divine-talaria/wan_device`'da saklanır.
- **WAN watchdog (`watchdog 1`):** ayrı procd instance (`watchdog.sh`), tünel kapalıyken de çalışır. Her 30 sn:
  QMI modemde `uqmi --get-data-status` "connected" değilse 2 kontrolde, aksi halde TX artıp RX donmuşsa 4 kontrolde
  WAN arayüzünü `ifdown/ifup` ile yeniden başlatır; işe yaramazsa bekleme 90 sn'den 30 dk'ya kadar katlanır.
  Durum: `/var/run/divine-talaria/watchdog`. 2026-12-01'de modem oturumu elle düşürülerek test edildi: ~40 sn'de yeniden başlattı.
- **Kontrol API'si / Trafik sayfası:** shoes'un Clash uyumlu API'si `127.0.0.1:${api_port:-9091}`'de, gizli anahtar
  `/etc/divine-talaria/api_secret` (ilk açılışta üretilir). LuCI backend'i `uclient-fetch` ile çağırır:
  `/connections` (liste, DELETE ile kapatma), `/proxies` (grup durumu), `/group/proxy/delay`.
  `sniff 1` (varsayılan) iken shoes ancak bir alan adı kuralı varken site adı okuduğu için
  hiç eşleşmeyen `sniff.talaria.invalid` kuralı eklenir.
- **Gruplar (`config group`):** `url-test` (en hızlı + yedekleme) veya `round-robin`; `main.server` bir gruba işaret edebilir.
- **Kurallar (`config rule`):** sıralı, ilk eşleşen kazanır; `proxy|direct|block`, alan adı/IP/port. Alan adı
  kuralı varsa TUN'da `sniff` açılır. `block_quic` QUIC'i reddeder ki alan adı kuralları tarayıcılara da işlesin.
- **Sunucu adresi:** `gen.uc` WAN DNS'iyle doğrudan çözer (döngü olmaz), sonucu `/etc/divine-talaria/<host>.ip`
  içinde önbellekler; açılışta WAN yoksa önbellek kullanılır.
- **Dayanıklılık:** fw reload kuralları silmez (zone kalıcı, ip rule fw4'ten bağımsız); shoes ölürse procd yeniden
  başlatır; herhangi bir arayüz `up` olunca `start` tekrar denenir.
- **Sunucu:** `node` bölümü; alanlar tek tek ya da `option url '...'`. `links.uc` şunları okur:
  `vless://`, `vmess://` (base64 JSON), `trojan://` — TCP/WS/XHTTP, TLS/REALITY/yok, Vision (VLESS+TCP);
  `ss://` (SIP002, düz, eski base64; 2022 dahil); `hysteria2://`/`hy2://` (Salamander, `mport` port atlama);
  `tuic://` (v5). Reddedilir: gRPC, eski VMess (alterId>0), Shadowsocks eklentileri. `fp` yok sayılır.
  Her protokol 2026-12-02'de `shoes check` ile doğrulandı; canlı test sadece VLESS+TLS+Vision ile yapıldı.

## Kullanım

```sh
uci set divine-talaria.main.enabled=1
uci set divine-talaria.main.lan_mode=include
uci add_list divine-talaria.main.lan_host=192.168.1.210
uci commit divine-talaria            # reload trigger servisi yeniden başlatır
/etc/init.d/divine-talaria start|stop|restart
logread -e divine-talaria
```

## 2026-12-01 router testi (ZTE MF297D, elle kurulum)

- Çıkış IP'si sunucunun adresi oldu, ~2.7 MB/s indirme, shoes RSS ~8–24 MB.
- DNS tünelden (dnsmasq → tun0, `src=10.233.0.1`).
- `firewall reload`, `stop/start`, `kill -9 shoes` (respawn), reboot (önbellekten başladı, ~65 sn'de tünel hazır): hepsi geçti.

## Açık işler

- Makefile henüz SDK/feed'de derlenmedi (dosyalar router'a elle kopyalanarak test edildi).
- LuCI arayüzü (`luci-app-divine-talaria`) — Faz 2.
- IPv6 yok (bilerek; sadece IPv4 yakalanıyor).
- `dns_mode tunnel` tüm LAN'ın DNS'ini (include dışındakiler dahil) tünele alır.

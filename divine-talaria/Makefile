# Divine-Talaria: an OpenWrt VPN client built on shoes (cfal/shoes).
# shoes is the unmodified musl release binary from its GitHub releases.

include $(TOPDIR)/rules.mk

PKG_NAME:=divine-talaria
PKG_VERSION:=0.2.0
PKG_RELEASE:=1

PKG_LICENSE:=MIT
PKG_LICENSE_FILES:=LICENSE

SHOES_VERSION:=0.3.8

ifeq ($(ARCH),aarch64)
  SHOES_TRIPLE:=aarch64-unknown-linux-musl
  SHOES_HASH:=e394e1f447102935a286ab8616970f762a9cd53ee816033e0e151cb7788aca55
else ifeq ($(ARCH),arm)
  SHOES_TRIPLE:=armv7-unknown-linux-musleabihf
  SHOES_HASH:=0f0ca40a9f31fa8edcc185a89c7a8ccd99dbcfb2db6f1ec95cf1075c803ca937
else ifeq ($(ARCH),x86_64)
  SHOES_TRIPLE:=x86_64-unknown-linux-musl
  SHOES_HASH:=83a31e39a622b0a28d74b8c73488bb8aa42b1758251b355685f65c80f484e5a6
else ifeq ($(ARCH),mips)
  SHOES_TRIPLE:=mips-unknown-linux-musl
  SHOES_HASH:=f0d020901c70b3c2f014eac994226b5a9d0981fa177621c9d1f40ee0541eb9f8
else
  SHOES_TRIPLE:=unsupported
  SHOES_HASH:=skip
endif

SHOES_FILE:=shoes-$(SHOES_VERSION)-$(SHOES_TRIPLE).tar.gz

include $(INCLUDE_DIR)/package.mk

# The release asset has no version in its name; it is stored in dl/ under
# one that has, so upgrading shoes cannot pick up a stale download.
define Download/shoes
  URL:=https://github.com/cfal/shoes/releases/download/v$(SHOES_VERSION)/
  URL_FILE:=shoes-$(SHOES_TRIPLE).tar.gz
  FILE:=$(SHOES_FILE)
  HASH:=$(SHOES_HASH)
endef
$(eval $(call Download,shoes))

define Package/divine-talaria
  SECTION:=net
  CATEGORY:=Network
  SUBMENU:=VPN
  TITLE:=Divine-Talaria VPN client (shoes $(SHOES_VERSION))
  URL:=https://github.com/ozgunokan/Divine-Talaria-VPN
  DEPENDS:=@(aarch64||arm||x86_64||mips) +kmod-tun +ip-full +firewall4 \
	+ucode +ucode-mod-uci +ucode-mod-fs +jsonfilter
endef

define Package/divine-talaria/description
  VPN client built on shoes: VLESS, VMess, Trojan, Shadowsocks, Hysteria2 and
  TUIC. In TUN mode it routes LAN traffic (all, selected or all but selected
  devices) through the tunnel; in Mixed mode it offers an HTTP + SOCKS5 proxy.
  Configuration: /etc/config/divine-talaria
endef

define Package/divine-talaria/conffiles
/etc/config/divine-talaria
endef

define Build/Prepare
	mkdir -p $(PKG_BUILD_DIR)
	$(TAR) -C $(PKG_BUILD_DIR) -xzf $(DL_DIR)/$(SHOES_FILE)
endef

define Build/Compile
endef

define Package/divine-talaria/install
	$(INSTALL_DIR) $(1)/usr/bin
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/shoes $(1)/usr/bin/shoes

	$(INSTALL_DIR) $(1)/etc/config
	$(INSTALL_CONF) ./files/divine-talaria.config $(1)/etc/config/divine-talaria

	$(INSTALL_DIR) $(1)/etc/init.d
	$(INSTALL_BIN) ./files/divine-talaria.init $(1)/etc/init.d/divine-talaria

	$(INSTALL_DIR) $(1)/etc/uci-defaults
	$(INSTALL_BIN) ./files/divine-talaria.defaults $(1)/etc/uci-defaults/90-divine-talaria

	$(INSTALL_DIR) $(1)/usr/share/divine-talaria
	echo "$(PKG_VERSION)-r$(PKG_RELEASE)" > $(1)/usr/share/divine-talaria/VERSION
	$(INSTALL_DATA) ./files/gen.uc $(1)/usr/share/divine-talaria/gen.uc
	$(INSTALL_DATA) ./files/links.uc $(1)/usr/share/divine-talaria/links.uc
	$(INSTALL_BIN) ./files/route.sh $(1)/usr/share/divine-talaria/route.sh
	$(INSTALL_BIN) ./files/run.sh $(1)/usr/share/divine-talaria/run.sh
	$(INSTALL_BIN) ./files/watchdog.sh $(1)/usr/share/divine-talaria/watchdog.sh
	$(INSTALL_DATA) ./files/stats.uc $(1)/usr/share/divine-talaria/stats.uc
	$(INSTALL_BIN) ./files/stats.sh $(1)/usr/share/divine-talaria/stats.sh
	$(INSTALL_BIN) ./files/close-conns.sh $(1)/usr/share/divine-talaria/close-conns.sh
	$(INSTALL_DIR) $(1)/etc/hotplug.d/iface
	$(INSTALL_DATA) ./files/divine-talaria.hotplug $(1)/etc/hotplug.d/iface/90-divine-talaria
endef

define Package/divine-talaria/prerm
#!/bin/sh
[ -n "$$IPKG_INSTROOT" ] && exit 0
/etc/init.d/divine-talaria stop 2>/dev/null
/etc/init.d/divine-talaria disable 2>/dev/null
exit 0
endef

define Package/divine-talaria/postrm
#!/bin/sh
[ -n "$$IPKG_INSTROOT" ] && exit 0
uci -q delete firewall.talaria_fwd
uci -q delete firewall.talaria
uci -q commit firewall
/etc/init.d/firewall reload 2>/dev/null
exit 0
endef

$(eval $(call BuildPackage,divine-talaria))

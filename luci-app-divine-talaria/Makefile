#
# Divine-Talaria LuCI app
#
include $(TOPDIR)/rules.mk

LUCI_TITLE:=LuCI support for Divine-Talaria VPN
LUCI_DESCRIPTION:=Divine-Talaria: servers, groups, rules, live traffic and usage charts, settings.
LUCI_DEPENDS:=+divine-talaria +rpcd-mod-ucode +ucode-mod-ubus
LUCI_PKGARCH:=all

PKG_NAME:=luci-app-divine-talaria
PKG_VERSION:=0.2.0
PKG_RELEASE:=1
PKG_LICENSE:=MIT

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
$(eval $(call BuildPackage,$(PKG_NAME)))

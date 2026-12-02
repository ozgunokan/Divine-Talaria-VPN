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
# The translation packages take this version. luci.mk would otherwise derive
# it from git, or from the build time when there is no git (release builds
# copy the source without .git), and every build would get another one.
PKG_PO_VERSION:=$(PKG_VERSION)-r$(PKG_RELEASE)

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
$(eval $(call BuildPackage,$(PKG_NAME)))

#
# Divine-Talaria LuCI arayuzu
#
include $(TOPDIR)/rules.mk

LUCI_TITLE:=Divine-Talaria (LuCI arayüzü)
LUCI_DESCRIPTION:=Divine-Talaria: sunucu ekleme, bağlan/kes, cihaz seçimi ve DNS ayarları.
LUCI_DEPENDS:=+divine-talaria +rpcd-mod-ucode +ucode-mod-ubus
LUCI_PKGARCH:=all

PKG_NAME:=luci-app-divine-talaria
PKG_VERSION:=0.1.0
PKG_RELEASE:=2
PKG_LICENSE:=MIT

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
$(eval $(call BuildPackage,$(PKG_NAME)))

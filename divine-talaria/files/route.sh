#!/bin/sh
# Divine-Talaria: steer LAN traffic (and dnsmasq, and optionally the router's
# own traffic) into shoes' TUN device.
# Usage: route.sh up | down
#
# Policy rules owned by this package (preference):
#   100/101  marked LAN traffic: local destinations on main, the rest -> TUN
#   102/103  dnsmasq's upstream queries (dns_mode tunnel), same split
#   104      sockets bound to the WAN device stay on main (shoes' own links)
#   105/106  the router's own traffic (proxy_router), same split

. /lib/functions.sh

NFT_TABLE=divine_talaria
PREF_BASE=100
WAN_FILE=/var/etc/divine-talaria/wan_device

config_load divine-talaria
config_get MODE main mode tun
config_get LAN_MODE main lan_mode all
config_get LAN_IF main lan_ifname br-lan
config_get DNS_MODE main dns_mode tunnel
config_get_bool PROXY_ROUTER main proxy_router 0
config_get TUN tun device tun0
config_get TABLE tun table 100
config_get MARK tun mark 0x100

log() { logger -t divine-talaria "$*"; }

route_down() {
	for p in 0 1 2 3 4 5 6; do
		while ip rule del pref $((PREF_BASE + p)) 2>/dev/null; do :; done
	done
	ip route flush table "$TABLE" 2>/dev/null
	nft delete table inet $NFT_TABLE 2>/dev/null
	ip route flush cache 2>/dev/null
	return 0
}

route_up() {
	[ "$MODE" = mixed ] && return 0

	ip link set "$TUN" up || return 1
	ip route replace default dev "$TUN" table "$TABLE" || return 1

	case "$LAN_MODE" in
	all)     sel="" ;;
	include) sel="ip saddr @lan_hosts" ;;
	exclude) sel="ip saddr != @lan_hosts" ;;
	*)       log "unknown lan_mode: $LAN_MODE"; return 1 ;;
	esac

	nft -f - <<-EOF || return 1
	table inet $NFT_TABLE {
		set lan_hosts {
			type ipv4_addr
			flags interval
		}
		chain prerouting {
			type filter hook prerouting priority mangle - 1; policy accept;
			iifname "$LAN_IF" meta nfproto ipv4 $sel meta mark set meta mark | $MARK
		}
	}
	EOF

	config_list_foreach main lan_host add_host

	ip rule add fwmark "$MARK/$MARK" lookup main suppress_prefixlength 0 pref $PREF_BASE
	ip rule add fwmark "$MARK/$MARK" lookup "$TABLE" pref $((PREF_BASE + 1))

	if [ "$DNS_MODE" = tunnel ]; then
		uid=$(id -u dnsmasq 2>/dev/null)
		if [ -n "$uid" ]; then
			ip rule add uidrange "$uid-$uid" lookup main suppress_prefixlength 0 pref $((PREF_BASE + 2))
			ip rule add uidrange "$uid-$uid" lookup "$TABLE" pref $((PREF_BASE + 3))
		else
			log "no dnsmasq user; DNS is not routed through the tunnel"
		fi
	fi

	# The router's own traffic. Only with a known WAN device: shoes binds its
	# connections to it (gen.uc), and rule 104 keeps those out of the tunnel.
	# Without that, the tunnel would route into itself.
	router=direct
	wan=$(cat "$WAN_FILE" 2>/dev/null)
	if [ "$PROXY_ROUTER" = 1 ] && [ -n "$wan" ]; then
		ip rule add oif "$wan" lookup main pref $((PREF_BASE + 4))
		ip rule add iif lo lookup main suppress_prefixlength 0 pref $((PREF_BASE + 5))
		ip rule add iif lo lookup "$TABLE" pref $((PREF_BASE + 6))
		router="tunnel (shoes bound to $wan)"
	fi

	ip route flush cache 2>/dev/null
	log "routing up: lan_mode=$LAN_MODE dns_mode=$DNS_MODE router=$router -> $TUN (table $TABLE)"
}

add_host() {
	[ -n "$1" ] && nft add element inet $NFT_TABLE lan_hosts "{ $1 }"
}

case "$1" in
up)   route_down; route_up || { route_down; exit 1; } ;;
down) route_down ;;
*)    echo "usage: $0 up|down" >&2; exit 1 ;;
esac

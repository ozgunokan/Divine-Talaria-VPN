#!/bin/sh
# Divine-Talaria WAN watchdog.
#
# A mobile modem can drop its data session while netifd keeps reporting the
# interface as up: nothing comes back, nothing notices. Every INTERVAL
# seconds this checks the WAN and restarts its interface when it is dead:
#
#   qmi   - the modem reports its data session is not connected
#           (QMI modems only; restart after QMI_LIMIT checks in a row).
#           Asked with the session's own WDS client id, so QMAP (multiplexed)
#           sessions read right; not asked at all while packets arrive.
#   rx    - packets keep leaving the WAN device but none arrive
#           (any WAN; restart after RX_LIMIT checks in a row)
#
# A small DNS query is sent each round so an idle line still has traffic to
# judge by. After a restart that did not help, the wait before the next one
# doubles, up to BACKOFF_MAX, so a server outage does not restart the line
# every two minutes.
#
# State for the status page: /var/run/divine-talaria/watchdog

. /lib/functions.sh

INTERVAL=30
QMI_LIMIT=2
RX_LIMIT=4
SETTLE=90
BACKOFF_MAX=1800
STATE_DIR=/var/run/divine-talaria
STATE=$STATE_DIR/watchdog

log() { logger -t divine-talaria "watchdog: $*"; }

restarts=0
last_restart=0
last_reason=
backoff=0
fails=0
reason=
prev_rx=
prev_tx=
prev_dev=

write_state() {
	mkdir -p "$STATE_DIR"
	cat > "$STATE.tmp" <<-EOF
	checked=$(date +%s)
	iface=$1
	device=$2
	health=$3
	fails=$fails
	restarts=$restarts
	last_restart=$last_restart
	last_reason=$last_reason
	EOF
	mv "$STATE.tmp" "$STATE"
}

# The logical interface and device that carry the default route.
wan_lookup() {
	dev=$(ip -4 route show default 2>/dev/null | sed -n 's/.* dev \([^ ]*\).*/\1/p' | head -n1)
	iface=
	[ -n "$dev" ] || return 1
	iface=$(ubus call network.interface dump 2>/dev/null |
		jsonfilter -e "@.interface[@.l3_device='$dev'].interface" | head -n1)
	[ -n "$iface" ]
}

stat_of() { cat "/sys/class/net/$1/statistics/$2" 2>/dev/null || echo 0; }

# Keep a trickle of traffic on the line: one DNS query to the WAN's own
# resolver. Its answer is not what is judged - the RX counter is.
poke() {
	ns=$(sed -n 's/^nameserver[ \t]*\([0-9.]*\).*/\1/p' /tmp/resolv.conf.d/resolv.conf.auto 2>/dev/null | head -n1)
	[ -n "$ns" ] && (timeout 5 nslookup openwrt.org "$ns" >/dev/null 2>&1 &)
}

restart_wan() {
	restarts=$((restarts + 1))
	last_restart=$(date +%s)
	last_reason=$reason
	log "restarting $iface ($reason); restart #$restarts"
	ifdown "$iface"
	sleep 3
	ifup "$iface"
	fails=0
	prev_rx=
	# give the modem time to register and connect before judging again;
	# if the previous restart did not fix it either, wait longer
	if [ "$backoff" -gt 0 ]; then
		backoff=$((backoff * 2))
		[ "$backoff" -gt "$BACKOFF_MAX" ] && backoff=$BACKOFF_MAX
	else
		backoff=$SETTLE
	fi
	write_state "$iface" "$dev" restarting
	sleep "$backoff"
}

log "started (every ${INTERVAL}s)"

while :; do
	sleep "$INTERVAL"

	if ! wan_lookup; then
		# no default route: netifd is (re)connecting on its own
		prev_rx=; fails=0
		write_state "" "" no-route
		continue
	fi

	[ "$dev" != "$prev_dev" ] && prev_rx=
	prev_dev=$dev

	reason=
	limit=$RX_LIMIT

	rx=$(stat_of "$dev" rx_packets)
	tx=$(stat_of "$dev" tx_packets)
	# packets arrived since the last round: the line is alive, whatever
	# the modem says about its session
	receiving=
	[ -n "$prev_rx" ] && [ "$rx" != "$prev_rx" ] && receiving=1

	config_load network
	config_get proto "$iface" proto
	if [ "$proto" = qmi ] && [ -z "$receiving" ]; then
		config_get cdev "$iface" device
		# ask with the session's own client id: a QMAP (mux-bound) session
		# reads "disconnected" through a fresh client
		cid=$(ifstatus "$iface" 2>/dev/null | jsonfilter -e '@.data.cid_4' 2>/dev/null)
		st=$(timeout 8 uqmi -s -d "$cdev" ${cid:+--set-client-id wds,$cid} \
			--get-data-status 2>/dev/null | tr -d '"')
		# an empty answer is a busy QMI channel, not a verdict
		if [ -n "$st" ] && [ "$st" != connected ]; then
			reason="modem data session: $st"
			limit=$QMI_LIMIT
		fi
	fi

	if [ -z "$reason" ] && [ -n "$prev_rx" ] &&
	   [ "$rx" = "$prev_rx" ] && [ "$tx" -gt "$prev_tx" ]; then
		reason="no packets received on $dev"
	fi
	prev_rx=$rx
	prev_tx=$tx

	if [ -n "$reason" ]; then
		fails=$((fails + 1))
		[ "$fails" = 1 ] && log "$iface looks dead: $reason"
		if [ "$fails" -ge "$limit" ]; then
			restart_wan
			continue
		fi
		write_state "$iface" "$dev" failing
	else
		[ "$fails" -gt 0 ] && log "$iface recovered"
		fails=0
		backoff=0
		write_state "$iface" "$dev" ok
	fi

	poke
done

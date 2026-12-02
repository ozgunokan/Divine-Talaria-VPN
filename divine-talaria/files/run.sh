#!/bin/sh
# Divine-Talaria: procd'nin izledigi sarmalayici.
# shoes'u baslatir, TUN hazir olunca yonlendirmeyi kurar,
# TERM/INT gelince ya da shoes olunce yonlendirmeyi kaldirir.

CONF="$1"
THREADS="${2:-2}"
ROUTE=/usr/share/divine-talaria/route.sh

. /lib/functions.sh
config_load divine-talaria
config_get MODE main mode tun
config_get TUN tun device tun0

PID=

cleanup() {
	$ROUTE down
	[ -n "$PID" ] && kill -TERM "$PID" 2>/dev/null && wait "$PID"
	exit 0
}
trap cleanup TERM INT

$ROUTE down

/usr/bin/shoes --no-reload -t "$THREADS" "$CONF" &
PID=$!

if [ "$MODE" != mixed ]; then
	i=0
	while ! ip link show "$TUN" >/dev/null 2>&1; do
		kill -0 "$PID" 2>/dev/null || { wait "$PID"; exit $?; }
		i=$((i + 1))
		if [ $i -ge 15 ]; then
			logger -t divine-talaria "$TUN did not appear within 15 s"
			kill -TERM "$PID"; wait "$PID"
			exit 1
		fi
		sleep 1	# busybox sleep takes whole seconds only
	done
	$ROUTE up || { kill -TERM "$PID"; wait "$PID"; exit 1; }
fi

wait "$PID"
rc=$?
$ROUTE down
exit $rc

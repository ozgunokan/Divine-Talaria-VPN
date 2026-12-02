#!/bin/sh
# Close every connection shoes holds, through its controller API.
#
# Why: when the tunnel restarts or the WAN reconnects, the connections
# behind it are gone, but a LAN device only learns that from the next packet
# it sends. A phone's push-notification connection sends one every 15-30
# minutes, so until then notifications wait on the server. Closed this way,
# shoes sends each device a FIN at once and its apps reconnect within
# seconds.

SECRET=$(cat /etc/divine-talaria/api_secret 2>/dev/null)
[ -n "$SECRET" ] || exit 0
pidof shoes >/dev/null || exit 0

. /lib/functions.sh
config_load divine-talaria
config_get PORT main api_port 9091

uclient-fetch -q -O /dev/null -T 3 --method=DELETE \
	--header="Authorization: Bearer $SECRET" \
	"http://127.0.0.1:$PORT/connections" 2>/dev/null

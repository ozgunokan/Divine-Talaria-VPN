#!/bin/sh
# Divine-Talaria usage statistics: one sample a minute (see stats.uc).
# On stop, the last minute is counted and everything is written to flash.

STATS=/usr/share/divine-talaria/stats.uc

trap 'ucode "$STATS" sample; ucode "$STATS" save; exit 0' TERM INT

while :; do
	sleep 60 &
	wait $!
	ucode "$STATS" sample
done

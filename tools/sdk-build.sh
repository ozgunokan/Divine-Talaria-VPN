#!/bin/sh
# Build divine-talaria and luci-app-divine-talaria with the official OpenWrt
# SDK, in a directory of its own.
#
#   SDK_TARGET  OpenWrt target/subtarget       (default qualcommax/ipq50xx)
#   SDK_DIR     where the SDK is unpacked      (default ~/talaria-sdk)
#   REPO        this repository                (default: the parent of tools/)
#
# The SDK reads a copy of the repository made here with normal file modes:
# a checkout on a Windows drive (/mnt/c under WSL) shows every file as 0777,
# luci.mk copies modes into the package as they are, and rpcd refuses to
# load a world-writable plugin.
#
# Output: $SDK_DIR/sdk/bin/packages/<arch>/talaria/*.apk
set -e

SDK_TARGET=${SDK_TARGET:-qualcommax/ipq50xx}
SDK_DIR=${SDK_DIR:-$HOME/talaria-sdk}
REPO=${REPO:-$(cd "$(dirname "$0")/.." && pwd)}
BASE=https://downloads.openwrt.org/snapshots/targets/$SDK_TARGET
SRC=$SDK_DIR/src

log() { echo "[$(date +%H:%M:%S)] $*"; }

mkdir -p "$SDK_DIR"
rsync -a --delete --chmod=D755,F644 \
	--exclude .git --exclude dist --exclude talaria-faz0 "$REPO/" "$SRC/"

cd "$SDK_DIR"
if [ ! -d sdk ]; then
	F=$(curl -s "$BASE/sha256sums" | sed -n 's/.*\*\(openwrt-sdk-.*\.tar\.zst\)$/\1/p')
	SUM=$(curl -s "$BASE/sha256sums" | sed -n "s/^\([0-9a-f]*\) \*$F\$/\1/p")
	[ -n "$F" ] && [ -n "$SUM" ] || { echo "no SDK found at $BASE" >&2; exit 1; }
	log "downloading $F"
	curl -s -o "$F" "$BASE/$F"
	echo "$SUM  $F" | sha256sum -c -
	tar --zstd -xf "$F"
	mv openwrt-sdk-*-x86_64 sdk
	rm -f "$F"
fi
cd sdk

# only the feeds these packages need, plus this one
grep -E '^src-git( --root=package)? (base|luci) ' feeds.conf.default > feeds.conf
echo "src-link talaria $SRC" >> feeds.conf
log "feeds update"
./scripts/feeds update -a >/dev/null
./scripts/feeds install -p talaria -a

cat > .config <<-EOF
	CONFIG_PACKAGE_divine-talaria=m
	CONFIG_PACKAGE_luci-app-divine-talaria=m
	CONFIG_SIGNED_PACKAGES=n
EOF
make defconfig >/dev/null

log "building"
for p in divine-talaria luci-app-divine-talaria; do
	make "package/$p/compile" -j"$(nproc)" V=s > "build-$p.log" 2>&1 ||
		{ tail -40 "build-$p.log"; exit 1; }
done

log "done"
find bin/packages -name '*talaria*.apk' -exec ls -la {} \;

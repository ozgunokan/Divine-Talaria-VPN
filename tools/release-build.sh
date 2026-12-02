#!/bin/sh
# Build release packages for every architecture shoes has a binary for, for
# an OpenWrt 25.12 release (.apk) and a 24.10 release (.ipk).
#
#   WORK   working directory, one SDK per (release, target) below it
#          (default ~/talaria-release)
#   OUT    where the packages are collected (default: <repo>/dist)
#   ONLY   optional "release:target" to build just one
#
# Output: $OUT/<release>/divine-talaria-<ver>_<arch>.{apk,ipk},
#         luci-app-divine-talaria and luci-i18n-* (architecture "all"),
#         and $OUT/SHA256SUMS.
#
# mipsel_24kc (MT7621, MT76x8) is missing: shoes publishes no binary for it.
set -e

REPO=${REPO:-$(cd "$(dirname "$0")/.." && pwd)}
WORK=${WORK:-$HOME/talaria-release}
OUT=${OUT:-$REPO/dist}

RELEASES="25.12.6 24.10.8"

# One target per package architecture; the package only depends on the
# architecture, so any target that has it will do.
TARGETS="
mediatek/filogic
bcm27xx/bcm2711
bcm27xx/bcm2712
armsr/armv8
ipq40xx/generic
mediatek/mt7629
mvebu/cortexa9
ipq806x/generic
x86/64
ath79/generic
"

log() { echo "[$(date +%H:%M:%S)] $*"; }

# Same reason as sdk-build.sh: build from a copy with normal file modes.
SRC=$WORK/src
mkdir -p "$WORK" "$OUT"
rsync -a --delete --chmod=D755,F644 \
	--exclude .git --exclude dist --exclude talaria-faz0 "$REPO/" "$SRC/"

build_one() {
	rel=$1 target=$2
	base=https://downloads.openwrt.org/releases/$rel/targets/$target
	dir=$WORK/$rel/$(echo "$target" | tr / -)
	mkdir -p "$dir"
	cd "$dir"

	if [ ! -d sdk ]; then
		sums=$(curl -sf "$base/sha256sums") || { log "$rel $target: no sha256sums"; return 1; }
		f=$(echo "$sums" | sed -n 's/.*\*\(openwrt-sdk-.*\.tar\.zst\)$/\1/p')
		sum=$(echo "$sums" | sed -n "s/^\([0-9a-f]*\) \*$f\$/\1/p")
		[ -n "$f" ] || { log "$rel $target: no SDK"; return 1; }
		log "$rel $target: downloading $f"
		curl -sf -o "$f" "$base/$f"
		echo "$sum  $f" | sha256sum -c - >/dev/null
		tar --zstd -xf "$f"
		mv openwrt-sdk-*-x86_64 sdk
		rm -f "$f"
	fi
	cd sdk

	grep -E '^src-git( --root=package)? (base|luci) ' feeds.conf.default > feeds.conf
	echo "src-link talaria $SRC" >> feeds.conf
	./scripts/feeds update -a >/dev/null 2>&1
	./scripts/feeds install -p talaria -a >/dev/null 2>&1

	cat > .config <<-EOF
		CONFIG_PACKAGE_divine-talaria=m
		CONFIG_PACKAGE_luci-app-divine-talaria=m
		CONFIG_SIGNED_PACKAGES=n
	EOF
	make defconfig >/dev/null 2>&1

	arch=$(sed -n 's/^CONFIG_TARGET_ARCH_PACKAGES="\(.*\)"/\1/p' .config)
	log "$rel $target: building for $arch"
	# packages of an earlier run would otherwise be collected too
	rm -rf bin/packages/*/talaria
	for p in divine-talaria luci-app-divine-talaria; do
		make "package/$p/compile" -j"$(nproc)" V=s > "build-$p.log" 2>&1 ||
			{ log "$rel $target: $p FAILED"; tail -30 "build-$p.log"; return 1; }
	done

	# the shoes binary must be static: the hard-float/soft-float ABI of the
	# firmware then does not matter, only the instruction set
	bin=$(find build_dir -path '*divine-talaria*' -name shoes -type f | head -n1)
	info=$(file -b "$bin")
	case "$info" in
	*statically*|*static-pie*) ;;
	*) log "$rel $target: WARNING shoes is not static: $info" ;;
	esac

	o=$OUT/$rel
	mkdir -p "$o"
	for pkg in $(find bin/packages -path '*/talaria/*' \( -name '*.apk' -o -name '*.ipk' \)); do
		name=$(basename "$pkg")
		case "$name" in
		divine-talaria-*.apk)   cp "$pkg" "$o/$(basename "$name" .apk)_$arch.apk" ;;
		*)                      cp "$pkg" "$o/$name" ;;
		esac
	done
	log "$rel $target: ok ($arch) - $info" | cut -c1-200
}

failed=
for rel in $RELEASES; do
	for target in $TARGETS; do
		[ -n "$ONLY" ] && [ "$ONLY" != "$rel:$target" ] && continue
		( build_one "$rel" "$target" ) || failed="$failed $rel:$target"
	done
done

cd "$OUT"
find . -type f \( -name '*.apk' -o -name '*.ipk' \) | sort | xargs sha256sum > SHA256SUMS
log "packages:"
find . -type f \( -name '*.apk' -o -name '*.ipk' \) | sort
[ -z "$failed" ] || { log "FAILED:$failed"; exit 1; }

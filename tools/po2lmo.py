#!/usr/bin/env python3
"""Compile a gettext .po file into a LuCI .lmo catalog.

The OpenWrt build system does this with luci-base's po2lmo when the package
is built through luci.mk; this script is for installing by hand, without a
build tree. Same format: values padded to 4 bytes, then an index of
(key_id, val_id, offset, length) sorted by key_id, then the index offset.
All integers are big-endian uint32. key_id is SuperFastHash over the msgid
with whitespace runs collapsed, as LuCI's lmo_canon_hash and luci.js do.

usage: po2lmo.py input.po output.lmo
       po2lmo.py --lookup catalog.lmo "msgid"     (self-test against a real catalog)
"""

import re
import struct
import sys

M = 0xFFFFFFFF


def _s8(b):
    return b - 256 if b > 127 else b


def sfh_hash(data, init):
    h = init & M
    n = len(data)
    rem = n & 3
    i = 0

    def g16(j):
        return data[j] | (data[j + 1] << 8)

    for _ in range(n >> 2):
        h = (h + g16(i)) & M
        tmp = ((g16(i + 2) << 11) ^ h) & M
        h = ((h << 16) & M) ^ tmp
        i += 4
        h = (h + (h >> 11)) & M

    if rem == 3:
        h = (h + g16(i)) & M
        h ^= (h << 16) & M
        h ^= (_s8(data[i + 2]) << 18) & M
        h = (h + (h >> 11)) & M
    elif rem == 2:
        h = (h + g16(i)) & M
        h ^= (h << 11) & M
        h = (h + (h >> 17)) & M
    elif rem == 1:
        h = (h + _s8(data[i])) & M
        h ^= (h << 10) & M
        h = (h + (h >> 1)) & M

    h ^= (h << 3) & M
    h = (h + (h >> 5)) & M
    h ^= (h << 4) & M
    h = (h + (h >> 17)) & M
    h ^= (h << 25) & M
    h = (h + (h >> 6)) & M
    return h


def canon(s, ctx=None):
    def squash(t):
        return re.sub(r'\s+', ' ', t).strip()
    key = squash(s)
    if ctx:
        key = squash(ctx) + '\x01' + key
    return key.encode('utf-8')


def key_id(msgid, ctx=None):
    k = canon(msgid, ctx)
    return sfh_hash(k, len(k))


def _unquote(s):
    s = s.strip()
    assert s.startswith('"') and s.endswith('"'), s
    s = s[1:-1]
    return (s.replace('\\n', '\n').replace('\\t', '\t')
             .replace('\\"', '"').replace('\\\\', '\\'))


def parse_po(path):
    entries, cur, field = [], {}, None
    with open(path, encoding='utf-8') as f:
        for raw in f:
            line = raw.strip()
            if not line or line.startswith('#'):
                if cur.get('msgid') is not None and 'msgstr' in cur:
                    entries.append(cur)
                    cur, field = {}, None
                continue
            m = re.match(r'^(msgctxt|msgid|msgstr)\s+(".*")$', line)
            if m:
                if m.group(1) in ('msgctxt', 'msgid') and 'msgstr' in cur:
                    entries.append(cur)
                    cur = {}
                field = m.group(1)
                cur[field] = _unquote(m.group(2))
            elif line.startswith('"') and field:
                cur[field] += _unquote(line)
    if cur.get('msgid') is not None and 'msgstr' in cur:
        entries.append(cur)
    return [e for e in entries if e['msgid'] and e['msgstr']]


def write_lmo(entries, path):
    data, index, seen = bytearray(), [], set()
    for e in entries:
        kid = key_id(e['msgid'], e.get('msgctxt'))
        if kid in seen:
            continue
        seen.add(kid)
        val = e['msgstr'].encode('utf-8')
        index.append((kid, 1, len(data), len(val)))
        data += val
        data += b'\0' * ((4 - len(data) % 4) % 4)
    index.sort()
    idx_off = len(data)
    for kid, vid, off, ln in index:
        data += struct.pack('>IIII', kid, vid, off, ln)
    data += struct.pack('>I', idx_off)
    with open(path, 'wb') as f:
        f.write(data)
    return len(index)


def lookup(path, msgid):
    with open(path, 'rb') as f:
        buf = f.read()
    idx_off = struct.unpack('>I', buf[-4:])[0]
    kid = key_id(msgid)
    for i in range(idx_off, len(buf) - 4, 16):
        k, _, off, ln = struct.unpack('>IIII', buf[i:i + 16])
        if k == kid:
            return buf[off:off + ln].decode('utf-8')
    return None


if __name__ == '__main__':
    if len(sys.argv) == 4 and sys.argv[1] == '--lookup':
        print(repr(lookup(sys.argv[2], sys.argv[3])))
    elif len(sys.argv) == 3:
        n = write_lmo(parse_po(sys.argv[1]), sys.argv[2])
        print(f'{n} strings -> {sys.argv[2]}')
    else:
        sys.exit(__doc__)

#!/usr/bin/env python3
"""Drop entries from a .po file whose msgid is no longer in the .pot.

usage: po-prune.py template.pot lang.po
"""

import re
import sys


def blocks(text):
    return [b for b in re.split(r'\n\s*\n', text.strip()) if b.strip()]


def msgid(block):
    m = re.search(r'^msgid\s+"(.*)"', block, re.M)
    if not m:
        return None
    s = m.group(1)
    for cont in re.findall(r'^msgid\s+".*"\n((?:".*"\n?)*)', block, re.M):
        s += ''.join(re.findall(r'"(.*)"', cont))
    return s


pot = {msgid(b) for b in blocks(open(sys.argv[1], encoding='utf-8').read())}
po_blocks = blocks(open(sys.argv[2], encoding='utf-8').read())
kept = [b for b in po_blocks if msgid(b) == '' or msgid(b) in pot]
for b in po_blocks:
    if b not in kept:
        print('removed:', msgid(b))
with open(sys.argv[2], 'w', encoding='utf-8', newline='\n') as f:
    f.write('\n\n'.join(kept) + '\n')

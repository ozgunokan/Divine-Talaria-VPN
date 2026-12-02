#!/usr/bin/env python3
"""Collect the translatable strings of luci-app-divine-talaria.

Sources: _('...') calls in the views, menu titles, and the fixed English
error sentences the backend returns (the UI passes those through _() too).
Writes po/templates/divine-talaria.pot and reports which msgids a given
.po file is missing or no longer needs.

usage: i18n-scan.py [po/tr/divine-talaria.po]
"""

import json
import os
import re
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
APP = os.path.join(ROOT, 'luci-app-divine-talaria')
CORE = os.path.join(ROOT, 'divine-talaria', 'files')

JS_STR = re.compile(r"""_\(\s*'((?:[^'\\]|\\.)*)'\s*[,)]""")
# Backend errors: error: '...' / die('...') / reason: '...' / return '...';
BACKEND = re.compile(r"""(?:error:\s*|die\(|reason:\s*|return\s+)'((?:[^'\\]|\\.)+)'""")


def js_unescape(s):
    return re.sub(r"\\(.)", lambda m: {'n': '\n', 't': '\t'}.get(m.group(1), m.group(1)), s)


def collect():
    found = {}

    def add(s, where):
        found.setdefault(s, set()).add(where)

    for d, _, files in os.walk(os.path.join(APP, 'htdocs')):
        for f in files:
            if f.endswith('.js'):
                p = os.path.join(d, f)
                for m in JS_STR.finditer(open(p, encoding='utf-8').read()):
                    add(js_unescape(m.group(1)), os.path.relpath(p, ROOT))

    menu = os.path.join(APP, 'root', 'usr', 'share', 'luci', 'menu.d', 'luci-app-divine-talaria.json')
    for node in json.load(open(menu, encoding='utf-8')).values():
        if node.get('title'):
            add(node['title'], 'menu')

    for p in [os.path.join(APP, 'root', 'usr', 'share', 'rpcd', 'ucode', 'divine-talaria.uc'),
              os.path.join(CORE, 'links.uc')]:
        text = open(p, encoding='utf-8').read()
        for m in BACKEND.finditer(text):
            s = m.group(1)
            if ' ' in s:            # sentences, not identifiers like 'tun'
                add(s, os.path.relpath(p, ROOT))
    return found


def po_string(s):
    s = s.replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n')
    return '"' + s + '"'


def read_po_ids(path):
    ids, cur = set(), None
    for line in open(path, encoding='utf-8'):
        m = re.match(r'^msgid\s+"(.*)"$', line.strip())
        if m:
            cur = m.group(1)
            continue
        if cur is not None and line.startswith('"'):
            cur += line.strip()[1:-1]
            continue
        if cur is not None:
            ids.add(cur.replace('\\"', '"').replace('\\\\', '\\'))
            cur = None
    ids.discard('')
    return ids


def main():
    found = collect()
    out = os.path.join(APP, 'po', 'templates', 'divine-talaria.pot')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w', encoding='utf-8', newline='\n') as f:
        f.write('msgid ""\nmsgstr "Content-Type: text/plain; charset=UTF-8"\n\n')
        for s in sorted(found):
            f.write('#: %s\nmsgid %s\nmsgstr ""\n\n' % (' '.join(sorted(found[s])), po_string(s)))
    print('%d strings -> %s' % (len(found), os.path.relpath(out, ROOT)))

    if len(sys.argv) > 1:
        have = read_po_ids(sys.argv[1])
        missing = sorted(set(found) - have)
        extra = sorted(have - set(found))
        for s in missing:
            print('MISSING:', s)
        for s in extra:
            print('UNUSED: ', s)
        sys.exit(1 if missing else 0)


if __name__ == '__main__':
    main()

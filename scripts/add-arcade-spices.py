#!/usr/bin/env python3
"""add-arcade-spices.py -- the arcade's own spices, beside the engine's.

    add-arcade-spices.py TURMERIC_DIR ENGINE_DIR

The engine's spice packages come from turmeric-spices (turmeric's
tools/wasm-jit/arcade/pack-spices.py, run by its tur_wasm_arcade target).
This repository has spices of its own under spices/ -- arcade, whose
arcade/screen gives programs the pane's size and frame rate -- and this adds
them to ENGINE_DIR (web/public/engine) the same way:

  - each is packed by that same pack-spices.py into ENGINE_DIR/spices/
    <name>.json and listed in ENGINE_DIR/spices/index.json, which the
    screen's loader and the language server's worker both read, so a program
    that imports arcade/screen has it mounted and the editor knows it;
  - its index entry also says where the spice lives (`source`: this repo, its
    subdir, ref main), so the Spices menu writes a defscript entry that a
    native run can fetch, instead of a turmeric-spices one;
  - its one-line docs join ENGINE_DIR/doc-names.json, for hover.

Run by scripts/fetch-engine.sh after it has copied the engine in.
"""
import json
import os
import re
import subprocess
import sys
import tempfile

REPO_URL = 'https://github.com/turmeric-lang/turmeric-arcade'
# The arcade's spices are read at this repository's main: an example in it
# cannot pin the commit that adds or changes them (the commit names itself),
# and the values they hold change only with the page.
REF = 'main'


def def_and_module_docs(src, spice):
    """doc-names entries gendocs leaves out of a spice: its module docstrings
    (it promotes one only on a definition it recognises) and its `def`s
    (inside a defmodule they are indented, and it takes only a column-0
    `(def` as API).  A `;;; name -- summary` block naming the def directly
    above it, or opening the file for the module, is its doc."""
    out = []
    for dirpath, _, files in os.walk(src):
        for fname in sorted(files):
            if not fname.endswith('.tur'):
                continue
            lines = open(os.path.join(dirpath, fname), encoding='utf-8').read().splitlines()
            block = []
            module_doc = None
            for line in lines:
                t = line.strip()
                if t.startswith(';;;'):
                    block.append(t)
                    continue
                m = re.match(r'\(\s*defmodule\s+([\w/\-]+)', t)
                if m and module_doc and module_doc[0].startswith(';;; ' + m.group(1) + ' --'):
                    out.append({'name': m.group(1), 'summary': module_doc[0][4:],
                                'kind': 'module', 'spice': spice})
                if module_doc is None and block and not m and t.startswith(';;'):
                    module_doc = block
                m = re.match(r'\(\s*def\s+(?:\^\S+\s+)*([^\s()]+)', t)
                if m and block and block[0].startswith(';;; ' + m.group(1) + ' --'):
                    out.append({'name': m.group(1), 'summary': block[0][4:],
                                'kind': 'def', 'spice': spice})
                if t:
                    block = []
    return out


def main(argv):
    if len(argv) != 3:
        sys.exit(__doc__.strip().splitlines()[2].strip())
    tur, engine = argv[1], argv[2]
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    names = sorted(d for d in os.listdir(os.path.join(root, 'spices'))
                   if os.path.isfile(os.path.join(root, 'spices', d, 'build.tur')))
    if not names:
        return
    arcade_tools = os.path.join(tur, 'tools', 'wasm-jit', 'arcade')
    out = os.path.join(engine, 'spices')
    index_path = os.path.join(out, 'index.json')
    index = json.load(open(index_path, encoding='utf-8'))
    taken = {s['name'] for s in index['spices']}
    clash = [n for n in names if n in taken]
    if clash:
        sys.exit('add-arcade-spices: the engine already packages %s' % ', '.join(clash))

    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run([sys.executable, os.path.join(arcade_tools, 'pack-spices.py'),
                        root, tmp] + names, check=True, stdout=subprocess.DEVNULL)
        packed = json.load(open(os.path.join(tmp, 'index.json'), encoding='utf-8'))['spices']
        for entry in packed:
            with open(os.path.join(tmp, entry['file']), encoding='utf-8') as f:
                pkg = f.read()
            with open(os.path.join(out, entry['file']), 'w', encoding='utf-8') as f:
                f.write(pkg)
            entry['source'] = {'url': REPO_URL, 'subdir': 'spices/' + entry['name'], 'ref': REF}
            index['spices'].append(entry)

        docs_path = os.path.join(engine, 'doc-names.json')
        if os.path.isfile(docs_path):
            tmp_docs = os.path.join(tmp, 'doc-names.json')
            subprocess.run([sys.executable, os.path.join(arcade_tools, 'doc-names.py'),
                            root, tmp_docs] + names, check=True, stdout=subprocess.DEVNULL)
            docs = json.load(open(docs_path, encoding='utf-8'))
            have = {d['name'] for d in docs}
            new = json.load(open(tmp_docs, encoding='utf-8'))
            for n in names:
                new += def_and_module_docs(os.path.join(root, 'spices', n, 'src'), n)
            for d in new:
                if d['name'] not in have:
                    have.add(d['name'])
                    docs.append(d)
            with open(docs_path, 'w', encoding='utf-8') as f:
                json.dump(docs, f, separators=(',', ':'))

    with open(index_path, 'w', encoding='utf-8') as f:
        json.dump(index, f, indent=1)
        f.write('\n')
    print('add-arcade-spices: %s' % ', '.join(names))


if __name__ == '__main__':
    main(sys.argv)

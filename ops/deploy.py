#!/usr/bin/python3
"""Pull only successful develop releases. Installed by an administrator."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen

STATE = Path('/var/lib/pws-deploy')
REPO = 'pjh213/PrivateWorkSpace_Frontend'
API = 'https://api.github.com/repos/' + REPO
ASSET = 'dist.tar.gz'
LIMIT = 100 * 1024 * 1024


def get(path):
    with urlopen(API + path, timeout=20) as response:
        return json.load(response)


def head():
    sha = get('/branches/develop')['commit']['sha']
    if not re.fullmatch('[0-9a-f]{40}', sha):
        raise ValueError('invalid commit')
    return sha


def artifact(sha):
    runs = get('/actions/runs?branch=develop&event=push&head_sha=' + sha)
    for run in runs['workflow_runs']:
        if (run['path'] != '.github/workflows/ci.yml' or
                run['head_sha'] != sha or run['head_branch'] != 'develop' or
                run['event'] != 'push' or run['head_repository']['full_name'] != REPO):
            continue
        if run['conclusion'] != 'success':
            return None
        tag = f"deploy-{sha}-{int(run['id'])}-{int(run['run_attempt'])}"
        release = get('/releases/tags/' + tag)
        if release['tag_name'] != tag or release['draft']:
            raise ValueError('invalid release')
        item, = [a for a in release['assets'] if a['name'] == ASSET]
        url = f'https://github.com/{REPO}/releases/download/{tag}/{ASSET}'
        if item['browser_download_url'] != url or not 0 < item['size'] <= LIMIT:
            raise ValueError('invalid asset')
        return item
    return None


def download(item, dest):
    digest = hashlib.sha256()
    with urlopen(item['browser_download_url'], timeout=45) as src, dest.open('xb') as out:
        if not src.url.startswith('https://'):
            raise ValueError('insecure transport')
        while chunk := src.read(65536):
            if out.tell() + len(chunk) > item['size']:
                raise ValueError('oversized asset')
            out.write(chunk)
            digest.update(chunk)
    if dest.stat().st_size != item['size'] or 'sha256:' + digest.hexdigest() != item['digest']:
        raise ValueError('digest mismatch')


import tarfile

ROOT = Path('/srv/privateworkspace')
LIVE = ROOT / 'current'


def link(name):
    tmp = ROOT / '.switch'
    tmp.unlink(missing_ok=True)
    tmp.symlink_to(name)
    tmp.replace(LIVE)


def prepare(archive):
    old = os.readlink(LIVE)
    new = 'blue' if old != 'blue' else 'green'
    dest = ROOT / new
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(mode=0o755)
    size = 0
    with tarfile.open(archive, 'r:gz') as bundle:
        for i, entry in enumerate(bundle):
            size += entry.size
            if (i > 5000 or size > LIMIT or not (entry.isfile() or entry.isdir())
                    or entry.name.startswith('/') or '..' in Path(entry.name).parts):
                raise ValueError('unsafe archive')
            bundle.extract(entry, dest, filter='data')
    if not (dest / 'index.html').is_file():
        raise ValueError('missing index')
    save('previous', old)
    save('next', new)


def activate():
    link((STATE / 'next').read_text().strip())


def restore():
    link((STATE / 'previous').read_text().strip())
    check()


def check():
    host = os.environ['SITE_HOST']
    def fetch(path):
        return subprocess.check_output([
            'curl', '-fsS', '-m', '10', '--connect-to',
            host + ':443:' + os.environ['SITE_ENDPOINT'], 'https://' + host + path])
    page = fetch('/')
    if page != (LIVE / 'index.html').read_bytes():
        raise RuntimeError('unexpected homepage')
    assets = re.findall(rb'(?:src|href)="(/assets/[^"]+)"', page)
    if not assets or not all(fetch(path.decode()) for path in assets):
        raise RuntimeError('missing assets')


def save(key, value):
    tmp = STATE / 'writing'
    tmp.write_text(value + '\n')
    tmp.replace(STATE / key)


def main():
    pending = STATE / 'pending'
    current = STATE / 'current'
    failed = STATE / 'failed'
    if pending.exists():
        sha = pending.read_text().strip()
        if current.read_text().strip() != sha:
            save('failed', sha)
            restore()
        pending.unlink()
        return
    if sys.argv[1:] == ['--check']:
        check()
        print('healthy', head())
        return
    sha = head()
    if sha == current.read_text().strip():
        return
    if failed.exists() and sha == failed.read_text().strip():
        sys.exit('blocked after rollback: ' + sha)
    item = artifact(sha)
    if item is None:
        print('waiting for CI', sha)
        return
    with tempfile.TemporaryDirectory(dir=STATE) as directory:
        archive = Path(directory) / ASSET
        download(item, archive)
        prepare(archive)
        if head() != sha:
            return
        save('pending', sha)
        try:
            activate()
            check()
            save('current', sha)
        except Exception:
            save('failed', sha)
            restore()
            pending.unlink()
            raise
        pending.unlink()
        print('deployed', sha)


if __name__ == '__main__':
    main()

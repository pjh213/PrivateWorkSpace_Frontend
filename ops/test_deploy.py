import deploy as d
import tempfile, io, tarfile, zipfile, hashlib, sys
from pathlib import Path
from unittest.mock import Mock

with tempfile.TemporaryDirectory() as tmp:
    root = d.STATE = Path(tmp)
    d.save('current', 'old')
    sha = 'a' * 40
    d.head = lambda: sha
    run = dict(path='.github/workflows/ci.yml',head_sha=sha,head_branch='develop',
               event='push',head_repository={'full_name':d.REPO},id=1,run_attempt=1,conclusion='failure')
    tag = f'deploy-{sha}-1-1'
    item = dict(name=d.ASSET,browser_download_url=f'https://github.com/{d.REPO}/releases/download/{tag}/{d.ASSET}',size=1)
    d.get = lambda path: dict(workflow_runs=[run],tag_name=tag,draft=False,assets=[item])
    assert d.artifact(sha) is None
    run['conclusion']='success'
    assert d.artifact(sha) == item
    data=io.BytesIO()
    if d.ASSET=='app.jar':
        d.LIVE=root/'live'
        d.PREVIOUS=root/'prev'
        d.NEXT=root/'next'
        d.restart=Mock()
        with zipfile.ZipFile(data,'w') as jar:
            jar.writestr('META-INF/MANIFEST.MF','test')
        live=d.LIVE
    else:
        d.ROOT=root
        d.LIVE=root/'live'
        d.LIVE.symlink_to('old')
        (root/'old').mkdir()
        live=d.LIVE/'index.html'
        with tarfile.open(fileobj=data,mode='w:gz') as t:
            entry=tarfile.TarInfo('./index.html')
            entry.size=3
            t.addfile(entry,io.BytesIO(b'new'))
    live.write_bytes(b'old')
    raw=data.getvalue()
    def fetch(*args,**kwargs):
        response=io.BytesIO(raw)
        response.url='https://example.com'
        return response
    d.urlopen=fetch
    item.update(size=len(raw),digest='wrong')
    try:
        d.main()
        assert False
    except ValueError as e:
        assert str(e)=='digest mismatch'
    item.update(digest='sha256:'+hashlib.sha256(raw).hexdigest())
    d.check=Mock(side_effect=[RuntimeError('failed'),None,None])
    try:
        d.main()
        assert False
    except RuntimeError as e:
        assert str(e)=='failed'
    assert live.read_bytes()==b'old'
    assert (root/'failed').read_text().strip()==sha
    (root/'failed').unlink()
    d.main()
    assert live.read_bytes()!=b'old' and (root/'current').read_text().strip()==sha
    print('OK',d.REPO)

# develop 자동 배포

PR은 검증만 실행한다. develop에 직접 push하거나 머지하면 검증 후 공개 GitHub 사전 릴리스에 정적 파일을 올린다. 빌드 결과에 비밀값을 포함하지 않는다. develop 쓰기 권한은 운영 배포 권한이므로 리뷰와 필수 검사 verify를 권장한다.

서버가 5분마다 최신 SHA를 조회하고 같은 SHA의 성공한 CI 실행 번호 및 시도 번호로 릴리스를 선택한다. GitHub API의 SHA-256과 크기를 대조하고 전환 전에 최신 SHA를 다시 확인한다. GitHub Actions 성공은 게시까지를 의미한다. 배포 결과는 서버에서 별도로 확인한다.

## 설치 및 확인

Python 3.13 이상과 curl, systemd가 필요하다. 운영자가 검토한 배포 도구만 직접 설치한다. 저장소 변경으로 서버의 배포 도구는 자동 교체되지 않는다.

기존 정적 사이트 폴더를 가리키는 상대 심볼릭 링크 /srv/privateworkspace/current를 만들고 웹 서버의 root를 해당 링크로 지정한다. blue와 green 디렉터리는 배포 전용이다. /etc/pws-deploy.conf에 SITE_HOST(공개 호스트명), SITE_ENDPOINT(내부 IP:포트)를 각각 한 줄씩 지정한다. 로컬 개발 서버는 배포 대상에서 제외한다.

```sh
python3 ops/test_deploy.py
install -m 755 ops/deploy.py /usr/local/sbin/pws-deploy
install -m 644 ops/pws-deploy.* /etc/systemd/system/
install -d -m 700 /var/lib/pws-deploy
# 최초 1회 현재 운영 중인 전체 커밋 SHA를 /var/lib/pws-deploy/current에 기록한다.
systemctl daemon-reload
systemctl enable --now pws-deploy.timer
systemctl start pws-deploy
journalctl -u pws-deploy -n 20
cat /var/lib/pws-deploy/current
```

HTTPS로 index.html과 연결된 정적 리소스를 확인한다. 실패 시 이전 파일로 복구하고 해당 SHA를 차단한다. 서비스가 전환 중 중단되면 다음 실행에서 복구한다. 원인을 해결한 뒤 새 커밋을 배포하거나 타이머를 중지하고 failed 파일을 확인 후 제거해 재시도한다. 긴급 중단은 `systemctl stop pws-deploy.timer`로 예약을 멈추고 진행 중인 작업을 확인한다. 정상 배포를 되돌릴 때는 develop에 revert PR을 머지한다.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Activity,
  HardDrive,
  Clock,
} from "lucide-react";
import { read } from "./api";

export const titles: Record<string, string> = {
  website: "웹사이트 HTTPS",
  api: "로그인 보호 API",
  backend: "Spring Boot",
  database: "웹사이트 DB",
  cloud: "Nextcloud HTTPS",
  cloudDb: "Nextcloud DB",
  redis: "Redis",
  cron: "정기 작업",
  proxy: "HTTPS 프록시",
  dns: "DuckDNS 갱신",
  tls: "인증서 만료 여유",
  deploy: "자동 배포",
  ct100: "CT 100 · 웹",
  ct101: "CT 101 · 프록시",
  ct102: "CT 102 · 파일",
  storage: "외장 SSD 연결",
  rootSpace: "내장 SSD 여유",
  usbSpace: "외장 SSD 여유",
  gap: "점검 공백",
};
export type Sample = {
  at: number;
  checks: Record<string, boolean>;
  root: number;
  usb: number;
  errors?: { app: number; edge: number; files: number } | null;
};
type Change = { at: number; code: string; ok: boolean };
type Report = { samples: Sample[]; changes: Change[]; stale: boolean };
const fmt = new Intl.DateTimeFormat("ko-KR", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Seoul",
});
const date = (at: number) => fmt.format(new Date(at * 1000));
const failed = (sample: Sample) =>
  Object.keys(sample.checks).filter((k) => !sample.checks[k]);
function count(n?: number) {
  return n === undefined || n < 0 ? "미집계" : n + "건";
}
function Space({ name, value }: { name: string; value: number }) {
  return (
    <div className="disk">
      <div className="row">
        <span>
          <HardDrive /> {name}
        </span>
        <b>{value < 0 ? "확인 불가" : value + "%"}</b>
      </div>
      {value >= 0 && (
        <progress max={100} value={value} aria-label={name + " 사용률"} />
      )}
    </div>
  );
}
export function HealthPage() {
  const [changes, showChanges] = useState(false);
  const [limit, setLimit] = useState(12);
  const report = useQuery({
    queryKey: ["health"],
    queryFn: () => read<Report>("admin/health"),
    gcTime: 0,
    staleTime: 0,
    refetchInterval: 60000,
  });
  const data = report.data;
  const now = data?.samples[0];
  const stale = data?.stale || report.isError;
  const issues = now ? failed(now) : [];
  return (
    <div className="health">
      <div className="intro row">
        <div>
          <small>SYSTEM HEALTH</small>
          <h1>서버 상태</h1>
        </div>
        <button disabled={report.isFetching} onClick={() => report.refetch()}>
          <RefreshCw />
          새로고침
        </button>
      </div>
      {!data || !now ? (
        <section className="panel">
          <p role="status">
            {report.isPending
              ? "점검 기록을 불러오는 중…"
              : "점검 기록을 불러오지 못했어요. 잠시 후 다시 시도하세요."}
          </p>
        </section>
      ) : (
        <>
          <div className="health-summary">
            <section
              className={
                "panel pulse " + (issues.length || stale ? "warning" : "")
              }
            >
              <div className="health-title">
                {stale ? (
                  <Clock />
                ) : issues.length ? (
                  <AlertTriangle />
                ) : (
                  <CheckCircle2 />
                )}
                <h2>
                  {stale
                    ? "최신 상태 미확인"
                    : issues.length
                      ? issues.length + "개 항목 확인 필요"
                      : "모든 항목 정상"}
                </h2>
              </div>
              <p>마지막 점검 {date(now.at)} · 한국 시간</p>
              {stale && (
                <p role="alert">
                  새 기록이 없거나 조회에 실패했어요. 아래는 마지막으로 받은
                  결과예요.
                </p>
              )}
              <div className="signals" aria-label="최근 점검 흐름">
                {data.samples
                  .slice(0, 36)
                  .reverse()
                  .map((s) => (
                    <span
                      key={s.at}
                      className={failed(s).length ? "bad" : ""}
                      title={
                        date(s.at) + " · " + (failed(s).length + "개 이상 항목")
                      }
                    />
                  ))}
              </div>
              <p>5분마다 점검 · 최근 {Math.min(36, data.samples.length)}회</p>
            </section>
            <section className="panel storage">
              <h3>저장 공간 사용률</h3>
              <Space name="내장 SSD" value={now.root} />
              <Space name="외장 SSD" value={now.usb} />
            </section>
          </div>
          <section className="panel checks">
            <h3>항목별 점검 결과</h3>
            <div className="check-grid">
              {Object.keys(titles)
                .filter((k) => k in now.checks)
                .sort((a, b) => Number(now.checks[a]) - Number(now.checks[b]))
                .map((k) => (
                  <div className="row" key={k}>
                    <span>{titles[k]}</span>
                    {now.checks[k] ? (
                      <b className="good">
                        <CheckCircle2 /> 정상
                      </b>
                    ) : (
                      <b className="bad">
                        <AlertTriangle /> 확인 필요
                      </b>
                    )}
                  </div>
                ))}
            </div>
            <p>
              SSD 사용률 85% 이상, 인증서 잔여 14일 이하, Nextcloud 정기 작업
              20분 지연 시 확인이 필요해요.
            </p>
          </section>
          <section className="panel health-history">
            <h3>
              <Activity /> 운영 기록
            </h3>
            <div className="history-buttons">
              {["점검 로그", "장애·복구"].map((t, i) => (
                <button
                  key={t}
                  aria-pressed={changes === !!i}
                  onClick={() => {
                    showChanges(!!i);
                    setLimit(12);
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
            {changes ? (
              <>
                <p>
                  최근 30일 중 최대 200건 · 점검 간격이 12분을 넘으면 공백으로
                  표시해요.
                </p>
                {!data.changes.length && <p>기록된 상태 변화가 없어요.</p>}
                {data.changes.slice(0, limit).map((c) => (
                  <div className="history-entry" key={c.at + c.code}>
                    <time>{date(c.at)}</time>
                    <b className={c.ok ? "good" : "bad"}>
                      {c.code === "gap" ? "공백" : c.ok ? "복구" : "이상"}
                    </b>
                    <span>{titles[c.code]}</span>
                  </div>
                ))}
              </>
            ) : (
              <>
                <p>
                  최근 24시간 · 각 점검 직전 5분간 서비스 로그에서 감지한 오류
                  신호 수예요. 점검 결과와 별도로 집계해요.
                </p>
                {data.samples.slice(0, limit).map((s) => (
                  <div className="history-entry" key={s.at}>
                    <time>{date(s.at)}</time>
                    <b className={failed(s).length ? "bad" : "good"}>
                      {failed(s).length ? "이상" : "정상"}
                    </b>
                    <span>
                      {failed(s)
                        .map((k) => titles[k])
                        .join(" · ")}
                      {failed(s).length > 0 && <br />}웹 {count(s.errors?.app)}{" "}
                      · 프록시 {count(s.errors?.edge)} · 파일{" "}
                      {count(s.errors?.files)}
                    </span>
                  </div>
                ))}
              </>
            )}
            {limit < (changes ? data.changes : data.samples).length && (
              <button onClick={() => setLimit(limit + 24)}>더 보기</button>
            )}
          </section>
        </>
      )}
    </div>
  );
}

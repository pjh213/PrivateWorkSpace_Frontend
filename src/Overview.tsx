import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  CircleAlert,
  Download,
  FileImage,
  FileText,
  Folder,
  HardDrive,
  Link2,
} from "lucide-react";
import { ApiError, read } from "./api";
import { titles, type Sample } from "./HealthPage";

type Appointment = {
  title: string;
  start: string;
  end: string;
  allDay: boolean;
};
type Agenda = { items: Appointment[]; more: boolean };
type Recent = { name: string; path: string; modified: number };
type Summary = { latest: Sample; stale: boolean };

const koreanTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
});
const modifiedTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "numeric",
  day: "numeric",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
});

function usePreview<T>(path: string) {
  return useQuery({
    queryKey: ["overview", path],
    queryFn: ({ signal }) => read<T>(path, { signal }),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 60000,
  });
}
function Heading({
  href,
  icon: Icon,
  title,
}: {
  href: string;
  icon: typeof Folder;
  title: string;
}) {
  return (
    <h3>
      <a href={href}>
        <i>
          <Icon />
        </i>
        {title}
        <ArrowUpRight />
      </a>
    </h3>
  );
}
function Connection({
  error,
  calendar = false,
  retry,
}: {
  error: Error;
  calendar?: boolean;
  retry: () => void;
}) {
  const link = error instanceof ApiError && error.status === 428;
  return (
    <div className="overview-empty">
      <span>
        {link
          ? calendar
            ? "Google 기본 캘린더의 일정을 확인하세요."
            : "내 계정에서 최근에 수정한 파일을 확인하세요."
          : "정보를 불러오지 못했어요."}
      </span>
      {link ? (
        <a href={calendar ? "#calendar" : "#files"}>
          <Link2 />
          {calendar ? "캘린더 연결" : "Nextcloud 연결"}
        </a>
      ) : (
        <button onClick={retry}>다시 시도</button>
      )}
    </div>
  );
}
function Today() {
  const query = usePreview<Agenda>("calendar/today");
  return (
    <section className="panel glance today-glance">
      <Heading href="#calendar" icon={CalendarDays} title="오늘의 일정" />
      {query.isPending ? (
        <p>일정 확인 중…</p>
      ) : query.error ? (
        <Connection
          calendar
          error={query.error}
          retry={() => query.refetch()}
        />
      ) : !query.data.items.length ? (
        <div className="overview-empty">
          오늘은 등록된 일정이 없어요.<a href="#calendar">캘린더 열기</a>
        </div>
      ) : (
        <>
          {query.data.items.map((event, i) => {
            const time = event.allDay
              ? "종일"
              : event.start.slice(11, 16) + " – " + event.end.slice(11, 16);
            const spans =
              !event.allDay &&
              event.start.slice(0, 10) !== event.end.slice(0, 10);
            return (
              <a className="glance-line" href="#calendar" key={i}>
                <span className="glance-time">{spans ? "여러 날" : time}</span>
                <span className="clip" title={event.title}>
                  {event.title || "(제목 없음)"}
                </span>
              </a>
            );
          })}
          {query.data.more && (
            <a className="overview-more" href="#calendar">
              오늘 일정 전체 보기
            </a>
          )}
        </>
      )}
    </section>
  );
}
function RecentFiles() {
  const query = usePreview<Recent[]>("files/recent");
  return (
    <section className="panel glance recent-glance">
      <Heading href="#files" icon={Folder} title="최근 파일" />
      {query.isPending ? (
        <p>파일 확인 중…</p>
      ) : query.error ? (
        <Connection error={query.error} retry={() => query.refetch()} />
      ) : !query.data.length ? (
        <div className="overview-empty">
          최근에 수정한 파일이 없어요.<a href="#files">파일 열기</a>
        </div>
      ) : (
        query.data.map((f) => (
          <a
            key={f.path}
            className="glance-line"
            href={"/api/files/download?path=" + encodeURIComponent(f.path)}
            download={f.name}
            aria-label={f.path + " 다운로드"}
            title={f.path}
          >
            {/\.(png|jpe?g|gif|webp|heic)$/i.test(f.name) ? (
              <FileImage />
            ) : (
              <FileText />
            )}
            <span className="clip">{f.name}</span>
            <time>{modifiedTime.format(f.modified)}</time>
            <Download />
          </a>
        ))
      )}
    </section>
  );
}
function Meter({ label, value }: { label: string; value: number }) {
  return (
    <div className="overview-meter">
      <span>{label}</span>
      <div>
        {value >= 0 && (
          <span
            className={value >= 85 ? "warn" : ""}
            style={{ width: value + "%" }}
          />
        )}
      </div>
      <b>{value < 0 ? "미확인" : value + "%"}</b>
    </div>
  );
}
function Server() {
  const query = usePreview<Summary>("admin/health/summary");
  const latest = query.data?.latest;
  const failed = latest
    ? Object.keys(latest.checks).filter((k) => !latest.checks[k])
    : [];
  const stale = query.isError || query.data?.stale;
  const unavailable = (
    <p>
      {query.isPending
        ? "점검 결과 확인 중…"
        : "점검 결과를 불러오지 못했어요."}
    </p>
  );
  return (
    <>
      <section className="panel glance status-glance">
        <Heading href="#health" icon={Activity} title="서버 상태" />
        {!latest ? (
          unavailable
        ) : (
          <>
            <div className="row">
              {stale || failed.length ? (
                <strong className="attention">
                  <CircleAlert />
                  {stale
                    ? "최신 상태 미확인"
                    : failed.length + "개 항목 확인 필요"}
                </strong>
              ) : (
                <strong>
                  <CheckCircle2 />
                  {Object.keys(latest.checks).length}개 항목 정상
                </strong>
              )}
              <time>
                {stale
                  ? modifiedTime.format(latest.at * 1000)
                  : koreanTime.format(latest.at * 1000)}{" "}
                점검
              </time>
            </div>
            <div className="glance-signals" aria-hidden>
              {Object.entries(latest.checks).map(([key, ok]) => (
                <i
                  className={stale ? "unknown" : ok ? "" : "warn"}
                  title={titles[key]}
                  key={key}
                />
              ))}
            </div>
            {failed.length > 0 && !stale && (
              <p>{failed.map((k) => titles[k]).join(" · ")}</p>
            )}
          </>
        )}
      </section>
      <section className="panel glance disk-glance">
        <Heading href="#health" icon={HardDrive} title="저장 공간 사용량" />
        {!latest ? (
          unavailable
        ) : (
          <>
            <Meter label="내장 SSD" value={latest.root} />
            <Meter label="외장 SSD" value={latest.usb} />
            {stale && <p>마지막 점검 기준 · 최신 상태 미확인</p>}
          </>
        )}
      </section>
    </>
  );
}
export function Overview({
  owner,
  canCalendar,
  canRead,
}: {
  owner: boolean;
  canCalendar: boolean;
  canRead: boolean;
}) {
  if (!owner && !canCalendar && !canRead) return null;
  return (
    <div
      className={
        "overview-grid" +
        (owner || (canCalendar && canRead) ? "" : " member-overview")
      }
    >
      {owner && <Server />}
      {canCalendar && <Today />}
      {canRead && <RecentFiles />}
    </div>
  );
}

import * as holidays from "@hyunbinseo/holidays-kr/all";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Plus,
  RefreshCw,
  Pencil,
  Trash2,
} from "lucide-react";
import { ApiError, change, read } from "./api";

type Draft = {
  title: string;
  location: string;
  start: string;
  end: string;
  allDay: boolean;
};
type Item = Draft & {
  id: string;
  etag: string;
  recurring: boolean;
  readOnly: boolean;
};
type Page = { items: Item[]; next: string };

const holidayYears: Partial<Record<string, Record<string, readonly string[]>>> =
  holidays;
const characters = new Intl.Segmenter("ko", { granularity: "grapheme" });
function shortTitle(title: string) {
  let label = "";
  let length = 0;
  for (const { segment } of characters.segment(title || "(제목 없음)")) {
    if (++length > 8) break;
    label += segment;
  }
  return label;
}

const messages: Record<string, string> = {
  "calendar-mismatch":
    "웹사이트에 로그인한 Google 계정과 같은 계정으로 승인해 주세요.",
  "calendar-cancelled": "Google 캘린더 승인을 취소했어요.",
  "calendar-expired": "승인 요청이 만료됐어요. 다시 연결해 주세요.",
  "calendar-scope": "일정 관리 권한에 동의해야 연결할 수 있어요.",
  "calendar-failed": "Google 인증을 마치지 못했어요. 다시 연결해 주세요.",
};
function errorText(error: unknown) {
  if (error instanceof ApiError) {
    const errors: Record<number, string> = {
      409: "일정이 다른 곳에서 변경됐어요. 새로고침한 뒤 다시 확인하세요.",
      424: "Google Calendar API 사용 설정과 일정 권한을 확인하세요.",
      428: "캘린더 연결이 만료됐어요. 다시 연결하세요.",
      429: "Google 요청 한도에 도달했어요. 잠시 후 다시 시도하세요.",
      502: "Google에 연결할 수 없어요. 새로고침해 반영 여부를 확인하세요.",
    };
    return errors[error.status] ?? error.message;
  }
  return "캘린더를 불러올 수 없어요.";
}
async function events(month: string, signal: AbortSignal) {
  const items: Item[] = [];
  let page = "";
  do {
    const result: Page = await read<Page>(
      "calendar/events?" + new URLSearchParams({ month, page }),
      { signal },
    );
    items.push(...result.items);
    page = result.next;
  } while (page);
  return items;
}
function covers(item: Item, day: string) {
  return (
    item.start.slice(0, 10) <= day &&
    (item.allDay ? item.end >= day : item.end > day + "T00:00:00")
  );
}
function duration(item: Item) {
  const same = item.start.slice(0, 10) === item.end.slice(0, 10);
  if (item.allDay)
    return same ? "종일" : item.start + " ~ " + item.end + " · 종일";
  const display = (value: string) =>
    same ? value.slice(11, 16) : value.slice(5, 16).replace("T", " ");
  return display(item.start) + " – " + display(item.end);
}
async function save(item: Item, draft?: Draft) {
  const csrf = await read<{ headerName: string; token: string }>("auth/csrf");
  await read("calendar/events/" + encodeURIComponent(item.id), {
    method: draft ? "PUT" : "DELETE",
    headers: {
      [csrf.headerName]: csrf.token,
      "If-Match": item.etag,
      "Content-Type": "application/json",
    },
    body: draft ? JSON.stringify(draft) : undefined,
  });
}

function Editor({
  day,
  item,
  close,
  done,
}: {
  day: string;
  item?: Item;
  close: () => void;
  done: (day: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, set] = useState<Draft>(() => ({
    title: item?.title ?? "",
    location: item?.location ?? "",
    start: item?.start ?? day + "T09:00",
    end: item?.end ?? day + "T10:00",
    allDay: item?.allDay ?? false,
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      className="calendar-editor"
      ref={dialog}
      onCancel={(e) => {
        if (busy) e.preventDefault();
        else close();
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            !draft.title.trim() ||
            draft.start > draft.end ||
            (!draft.allDay &&
              new Date(draft.start + "Z").getTime() >=
                new Date(draft.end + "Z").getTime())
          ) {
            setError("제목과 시작·종료 시간을 확인하세요.");
            return;
          }
          setBusy(true);
          try {
            if (item) await save(item, draft);
            else await change("calendar/events", "POST", draft);
            done(draft.start.slice(0, 10));
          } catch (e) {
            setError(errorText(e));
            setBusy(false);
          }
        }}
      >
        <h2>{item ? "일정 수정" : "새 일정"}</h2>
        <p>
          Google 기본 캘린더 · 한국 시간
          {item?.recurring ? " · 이번 일정만 수정" : ""}
        </p>
        <label>
          제목
          <input
            required
            autoFocus
            maxLength={512}
            value={draft.title}
            onChange={(e) => set({ ...draft, title: e.target.value })}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={draft.allDay}
            onChange={(e) => {
              const allDay = e.target.checked;
              set({
                ...draft,
                allDay,
                start: draft.start.slice(0, 10) + (allDay ? "" : "T09:00"),
                end: draft.end.slice(0, 10) + (allDay ? "" : "T10:00"),
              });
            }}
          />{" "}
          종일
        </label>
        {(["start", "end"] as const).map((key) => (
          <label key={key}>
            {key === "start" ? "시작" : "종료"}
            <input
              type={draft.allDay ? "date" : "datetime-local"}
              step={1}
              required
              value={draft[key]}
              onChange={(e) => set({ ...draft, [key]: e.target.value })}
            />
          </label>
        ))}
        <label>
          장소
          <input
            maxLength={1024}
            value={draft.location}
            onChange={(e) => set({ ...draft, location: e.target.value })}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button disabled={busy} type="button" onClick={close}>
            취소
          </button>
          <button disabled={busy} className="primary">
            저장
          </button>
        </footer>
      </form>
    </dialog>
  );
}

export function CalendarPage({ hash }: { hash: string }) {
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const [day, select] = useState(today);
  const [editor, edit] = useState<{ item?: Item } | null>(null);
  const [error, report] = useState(messages[hash.slice(1)] ?? "");
  const [busy, wait] = useState(false);
  const month = day.slice(0, 7);
  const [year, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(year, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const move = (offset: number) =>
    select(
      new Date(Date.UTC(year, m - 1 + offset, 1)).toISOString().slice(0, 10),
    );
  const status = useQuery({
    queryKey: ["calendar-status"],
    queryFn: () => read<boolean>("calendar/status"),
    gcTime: 0,
    staleTime: 0,
  });
  const list = useQuery({
    queryKey: ["events", month],
    queryFn: ({ signal }) => events(month, signal),
    enabled: status.data === true,
    gcTime: 0,
    staleTime: 0,
    refetchInterval: 60000,
  });
  const calendar = holidayYears["y" + year];
  const holidayName = (date: string) =>
    calendar?.[date]?.join(" · ").replace(/^1월 1일$/, "신정");
  const entries = status.data ? (list.data ?? []) : [];
  const selected = entries.filter((item) => covers(item, day));
  const expired = list.error instanceof ApiError && list.error.status === 428;
  const connected = status.data && !expired;
  async function run(action: () => Promise<void>) {
    wait(true);
    report("");
    try {
      await action();
    } catch (e) {
      report(errorText(e));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="intro row">
        <div>
          <small>GOOGLE CALENDAR</small>
          <h1>캘린더</h1>
        </div>
        {connected && (
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                if (
                  !window.confirm(
                    "모든 기기에서 캘린더 연결을 해제할까요? 다시 사용하려면 승인이 필요해요.",
                  )
                )
                  return;
                await change("calendar/disconnect", "POST");
                await status.refetch();
              })
            }
          >
            연결 해제
          </button>
        )}
      </div>
      {error && (
        <p className="calendar-error" role="alert">
          {error}
        </p>
      )}
      {status.isPending ? (
        <p>연결 확인 중…</p>
      ) : status.error ? (
        <p role="alert">{errorText(status.error)}</p>
      ) : !connected ? (
        <section className="panel connect-calendar">
          <i className="icon">
            <CalendarDays />
          </i>
          <h2>Google 캘린더 연결</h2>
          <p>
            {expired ? "연결이 만료됐어요. " : ""}로그인한 Google 계정의 기본
            캘린더를 관리해요. 삼성 캘린더에서도 같은 Google 계정을 선택해
            일정을 저장하세요. 연결 정보는 서버에 암호화해 저장하고 다음 Google
            로그인 때 자동으로 연결해요.
          </p>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const url = await change<string>("calendar/connect", "POST");
                location.assign(url);
              })
            }
          >
            Google 계정으로 연결
          </button>
        </section>
      ) : null}
      <div className="calendar-layout">
        <section className="panel month">
          <div className="row">
            <h2>
              {year}년 {m}월
            </h2>
            <div>
              <button aria-label="이전 달" onClick={() => move(-1)}>
                <ChevronLeft />
              </button>
              <button onClick={() => select(today)}>오늘</button>
              <button aria-label="다음 달" onClick={() => move(1)}>
                <ChevronRight />
              </button>
            </div>
          </div>
          <div className="date-grid">
            {[..."일월화수목금토"].map((d) => (
              <span key={d}>{d}</span>
            ))}
            {Array.from({ length: first }, (_, i) => (
              <div key={i} />
            ))}
            {Array.from({ length: days }, (_, i) => {
              const date = month + "-" + String(i + 1).padStart(2, "0");
              const items = connected
                ? entries.filter((e) => covers(e, date))
                : [];
              const preview = items.slice(0, 3);
              const holiday = holidayName(date);
              const label = [
                date,
                holiday,
                "일정 " + items.length + "개",
                ...preview.map((item) => item.title || "(제목 없음)"),
              ]
                .filter(Boolean)
                .join(" ");
              return (
                <button
                  key={date}
                  aria-label={label}
                  title={label}
                  data-holiday={holiday || undefined}
                  aria-pressed={date === day}
                  aria-current={date === today ? "date" : undefined}
                  onClick={() => select(date)}
                >
                  <span className="day-number">
                    {i + 1}
                    {items.length > 3 && <small>+{items.length - 3}</small>}
                  </span>
                  {holiday && (
                    <span className="holiday-name">
                      {holiday
                        .replace(/^대체공휴일\(.*\)$/, "대체휴일")
                        .replace(/^(설날|추석) (전날|다음 날)$/, "$1 연휴")}
                    </span>
                  )}
                  {preview.map((item) => (
                    <span
                      key={item.id}
                      className="event-band"
                      data-all-day={item.allDay}
                    >
                      {shortTitle(item.title)}
                    </span>
                  ))}
                </button>
              );
            })}
          </div>
          <div className="row">
            <p>
              한국 시간 ·{" "}
              {calendar ? "대한민국 공휴일" : "해당 연도 공휴일 정보 없음"}
            </p>
            {connected && (
              <button
                aria-label="일정 새로고침"
                disabled={list.isFetching}
                onClick={() => {
                  report("");
                  void list.refetch();
                }}
              >
                <RefreshCw />
                새로고침
              </button>
            )}
          </div>
        </section>
        <section className="panel agenda">
          <div className="row">
            <h3>
              {m}월 {Number(day.slice(-2))}일
            </h3>
            {connected && (
              <button
                disabled={busy}
                className="primary"
                onClick={() => edit({})}
              >
                <Plus />
                일정 추가
              </button>
            )}
          </div>
          {holidayName(day) && (
            <strong className="holiday-name">{holidayName(day)}</strong>
          )}
          {!connected ? null : list.error ? (
            <p role="alert">{errorText(list.error)}</p>
          ) : list.isPending ? (
            <p>일정 조회 중…</p>
          ) : !selected.length ? (
            <p>등록된 일정이 없어요.</p>
          ) : (
            selected.map((item) => (
              <article key={item.id}>
                <strong>
                  {duration(item)}
                  {item.recurring ? " · 반복" : ""}
                </strong>
                <h3>{item.title || "(제목 없음)"}</h3>
                {item.location && (
                  <p>
                    <MapPin /> {item.location}
                  </p>
                )}
                {item.readOnly ? (
                  <p>읽기 전용</p>
                ) : (
                  <div>
                    <button disabled={busy} onClick={() => edit({ item })}>
                      <Pencil />
                      수정
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (
                          confirm(
                            (item.title || "이 일정") +
                              (item.recurring ? "의 이번 일정만" : "을") +
                              " 삭제할까요?",
                          )
                        )
                          void run(async () => {
                            await save(item);
                            await list.refetch();
                          });
                      }}
                    >
                      <Trash2 />
                      삭제
                    </button>
                  </div>
                )}
              </article>
            ))
          )}
        </section>
      </div>
      {editor && connected && (
        <Editor
          day={day}
          item={editor.item}
          close={() => edit(null)}
          done={(next) => {
            edit(null);
            report("");
            select(next);
            if (next.startsWith(month)) void list.refetch();
          }}
        />
      )}
    </>
  );
}

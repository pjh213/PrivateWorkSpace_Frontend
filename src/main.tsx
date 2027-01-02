import { createRoot } from "react-dom/client";
import { useState, useEffect } from "react";
import {
  QueryClientProvider,
  useQuery,
  useMutation,
} from "@tanstack/react-query";
import {
  Activity,
  CalendarDays,
  Folder,
  Layers,
  LayoutDashboard,
  Users,
  LogOut,
  ArrowUpRight,
  ShieldCheck,
  RefreshCw,
  Copy,
  Check,
  LockKeyhole,
  KeyRound,
} from "lucide-react";
import "@fontsource-variable/noto-sans-kr";
import "./style.css";
import {
  ApiError,
  client,
  session,
  change,
  membersQuery,
  labels,
  type Role,
  type Permission,
} from "./api";
import { Sky } from "./Sky";
import { Overview } from "./Overview";
import { HealthPage } from "./HealthPage";
import { CalendarPage } from "./CalendarPage";
import { FilesPage } from "./FilesPage";
import { Devices } from "./Devices";
import { UsersPage } from "./UsersPage";

function Brand() {
  return (
    <div className="brand">
      <i>
        <Layers />
      </i>
      Private Workspace
    </div>
  );
}

function Login({ error }: { error: Error }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const id = location.hash.match(/^#pending=([0-9a-f-]{36})$/i)?.[1];
  const denied =
    location.hash === "#denied" ||
    (error instanceof ApiError && error.status === 403);
  const down =
    location.hash === "#unavailable" ||
    !(error instanceof ApiError) ||
    ![401, 403].includes(error.status);
  return (
    <main className="login">
      <div className="login-card">
        <div className="cover">
          <Sky />
          <Brand />
          <div className="cover-text">
            <small>PRIVATE WORKSPACE</small>
            <h1>
              나만의 공간에
              <br />
              접속하세요.
            </h1>
          </div>
        </div>
        <section>
          <i className="icon">
            <LockKeyhole />
          </i>
          <h2>
            {id
              ? "승인 대기 중"
              : denied
                ? "접근이 제한됐어요"
                : down
                  ? "서버 연결 확인"
                  : "로그인"}
          </h2>
          <p>
            {id
              ? "아래 신청 ID를 소유자에게 전달하고 승인 후 다시 로그인하세요."
              : denied
                ? "다른 계정으로 로그인하거나 소유자에게 문의하세요."
                : down
                  ? "백엔드와의 연결을 확인한 후 다시 시도하세요."
                  : "Google 계정으로 로그인해 주세요. 처음 방문하면 소유자의 승인이 필요해요."}
          </p>
          {id && (
            <>
              <button
                className="copy"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(id);
                    setCopied(true);
                  } catch {
                    setFailed(true);
                  }
                }}
              >
                {id}
                {copied ? <Check /> : <Copy />}
              </button>
              {failed && <p>신청 ID를 직접 복사해 주세요.</p>}
            </>
          )}
          {down ? (
            <button className="primary" onClick={() => location.replace("/")}>
              다시 시도
            </button>
          ) : (
            <a className="google" href="/oauth2/authorization/google">
              <KeyRound />
              Google로 로그인
              <ArrowUpRight />
            </a>
          )}
        </section>
      </div>
    </main>
  );
}

function Summary({ open }: { open: () => void }) {
  const users = useQuery(membersQuery);
  return (
    <button className="summary panel" onClick={open}>
      <div className="row">
        <i className="icon">
          <Users />
        </i>
        <ArrowUpRight />
      </div>
      <h3>회원 관리</h3>
      {users.data ? (
        <div className="metrics">
          {(["PENDING", "ACTIVE", "BLOCKED"] as const).map((s, i) => (
            <div key={s}>
              <span>{["승인 대기", "활성", "차단"][i]}</span>
              <b>{users.data.filter((u) => u.status === s).length}</b>
            </div>
          ))}
        </div>
      ) : (
        <p>
          {users.isError
            ? "회원 정보를 불러오지 못했어요."
            : "회원 정보 확인 중…"}
        </p>
      )}
    </button>
  );
}

function Workspace({ role, grants }: { role: Role; grants: Permission[] }) {
  const owner = role === "OWNER";
  const [hash, setHash] = useState(location.hash);
  const hasFiles = grants.some((g) => g.startsWith("FILE_"));
  const files = hasFiles && hash === "#files";
  const canCalendar = owner || grants.includes("CALENDAR");
  const calendar = canCalendar && hash.startsWith("#calendar");
  const health = owner && hash === "#health";
  const admin = owner && hash === "#users";
  useEffect(() => {
    const navigate = () => setHash(location.hash);
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);
  const logout = useMutation({
    mutationFn: () => change("auth/logout", "POST"),
    onSuccess: () => {
      client.clear();
      location.replace("/");
    },
  });
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);
  const today = new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "full",
    timeZone: "Asia/Seoul",
  }).format(now);
  return (
    <div className="shell">
      <header>
        <div className="wrap">
          <Brand />
          <nav>
            <a
              aria-current={
                !admin && !files && !calendar && !health ? "page" : undefined
              }
              href="#home"
            >
              <LayoutDashboard />
              대시보드
            </a>
            {canCalendar ? (
              <a aria-current={calendar ? "page" : undefined} href="#calendar">
                <CalendarDays />
                캘린더
              </a>
            ) : null}
            {hasFiles && (
              <a aria-current={files ? "page" : undefined} href="#files">
                <Folder />
                파일
              </a>
            )}
            {owner && (
              <a aria-current={health ? "page" : undefined} href="#health">
                <Activity />
                서버 상태
              </a>
            )}
            {owner && (
              <a aria-current={admin ? "page" : undefined} href="#users">
                <Users />
                회원 관리
              </a>
            )}
          </nav>
          <div className="profile">
            <span>
              <ShieldCheck />
              {owner ? "소유자" : "회원"}
            </span>
            <button
              aria-label="로그아웃"
              title="로그아웃"
              disabled={logout.isPending}
              onClick={() => logout.mutate()}
            >
              <LogOut />
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {logout.error && <p role="alert">{logout.error.message}</p>}
        {health ? (
          <HealthPage />
        ) : calendar ? (
          <CalendarPage hash={hash} />
        ) : files ? (
          <FilesPage grants={grants} key={grants.join(",")} />
        ) : admin ? (
          <UsersPage />
        ) : (
          <>
            <div className="intro row">
              <div>
                <small>OVERVIEW</small>
                <h1>대시보드</h1>
              </div>
              <span>{today}</span>
            </div>
            <Overview
              owner={owner}
              canCalendar={canCalendar}
              canRead={grants.includes("FILE_READ")}
            />
            <div className="dashboard">
              <Devices grants={grants} />
              {owner ? (
                <Summary open={() => (location.hash = "users")} />
              ) : (
                <section className="panel">
                  <i className="icon">
                    <ShieldCheck />
                  </i>
                  <h3>회원 계정</h3>
                  <p>기능을 추가하려면 소유자에게 권한을 요청하세요.</p>
                </section>
              )}
            </div>
            <section className="panel grants">
              <div className="row">
                <h3>내 접근 권한</h3>
                <button
                  onClick={() =>
                    client.invalidateQueries({ queryKey: ["session"] })
                  }
                >
                  <RefreshCw />
                  새로고침
                </button>
              </div>
              {grants.length ? (
                <div className="chips">
                  {grants.map((p) => (
                    <span key={p}>
                      <Check />
                      {labels[p] ?? p}
                    </span>
                  ))}
                </div>
              ) : (
                <p>현재 부여된 권한이 없어요.</p>
              )}
              {grants.some((p) => p.startsWith("FILE_")) && (
                <a href="#files">
                  <Folder />내 파일 열기
                  <ArrowUpRight />
                </a>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

function App() {
  const auth = useQuery({
    queryKey: ["session"],
    queryFn: session,
    refetchOnWindowFocus: "always",
  });
  if (auth.isPending)
    return (
      <main className="login">
        <p>로그인 상태를 확인하고 있어요…</p>
      </main>
    );
  if (auth.error) return <Login error={auth.error} />;
  return <Workspace {...auth.data} />;
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
);

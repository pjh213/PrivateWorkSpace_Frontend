import { useState, useRef, useEffect } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Search, RefreshCw, Users, ChevronRight, X, Check } from "lucide-react";
import {
  change,
  membersQuery,
  client,
  labels,
  permissions,
  ApiError,
  type Permission,
  type Member,
} from "./api";

const statusText = { PENDING: "승인 대기", ACTIVE: "활성", BLOCKED: "차단" };
const created = (user: Member) =>
  new Date(user.createdAt).toLocaleDateString("ko-KR");
function Editor({ user, close }: { user: Member; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState(user.permissions);
  const [login, setLogin] = useState("");
  const [name, setName] = useState(user.displayName ?? "");
  const displayName = name.trim();
  const canAssign =
    !user.cloudId && user.quotaGb == null && user.status !== "ACTIVE";
  const validLogin = !login || /^[a-z][a-z0-9_-]{2,31}$/.test(login);
  const validName = displayName
    ? !/[\p{C}\p{Zl}\p{Zp}]/u.test(displayName)
    : !user.displayName;
  const [quota, setQuota] = useState(String(user.quotaGb ?? 5));
  const quotaGb = Number(quota);
  const valid = Number.isInteger(quotaGb) && quotaGb >= 1 && quotaGb <= 10240;
  const [blocking, setBlocking] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const update = useMutation({
    mutationFn: (
      value:
        | { permissions: Permission[]; quotaGb?: number }
        | { status: "ACTIVE" | "BLOCKED"; quotaGb?: number },
    ) =>
      change<Member>(
        "admin/users/" +
          user.id +
          ("/" + ("status" in value ? "status" : "permissions")),
        "PUT",
        "status" in value && value.status === "BLOCKED"
          ? value
          : {
              ...value,
              ...(canAssign && login && { cloudId: login }),
              ...(displayName &&
                displayName !== user.displayName && { displayName }),
            },
      ),
    onSuccess: (updated) => {
      client.setQueryData<Member[]>(membersQuery.queryKey, (list) =>
        list?.map((u) => (u.id === updated.id ? updated : u)),
      );
      void client.invalidateQueries({ queryKey: membersQuery.queryKey });
      close();
    },
  });
  const active = user.status === "ACTIVE";
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!update.isPending) close();
      }}
      aria-labelledby="editor-title"
    >
      <div className="row">
        <h2 id="editor-title">
          {blocking ? "회원 차단" : active ? "권한 편집" : "회원 승인"}
        </h2>
        <button disabled={update.isPending} onClick={close} aria-label="닫기">
          <X />
        </button>
      </div>
      <code>신청 ID · {user.id}</code>
      {!blocking && (
        <div className="member-identity">
          <label>
            회원 표시 이름
            <input
              value={name}
              maxLength={60}
              aria-invalid={!validName}
              onChange={(e) => setName(e.target.value)}
              disabled={update.isPending}
              placeholder="예: 여름"
            />
          </label>
          <small>
            {validName
              ? "Nextcloud 공유 화면에도 보이는 이름이에요."
              : "표시 이름을 확인해 주세요."}
          </small>
          {canAssign ? (
            <>
              <label>
                Nextcloud 로그인 ID
                <input
                  autoCapitalize="none"
                  autoComplete="off"
                  maxLength={32}
                  aria-invalid={!validLogin}
                  value={login}
                  onChange={(e) => setLogin(e.target.value)}
                  placeholder="예: summer01"
                  disabled={update.isPending}
                />
              </label>
              <small>
                {validLogin
                  ? "비우면 자동 생성돼요. 계정 생성 후에는 변경할 수 없어요."
                  : "영문 소문자로 시작하는 3~32자 ID를 입력하세요. 숫자, -와 _도 쓸 수 있어요."}
              </small>
            </>
          ) : (
            user.cloudId && (
              <label>
                Nextcloud 로그인 ID
                <input readOnly value={user.cloudId} />
              </label>
            )
          )}
        </div>
      )}
      {user.disablePending && (
        <div role="alert" className="sync-warning">
          사이트는 차단됐지만 Nextcloud 차단이 완료되지 않았어요.
          <button
            disabled={update.isPending}
            onClick={() => update.mutate({ status: "BLOCKED" })}
          >
            차단 재시도
          </button>
        </div>
      )}
      {!blocking && (!active || user.quotaGb != null) && (
        <div className="quota-edit">
          <label htmlFor="quota">Nextcloud 저장 공간 (GB)</label>
          <input
            id="quota"
            type="number"
            inputMode="numeric"
            min={1}
            max={10240}
            step={1}
            value={quota}
            aria-invalid={!valid}
            disabled={update.isPending}
            onChange={(e) => setQuota(e.target.value)}
          />
          <small>
            {valid
              ? "회원 한 명이 사용할 수 있는 최대 용량이에요."
              : "1~10,240 사이의 정수를 입력하세요."}
          </small>
        </div>
      )}
      {blocking ? (
        <p>
          사이트 권한을 회수하고 자동 생성된 Nextcloud 계정도 비활성화할까요?
          파일은 유지돼요.
        </p>
      ) : active ? (
        <fieldset disabled={update.isPending}>
          <legend>허용할 기능</legend>
          {permissions.map((p) => (
            <label key={p}>
              {labels[p]}
              <input
                type="checkbox"
                checked={selected.includes(p)}
                onChange={(e) =>
                  setSelected(
                    e.target.checked
                      ? [...selected, p]
                      : selected.filter((v) => v !== p),
                  )
                }
              />
            </label>
          ))}
          <p>
            파일 권한은 이 웹사이트에만 적용돼요. Nextcloud 직접 로그인까지
            막으려면 회원을 차단하세요. 삭제와 공유 화면에는 조회 권한도
            필요해요. 컴퓨터 켜기는 상태 조회와 별개로 허용돼요.
          </p>
        </fieldset>
      ) : (
        <p>
          신청자에게 받은 ID와 일치하는지 확인하세요. 승인하면 Nextcloud 계정을
          생성하거나 다시 활성화하고 파일 조회·업로드·삭제와 본인 캘린더를
          허용해요.
        </p>
      )}
      {update.error && (
        <p role="alert">
          {canAssign &&
          update.error instanceof ApiError &&
          update.error.status === 409
            ? "사용 중이거나 이미 배정된 ID예요. 회원 정보를 확인해 주세요."
            : update.error.message}
        </p>
      )}
      <footer>
        {blocking ? (
          <>
            <button
              disabled={update.isPending}
              onClick={() => setBlocking(false)}
            >
              취소
            </button>
            <button
              disabled={update.isPending}
              className="danger"
              onClick={() => update.mutate({ status: "BLOCKED" })}
            >
              차단 확인
            </button>
          </>
        ) : (
          <>
            {user.status !== "BLOCKED" && (
              <button
                className="warn"
                disabled={update.isPending}
                onClick={() => setBlocking(true)}
              >
                차단
              </button>
            )}
            <button
              className="primary"
              disabled={update.isPending || !valid || !validLogin || !validName}
              onClick={() =>
                update.mutate(
                  active
                    ? {
                        permissions: selected,
                        quotaGb: user.quotaGb == null ? undefined : quotaGb,
                      }
                    : { status: "ACTIVE", quotaGb },
                )
              }
            >
              <Check />
              {active
                ? "권한 저장"
                : user.status === "BLOCKED"
                  ? "다시 승인"
                  : "승인"}
            </button>
          </>
        )}
      </footer>
    </dialog>
  );
}

export function UsersPage() {
  const query = useQuery(membersQuery);
  const [filter, setFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Member>();
  const list = (query.data ?? []).filter(
    (u) =>
      (filter === "ALL" || filter === u.status) &&
      [u.id, u.cloudId, u.displayName].some((v) =>
        v?.toLowerCase().includes(search.trim().toLowerCase()),
      ),
  );
  return (
    <>
      <div className="intro row">
        <div>
          <small>ACCESS CONTROL</small>
          <h1>회원 관리</h1>
        </div>
        <button disabled={query.isFetching} onClick={() => query.refetch()}>
          <RefreshCw />
          새로고침
        </button>
      </div>
      {query.data
        ?.filter((u) => u.disablePending)
        .map((u) => (
          <div key={u.id} className="sync-warning" role="alert">
            Nextcloud 차단이 완료되지 않았어요.{" "}
            <button onClick={() => setEditing(u)}>
              차단 재시도 · {u.id.slice(0, 8)}
            </button>
          </div>
        ))}
      <section className="panel members">
        <div className="row filters">
          <div>
            {Object.entries({ ALL: "전체", ...statusText }).map(([k, v]) => (
              <button
                key={k}
                aria-pressed={filter === k}
                onClick={() => setFilter(k)}
              >
                {v}
              </button>
            ))}
          </div>
          <label>
            <Search />
            <input
              type="search"
              aria-label="이름 또는 ID 검색"
              placeholder="이름 또는 ID 검색"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </div>
        {query.isError ? (
          <p role="alert">{query.error.message}</p>
        ) : query.isPending ? (
          <p>목록을 불러오는 중…</p>
        ) : list.length ? (
          <div>
            {list.map((user) => (
              <button
                className="member"
                key={user.id}
                onClick={() => setEditing(user)}
              >
                <span className={user.status}>{statusText[user.status]}</span>
                <div className="member-label">
                  {user.displayName && <strong>{user.displayName}</strong>}
                  <code>{user.cloudId || user.id}</code>
                </div>
                <span>
                  {user.disablePending
                    ? "Nextcloud 차단 대기"
                    : user.quotaGb
                      ? user.quotaGb + " GB"
                      : created(user) + " 신청"}
                </span>
                <ChevronRight />
              </button>
            ))}
          </div>
        ) : (
          <div className="empty">
            <Users />
            <h3>
              {query.data.length
                ? "일치하는 회원이 없어요"
                : "아직 가입 신청이 없어요"}
            </h3>
            <p>
              {query.data.length
                ? "검색어와 상태 필터를 확인하세요."
                : "새 사용자가 Google로 로그인하면 이곳에서 승인할 수 있어요."}
            </p>
          </div>
        )}
      </section>
      {editing && <Editor user={editing} close={() => setEditing(undefined)} />}
    </>
  );
}

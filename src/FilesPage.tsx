import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Cloud, ExternalLink } from "lucide-react";
import { FileExplorer } from "./FileExplorer";
import { change, read, ApiError, type Permission } from "./api";

type StorageInfo = {
  displayName?: string | null;
  login: string;
  quotaGb: number;
  needsPassword: boolean;
};
type Account = {
  name: string | null;
  pending: boolean;
  storage?: StorageInfo | null;
};
function explain(error: unknown) {
  if (error instanceof ApiError) {
    const messages: Record<number, string> = {
      422: "다른 계정으로 승인했어요. Nextcloud에서 로그아웃한 뒤 배정된 ID로 다시 연결하세요.",
      409: "같은 이름의 파일 또는 폴더가 있어요.",
      412: "같은 이름의 파일이 있어요. 이름을 바꿔서 다시 시도하세요.",
      413: "파일 하나당 100 MiB까지 올릴 수 있어요.",
      428: "Nextcloud 연결이 만료됐어요. 연결을 해제하고 다시 승인하세요.",
      502: "Nextcloud 응답을 확인할 수 없어요. 잠시 후 다시 시도하세요.",
      507: "저장 공간이 부족해요.",
    };
    return messages[error.status] ?? error.message;
  }
  return "요청을 처리할 수 없어요.";
}

export function FilesPage({ grants }: { grants: Permission[] }) {
  const [login, setLogin] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const account = useQuery({
    queryKey: ["nc-account"],
    queryFn: () => read<Account>("files/account"),
    gcTime: 0,
    staleTime: 0,
  });
  const name = account.data?.name;
  const storage = account.data?.storage;
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      await action();
    } catch (e) {
      setNotice(explain(e));
    } finally {
      setBusy(false);
    }
  }
  const disconnect = () =>
    run(async () => {
      if (
        !window.confirm(
          "모든 기기에서 Nextcloud 연결을 해제할까요? 다시 사용하려면 승인이 필요해요.",
        )
      )
        return;
      await change("files/disconnect", "POST");

      setLogin("");
      await account.refetch();
    });
  return (
    <>
      <div className="intro row">
        <div>
          <small>NEXTCLOUD</small>
          <h1>내 파일</h1>
          {storage?.displayName && (
            <p className={name ? "xp-account" : ""}>{storage.displayName}</p>
          )}
          {storage && <small>저장 한도 {storage.quotaGb} GB</small>}
        </div>
        {name && (
          <button disabled={busy} onClick={disconnect}>
            연결 해제
          </button>
        )}
      </div>
      <section
        className={"panel cloud" + (name ? " explorer-shell" : "")}
        aria-busy={busy}
      >
        {account.isPending ? (
          <p>연결 확인 중…</p>
        ) : account.error ? (
          <p role="alert">{explain(account.error)}</p>
        ) : storage?.needsPassword ? (
          <form
            className="connect first-password"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const values = new FormData(form);
              const password = values.get("password");
              if (!password || password !== values.get("repeat")) {
                setNotice("두 비밀번호가 일치하지 않아요.");
                return;
              }
              run(async () => {
                try {
                  await change("files/setup", "POST", { password });
                } catch (error) {
                  if (error instanceof ApiError && error.status === 409)
                    await account.refetch();
                  if (error instanceof ApiError && error.status === 502) {
                    setNotice(
                      "설정에 실패했어요. 더 긴 비밀번호로 시도하거나 관리자에게 문의하세요.",
                    );
                    return;
                  }
                  throw error;
                }
                form.reset();
                await account.refetch();
                setNotice(
                  "비밀번호를 설정했어요. 이제 배정된 ID로 연결하세요.",
                );
              });
            }}
          >
            <i className="icon">
              <Cloud />
            </i>
            <h3>Nextcloud 비밀번호 설정</h3>
            <p>
              처음 한 번만 설정해요. Google과 다른 비밀번호를 14자 이상
              입력하세요.
            </p>
            <label>
              내 Nextcloud ID
              <input autoComplete="username" readOnly value={storage.login} />
            </label>
            <label>
              새 비밀번호
              <input
                name="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={14}
                maxLength={128}
              />
            </label>
            <label>
              비밀번호 확인
              <input
                name="repeat"
                type="password"
                autoComplete="new-password"
                required
                minLength={14}
                maxLength={128}
              />
            </label>
            <button className="cloud-primary" disabled={busy}>
              비밀번호 설정
            </button>
          </form>
        ) : !name ? (
          <div className="connect">
            <i className="icon">
              <Cloud />
            </i>
            <h3>내 Nextcloud 계정 연결</h3>
            {storage && (
              <div className="assigned-id">
                배정된 Nextcloud ID<code>{storage.login}</code>
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(storage.login);
                      setNotice("ID를 복사했어요.");
                    } catch {
                      setNotice("위 ID를 직접 복사해 주세요.");
                    }
                  }}
                >
                  ID 복사
                </button>
              </div>
            )}
            <p>
              새 탭에서 본인의 일반 계정으로 승인해 주세요. 연결 정보는 서버에
              암호화해 저장하고 다음 Google 로그인 때 자동으로 연결해요.
            </p>
            {!login && !account.data.pending ? (
              <button
                className="cloud-primary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    setLogin(await change<string>("files/connect", "POST"));
                  })
                }
              >
                계정 연결 시작
              </button>
            ) : (
              <div className="cloud-actions">
                {login && (
                  <a
                    className="cloud-primary"
                    href={login}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Nextcloud에서 승인 <ExternalLink />
                  </a>
                )}
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      try {
                        await change("files/confirm", "POST");
                        setLogin("");
                        await account.refetch();
                      } catch (e) {
                        if (e instanceof ApiError && e.status === 422) {
                          setLogin("");
                          await account.refetch();
                        }
                        if (e instanceof ApiError && e.status === 404) {
                          setNotice(
                            "승인을 마친 뒤 다시 확인해 주세요. 승인 화면이 없으면 취소 후 다시 시작하세요.",
                          );
                          return;
                        }
                        throw e;
                      }
                    })
                  }
                >
                  승인 완료 확인
                </button>
                <button disabled={busy} onClick={disconnect}>
                  취소
                </button>
              </div>
            )}
          </div>
        ) : (
          <FileExplorer
            key={name}
            name={name}
            displayName={storage?.displayName || name}
            grants={grants}
            busy={busy}
            run={run}
            notice={notice}
            setNotice={setNotice}
            explain={explain}
          />
        )}
        {!name && busy && <p role="status">처리 중…</p>}
        {!name && notice && <p role="status">{notice}</p>}
      </section>
    </>
  );
}

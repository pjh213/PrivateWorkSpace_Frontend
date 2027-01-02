import { type DragEvent, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Cloud,
  Download,
  FileText,
  FileImage,
  FileVideo,
  FileArchive,
  FileMusic,
  FileSpreadsheet,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderInput,
  Home,
  Link2,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { ApiError, change, read, type Permission } from "./api";
import "./explorer.css";

type Entry = {
  name: string;
  folder: boolean;
  size: number;
  modified?: string | null;
};
type SortKey = "name" | "modified" | "type" | "size";
type Task = "folder" | "rename" | "move";
type Props = {
  name: string;
  displayName: string;
  grants: Permission[];
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  notice: string;
  setNotice: (s: string) => void;
  explain: (e: unknown) => string;
};
const join = (dir: string, leaf: string) => (dir ? dir + "/" + leaf : leaf);
const parent = (path: string) => path.split("/").slice(0, -1).join("/");
const url = (action: string, path: string) =>
  "files/" + action + "?path=" + encodeURIComponent(path);
const fileType = (f: Entry) =>
  f.folder
    ? "폴더"
    : f.name.lastIndexOf(".") > 0
      ? f.name.split(".").pop()!.toUpperCase() || "파일"
      : "파일";
const date = (f: Entry) => Date.parse(f.modified || "") || 0;
const compare = (a: string, b: string) =>
  a.localeCompare(b, "ko", { numeric: true, sensitivity: "base" });
function formatSize(bytes: number) {
  const i = Math.max(0, Math.min(4, Math.floor(Math.log2(bytes || 1) / 10)));
  return (
    (bytes / 1024 ** i).toLocaleString("ko-KR", { maximumFractionDigits: 1 }) +
    " " +
    ["B", "KB", "MB", "GB", "TB"][i]
  );
}
function Icon({ entry: f }: { entry: Entry }) {
  if (f.folder) return <Folder className="gold-folder" />;
  const ext = fileType(f);
  if (/^(JPG|JPEG|GIF|WEBP|PNG|HEIC|SVG)$/.test(ext))
    return <FileImage color="#8661cd" />;
  if (/^(MP4|MOV|AVI|MKV)$/.test(ext)) return <FileVideo color="#db6555" />;
  if (/^(XLSX?|CSV|ODS)$/.test(ext)) return <FileSpreadsheet color="#128366" />;
  if (/^(MP3|WAV|FLAC)$/.test(ext)) return <FileMusic color="#b4528a" />;
  if (/^(ZIP|RAR|7Z|TAR|GZ)$/.test(ext)) return <FileArchive color="#a87926" />;
  return <FileText color={ext === "PDF" ? "#cd5048" : "#3578bd"} />;
}
function useFiles(name: string, path: string, enabled: boolean) {
  return useQuery({
    queryKey: ["nc-list", name, path],
    queryFn: () => read<Entry[]>(url("list", path)),
    enabled,
    gcTime: 0,
    staleTime: 0,
  });
}
function Crumbs({
  path,
  go,
  disabled,
}: {
  path: string;
  go: (p: string) => void;
  disabled: boolean;
}) {
  const parts = path ? path.split("/") : [];
  return (
    <div className="xp-crumbs">
      <button disabled={disabled} onClick={() => go("")}>
        <Home />내 파일
      </button>
      {parts.map((part, i) => (
        <span key={i}>
          <ChevronRight />
          <button
            disabled={disabled}
            onClick={() => go(parts.slice(0, i + 1).join("/"))}
          >
            {part}
          </button>
        </span>
      ))}
    </div>
  );
}
export function FileExplorer({
  name,
  displayName,
  grants,
  busy,
  run,
  notice,
  setNotice,
  explain,
}: Props) {
  const client = useQueryClient();
  const [history, setHistory] = useState([""]);
  const [pos, setPos] = useState(0);
  const path = history[pos];
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("name");
  const [desc, setDesc] = useState(false);
  const [selected, select] = useState<string[]>([]);
  const [task, setTask] = useState<Task | null>(null);
  const [dest, setDest] = useState("");
  const [leaf, setLeaf] = useState("");
  const [target, setTarget] = useState("");
  const [link, setLink] = useState("");
  const dragging = useRef<string[]>([]);
  const [over, setOver] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const canRead = grants.includes("FILE_READ");
  const canUpload = grants.includes("FILE_UPLOAD");
  const organize = canRead && canUpload && grants.includes("FILE_DELETE");
  const list = useFiles(name, path, canRead);
  const root = useFiles(name, "", canRead && !!path);
  const destination = useFiles(name, dest, task === "move");
  const child = (file: string) => join(path, file);
  const rows = (list.data ?? [])
    .filter((f) => f.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => {
      const diff =
        sort === "size"
          ? a.size - b.size
          : sort === "modified"
            ? date(a) - date(b)
            : sort === "type"
              ? compare(fileType(a), fileType(b))
              : compare(a.name, b.name);
      return (
        Number(b.folder) - Number(a.folder) ||
        (desc ? -diff : diff) ||
        compare(a.name, b.name)
      );
    });
  const selection = new Set(selected);
  const chosen = rows.filter((f) => selection.has(f.name)).map((f) => f.name);
  const all = !!rows.length && chosen.length === rows.length;
  const folders = (files?: Entry[]) =>
    files?.filter((f) => f.folder).sort((a, b) => compare(a.name, b.name)) ??
    [];
  function reset() {
    setQuery("");
    select([]);
    setTarget("");
    setLink("");
    setNotice("");
  }
  function go(next: string) {
    reset();
    if (path === next) return;
    setHistory([...history.slice(0, pos + 1), next]);
    setPos(pos + 1);
  }
  function toggle(file: string) {
    select((prev) =>
      prev.includes(file) ? prev.filter((n) => n !== file) : [...prev, file],
    );
  }
  async function refresh() {
    await client.invalidateQueries({ queryKey: ["nc-list", name] });
  }
  async function upload(file: File) {
    if (file.size > 100 * 1024 * 1024) throw new ApiError(413);
    const csrf = await read<{ headerName: string; token: string }>("auth/csrf");
    await read(url("upload", child(file.name)), {
      method: "PUT",
      headers: {
        [csrf.headerName]: csrf.token,
        "Content-Type": "application/octet-stream",
      },
      body: file,
    });
    reset();
    setNotice(file.name + " 업로드 완료");
    if (canRead) await refresh();
  }
  function dropFolder(dir: string) {
    function allowed() {
      return (
        organize &&
        !busy &&
        path !== dir &&
        dragging.current.length > 0 &&
        !dragging.current.some(
          (n) => dir === child(n) || dir.startsWith(child(n) + "/"),
        )
      );
    }
    return {
      "data-drop": over === dir,
      onDragOver: (event: DragEvent) => {
        if (!allowed()) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(dir);
      },
      onDragLeave: () => setOver(null),
      onDrop: (event: DragEvent) => {
        event.preventDefault();
        if (allowed()) {
          select(dragging.current);
          open("move", dir);
        }
        setOver(null);
        dragging.current = [];
      },
    };
  }
  function open(mode: Task, directory = path) {
    setDest(directory);
    setLeaf(mode === "rename" ? chosen[0] : "");
    setNotice("");
    setTarget("");
    setTask(mode);
  }
  useEffect(() => {
    if (task) {
      dialog.current?.showModal();
      dialog.current?.querySelector("input")?.select();
    }
  }, [task]);
  function close() {
    setTask(null);
    setNotice("");
  }
  const valid =
    leaf.trim() === leaf &&
    !!leaf &&
    ![".", ".."].includes(leaf) &&
    !/[\\/]/.test(leaf);
  const blocked = (dir: string) =>
    chosen.some((n) => dir === child(n) || dir.startsWith(child(n) + "/"));
  const ready =
    task === "move"
      ? chosen.length > 0 &&
        dest !== path &&
        !blocked(dest) &&
        destination.isSuccess
      : valid &&
        (task !== "rename" || (chosen.length === 1 && leaf !== chosen[0]));
  async function submit() {
    if (!ready) return;
    if (task === "folder")
      await change("files/folder", "POST", { path: child(leaf) });
    else if (task === "rename")
      await change("files/move", "POST", {
        path: child(chosen[0]),
        destination: child(leaf),
      });
    else if (task === "move") {
      let completed = 0;
      try {
        for (const n of chosen) {
          await change("files/move", "POST", {
            path: child(n),
            destination: join(dest, n),
          });
          completed++;
        }
      } catch (e) {
        setTask(null);
        select(chosen.slice(completed));
        setNotice(
          chosen.length + "개 중 " + completed + "개 이동 · " + explain(e),
        );
        await refresh();
        return;
      }
    }
    reset();
    setTask(null);
    setNotice(
      task === "folder"
        ? "새 폴더를 만들었어요."
        : task === "rename"
          ? "이름을 변경했어요."
          : chosen.length + "개 이동 완료 · " + (dest || "내 파일"),
    );
    await refresh();
  }
  const uploading = canUpload && (
    <>
      <input
        type="file"
        ref={picker}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void run(() => upload(file));
        }}
      />
      <button
        className="cloud-primary"
        disabled={busy}
        onClick={() => picker.current?.click()}
        title="파일당 최대 100 MiB"
      >
        <Upload />
        업로드
      </button>
    </>
  );
  if (!canRead)
    return (
      <div className="xp-only">
        {uploading}
        <p>목록, 삭제, 공유를 사용하려면 파일 조회 권한이 필요해요.</p>
        {busy && <p role="status">처리 중…</p>}
        {notice && <p role="status">{notice}</p>}
      </div>
    );
  return (
    <div className="xp">
      <div className="xp-location">
        <div className="xp-history">
          <button
            aria-label="뒤로"
            disabled={busy || !pos}
            onClick={() => {
              reset();
              setPos(pos - 1);
            }}
          >
            <ArrowLeft />
          </button>
          <button
            aria-label="앞으로"
            disabled={busy || pos === history.length - 1}
            onClick={() => {
              reset();
              setPos(pos + 1);
            }}
          >
            <ArrowRight />
          </button>
          <button
            aria-label="상위 폴더"
            disabled={busy || !path}
            onClick={() => go(parent(path))}
          >
            <ArrowUp />
          </button>
          <button
            aria-label="파일 새로고침"
            disabled={busy || list.isFetching}
            onClick={() => {
              select([]);
              void refresh();
            }}
          >
            <RefreshCw />
          </button>
        </div>
        <Crumbs path={path} go={go} disabled={busy} />
        <label className="xp-search">
          <Search />
          <input
            type="search"
            aria-label="현재 폴더 검색"
            placeholder="현재 폴더 검색"
            disabled={busy}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              select([]);
              setTarget("");
            }}
          />
        </label>
      </div>
      <div className="xp-toolbar">
        {canUpload && (
          <button disabled={busy} onClick={() => open("folder")}>
            <FolderPlus />새 폴더
          </button>
        )}
        {uploading}
        {organize && (
          <>
            <button
              disabled={busy || !chosen.length}
              onClick={() => open("move")}
            >
              <FolderInput />
              이동{chosen.length > 0 ? " (" + chosen.length + ")" : ""}
            </button>
            <button
              disabled={busy || chosen.length !== 1}
              onClick={() => open("rename")}
            >
              <Pencil />
              이름 변경
            </button>
          </>
        )}
        <span>
          {chosen.length ? chosen.length + "개 선택" : rows.length + "개 항목"}
        </span>
      </div>
      {!task && (notice || busy) && (
        <p role="status">{busy ? "처리 중…" : notice}</p>
      )}
      <div className="xp-body">
        <aside className="xp-sidebar" aria-label="폴더 바로가기">
          <strong>
            <Cloud />
            {displayName}
          </strong>
          <button
            {...dropFolder("")}
            aria-current={!path ? "location" : undefined}
            disabled={busy}
            onClick={() => go("")}
          >
            <Home />내 파일
          </button>
          {folders(path ? root.data : list.data).map((f) => (
            <button
              key={f.name}
              {...dropFolder(f.name)}
              aria-current={
                path.split("/")[0] === f.name ? "location" : undefined
              }
              disabled={busy}
              onClick={() => go(f.name)}
            >
              <Folder className="gold-folder" />
              <span>{f.name}</span>
            </button>
          ))}
        </aside>
        <section className="xp-list" aria-label="파일 목록">
          <div className="xp-grid xp-head">
            {organize ? (
              <input
                type="checkbox"
                aria-label="전체 선택"
                disabled={busy || !rows.length}
                checked={all}
                onChange={() => select(all ? [] : rows.map((f) => f.name))}
              />
            ) : (
              <span />
            )}
            {(
              [
                ["name", "이름"],
                ["modified", "수정한 날짜"],
                ["type", "유형"],
                ["size", "크기"],
              ] as const
            ).map(([k, title]) => (
              <button
                key={k}
                className={"xp-" + k}
                onClick={() => {
                  setSort(k);
                  setDesc(k === sort ? !desc : false);
                }}
              >
                {title}
                {sort === k && (desc ? <ChevronDown /> : <ChevronUp />)}
              </button>
            ))}
            <span>작업</span>
          </div>
          {list.isPending ? (
            <p>목록을 불러오는 중…</p>
          ) : list.error ? (
            <p role="alert">{explain(list.error)}</p>
          ) : !rows.length ? (
            <div className="xp-empty">
              <FolderOpen />
              <p>{query ? "검색 결과가 없어요." : "이 폴더는 비어 있어요."}</p>
            </div>
          ) : (
            rows.map((f) => {
              const full = child(f.name);
              const picked = selection.has(f.name);
              const size = f.folder ? "" : formatSize(f.size);
              return (
                <div key={full}>
                  <div
                    {...(f.folder ? dropFolder(full) : {})}
                    className={"xp-grid xp-entry" + (picked ? " picked" : "")}
                  >
                    {organize ? (
                      <input
                        type="checkbox"
                        aria-label={f.name + " 선택"}
                        checked={picked}
                        disabled={busy}
                        onChange={() => toggle(f.name)}
                      />
                    ) : (
                      <span />
                    )}
                    <button
                      className="xp-file"
                      draggable={organize && !busy}
                      onDragStart={(event) => {
                        dragging.current = picked ? chosen : [f.name];
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData(
                          "application/x-pws-selection",
                          "move",
                        );
                      }}
                      onDragEnd={() => {
                        dragging.current = [];
                        setOver(null);
                      }}
                      disabled={busy}
                      title={f.name}
                      aria-label={f.name}
                      onClick={() => {
                        if (f.folder) go(full);
                        else if (organize) toggle(f.name);
                        else
                          window.location.assign(
                            "/api/" + url("download", full),
                          );
                      }}
                    >
                      <Icon entry={f} />
                      <span>
                        {f.name}
                        {size && <small>{size}</small>}
                      </span>
                    </button>
                    <span className="xp-modified">
                      {date(f)
                        ? new Date(date(f)).toLocaleString("ko-KR", {
                            year: "numeric",
                            month: "2-digit",
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                            hour12: false,
                          })
                        : "—"}
                    </span>
                    <span className="xp-type">{fileType(f)}</span>
                    <span className="xp-size">{size || "—"}</span>
                    <div className="xp-actions">
                      {!f.folder && (
                        <a
                          href={"/api/" + url("download", full)}
                          download={f.name}
                          aria-label={f.name + " 다운로드"}
                          title="다운로드"
                        >
                          <Download />
                        </a>
                      )}
                      {grants.includes("FILE_SHARE") && (
                        <button
                          disabled={busy}
                          aria-label={f.name + " 공유"}
                          title="공유"
                          onClick={() => {
                            setTarget(full);
                            setLink("");
                            setNotice("");
                          }}
                        >
                          <Link2 />
                        </button>
                      )}
                      {grants.includes("FILE_DELETE") && !f.folder && (
                        <button
                          disabled={busy}
                          title="삭제"
                          aria-label={f.name + " 삭제"}
                          onClick={() => {
                            if (window.confirm(f.name + " 파일을 삭제할까요?"))
                              void run(async () => {
                                await change("files/delete", "POST", {
                                  path: full,
                                });
                                reset();
                                await refresh();
                              });
                          }}
                        >
                          <Trash2 />
                        </button>
                      )}
                    </div>
                  </div>
                  {target === full && grants.includes("FILE_SHARE") && (
                    <form
                      className="cloud-share"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const form = e.currentTarget;
                        const password = new FormData(form).get("password");
                        void run(async () => {
                          const result = await change<string>(
                            "files/share",
                            "POST",
                            { path: full, password },
                          );
                          form.reset();
                          setLink(result);
                        });
                      }}
                    >
                      <strong>읽기 전용 공유 · 7일 후 만료</strong>
                      {link ? (
                        <>
                          <input
                            key="share-url"
                            readOnly
                            aria-label="공유 주소"
                            value={link}
                            onFocus={(e) => e.target.select()}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              run(async () => {
                                await navigator.clipboard.writeText(link);
                                setNotice("공유 주소를 복사했어요.");
                              })
                            }
                          >
                            주소 복사
                          </button>
                        </>
                      ) : (
                        <>
                          <input
                            type="password"
                            aria-label="공유 비밀번호"
                            autoComplete="new-password"
                            name="password"
                            minLength={12}
                            maxLength={128}
                            required
                            placeholder="공유 비밀번호 12자 이상"
                          />
                          <button disabled={busy}>링크 만들기</button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setTarget("")}
                      >
                        닫기
                      </button>
                    </form>
                  )}
                </div>
              );
            })
          )}
        </section>
      </div>
      {task && (
        <dialog
          ref={dialog}
          aria-labelledby="xp-title"
          onCancel={(e) => {
            e.preventDefault();
            if (!busy) close();
          }}
        >
          <div className="row">
            <h2 id="xp-title">
              {task === "move"
                ? "이동할 위치"
                : task === "folder"
                  ? "새 폴더"
                  : "이름 변경"}
            </h2>
            <button disabled={busy} onClick={close} aria-label="닫기">
              <X />
            </button>
          </div>
          {task === "move" ? (
            <>
              <p>{chosen.length}개 항목을 옮길 폴더를 선택하세요.</p>
              <Crumbs path={dest} go={setDest} disabled={busy} />
              <div className="xp-dest">
                {dest && (
                  <button disabled={busy} onClick={() => setDest(parent(dest))}>
                    <ArrowUp />
                    상위 폴더
                  </button>
                )}
                {destination.isPending ? (
                  <p>목록을 불러오는 중…</p>
                ) : destination.error ? (
                  <p role="alert">{explain(destination.error)}</p>
                ) : folders(destination.data).length ? (
                  folders(destination.data).map((f) => (
                    <button
                      disabled={busy || blocked(join(dest, f.name))}
                      key={f.name}
                      onClick={() => setDest(join(dest, f.name))}
                    >
                      <Folder className="gold-folder" />
                      {f.name}
                    </button>
                  ))
                ) : (
                  <p>하위 폴더가 없어요.</p>
                )}
              </div>
            </>
          ) : null}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(submit);
            }}
          >
            {task !== "move" && (
              <label className="xp-input">
                {task === "folder" ? "폴더 이름" : "새 이름"}
                <input
                  required
                  maxLength={255}
                  value={leaf}
                  disabled={busy}
                  onChange={(e) => setLeaf(e.target.value)}
                />
                {leaf && !valid && (
                  <p>앞뒤 공백, 경로 구분자, . 또는 .. 는 사용할 수 없어요.</p>
                )}
              </label>
            )}
            {notice && <p role="alert">{notice}</p>}
            <footer>
              <button type="button" disabled={busy} onClick={close}>
                취소
              </button>
              <button disabled={!ready || busy} className="cloud-primary">
                {busy
                  ? "처리 중…"
                  : task === "move"
                    ? "여기로 이동"
                    : task === "folder"
                      ? "만들기"
                      : "변경"}
              </button>
            </footer>
          </form>
        </dialog>
      )}
    </div>
  );
}

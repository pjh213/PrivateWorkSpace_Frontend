import { QueryClient } from "@tanstack/react-query";

export const labels = {
  CALENDAR: "개인 Google 캘린더",
  FILE_READ: "파일 조회",
  FILE_UPLOAD: "파일 업로드",
  FILE_DELETE: "파일 삭제",
  FILE_SHARE: "공유 링크 생성",
  DEVICE_STATUS: "기기 상태 조회",
  DEVICE_WAKE: "컴퓨터 켜기",
} as const;
export type Permission = keyof typeof labels;
export type Role = "OWNER" | "MEMBER";
export type Member = {
  id: string;
  status: "PENDING" | "ACTIVE" | "BLOCKED";
  createdAt: string;
  quotaGb?: number | null;
  disablePending?: boolean;
  cloudId?: string | null;
  displayName?: string | null;
  permissions: Permission[];
};
export type Device = { id: string; name: string };
export const permissions = Object.keys(labels) as Permission[];
export const client = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 10000 } },
});
export class ApiError extends Error {
  constructor(public status: number) {
    const messages: Record<number, string> = {
      400: "요청 내용을 확인해 주세요.",
      401: "다시 로그인해 주세요.",
      403: "현재 권한으로 진행할 수 없어요. 계정 상태를 확인해 주세요.",
      404: "대상을 찾지 못했어요. 목록을 새로고침해 주세요.",
      409: "계정 상태가 바뀌었어요. 새로고침 후 다시 확인하세요.",
      502: "Nextcloud에서 요청을 처리하지 못했어요. 설정을 확인하고 다시 시도하세요.",
      429: "최근에 전송했어요. 30초 후 다시 시도해 주세요.",
      503: "서버에서 요청을 처리하지 못했어요.",
    };
    super(messages[status] ?? "서버 연결을 확인하고 다시 시도해 주세요.");
  }
}

export async function read<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch("/api/" + path, {
    ...init,
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
  }).catch(() => {
    throw new ApiError(0);
  });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      if (path === "auth/me" || path === "auth/permissions") {
        client.removeQueries({ predicate: (q) => q.queryKey[0] !== "session" });
      } else {
        void client.invalidateQueries({ queryKey: ["session"] });
      }
    }
    throw new ApiError(res.status);
  }
  if (res.status === 204) return undefined as T;
  const result = await res.json();
  if (!result.success) throw new ApiError(500);
  return result.data;
}

export async function change<T>(
  path: string,
  method: "POST" | "PUT",
  body?: unknown,
) {
  const csrf = await read<{ headerName: string; token: string }>("auth/csrf");
  const headers: Record<string, string> = { [csrf.headerName]: csrf.token };
  if (path.endsWith("/wake")) headers["X-Wake-Request"] = "true";
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return read<T>(path, { method, headers, body: JSON.stringify(body) });
}

export async function session() {
  const role = await read<Role>("auth/me");
  const grants = await read<Permission[]>("auth/permissions");
  return { role, grants };
}

export const membersQuery = {
  queryKey: ["users"],
  queryFn: () => read<Member[]>("admin/users"),
};

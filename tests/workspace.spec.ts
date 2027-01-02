import { test, expect, type Page } from "@playwright/test";
import { createServer } from "node:http";
import type { Member, Permission } from "../src/api";

const id = "01234567-89ab-cdef-0123-456789abcdef";
const base = "/api/admin/users/" + id;
async function setup(
  page: Page,
  role = "OWNER",
  permissions: Permission[] = [
    "DEVICE_STATUS",
    "DEVICE_WAKE",
    "FILE_READ",
    "FILE_UPLOAD",
    "FILE_DELETE",
    "FILE_SHARE",
  ],
) {
  let user: Member = {
    id,
    status: "PENDING",
    createdAt: "2026-01-01T12:00:00Z",
    permissions: [],
  };
  const writes: string[] = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const ok = (data: unknown) =>
      route.fulfill({ json: { success: true, data } });
    if (path === "/api/auth/me")
      return role ? ok(role) : route.fulfill({ status: 401 });
    if (path === "/api/auth/permissions") return ok(permissions);
    if (path === "/api/auth/csrf")
      return ok({ headerName: "X-CSRF-TOKEN", token: "fixture" });
    if (path === "/api/devices") return ok([{ id: "main", name: "Main PC" }]);
    if (path === "/api/devices/main/status") return ok("UNKNOWN");
    if (path === "/api/admin/users") return ok([user]);
    if (path === "/api/admin/health/summary")
      return ok({
        stale: false,
        latest: {
          at: Math.floor(Date.now() / 1000),
          root: 20,
          usb: 5,
          checks: { api: true },
        },
      });
    if (path === "/api/calendar/today" || path === "/api/files/recent")
      return route.fulfill({ status: 428 });
    expect(req.headers()["x-csrf-token"]).toBe("fixture");
    writes.push(path);
    if (path === "/api/auth/logout") {
      role = "";
      return route.fulfill({ status: 204 });
    }
    if (path === "/api/devices/main/wake") {
      expect(req.method()).toBe("POST");
      expect(req.headers()["x-wake-request"]).toBe("true");
      return ok("PACKET_SENT");
    }
    expect(req.method()).toBe("PUT");
    user = { ...user, ...req.postDataJSON() };
    return ok(user);
  });
  return writes;
}

test("Google 로그인 및 승인 대기 안내", async ({ page }) => {
  await setup(page, "");
  await page.goto("/");
  await expect(
    page.getByRole("link", { name: "Google로 로그인" }),
  ).toHaveAttribute("href", "/oauth2/authorization/google");
  await page.goto("/#pending=" + id);
  await page.reload();
  await expect(page.getByText(id)).toBeVisible();
  await expect(page.getByText("승인 대기 중")).toBeVisible();
});

test("소유자 로그인, 패킷 전송 확인과 재요청 제한, 로그아웃", async ({
  page,
}) => {
  const writes = await setup(page);
  await page.goto("/");
  await page.getByRole("button", { name: "컴퓨터 켜기", exact: true }).click();
  expect(writes).toHaveLength(0);
  await page.getByRole("button", { name: "켜기 요청 전송" }).click();
  await expect(page.getByText(/패킷 전송 완료/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: /초 후 재시도/ }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(page.getByText("Google로 로그인")).toBeVisible();
  expect(writes).toEqual(["/api/devices/main/wake", "/api/auth/logout"]);
});

test("회원 ID 검색, 승인, 권한 수정, 차단", async ({ page }) => {
  const writes = await setup(page);
  await page.goto("/#users");
  await page.getByRole("searchbox").fill(id);
  await page.getByText(id).click();
  await page.getByRole("button", { name: "승인", exact: true }).click();
  await page.getByRole("button", { name: /활성 01234567/ }).click();
  await page.getByLabel("기기 상태 조회").check();
  await page.getByRole("button", { name: "권한 저장" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByText(id).click();
  await expect(page.getByLabel("기기 상태 조회")).toBeChecked();
  await page.getByRole("dialog").getByText("차단", { exact: true }).click();
  await page.getByText("차단 확인").click();
  await expect(
    page.getByRole("button", { name: /차단 01234567/ }),
  ).toBeVisible();
  expect(writes).toEqual([
    base + "/status",
    base + "/permissions",
    base + "/status",
  ]);
});

test("모바일 회원은 관리자 페이지와 WOL에 접근할 수 없음", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await setup(page, "MEMBER", ["FILE_READ"]);
  await page.goto("/#users");
  await expect(page.getByText("기기 권한 없음")).toBeVisible();
  await expect(page.getByText("회원 관리")).toHaveCount(0);
  await expect(page.getByText("컴퓨터 켜기")).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
});

test("미등록 기기와 조회 실패 시 복구", async ({ page }) => {
  await setup(page);
  let failed = true;
  await page.route("**/api/devices", (route) =>
    failed
      ? route.fulfill({ status: 503 })
      : route.fulfill({ json: { success: true, data: [] } }),
  );
  await page.goto("/");
  await expect(page.getByText("기기 조회 실패")).toBeVisible();
  failed = false;
  await page.getByText("다시 확인").click();
  await expect(page.getByText("등록된 기기가 없어요")).toBeVisible();
});

test("로그인 콜백이 쿠키를 전달하고 승인 대기 정보를 안전하게 표시", async ({
  request,
}) => {
  const server = createServer((req, res) => {
    if (req.headers.cookie === "JSESSIONID=old") {
      res
        .writeHead(302, {
          "set-cookie": "JSESSIONID=new; Path=/; HttpOnly",
          Location: "/api/auth/me",
        })
        .end();
    } else {
      res
        .writeHead(403, { "content-type": "application/json" })
        .end(JSON.stringify({ error: "APPROVAL_PENDING", data: id }));
    }
  });
  await new Promise<void>((resolve) =>
    server.listen(18085, "127.0.0.1", resolve),
  );
  try {
    const pending = await request.get("/login/oauth2/code/google?code=test", {
      maxRedirects: 0,
    });
    expect(pending.headers().location).toBe("/#pending=" + id);
    const success = await request.get("/login/oauth2/code/google?code=test", {
      headers: { cookie: "JSESSIONID=old" },
      maxRedirects: 0,
    });
    expect(success.headers().location).toBe("/");
    expect(success.headers()["set-cookie"]).toContain("JSESSIONID=new");
  } finally {
    server.close();
  }
});

test("켜기 전용 권한은 목록 조회를 요청하지 않고 429를 표시", async ({
  page,
}) => {
  await setup(page, "MEMBER", ["DEVICE_WAKE"]);
  const calls: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/devices"))
      calls.push(new URL(req.url()).pathname);
  });
  await page.route("**/api/devices/main/wake", (route) =>
    route.fulfill({ status: 429 }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "컴퓨터 켜기" }).click();
  await page.getByText("켜기 요청 전송").click();
  await expect(page.getByRole("alert")).toContainText("30초");
  expect(calls).toEqual(["/api/devices/main/wake"]);
});

test("권한을 다시 읽는 시점에 만료된 세션은 로그인 화면으로 전환", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/");
  await expect(page.getByText("내 접근 권한")).toBeVisible();
  await page.route("**/api/auth/me", (route) => route.fulfill({ status: 401 }));
  await page.getByRole("button", { name: "새로고침", exact: true }).click();
  await expect(page.getByText("Google로 로그인")).toBeVisible();
  await expect(page.getByText("회원 관리")).toHaveCount(0);
});

test("CSRF 발급 전에 세션이 만료되면 WOL을 전송하지 않고 다시 로그인", async ({
  page,
}) => {
  const writes = await setup(page);
  await page.goto("/");
  await page.getByRole("button", { name: "컴퓨터 켜기" }).click();
  await page.route("**/api/auth/csrf", (route) =>
    route.fulfill({ status: 401 }),
  );
  await page.route("**/api/auth/me", (route) => route.fulfill({ status: 401 }));
  await page.getByText("켜기 요청 전송").click();
  await expect(page.getByText("Google로 로그인")).toBeVisible();
  expect(writes).toHaveLength(0);
});

test("파일 권한이 없으면 주소로 이동해도 연결 화면이 보이지 않음", async ({
  page,
}) => {
  await setup(page, "MEMBER", ["DEVICE_WAKE"]);
  await page.goto("/#files");
  await expect(page.getByRole("heading", { name: "대시보드" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "파일", exact: true }),
  ).toHaveCount(0);
});
test("모바일 Nextcloud 연결, 폴더 조회, 읽기 전용 접근", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await setup(page, "MEMBER", ["FILE_READ"]);
  let connected = false;
  await page.route("**/api/files/**", async (r) => {
    const p = new URL(r.request().url());
    const action = p.pathname.split("/").pop();
    if (action === "recent") return r.fulfill({ status: 428 });
    if (r.request().method() === "POST")
      expect(r.request().headers()["x-csrf-token"]).toBe("fixture");
    if (action === "confirm") connected = true;
    if (action === "disconnect") connected = false;
    const data =
      action === "account"
        ? { name: connected ? "sample" : null, pending: false }
        : action === "connect"
          ? "https://example.org/login/v2/flow/demo"
          : action === "list"
            ? [
                p.searchParams.get("path")
                  ? { name: "여름 사진.jpg", folder: false, size: 12 }
                  : { name: "사진", folder: true, size: 0 },
              ]
            : true;
    await r.fulfill({ json: { success: true, data } });
  });
  await page.goto("/");
  await page.getByRole("link", { name: "파일", exact: true }).click();
  await page.getByText("계정 연결 시작").click();
  await expect(page.getByText("Nextcloud에서 승인")).toHaveAttribute(
    "rel",
    "noreferrer",
  );
  await page.getByText("승인 완료 확인").click();
  await page.getByRole("button", { name: "사진" }).click();
  await expect(
    page.getByRole("link", { name: "여름 사진.jpg 다운로드" }),
  ).toHaveAttribute("href", /download/);
  await expect(
    page.getByRole("button", { name: /업로드|삭제|공유/ }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByText("연결 해제").click();
  await expect(page.getByText("연결 해제")).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByText("연결 해제").click();
  await expect(page.getByText(/다음 Google 로그인/)).toBeVisible();
  await expect(page.getByText("계정 연결 시작")).toBeVisible();
});
test("파일 업로드와 비밀번호 공유 및 삭제 확인", async ({ page }) => {
  await setup(page);
  const writes: string[] = [];
  await page.route("**/api/files/**", async (r) => {
    const req = r.request();
    const action = new URL(req.url()).pathname.split("/").pop()!;
    if (req.method() !== "GET") {
      writes.push(action);
      expect(req.headers()["x-csrf-token"]).toBe("fixture");
    }
    if (action === "upload") {
      expect(req.method()).toBe("PUT");
      expect(req.postData()).toBe("hello");
    }
    if (action === "share") expect(req.postDataJSON().path).toBe("a.txt");
    const data =
      action === "account"
        ? { name: "user", pending: false }
        : action === "list"
          ? [{ name: "a.txt", size: 5, folder: false }]
          : action === "share"
            ? "https://example.org/s/sample"
            : true;
    await r.fulfill({ json: { success: true, data } });
  });
  await page.goto("/#files");
  await page.locator("input[type=file]").setInputFiles({
    name: "b.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("hello"),
  });
  await expect(page.getByText("b.txt 업로드 완료")).toBeVisible();
  await page.getByLabel("a.txt 공유").click();
  await page.getByLabel("공유 비밀번호").fill("sample-pass-123");
  await page.getByText("링크 만들기").click();
  await expect(page.getByLabel("공유 주소")).toHaveValue(
    "https://example.org/s/sample",
  );
  page.once("dialog", (d) => d.dismiss());
  await page.getByLabel("a.txt 삭제").click();
  expect(writes).toEqual(["upload", "share"]);
  page.once("dialog", (d) => d.accept());
  await page.getByLabel("a.txt 삭제").click();
  await expect.poll(() => writes).toEqual(["upload", "share", "delete"]);
});

test("회원은 캘린더 주소로 접근해도 소유자 화면이 보이지 않음", async ({
  page,
}) => {
  await setup(page, "MEMBER", ["FILE_READ"]);
  await page.goto("/#calendar");
  await expect(page.getByRole("heading", { name: "대시보드" })).toBeVisible();
  await expect(page.getByRole("link", { name: "캘린더" })).toHaveCount(0);
});
test("다른 Google 계정 승인 시 재연결 안내", async ({ page }) => {
  await setup(page);
  await page.route("**/api/calendar/status", (r) =>
    r.fulfill({ json: { success: true, data: false } }),
  );
  await page.clock.setFixedTime(new Date("2027-09-15T00:00:00Z"));
  await page.goto("/#calendar-mismatch");
  await expect(page.locator(".agenda .holiday-name")).toHaveText("추석");
  await expect(page.getByRole("alert")).toContainText("같은 계정");
  await expect(page.getByText(/다음 Google 로그인/)).toBeVisible();
  await expect(page.getByText("Google 계정으로 연결")).toBeVisible();
});
test("모바일에서 종일 일정 생성, 수정, 삭제와 월 이동", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await setup(page);
  let item: Record<string, unknown> | null = null;
  const writes: string[] = [];
  await page.route("**/api/calendar/**", async (r) => {
    const req = r.request();
    const url = new URL(req.url());
    const ok = (data: unknown) => r.fulfill({ json: { success: true, data } });
    if (url.pathname.endsWith("/status")) return ok(true);
    if (req.method() === "GET")
      return ok({ items: item ? [item] : [], next: "" });
    expect(req.headers()["x-csrf-token"]).toBe("fixture");
    if (req.method() !== "POST")
      expect(req.headers()["if-match"]).toBe('"123"');
    writes.push(req.method());
    item =
      req.method() === "DELETE"
        ? null
        : { ...req.postDataJSON(), id: "abc", etag: '"123"' };
    return ok(true);
  });
  await page.goto("/#calendar");
  await expect(page.getByText("등록된 일정이 없어요.")).toBeVisible();
  await page.getByText("일정 추가").click();
  await page.getByLabel("제목").fill("휴가");
  await page.getByLabel("종일").check();
  await page.getByText("저장").click();
  await expect(
    page.locator(".agenda").getByText("휴가", { exact: true }),
  ).toBeVisible();
  expect(item).toMatchObject({ allDay: true });
  await page.getByText("수정", { exact: true }).click();
  await page.getByLabel("제목").fill("여행");
  await page.getByText("저장").click();
  await expect(
    page.locator(".agenda").getByText("여행", { exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  page.once("dialog", (d) => d.accept());
  await page.getByText("삭제", { exact: true }).click();
  await expect(page.getByText("등록된 일정이 없어요.")).toBeVisible();
  expect(writes).toEqual(["POST", "PUT", "DELETE"]);
  const heading = page.locator(".month h2");
  const before = await heading.innerText();
  await page.getByLabel("다음 달").click();
  await expect(heading).not.toHaveText(before);
  await page.getByLabel("이전 달").click();
  await expect(heading).toHaveText(before);
});

test("회원은 서버 상태 메뉴와 점검 API에 접근하지 않음", async ({ page }) => {
  await setup(page, "MEMBER", ["FILE_READ"]);
  let calls = 0;
  await page.route("**/api/admin/health", (r) => {
    calls++;
    return r.fulfill({ status: 403 });
  });
  await page.goto("/#health");
  await expect(page.getByRole("heading", { name: "대시보드" })).toBeVisible();
  await expect(page.getByRole("link", { name: "서버 상태" })).toHaveCount(0);
  expect(calls).toBe(0);
});
test("모바일 점검 로그, 장애 복구 이력과 점검 중단 표시", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await setup(page);
  let stale = false;
  const at = Math.floor(Date.now() / 1000);
  await page.route("**/api/admin/health", (r) =>
    r.fulfill({
      json: {
        success: true,
        data: {
          stale,
          samples: [
            {
              at,
              checks: { website: true, cloud: true, storage: false },
              root: 12,
              usb: -1,
              errors: { app: 1, edge: 0, files: -1 },
            },
          ],
          changes: [
            { at, code: "cloud", ok: true },
            { at: at - 300, code: "cloud", ok: false },
          ],
        },
      },
    }),
  );
  await page.goto("/");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "서버 상태" })
    .click();
  await expect(page.getByText("1개 항목 확인 필요")).toBeVisible();
  await expect(page.getByText("웹 1건", { exact: false })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await page.getByRole("button", { name: "장애·복구" }).click();
  await expect(page.getByText("복구", { exact: true })).toBeVisible();
  stale = true;
  await page.getByRole("button", { name: "새로고침" }).click();
  await expect(page.getByText("최신 상태 미확인")).toBeVisible();
});

test("대시보드에서 오늘 일정과 최근 파일, 서버 상태와 저장 공간을 확인하고 이동", async ({
  page,
}) => {
  await setup(page);
  await page.route("**/api/calendar/today", (r) =>
    r.fulfill({
      json: {
        success: true,
        data: {
          items: [
            {
              title: "회의",
              start: "2027-01-02T09:00:00",
              end: "2027-01-02T10:00:00",
              allDay: false,
            },
            { title: "기념일", allDay: true },
          ],
          more: true,
        },
      },
    }),
  );
  await page.route("**/api/files/recent", (r) =>
    r.fulfill({
      json: {
        success: true,
        data: [
          {
            path: "사진/가족 #1.jpg",
            name: "가족 #1.jpg",
            modified: 1798831560000,
          },
        ],
      },
    }),
  );
  await page.goto("/");
  await expect(page.getByText("09:00 – 10:00")).toBeVisible();
  await expect(page.getByText("종일", { exact: true })).toBeVisible();
  await expect(page.getByText("1개 항목 정상")).toBeVisible();
  await expect(page.getByText("20%", { exact: true })).toBeVisible();
  await expect(page.getByText("5%", { exact: true })).toBeVisible();
  await expect(page.getByLabel("사진/가족 #1.jpg 다운로드")).toHaveAttribute(
    "href",
    "/api/files/download?path=" + encodeURIComponent("사진/가족 #1.jpg"),
  );
  for (const [title, href] of [
    ["서버 상태", "#health"],
    ["저장 공간 사용량", "#health"],
    ["오늘의 일정", "#calendar"],
    ["최근 파일", "#files"],
  ]) {
    await expect(
      page
        .locator(".overview-grid")
        .getByRole("link", { name: title, exact: true }),
    ).toHaveAttribute("href", href);
  }
  await page.setViewportSize({ width: 360, height: 820 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
});
test("미연결 계정 안내와 오래된 점검 결과를 구분", async ({ page }) => {
  await setup(page);
  await page.route("**/api/admin/health/summary", (r) =>
    r.fulfill({
      json: {
        success: true,
        data: {
          latest: { at: 1, checks: { api: true }, usb: -1, root: 90 },
          stale: true,
        },
      },
    }),
  );
  await page.goto("/");
  await expect(
    page.getByText("최신 상태 미확인", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("미확인", { exact: true })).toBeVisible();
  await expect(page.getByText("캘린더 연결", { exact: true })).toHaveAttribute(
    "href",
    "#calendar",
  );
  await expect(page.getByText("Nextcloud 연결")).toHaveAttribute(
    "href",
    "#files",
  );
});
test("회원은 허용된 파일 카드만 조회하고 소유자 요약은 요청하지 않음", async ({
  page,
}) => {
  await setup(page, "MEMBER", ["FILE_READ"]);
  const calls: string[] = [];
  page.on("request", (req) => {
    if (/calendar\/today|admin\/health|files\/recent/.test(req.url()))
      calls.push(new URL(req.url()).pathname);
  });
  await page.goto("/");
  await expect(page.getByText("Nextcloud 연결")).toBeVisible();
  expect(calls).toEqual(["/api/files/recent"]);
  await expect(page.getByText("오늘의 일정")).toHaveCount(0);
  await expect(page.getByText("저장 공간 사용량")).toHaveCount(0);
});
test("파일 조회 오류가 일정 빈 상태와 컴퓨터 켜기 기능에 영향을 주지 않음", async ({
  page,
}) => {
  await setup(page);
  await page.route("**/api/calendar/today", (r) =>
    r.fulfill({ json: { success: true, data: { items: [], more: false } } }),
  );
  await page.route("**/api/files/recent", (r) => r.fulfill({ status: 502 }));
  await page.goto("/");
  await expect(page.getByText("오늘은 등록된 일정이 없어요.")).toBeVisible();
  await expect(page.getByText("정보를 불러오지 못했어요.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "컴퓨터 켜기", exact: true }),
  ).toBeEnabled();
});

test("승인 용량 검증과 회원별 캘린더 및 용량 수정", async ({ page }) => {
  await setup(page);
  await page.goto("/#users");
  await page.getByText(id).click();
  const quota = page.getByLabel("Nextcloud 저장 공간 (GB)");
  const approve = page.getByRole("button", { name: "승인", exact: true });
  await expect(quota).toHaveValue("5");
  await quota.fill("0");
  await expect(approve).toBeDisabled();
  await quota.fill("7");
  await approve.click();
  await page.getByText("7 GB", { exact: true }).click();
  await quota.fill("12");
  await page.getByLabel("개인 Google 캘린더").check();
  await page.getByText("권한 저장").click();
  await page.getByText("12 GB", { exact: true }).click();
  await expect(page.getByLabel("개인 Google 캘린더")).toBeChecked();
});

test("캘린더 허용 회원이 자신의 오늘 일정과 연결 화면에 접근", async ({
  page,
}) => {
  await setup(page, "MEMBER", ["CALENDAR"]);
  await page.route("**/api/calendar/status", (r) =>
    r.fulfill({ json: { success: true, data: false } }),
  );
  await page.goto("/");
  await expect(page.getByText("오늘의 일정")).toBeVisible();
  await expect(page.getByText("서버 상태")).toHaveCount(0);
  await page.getByRole("link", { name: "캘린더", exact: true }).click();
  await expect(page.getByText("Google 계정으로 연결")).toBeVisible();
});

test("모바일 신규 회원의 최초 비밀번호 확인 및 본인 계정 연결 안내", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await setup(page, "MEMBER", ["FILE_READ"]);
  let ready = false;
  const login = "pws-0123456789abcdef0123456789abcdef";
  await page.route("**/api/files/account", (r) =>
    r.fulfill({
      json: {
        success: true,
        data: {
          name: null,
          pending: false,
          storage: { login, quotaGb: 8, needsPassword: !ready },
        },
      },
    }),
  );
  await page.route("**/api/files/setup", (r) => {
    expect(r.request().headers()["x-csrf-token"]).toBe("fixture");
    expect(r.request().postDataJSON()).toEqual({
      password: "test-password-1234!",
    });
    ready = true;
    return r.fulfill({ json: { success: true, data: true } });
  });
  await page.goto("/#files");
  await expect(page.getByText("저장 한도 8 GB")).toBeVisible();
  await page.getByLabel("새 비밀번호").fill("test-password-1234!");
  await page.getByLabel("비밀번호 확인").fill("test-password-2345!");
  await page.getByRole("button", { name: "비밀번호 설정" }).click();
  await expect(page.getByText("두 비밀번호가 일치하지 않아요.")).toBeVisible();
  expect(ready).toBeFalsy();
  await page.getByLabel("비밀번호 확인").fill("test-password-1234!");
  await page.getByRole("button", { name: "비밀번호 설정" }).click();
  await expect(page.getByText(login)).toBeVisible();
  await expect(page.getByText("계정 연결 시작")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
});

test("Nextcloud 차단 실패는 모바일에서도 보이고 재시도할 수 있음", async ({
  page,
}) => {
  await setup(page);
  await page.setViewportSize({ width: 360, height: 780 });
  let pending = true;
  await page.route("**/api/admin/users**", (r) => {
    const changed = r.request().method() === "PUT";
    if (changed) {
      expect(r.request().postDataJSON()).toEqual({ status: "BLOCKED" });
      pending = false;
    }
    const user = {
      id,
      createdAt: "2026-01-01",
      status: "BLOCKED",
      quotaGb: 2,
      disablePending: pending,
      permissions: [],
    };
    return r.fulfill({
      json: { success: true, data: changed ? user : [user] },
    });
  });
  await page.goto("/#users");
  await page.getByRole("button", { name: /차단 재시도 ·/ }).click();
  await page
    .getByRole("dialog")
    .getByText("차단 재시도", { exact: true })
    .click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(pending).toBe(false);
});

test("회원 이름과 로그인 ID 지정, 검색 및 기존 로그인 유지", async ({
  page,
}) => {
  await setup(page);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/#users");
  await page.getByText(id).click();
  const approve = page.getByRole("button", { name: "승인", exact: true });
  await page.getByLabel("회원 표시 이름").fill("여름");
  const login = page.getByLabel("Nextcloud 로그인 ID");
  await login.fill("../test");
  await expect(approve).toBeDisabled();
  await login.fill("summer01");
  await approve.click();
  const search = page.getByRole("searchbox");
  for (const key of ["여름", "SUMMER01", id]) {
    await search.fill(key);
    await expect(page.getByText("여름", { exact: true })).toBeVisible();
  }
  await search.clear();
  await page.getByText("여름", { exact: true }).click();
  await expect(login).toHaveValue("summer01");
  await expect(login).not.toBeEditable();
  await page.getByLabel("회원 표시 이름").fill("가을");
  await page.getByText("권한 저장").click();
  await expect(page.getByText("가을", { exact: true })).toBeVisible();
  await expect(page.getByText("summer01", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
});

async function explorer(page: Page) {
  await setup(page);
  const entries = new Map<string, boolean>([
    ["문서", true],
    ["여름 #1.jpg", false],
    ["여름 #2.jpg", false],
    ["자료.txt", false],
    ["문서/자료.txt", false],
  ]);
  await page.route("**/api/files/**", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const cmd = u.pathname.split("/").pop();
    const ok = (data: unknown) =>
      route.fulfill({ json: { success: true, data } });
    if (cmd === "account") return ok({ name: "test", pending: false });
    if (cmd === "list") {
      const folder = u.searchParams.get("path") || "";
      const prefix = folder ? folder + "/" : "";
      return ok(
        [...entries]
          .filter(
            ([key]) =>
              key.startsWith(prefix) && !key.slice(prefix.length).includes("/"),
          )
          .map(([key, folder]) => ({
            name: key.slice(prefix.length),
            folder,
            size: 2048,
          })),
      );
    }
    expect(req.method()).toBe("POST");
    expect(req.headers()["x-csrf-token"]).toBe("fixture");
    const { path, destination } = req.postDataJSON();
    if (entries.has(destination || path)) return route.fulfill({ status: 409 });
    if (cmd === "move") {
      expect(entries.has(path)).toBeTruthy();
      entries.set(destination, entries.get(path)!);
      entries.delete(path);
    } else {
      expect(cmd).toBe("folder");
      entries.set(path, true);
    }
    return ok(true);
  });
  await page.goto("/#files");
  await expect(page.getByLabel("자료.txt 선택")).toBeVisible();
  return entries;
}

test("탐색기에서 폴더 생성, 여러 파일 이동, 경로 탐색, 이름 변경 및 검색", async ({
  page,
}) => {
  const data = await explorer(page);
  const list = page.getByRole("region", { name: "파일 목록" });
  const modal = page.getByRole("dialog");
  await page.getByRole("button", { name: "새 폴더" }).click();
  await modal.getByRole("textbox").fill("사진 보관");
  await modal.getByRole("button", { name: "만들기" }).click();
  await expect(list.getByText("사진 보관")).toBeVisible();
  await page.getByRole("searchbox").fill("여름");
  await page.getByLabel("전체 선택").check();
  await page.getByRole("button", { name: "이동 (2)" }).click();
  await modal.getByText("사진 보관").click();
  await modal.getByText("여기로 이동").click();
  await expect(page.getByText(/2개 이동 완료/)).toBeVisible();
  await list.getByText("사진 보관").click();
  await page.getByLabel("여름 #1.jpg 선택").check();
  await page.getByText("이름 변경").click();
  await modal.getByRole("textbox").fill("해변.jpg");
  await modal.getByRole("button", { name: "변경", exact: true }).click();
  await expect(list.getByText("해변.jpg")).toBeVisible();
  expect(data.has("사진 보관/해변.jpg")).toBeTruthy();
  expect(data.has("사진 보관/여름 #2.jpg")).toBeTruthy();
  await page.getByLabel("뒤로").click();
  await expect(list.getByText("자료.txt")).toBeVisible();
  await page.getByLabel("앞으로").click();
  await expect(list.getByText("해변.jpg")).toBeVisible();
  await page.getByLabel("상위 폴더").click();
  await expect(list.getByText("사진 보관")).toBeVisible();
});

test("모바일 폴더 중복·자기 이동 방지 및 부분 이동 실패 시 남은 선택 유지", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const data = await explorer(page);
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "새 폴더" }).click();
  await dialog.getByRole("textbox").fill("문서");
  await dialog.getByText("만들기").click();
  await expect(dialog.getByRole("alert")).toContainText("같은 이름");
  await dialog.getByText("취소").click();
  await page.getByLabel("문서 선택").check();
  await page.getByText("이동 (1)").click();
  await expect(dialog.getByText("문서")).toBeDisabled();
  await dialog.getByText("취소").click();
  await page.getByLabel("문서 선택").uncheck();
  await page.getByLabel("여름 #1.jpg 선택").check();
  await page.getByLabel("자료.txt 선택").check();
  await page.getByText("이동 (2)").click();
  await dialog.getByText("문서").click();
  await dialog.getByText("여기로 이동").click();
  await expect(page.getByRole("status")).toContainText("2개 중 1개 이동");
  await expect(page.getByLabel("자료.txt 선택")).toBeChecked();
  expect(data.has("자료.txt") && data.has("문서/자료.txt")).toBeTruthy();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
});

test("파일을 폴더로 끌어놓으면 확인 후에만 이동", async ({ page }) => {
  const files = await explorer(page);
  const list = page.getByRole("region", { name: "파일 목록" });
  await list.getByText("여름 #1.jpg").dragTo(list.getByText("문서"));
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("문서")).toBeVisible();
  expect(files.has("여름 #1.jpg")).toBeTruthy();
  await dialog.getByText("여기로 이동").click();
  await expect(dialog).not.toBeVisible();
  expect(files.has("문서/여름 #1.jpg")).toBeTruthy();
});

test("한국 공휴일과 일정 밴드, 여러 날 일정 및 초과 건수", async ({ page }) => {
  await setup(page);
  await page.clock.setFixedTime(new Date("2027-02-06T15:00:00Z"));
  const items = ["가족👨‍👩‍👧‍👦과함께여행일정", "점심 약속", "산책", "저녁 식사"].map(
    (title, id) => ({
      title,
      id: String(id),
      start: "2027-02-07",
      end: id === 0 ? "2027-02-08" : "2027-02-07",
      allDay: true,
    }),
  );
  await page.route("**/api/calendar/**", (r) =>
    r.fulfill({
      json: {
        success: true,
        data: r.request().url().endsWith("/status")
          ? true
          : { items, next: "" },
      },
    }),
  );
  await page.goto("/#calendar");
  const day = page.locator(".date-grid button[aria-current]");
  await expect(day.locator(".event-band")).toHaveText([
    "가족👨‍👩‍👧‍👦과함께여행",
    "점심 약속",
    "산책",
  ]);
  await expect(day.locator("small")).toHaveText("+1");
  await expect(day.locator(".holiday-name")).toHaveText("설날");
  await expect(page.locator(".agenda article")).toHaveCount(4);
  await expect(page.locator(".agenda")).toContainText(items[0].title);
  await page.setViewportSize({ width: 360, height: 780 });
  await expect(
    page.locator('[aria-label^="2027-02-08"] .event-band'),
  ).toHaveCount(1);
  await page.locator('[aria-label^="2027-02-09"]').click();
  await expect(page.locator(".agenda")).toContainText("대체공휴일(설날)");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
});

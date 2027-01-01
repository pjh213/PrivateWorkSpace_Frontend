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

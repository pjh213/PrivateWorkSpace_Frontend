import { defineConfig, loadEnv, type Connect } from "vite";
import react from "@vitejs/plugin-react";

// Spring redirects successful logins to its JSON endpoint. Return the browser to the SPA instead.
function callback(target: string): Connect.NextHandleFunction {
  return async (req, res, next) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== "/login/oauth2/code/google" || req.method !== "GET")
      return next();
    let destination = "/#denied";
    try {
      const upstream = await fetch(new URL(url.pathname + url.search, target), {
        redirect: "manual",
        headers: { cookie: req.headers.cookie ?? "" },
        signal: AbortSignal.timeout(20000),
      });
      res.setHeader("Set-Cookie", upstream.headers.getSetCookie());
      if (upstream.status === 302 || upstream.status === 303) destination = "/";
      if (
        upstream.status === 403 &&
        upstream.headers.get("content-type")?.includes("application/json")
      ) {
        const response = await upstream.json();
        if (
          response.error === "APPROVAL_PENDING" &&
          /^[0-9a-f-]{36}$/i.test(response.data)
        ) {
          destination = "/#pending=" + response.data;
        }
      }
    } catch {
      destination = "/#unavailable";
    }
    res
      .writeHead(303, {
        Location: destination,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      })
      .end();
  };
}

export default defineConfig(({ mode }) => {
  const target =
    loadEnv(mode, process.cwd(), "BACKEND_").BACKEND_URL ||
    "http://127.0.0.1:18080";
  const server = {
    host: "127.0.0.1",
    port: 8080,
    strictPort: true,
    cors: false,
    proxy: { "/api/": target, "/oauth2/": target },
  };
  return {
    plugins: [
      react(),
      {
        name: "google-login-return",
        configureServer(s) {
          s.middlewares.use(callback(target));
        },
        configurePreviewServer(s) {
          s.middlewares.use(callback(target));
        },
      },
    ],
    server,
    preview: server,
  };
});

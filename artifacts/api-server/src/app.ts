import fs from "fs";
import path from "path";
import express, { type Express, type ErrorRequestHandler } from "express";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import { clerkMiddleware } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import router from "./routes";
import { logger } from "./lib/logger";
import { HttpError } from "./lib/store";
import { CLERK_PROXY_PATH, clerkProxyMiddleware, getClerkProxyHost } from "./middlewares/clerkProxyMiddleware";

const app: Express = express();
app.set("trust proxy", 1);
// Local guest preview: skip Clerk entirely. Mirrors VITE_GUEST_ONLY on the web build.
const guestOnly = process.env.GUEST_ONLY === "1";

const STATIC_ASSET_RE = /^\/(?:assets\/|favicon\.|robots\.txt$|manifest\.webmanifest$|.*\.(?:js|css|map|png|jpg|jpeg|gif|svg|ico|webp|woff2?|ttf|eot)$)/i;

const publicDir = process.env.PUBLIC_DIR
  ? path.resolve(process.env.PUBLIC_DIR)
  : path.resolve(process.cwd(), "public");
const hasPublicDir = fs.existsSync(publicDir);

app.use(
  pinoHttp({
    logger,
    customLogLevel(req, res, err) {
      if (err || res.statusCode >= 500) return "error";
      if (res.statusCode >= 400) return "warn";
      const urlPath = req.url?.split("?")[0] ?? "";
      if (urlPath === "/api/healthz" || STATIC_ASSET_RE.test(urlPath)) {
        return "silent";
      }
      return "info";
    },
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());
if (hasPublicDir) {
  app.use(
    "/assets",
    express.static(path.join(publicDir, "assets"), {
      maxAge: "1y",
      immutable: true,
    }),
  );
  app.use(
    express.static(publicDir, {
      setHeaders(res, filePath) {
        if (path.basename(filePath) === "index.html") {
          res.setHeader("Cache-Control", "no-cache");
        }
      },
    }),
  );
}
app.use(cookieParser());
app.use(express.json({ limit: "64kb" }));
if (!guestOnly) {
  app.use(clerkMiddleware((req) => ({
    publishableKey: publishableKeyFromHost(
      getClerkProxyHost(req) ?? "",
      process.env.CLERK_PUBLISHABLE_KEY,
    ),
  })));
}

app.use("/api", router);

if (hasPublicDir) {
  app.get("/{*path}", (req, res, next) => {
    if (req.path.startsWith("/api")) return next();
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.join(publicDir, "index.html"));
  });
}
const handleError: ErrorRequestHandler = (err, req, res, _next) => {
  if (res.headersSent) { res.end(); return; }
  if (err instanceof HttpError) { res.status(err.status).json({ error: err.message }); return; }
  const status = err?.type === "entity.too.large" ? 413 : err instanceof SyntaxError ? 400 : 503;
  req.log.warn({ category: status === 503 ? "storage_or_service_failure" : "invalid_input" }, "Request failed");
  res.status(status).json({ error: status === 413 ? "Request exceeds the 64 KB limit." : status === 400 ? "Invalid JSON request." : "Your work could not be saved. Keep this tab open and retry. Nothing has been marked as saved." });
};
app.use(handleError);

export default app;

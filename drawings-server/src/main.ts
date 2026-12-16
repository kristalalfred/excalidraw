import fs from "fs";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";

import { openApi } from "./open";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const APP_DIR = path.join(ROOT, "excalidraw-app/build");

const TYPES: Record<string, string> = {
  ".css": "text/css",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".js": "text/javascript",
  ".json": "application/json",
  ".map": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".xml": "application/xml",
};

const isAppPage = (pathname: string) =>
  pathname === "/" || /^\/d\/[\w-]+$/.test(pathname);

const findFile = (pathname: string) => {
  if (isAppPage(pathname)) {
    return path.join(APP_DIR, "index.html");
  }
  const file = path.join(APP_DIR, path.normalize(pathname));
  return file.startsWith(APP_DIR + path.sep) &&
    fs.statSync(file, { throwIfNoEntry: false })?.isFile()
    ? file
    : null;
};

const serveApp = (req: http.IncomingMessage, res: http.ServerResponse) => {
  let pathname;
  try {
    pathname = decodeURIComponent(
      new URL(req.url ?? "/", "http://localhost").pathname,
    );
  } catch {
    res.writeHead(400).end();
    return;
  }
  const file = findFile(pathname);
  if (!file) {
    res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
    return;
  }
  res.writeHead(200, {
    "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream",
    "Cache-Control": pathname.startsWith("/assets/")
      ? "public, max-age=31536000, immutable"
      : "no-cache",
    "Content-Security-Policy": "frame-ancestors 'self'",
    "Referrer-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
  });
  fs.createReadStream(file).pipe(res);
};

const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 3033);

const handleApiRequest = await openApi(path.join(ROOT, ".drawings"), {
  isPublic: host !== "127.0.0.1",
});

http
  .createServer(async (req, res) => {
    if (!(await handleApiRequest(req, res))) {
      serveApp(req, res);
    }
  })
  .listen(port, host, () => {
    console.info(`http://${host}:${port}`);
  });

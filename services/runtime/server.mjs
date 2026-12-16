import { shutdownTelemetry } from "../telemetry/register.mjs";
import { spawn } from "node:child_process";
import { createReadStream, existsSync, statSync } from "node:fs";
import { Agent, createServer, request as httpRequest } from "node:http";
import { extname, join, normalize } from "node:path";
import { constants, createBrotliCompress, createGzip } from "node:zlib";

const root = join(process.cwd(), "dist");
const port = Number(process.env.PORT ?? 8080);
const services = [
  spawn("node_modules/.bin/tsx", ["services/profile-media/server.ts"], {
    stdio: "inherit",
    env: {
      ...process.env,
      OTEL_SERVICE_NAME: `${process.env.OTEL_SERVICE_NAME ?? "travelbuddy"}-media`,
    },
  }),
  spawn("node_modules/.bin/tsx", ["services/payments/server.ts"], {
    stdio: "inherit",
    env: {
      ...process.env,
      OTEL_SERVICE_NAME: `${process.env.OTEL_SERVICE_NAME ?? "travelbuddy"}-payments`,
    },
  }),
  spawn("node_modules/.bin/tsx", ["services/verification/server.ts"], {
    stdio: "inherit",
    env: {
      ...process.env,
      OTEL_SERVICE_NAME: `${process.env.OTEL_SERVICE_NAME ?? "travelbuddy"}-verification`,
    },
  }),
];
// Missing APNs configuration disables push without stopping the web service.
const pushWorker = spawn("node_modules/.bin/tsx", ["services/push/worker.ts"], {
  stdio: "inherit",
  env: {
    ...process.env,
    OTEL_SERVICE_NAME: `${process.env.OTEL_SERVICE_NAME ?? "travelbuddy"}-push`,
  },
});
pushWorker.on("error", () =>
  console.error("Could not start the iPhone push worker."),
);
const verificationWorker = spawn(
  "node_modules/.bin/tsx",
  ["services/verification/worker.ts"],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      OTEL_SERVICE_NAME: `${process.env.OTEL_SERVICE_NAME ?? "travelbuddy"}-verification-worker`,
    },
  },
);
verificationWorker.on("error", () =>
  console.error("Could not start the verification worker."),
);
let stopping = false;
pushWorker.on("exit", (code) => {
  if (!stopping && code !== 0) stop(1);
});
verificationWorker.on("exit", (code) => {
  if (!stopping && code !== 0) stop(1);
});

const proxyAgent = new Agent({
  keepAlive: true,
  keepAliveMsecs: 15_000,
  maxSockets: 64,
});

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  proxyAgent.destroy();
  for (const child of [...services, pushWorker, verificationWorker])
    child.kill("SIGTERM");
  server.close(async () => {
    await shutdownTelemetry();
    process.exit(code);
  });
  setTimeout(() => process.exit(code), 40000).unref();
}

function probe(port, path) {
  return new Promise((resolve) => {
    const request = httpRequest(
      { hostname: "127.0.0.1", port, path, method: "GET", agent: proxyAgent },
      (response) => {
        response.resume();
        resolve(
          (response.statusCode ?? 500) >= 200 &&
            (response.statusCode ?? 500) < 300,
        );
      },
    );
    request.setTimeout(1000, () => request.destroy());
    request.on("error", () => resolve(false));
  });
}

for (const child of services) {
  child.on("error", (error) => {
    console.error("Could not start an application service.", error);
    stop(1);
  });
  child.on("exit", (code) => {
    if (!stopping) stop(code || 1);
  });
}
process.on("SIGTERM", () => stop());
process.on("SIGINT", () => stop());

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

const compressibleTypes = /^(text\/|application\/(json|javascript)|image\/svg\+xml)/i;

const dirCache = new Map();
function isDir(filePath) {
  if (dirCache.has(filePath)) return dirCache.get(filePath);
  const result = existsSync(filePath) && statSync(filePath).isDirectory();
  if (dirCache.size < 2048) dirCache.set(filePath, result);
  return result;
}

// Cache static file metadata in memory (dist is immutable in production).
const statCache = new Map();
function getStaticMeta(filePath) {
  if (statCache.has(filePath)) return statCache.get(filePath);
  if (!existsSync(filePath)) {
    if (statCache.size < 2048) statCache.set(filePath, null);
    return null;
  }
  const info = statSync(filePath);
  if (!info.isFile()) {
    if (statCache.size < 2048) statCache.set(filePath, null);
    return null;
  }
  const ext = extname(filePath);
  const brPath = `${filePath}.br`;
  const gzPath = `${filePath}.gz`;
  const brSize = existsSync(brPath) ? statSync(brPath).size : null;
  const gzSize = existsSync(gzPath) ? statSync(gzPath).size : null;
  const tagBase = `${info.size.toString(16)}-${Math.trunc(info.mtimeMs).toString(16)}`;
  const meta = {
    filePath,
    ext,
    contentType: contentTypes[ext] ?? "application/octet-stream",
    size: info.size,
    tagBase,
    brPath: brSize !== null ? brPath : null,
    brSize,
    gzPath: gzSize !== null ? gzPath : null,
    gzSize,
  };
  if (statCache.size < 2048) statCache.set(filePath, meta);
  return meta;
}

function negotiateEncoding(acceptEncoding) {
  const header = String(acceptEncoding ?? "").toLowerCase();
  if (header.includes("br")) return "br";
  if (header.includes("gzip")) return "gzip";
  return null;
}

function cacheControlFor(filePath, ext) {
  if (filePath.startsWith(`${root}/assets/`)) {
    return "public, max-age=31536000, immutable";
  }
  if (ext === ".html") {
    return "public, max-age=0, must-revalidate";
  }
  return "public, max-age=86400, stale-while-revalidate=604800";
}

function etagMatches(ifNoneMatch, etag) {
  if (!ifNoneMatch) return false;
  return String(ifNoneMatch)
    .split(",")
    .some((tag) => tag.trim() === etag || tag.trim() === "*");
}

const server = createServer(async (req, res) => {
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  if (path === "/livez" || path === "/healthz") {
    res
      .writeHead(stopping ? 503 : 200, { "content-type": "text/plain" })
      .end(stopping ? "stopping" : "ok");
    return;
  }
  if (path === "/readyz") {
    const ready =
      !stopping &&
      (await Promise.all([
        probe(5174, "/profile-media/health"),
        probe(5175, "/payments-api/health"),
        probe(5176, "/verification-api/health"),
      ]).then((results) => results.every(Boolean)));
    res
      .writeHead(ready ? 200 : 503, { "content-type": "text/plain" })
      .end(ready ? "ready" : "starting");
    return;
  }

  const upstreamPort = path.startsWith("/profile-media/")
    ? 5174
    : path.startsWith("/payments-api/")
      ? 5175
      : path.startsWith("/verification-api/")
        ? 5176
        : undefined;
  if (upstreamPort) {
    const clientEncoding = negotiateEncoding(req.headers["accept-encoding"]);
    const proxy = httpRequest(
      {
        hostname: "127.0.0.1",
        port: upstreamPort,
        path: req.url,
        method: req.method,
        headers: req.headers,
        agent: proxyAgent,
      },
      (upstream) => {
        const headers = { ...upstream.headers };
        const ct = String(headers["content-type"] ?? "");
        const contentLength = Number(headers["content-length"] ?? 0);
        const alreadyEncoded = Boolean(headers["content-encoding"]);
        const statusCode = upstream.statusCode ?? 502;
        const shouldCompress =
          clientEncoding &&
          !alreadyEncoded &&
          statusCode !== 204 &&
          statusCode !== 304 &&
          compressibleTypes.test(ct) &&
          (contentLength === 0 || contentLength >= 512) &&
          req.method !== "HEAD" &&
          req.method !== "OPTIONS";
        if (shouldCompress) {
          delete headers["content-length"];
          headers["content-encoding"] = clientEncoding;
          const existingVary = headers.vary ? `${headers.vary}, ` : "";
          headers.vary = existingVary.toLowerCase().includes("accept-encoding")
            ? headers.vary
            : `${existingVary}Accept-Encoding`;
          res.writeHead(upstream.statusCode ?? 502, headers);
          const compressor =
            clientEncoding === "br"
              ? createBrotliCompress({
                  params: { [constants.BROTLI_PARAM_QUALITY]: 4 },
                })
              : createGzip({ level: 6 });
          upstream.pipe(compressor).pipe(res);
          return;
        }
        res.writeHead(upstream.statusCode ?? 502, headers);
        upstream.pipe(res);
      },
    );
    proxy.setTimeout(55000, () =>
      proxy.destroy(new Error("Upstream timed out")),
    );
    proxy.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end("Application service unavailable");
    });
    req.pipe(proxy);
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { allow: "GET, HEAD" }).end("Method not allowed");
    return;
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(path);
  } catch {
    res.writeHead(400).end("Bad request");
    return;
  }
  if (decodedPath.endsWith(".br") || decodedPath.endsWith(".gz")) {
    res.writeHead(404).end("Not found");
    return;
  }
  let filePath = normalize(join(root, decodedPath));
  if (!filePath.startsWith(`${root}/`) && filePath !== root) {
    res.writeHead(400).end("Bad request");
    return;
  }
  if (isDir(filePath)) {
    filePath = join(filePath, "index.html");
  }
  let meta = getStaticMeta(filePath);
  if (!meta) {
    meta = getStaticMeta(join(root, "index.html"));
  }
  if (!meta) {
    res.writeHead(404).end("Not found");
    return;
  }

  const acceptEncoding = String(req.headers["accept-encoding"] ?? "").toLowerCase();
  let encoding = null;
  let targetPath = meta.filePath;
  let targetSize = meta.size;
  if (meta.brPath && acceptEncoding.includes("br")) {
    encoding = "br";
    targetPath = meta.brPath;
    targetSize = meta.brSize;
  } else if (meta.gzPath && acceptEncoding.includes("gzip")) {
    encoding = "gzip";
    targetPath = meta.gzPath;
    targetSize = meta.gzSize;
  }

  const etag = `W/"${meta.tagBase}${encoding ? `-${encoding}` : ""}"`;
  const headers = {
    "content-type": meta.contentType,
    "cache-control": cacheControlFor(meta.filePath, meta.ext),
    etag,
    "x-content-type-options": "nosniff",
  };
  if (meta.brPath || meta.gzPath) {
    headers.vary = "Accept-Encoding";
  }
  if (encoding) {
    headers["content-encoding"] = encoding;
  }

  if (etagMatches(req.headers["if-none-match"], etag)) {
    res.writeHead(304, headers).end();
    return;
  }

  headers["content-length"] = targetSize;
  res.writeHead(200, headers);
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  createReadStream(targetPath).pipe(res);
});

server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

server.listen(port, "0.0.0.0", () =>
  console.log(`TravelBuddy listening on ${port}.`),
);

/**
 * Servidor estático local — só precisa do Node.js (sem npm/npx).
 * Na pasta grupodkempreendimentos:
 *   node server.cjs
 * Abra: http://localhost:3000/
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const { appKeyFromPath, applyAppHtmlIdentity } = require("./lib/dk-app-html-identity.cjs");
const localSnapshot = require("./lib/dk-local-snapshot-store.cjs");
const localPortalAuth = require("./lib/dk-local-portal-auth.cjs");

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const LOCAL_CLIENTES_SYNC_FILE = path.join(ROOT, ".dk-clientes-sync.json");

function loadEnvFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return;
    const text = fs.readFileSync(filePath, "utf8");
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const i = line.indexOf("=");
      const k = line.slice(0, i).trim();
      let v = line.slice(i + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (k && process.env[k] == null) process.env[k] = v;
    }
  } catch {
    /* ignore */
  }
}
loadEnvFile("C:\\DK-SERVER\\dk-local.env");
loadEnvFile(path.join(ROOT, ".env.local"));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

function safeJoin(root, urlPath) {
  const decoded = decodeURIComponent(String(urlPath).split("?")[0]);
  let p = path.normalize(path.join(root, decoded)).replace(/^(\.\.[\/\\])+/, "");
  if (!p.startsWith(root)) return null;
  return p;
}

function toPathname(rawUrl) {
  try {
    return new URL(String(rawUrl || "/"), "http://localhost").pathname || "/";
  } catch {
    return "/";
  }
}

function readJsonBody(req, cb) {
  let body = "";
  req.on("data", (chunk) => {
    body += String(chunk || "");
    if (body.length > 8 * 1024 * 1024) {
      cb(new Error("payload_too_large"));
      req.destroy();
    }
  });
  req.on("end", () => {
    if (!body.trim()) return cb(null, {});
    try {
      cb(null, JSON.parse(body));
    } catch {
      cb(new Error("invalid_json"));
    }
  });
}

function readLocalClientesSync() {
  try {
    const raw = fs.readFileSync(LOCAL_CLIENTES_SYNC_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalClientesSync(list) {
  const safe = Array.isArray(list) ? list : [];
  fs.writeFileSync(LOCAL_CLIENTES_SYNC_FILE, JSON.stringify(safe), "utf8");
}

function isUnitAppPath(pathname) {
  const p = String(pathname || "/").toLowerCase().replace(/\/$/, "") || "/";
  return (
    p === "/grupodk" ||
    p === "/grupodk.html" ||
    p === "/dklocadora" ||
    p === "/dklocadora.html" ||
    p === "/dkcentroautomotivo" ||
    p === "/dkcentroautomotivo.html" ||
    p === "/dkconstrutora" ||
    p === "/dkconstrutora.html"
  );
}

function sendPortalIndex(res, pathname) {
  const indexPath = path.join(ROOT, "index.html");
  let html = fs.readFileSync(indexPath, "utf8");
  html = applyAppHtmlIdentity(html, appKeyFromPath(pathname));
  res.writeHead(200, {
    "Content-Type": MIME[".html"],
    "Cache-Control": "no-store",
  });
  res.end(html);
}

const server = http.createServer((req, res) => {
  const pathname = toPathname(req.url);

  // Login local (equipa/cliente) — autentica contra o snapshot do servidor.
  if (pathname === "/api/dk-portal-auth") {
    if (req.method === "OPTIONS") {
      localPortalAuth.handleOptions(res);
      return;
    }
    if (req.method === "POST") {
      readJsonBody(req, (err, body) => {
        if (err) {
          res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, reason: "invalid_json" }));
          return;
        }
        localPortalAuth.handlePost(res, body || {});
      });
      return;
    }
    res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, reason: "method" }));
    return;
  }

  // Snapshot da rede interna — mesmos paths da nuvem, dados só no servidor local.
  if (pathname === "/api/dk-cloud-snapshot") {
    if (req.method === "OPTIONS") {
      localSnapshot.handleOptions(res);
      return;
    }
    if (req.method === "GET") {
      let query = {};
      try {
        query = Object.fromEntries(new URL(req.url, "http://localhost").searchParams.entries());
      } catch {
        query = {};
      }
      localSnapshot.handleGet(res, query);
      return;
    }
    if (req.method === "POST") {
      readJsonBody(req, (err, body) => {
        if (err) {
          const code = String(err.message || "") === "payload_too_large" ? 413 : 400;
          res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, success: false, error: String(err.message || "invalid_request") }));
          return;
        }
        localSnapshot.handlePost(req, res, body || {});
      });
      return;
    }
    res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, error: "method_not_allowed" }));
    return;
  }

  // API local de sincronização: unifica cadastro entre navegadores no localhost.
  if (pathname === "/api/cadastro-clientes") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === "GET") {
      const data = readLocalClientesSync();
      res.writeHead(200);
      res.end(JSON.stringify({ ok: true, data }));
      return;
    }
    if (req.method === "POST") {
      readJsonBody(req, (err, body) => {
        if (err) {
          const code = String(err.message || "") === "payload_too_large" ? 413 : 400;
          res.writeHead(code);
          res.end(JSON.stringify({ ok: false, error: String(err.message || "invalid_request") }));
          return;
        }
        const list = Array.isArray(body?.data) ? body.data : [];
        writeLocalClientesSync(list);
        res.writeHead(200);
        res.end(JSON.stringify({ ok: true, count: list.length }));
      });
      return;
    }
    res.writeHead(405);
    res.end(JSON.stringify({ ok: false, error: "method_not_allowed" }));
    return;
  }

  if (req.method !== "GET") {
    res.writeHead(405);
    res.end();
    return;
  }

  if (isUnitAppPath(pathname)) {
    try {
      sendPortalIndex(res, pathname);
    } catch {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Falha ao abrir o app.");
    }
    return;
  }

  const wantedPath = pathname === "/" ? "/index.html" : pathname;
  let filePath = safeJoin(ROOT, wantedPath);
  if (!filePath) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.stat(filePath, (err, st) => {
    if (!err && st.isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      const type = MIME[ext] || "application/octet-stream";
      res.writeHead(200, { "Content-Type": type });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    // Fallback SPA: para rotas sem extensão, devolve o index.
    if (!path.extname(pathname)) {
      try {
        sendPortalIndex(res, pathname);
      } catch {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Não encontrado — confira se abriu http://localhost:" + PORT + "/ e se o servidor está rodando nesta pasta.");
      }
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Não encontrado — confira se abriu http://localhost:" + PORT + "/ e se o servidor está rodando nesta pasta.");
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log("Grupo DK — servidor local");
  console.log("  http://localhost:" + PORT + "/");
  console.log("Pare com Ctrl+C");
});

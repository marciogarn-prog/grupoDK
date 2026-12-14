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
const localMaquinaVirtual = require("./lib/dk-local-maquina-virtual.cjs");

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
    if (body.length > 32 * 1024 * 1024) {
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

const MONITOR_LOG = path.join("C:\\DK-SERVER", "monitor-http.log");
const monitorClients = new Map(); // ip -> { hits, lastPath, lastAt, firstAt }

function clientIp(req) {
  const xf = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  if (xf) return xf;
  return String(req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : "")
    .replace(/^::ffff:/, "")
    .trim();
}

function noteClient(req, pathname) {
  try {
    const ip = clientIp(req);
    if (!ip || ip === "127.0.0.1" || ip === "::1") return;
    const now = new Date().toISOString();
    const prev = monitorClients.get(ip);
    if (!prev) {
      monitorClients.set(ip, { hits: 1, lastPath: pathname, lastAt: now, firstAt: now });
      const line = `[${now}] NOVA_MAQUINA ip=${ip} path=${pathname}\n`;
      try {
        fs.appendFileSync(MONITOR_LOG, line, "utf8");
      } catch {
        /* ignore */
      }
      console.log(line.trim());
    } else {
      prev.hits += 1;
      prev.lastPath = pathname;
      prev.lastAt = now;
    }
  } catch {
    /* ignore */
  }
}

const server = http.createServer((req, res) => {
  const pathname = toPathname(req.url);
  noteClient(req, pathname);

  // Monitoramento: quem está a ligar ao servidor.
  if (pathname === "/api/dk-monitor") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    const clients = Array.from(monitorClients.entries())
      .map(([ip, info]) => ({ ip, ...info }))
      .sort((a, b) => String(b.lastAt).localeCompare(String(a.lastAt)));
    res.writeHead(200);
    res.end(
      JSON.stringify({
        ok: true,
        server: "192.168.1.107:3000",
        now: new Date().toISOString(),
        clients,
        total: clients.length,
      })
    );
    return;
  }

  /* Login leve: só a raiz com ?dkModo=local (atalho antigo). index.html NÃO redireciona — evita loop. */
  if (req.method === "GET" && pathname === "/") {
    let q = {};
    try {
      q = Object.fromEntries(new URL(req.url, "http://localhost").searchParams.entries());
    } catch {
      q = {};
    }
    const modo = String(q.dkModo || "").toLowerCase();
    if (modo === "local" || modo === "1") {
      res.writeHead(302, {
        Location: "/app-local.html?dkModo=local",
        "Cache-Control": "no-store",
      });
      res.end();
      return;
    }
  }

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

  // Máquinas virtuais locais (réplica das VMs da nuvem em C:\DK-SERVER\data\vms).
  if (pathname === "/api/dk-maquina-virtual") {
    if (req.method === "OPTIONS") {
      localMaquinaVirtual.handleOptions(res);
      return;
    }
    if (req.method === "GET") {
      let query = {};
      try {
        query = Object.fromEntries(new URL(req.url, "http://localhost").searchParams.entries());
      } catch {
        query = {};
      }
      localMaquinaVirtual.handleGet(req, res, query);
      return;
    }
    if (req.method === "POST") {
      readJsonBody(req, (err, body) => {
        if (err) {
          const code = String(err.message || "") === "payload_too_large" ? 413 : 400;
          res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, reason: String(err.message || "invalid_request") }));
          return;
        }
        localMaquinaVirtual.handlePost(req, res, body || {});
      });
      return;
    }
    res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, reason: "method" }));
    return;
  }

  // Ocupação de área (cadeado): no servidor local não há Redis — sempre livre.
  if (pathname === "/api/dk-area-trabalho") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, X-DK-Portal-Token, X-DK-Deploy-Channel, X-DK-Client-Protocol, X-DK-User-Active"
    );
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === "GET" || req.method === "POST") {
      const livre = { ok: true, livre: true, local: true, areas: {}, sessoes: [] };
      if (req.method === "POST") {
        readJsonBody(req, () => {
          res.writeHead(200);
          res.end(JSON.stringify(livre));
        });
        return;
      }
      res.writeHead(200);
      res.end(JSON.stringify(livre));
      return;
    }
    res.writeHead(405);
    res.end(JSON.stringify({ ok: false, reason: "method" }));
    return;
  }

  // Presença da equipa: stub local (sem Redis).
  if (pathname === "/api/dk-equipa-presenca") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, X-DK-Portal-Token, X-DK-Deploy-Channel, X-DK-Client-Protocol, X-DK-User-Active"
    );
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === "GET" || req.method === "POST") {
      const body = { ok: true, local: true, cpfs: [], sessoes: [] };
      if (req.method === "POST") {
        readJsonBody(req, () => {
          res.writeHead(200);
          res.end(JSON.stringify(body));
        });
        return;
      }
      res.writeHead(200);
      res.end(JSON.stringify(body));
      return;
    }
    res.writeHead(405);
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

  // Cadastros oficiais = snapshot do servidor (não nuvem). Sync file é só espelho auxiliar.
  function snapshotKeyList(key) {
    try {
      const store = localSnapshot.readStore();
      const list = store && store.payload ? store.payload[key] : null;
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }
  async function writeSnapshotKeyList(key, list) {
    const store = localSnapshot.readStore() || { payload: {}, updated_at: null };
    const payload = store.payload && typeof store.payload === "object" ? { ...store.payload } : {};
    let next = Array.isArray(list) ? list : [];
    /* Senhas: servidor local manda; POST sem senhaUpdatedAt mais novo não reaplica senha velha. */
    if (key === "dk_funcionarios_access") {
      const prev = Array.isArray(payload.dk_funcionarios_access) ? payload.dk_funcionarios_access : [];
      next =
        typeof localSnapshot.mergeFuncionariosAccess === "function"
          ? localSnapshot.mergeFuncionariosAccess(prev, next)
          : next;
    }
    payload[key] = next;
    const durable =
      typeof localSnapshot.writeStoreDurable === "function"
        ? localSnapshot.writeStoreDurable
        : async (p, u) => localSnapshot.writeStore(p, u);
    return durable(payload, new Date().toISOString());
  }

  function handleCadastroLista(res, req, key) {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-DK-Portal-Token");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === "GET") {
      const cached =
        typeof localSnapshot.getCachedListJson === "function" ? localSnapshot.getCachedListJson(key) : null;
      if (cached) {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(cached);
        return;
      }
      let data = snapshotKeyList(key);
      if (key === "dk_clientes_cadastro" && (!data || !data.length)) {
        data = readLocalClientesSync();
      }
      const body = JSON.stringify({ ok: true, local: true, source: "servidor_local", data });
      if (typeof localSnapshot.setCachedListJson === "function") {
        try {
          localSnapshot.setCachedListJson(key, body);
        } catch {
          /* ignore */
        }
      }
      res.writeHead(200);
      res.end(body);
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
        Promise.resolve()
          .then(() => writeSnapshotKeyList(key, list))
          .then((row) => {
            if (key === "dk_clientes_cadastro") writeLocalClientesSync(list);
            res.writeHead(200);
            res.end(
              JSON.stringify({
                ok: true,
                local: true,
                source: "servidor_local",
                count: list.length,
                updated_at: row && row.updated_at ? row.updated_at : null,
                durable: true,
              })
            );
          })
          .catch((eWrite) => {
            res.writeHead(500);
            res.end(JSON.stringify({ ok: false, error: String(eWrite && eWrite.message ? eWrite.message : eWrite) }));
          });
      });
      return;
    }
    res.writeHead(405);
    res.end(JSON.stringify({ ok: false, error: "method_not_allowed" }));
  }

  if (pathname === "/api/cadastro-clientes") {
    handleCadastroLista(res, req, "dk_clientes_cadastro");
    return;
  }
  if (pathname === "/api/cadastro-veiculos") {
    handleCadastroLista(res, req, "dk_veiculos_cadastro");
    return;
  }
  if (pathname === "/api/cadastro-locacoes") {
    handleCadastroLista(res, req, "dk_locacoes_cadastro");
    return;
  }
  if (pathname === "/api/cadastro-funcionarios") {
    handleCadastroLista(res, req, "dk_funcionarios_access");
    return;
  }
  if (pathname === "/api/cadastro-manutencoes-rapidas") {
    handleCadastroLista(res, req, "dk_manutencoes_rapidas_v1");
    return;
  }
  if (pathname === "/api/cadastro-financeiro-ceo") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-DK-Portal-Token");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === "GET") {
      try {
        const store = localSnapshot.readStore();
        const p = store && store.payload && typeof store.payload === "object" ? store.payload : {};
        const data = {
          dk_financeiro_ceo_despesas_v1: Array.isArray(p.dk_financeiro_ceo_despesas_v1)
            ? p.dk_financeiro_ceo_despesas_v1
            : [],
          dk_financeiro_ceo_situacao_pag_v1: Array.isArray(p.dk_financeiro_ceo_situacao_pag_v1)
            ? p.dk_financeiro_ceo_situacao_pag_v1
            : [],
          dk_financeiro_ceo_fontes_v1: Array.isArray(p.dk_financeiro_ceo_fontes_v1)
            ? p.dk_financeiro_ceo_fontes_v1
            : [],
          dk_financeiro_ceo_cartoes_v1: Array.isArray(p.dk_financeiro_ceo_cartoes_v1)
            ? p.dk_financeiro_ceo_cartoes_v1
            : [],
          dk_financeiro_despesas_v1: Array.isArray(p.dk_financeiro_despesas_v1)
            ? p.dk_financeiro_despesas_v1
            : [],
        };
        res.writeHead(200);
        res.end(
          JSON.stringify({
            ok: true,
            success: true,
            local: true,
            source: "servidor_local",
            data,
            vazio: false,
          })
        );
      } catch (e) {
        res.writeHead(500);
        res.end(JSON.stringify({ ok: false, reason: String(e && e.message ? e.message : e) }));
      }
      return;
    }
    res.writeHead(405);
    res.end(JSON.stringify({ ok: false, reason: "method" }));
    return;
  }

  // Pagamentos oficiais espelhados no snapshot (sem ir à nuvem).
  if (pathname === "/api/dk-pagamento-locacao") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-DK-Portal-Token, X-DK-Client-Protocol");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== "GET") {
      res.writeHead(405);
      res.end(JSON.stringify({ ok: false, reason: "method" }));
      return;
    }
    try {
      let inicio = "";
      let fim = "";
      try {
        const q = new URL(req.url, "http://localhost").searchParams;
        inicio = String(q.get("inicio") || "").trim();
        fim = String(q.get("fim") || "").trim();
      } catch {
        inicio = "";
        fim = "";
      }
      const store = localSnapshot.readStore();
      const p = store && store.payload && typeof store.payload === "object" ? store.payload : {};
      let pags = Array.isArray(p.dk_pagamentos_locacao_espelho_v1) ? p.dk_pagamentos_locacao_espelho_v1 : [];
      if (!pags.length) {
        const locs = Array.isArray(p.dk_locacoes_cadastro) ? p.dk_locacoes_cadastro : [];
        pags = [];
        for (const loc of locs) {
          const arr = Array.isArray(loc?.portalLancamentosAluguel) ? loc.portalLancamentosAluguel : [];
          for (const x of arr) {
            pags.push({
              ...x,
              numeroContrato: x.numeroContrato || loc.numeroContrato,
              cpfContrato: x.cpfContrato || loc.cpf,
              placaContrato: x.placaContrato || loc.placa,
              nomeCliente: x.nomeCliente || loc.nome || loc.nomeCliente,
            });
          }
        }
      }
      const parseBr = (br) => {
        const m = String(br || "").trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        if (!m) return null;
        return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
      };
      const d0 = parseBr(inicio);
      const d1 = parseBr(fim || inicio);
      const filtered =
        d0 && d1
          ? pags.filter((x) => {
              const dx = parseBr(x && x.data);
              if (!dx) return false;
              return dx >= d0 && dx <= d1;
            })
          : pags;
      res.writeHead(200);
      res.end(
        JSON.stringify({
          ok: true,
          local: true,
          source: "servidor_local",
          pagamentos: filtered,
          count: filtered.length,
        })
      );
    } catch (e) {
      res.writeHead(500);
      res.end(JSON.stringify({ ok: false, reason: String(e && e.message ? e.message : e) }));
    }
    return;
  }

  // Lançamento de aluguel (APP offline): grava no snapshot local — sem nuvem.
  if (pathname === "/api/dk-lancamento-nuvem") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, X-DK-Portal-Token, X-DK-Deploy-Channel, X-DK-Client-Protocol, X-DK-User-Active"
    );
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === "GET") {
      res.writeHead(200);
      res.end(JSON.stringify({ ok: true, success: true, local: true, fonte: "servidor_local", itens: [] }));
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405);
      res.end(JSON.stringify({ ok: false, reason: "method" }));
      return;
    }
    readJsonBody(req, (err, body) => {
      if (err) {
        const code = String(err.message || "") === "payload_too_large" ? 413 : 400;
        res.writeHead(code);
        res.end(JSON.stringify({ ok: false, reason: String(err.message || "invalid_request") }));
        return;
      }
      try {
        const dig = (v) => String(v || "").replace(/\D/g, "");
        const nc = dig(body?.numeroContrato || body?.pagamento?.numeroContrato).slice(0, 20);
        const pagamento =
          body && body.pagamento && typeof body.pagamento === "object" ? { ...body.pagamento } : null;
        if (!nc || !pagamento) {
          res.writeHead(400);
          res.end(JSON.stringify({ ok: false, reason: "lancamento_incompleto" }));
          return;
        }
        const proto = String(pagamento.protocoloLancamento || "").trim();
        if (!proto) {
          res.writeHead(400);
          res.end(JSON.stringify({ ok: false, reason: "lancamento_incompleto" }));
          return;
        }
        const store = localSnapshot.readStore() || { payload: {}, updated_at: null };
        const payload = store.payload && typeof store.payload === "object" ? { ...store.payload } : {};
        const locs = Array.isArray(payload.dk_locacoes_cadastro) ? payload.dk_locacoes_cadastro.slice() : [];
        const idx = locs.findIndex((l) => dig(l?.numeroContrato || l?.protocolo).slice(0, 20) === nc);
        if (idx < 0) {
          res.writeHead(404);
          res.end(JSON.stringify({ ok: false, reason: "locacao_nao_encontrada", message: "Protocolo não encontrado no servidor local." }));
          return;
        }
        const loc = { ...locs[idx] };
        const lista = Array.isArray(loc.portalLancamentosAluguel) ? loc.portalLancamentosAluguel.slice() : [];
        const ja = lista.findIndex((p) => String(p?.protocoloLancamento || "").trim() === proto);
        if (ja >= 0) {
          res.writeHead(200);
          res.end(
            JSON.stringify({
              ok: true,
              success: true,
              fonte: "servidor_local",
              local: true,
              protocolo: proto,
              idempotente: true,
            })
          );
          return;
        }
        const dataPag = String(pagamento.data || pagamento.dataPagamento || "").trim();
        const valorPag = Number(pagamento.valor);
        const tipo = String(pagamento.tipoMovimento || "").trim().toUpperCase();
        const ehAluguel = !tipo || tipo === "PAGAMENTO" || tipo === "ALUGUEL";
        if (ehAluguel && dataPag && Number.isFinite(valorPag) && valorPag > 0) {
          const dup = lista.some((p) => {
            const t = String(p?.tipoMovimento || "").trim().toUpperCase();
            const alug = !t || t === "PAGAMENTO" || t === "ALUGUEL";
            if (!alug) return false;
            const v = Number(p?.valor);
            if (!Number.isFinite(v) || Math.round(v * 100) !== Math.round(valorPag * 100)) return false;
            return String(p?.data || p?.dataPagamento || "").trim() === dataPag;
          });
          if (dup) {
            res.writeHead(409);
            res.end(
              JSON.stringify({
                ok: false,
                success: false,
                reason: "duplicate_payment_same_day_value",
                message: "Já existe um pagamento com o mesmo valor nesta data neste contrato.",
              })
            );
            return;
          }
        }
        lista.push(pagamento);
        loc.portalLancamentosAluguel = lista;
        locs[idx] = loc;
        payload.dk_locacoes_cadastro = locs;

        const espelho = Array.isArray(payload.dk_pagamentos_locacao_espelho_v1)
          ? payload.dk_pagamentos_locacao_espelho_v1.slice()
          : [];
        if (!espelho.some((p) => String(p?.protocoloLancamento || "").trim() === proto)) {
          espelho.push({
            ...pagamento,
            numeroContrato: nc,
            cpfContrato: dig(body?.cpf || loc.cpf).slice(0, 11),
            placaContrato: String(body?.placa || loc.placa || "").trim(),
            nomeCliente: String(loc.nome || loc.nomeCliente || "").trim(),
          });
          payload.dk_pagamentos_locacao_espelho_v1 = espelho;
        }

        const durable =
          typeof localSnapshot.writeStoreDurable === "function"
            ? localSnapshot.writeStoreDurable
            : async (p, u) => localSnapshot.writeStore(p, u);
        Promise.resolve(durable(payload, new Date().toISOString()))
          .then((row) => {
            res.writeHead(200);
            res.end(
              JSON.stringify({
                ok: true,
                success: true,
                fonte: "servidor_local",
                local: true,
                durable: true,
                protocolo: proto,
                revision: row && row.updated_at ? row.updated_at : null,
              })
            );
          })
          .catch((e) => {
            res.writeHead(500);
            res.end(JSON.stringify({ ok: false, reason: String(e && e.message ? e.message : e) }));
          });
      } catch (e) {
        res.writeHead(500);
        res.end(JSON.stringify({ ok: false, reason: String(e && e.message ? e.message : e) }));
      }
    });
    return;
  }

  // Auditoria Redis×Supabase não existe na rede interna — servidor local é a base.
  if (pathname === "/api/dk-locacoes-integridade") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    const n = snapshotKeyList("dk_locacoes_cadastro").length;
    res.writeHead(200);
    res.end(
      JSON.stringify({
        ok: true,
        local: true,
        reason: "servidor_local",
        checkedAt: new Date().toISOString(),
        canonical: { count: n, source: "servidor_local" },
        mirror: { available: false, reason: "rede_interna_sem_nuvem", count: n },
        activePlateConflicts: [],
      })
    );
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

server.listen(PORT, "0.0.0.0", () => {
  console.log("Grupo DK — servidor local");
  console.log("  http://localhost:" + PORT + "/");
  console.log("Pare com Ctrl+C");
});

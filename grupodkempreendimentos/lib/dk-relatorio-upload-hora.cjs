/**
 * Diário dos uploads horários servidor → nuvem (relatório PDF Área da equipa).
 * Pasta: C:\DK-SERVER\data\relatorio-upload-hora\YYYY-MM-DD.json
 * Índice de protocolos de envio (únicos, anti-duplicado): protocolos-envio-index.json
 */
"use strict";

const fs = require("fs");
const path = require("path");

const TZ = "America/Sao_Paulo";
const DATA_DIR = process.env.DK_LOCAL_DATA_DIR || "C:\\DK-SERVER\\data";
const JOURNAL_DIR = path.join(DATA_DIR, "relatorio-upload-hora");
const INDEX_FILE = path.join(JOURNAL_DIR, "protocolos-envio-index.json");

function onlyDigits(v) {
  return String(v == null ? "" : v).replace(/\D/g, "");
}

function ensureJournalDir() {
  try {
    fs.mkdirSync(JOURNAL_DIR, { recursive: true });
  } catch {
    /* ignore */
  }
}

function brazilParts(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (t) => {
    const hit = parts.find((p) => p.type === t);
    return hit ? hit.value : "";
  };
  let hour = Number(get("hour"));
  if (hour === 24) hour = 0;
  return {
    ymd: `${get("year")}-${get("month")}-${get("day")}`,
    hour: Number.isFinite(hour) ? hour : 0,
    stamp:
      get("year") +
      get("month") +
      get("day") +
      String(Number.isFinite(hour) ? hour : 0).padStart(2, "0") +
      get("minute") +
      get("second"),
  };
}

function horaLabel(h) {
  const n = Number(h) || 0;
  return `${n}:00`;
}

function mensagemVazio(hora) {
  const h = Number(hora) || 0;
  const prev = h === 0 ? 23 : h - 1;
  return (
    `${horaLabel(h)} - NADA FOI ENVIADO NESSA HORARIO POIS ENTRE ${horaLabel(prev)} E ${horaLabel(h)} NAO EXISTIU MODIFICACAO DE DADOS NO SERVIDOR.`
  );
}

function journalPath(ymd) {
  return path.join(JOURNAL_DIR, `${ymd}.json`);
}

function readDayJournal(ymd) {
  try {
    const raw = fs.readFileSync(journalPath(ymd), "utf8");
    const row = JSON.parse(raw);
    if (!row || typeof row !== "object") return { date: ymd, hours: {} };
    if (!row.hours || typeof row.hours !== "object") row.hours = {};
    return row;
  } catch {
    return { date: ymd, hours: {} };
  }
}

function writeDayJournal(ymd, row) {
  ensureJournalDir();
  const out = {
    date: ymd,
    updatedAt: new Date().toISOString(),
    hours: row && row.hours && typeof row.hours === "object" ? row.hours : {},
  };
  const file = journalPath(ymd);
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(out, null, 2), "utf8");
  fs.renameSync(tmp, file);
  return out;
}

function readEnvioIndex() {
  try {
    const raw = fs.readFileSync(INDEX_FILE, "utf8");
    const row = JSON.parse(raw);
    if (!row || typeof row !== "object") throw new Error("bad");
    if (!row.byItemKey || typeof row.byItemKey !== "object") row.byItemKey = {};
    if (!row.byProtocolo || typeof row.byProtocolo !== "object") row.byProtocolo = {};
    if (!row.seqByStamp || typeof row.seqByStamp !== "object") row.seqByStamp = {};
    return row;
  } catch {
    return { byItemKey: {}, byProtocolo: {}, seqByStamp: {}, updatedAt: null };
  }
}

function writeEnvioIndex(idx) {
  ensureJournalDir();
  const out = {
    updatedAt: new Date().toISOString(),
    byItemKey: idx && idx.byItemKey && typeof idx.byItemKey === "object" ? idx.byItemKey : {},
    byProtocolo: idx && idx.byProtocolo && typeof idx.byProtocolo === "object" ? idx.byProtocolo : {},
    seqByStamp: idx && idx.seqByStamp && typeof idx.seqByStamp === "object" ? idx.seqByStamp : {},
  };
  const tmp = INDEX_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(out, null, 2), "utf8");
  fs.renameSync(tmp, INDEX_FILE);
  return out;
}

/**
 * Protocolo de envio único e não reutilizável para outro item.
 * Formato: ENV + AAAAMMDDHHMMSS + - + NNN (ex.: ENV20261216100000-001)
 * O mesmo itemKey reutiliza o mesmo protocolo (idempotente).
 */
function ensureProtocoloEnvio(itemKey, texto, opts) {
  const key = String(itemKey || "").trim();
  if (!key) return null;
  const idx = readEnvioIndex();
  const existing = idx.byItemKey[key];
  if (existing && existing.protocoloEnvio) {
    if (texto && !existing.texto) existing.texto = String(texto);
    if (opts && opts.ymd) existing.lastYmd = String(opts.ymd);
    if (opts && opts.hour != null) existing.lastHour = Number(opts.hour);
    writeEnvioIndex(idx);
    return {
      protocoloEnvio: String(existing.protocoloEnvio),
      itemKey: key,
      texto: String(existing.texto || texto || ""),
      sincronizado: existing.sincronizado === true,
      sincronizadoAt: existing.sincronizadoAt || null,
      createdAt: existing.createdAt || null,
    };
  }
  const when = opts && opts.at ? new Date(opts.at) : new Date();
  const parts = brazilParts(when);
  const stamp = parts.stamp;
  const seq = (Number(idx.seqByStamp[stamp]) || 0) + 1;
  idx.seqByStamp[stamp] = seq;
  let seqFinal = seq;
  let protocoloEnvio = `ENV${stamp}-${String(seqFinal).padStart(3, "0")}`;
  while (idx.byProtocolo[protocoloEnvio]) {
    seqFinal += 1;
    idx.seqByStamp[stamp] = seqFinal;
    protocoloEnvio = `ENV${stamp}-${String(seqFinal).padStart(3, "0")}`;
  }
  const row = {
    protocoloEnvio,
    itemKey: key,
    texto: String(texto || "").trim(),
    tipo: String((opts && opts.tipo) || "").trim(),
    sincronizado: false,
    sincronizadoAt: null,
    createdAt: when.toISOString(),
    lastYmd: opts && opts.ymd ? String(opts.ymd) : parts.ymd,
    lastHour: opts && opts.hour != null ? Number(opts.hour) : parts.hour,
  };
  idx.byItemKey[key] = row;
  idx.byProtocolo[protocoloEnvio] = key;
  writeEnvioIndex(idx);
  return {
    protocoloEnvio,
    itemKey: key,
    texto: row.texto,
    sincronizado: false,
    sincronizadoAt: null,
    createdAt: row.createdAt,
  };
}

function locKey(loc) {
  const nc = onlyDigits(loc && (loc.numeroContrato || loc.protocolo));
  if (nc) return "nc:" + nc;
  const id = String((loc && (loc.id || loc._id)) || "").trim();
  if (id) return "id:" + id;
  return "";
}

function locFim(loc) {
  return String((loc && (loc.fim || loc.dataFim || loc.dataFinalizacao || "")) || "").trim();
}

function locAtivo(loc) {
  const st = String((loc && (loc.status || loc.situacao || "")) || "")
    .trim()
    .toUpperCase();
  if (st.includes("INATIV") || st.includes("ENCERR") || st.includes("FINAL")) return false;
  return !locFim(loc);
}

function pagamentoKey(loc, pag) {
  const protoLan = String((pag && pag.protocoloLancamento) || "").trim();
  if (protoLan) return "pl:" + protoLan;
  const nc = onlyDigits(loc && (loc.numeroContrato || loc.protocolo));
  const data = String((pag && (pag.data || pag.dataPagamento || "")) || "").trim();
  const valor = Number(pag && pag.valor);
  const ca = Number((pag && (pag.createdAt || pag.id)) || 0);
  const tipo = String((pag && pag.tipoMovimento) || "PAGAMENTO")
    .trim()
    .toUpperCase();
  return `pag:${nc}|${data}|${Number.isFinite(valor) ? valor.toFixed(2) : "?"}|${ca}|${tipo}`;
}

function clienteLabel(loc, clientesByCod, clientesByCpf) {
  const cod = onlyDigits(loc && (loc.clienteCodigo || loc.codigoCliente || loc.codCliente)).padStart(4, "0").slice(-4);
  const cpf = onlyDigits(loc && (loc.cpf || loc.cpfCliente || loc.documento));
  const nome =
    String((loc && (loc.nomeCliente || loc.clienteNome || loc.nome || loc.cliente)) || "").trim() ||
    (clientesByCod.get(cod) && clientesByCod.get(cod).nome) ||
    (clientesByCpf.get(cpf) && clientesByCpf.get(cpf).nome) ||
    "";
  if (nome && cod && cod !== "0000") return `${nome} (${cod})`;
  if (nome) return nome;
  if (cod && cod !== "0000") return cod;
  if (cpf) return "CPF " + cpf;
  return "SEM IDENTIFICACAO";
}

function indexClientes(list) {
  const byCod = new Map();
  const byCpf = new Map();
  for (const c of Array.isArray(list) ? list : []) {
    if (!c || typeof c !== "object") continue;
    const nome = String(c.nome || c.nomeCompleto || c.razaoSocial || "").trim();
    const cod = onlyDigits(c.codigo || c.clienteCodigo || c.cod).padStart(4, "0").slice(-4);
    const cpf = onlyDigits(c.cpf || c.documento || c.cnpj);
    if (cod && cod !== "0000") byCod.set(cod, { nome, cod, cpf });
    if (cpf) byCpf.set(cpf, { nome, cod, cpf });
  }
  return { byCod, byCpf };
}

function indexLocacoes(list) {
  const map = new Map();
  for (const loc of Array.isArray(list) ? list : []) {
    const k = locKey(loc);
    if (!k) continue;
    map.set(k, loc);
  }
  return map;
}

function indexPagamentos(list) {
  const set = new Set();
  for (const loc of Array.isArray(list) ? list : []) {
    for (const pag of Array.isArray(loc && loc.portalLancamentosAluguel) ? loc.portalLancamentosAluguel : []) {
      set.add(pagamentoKey(loc, pag));
    }
  }
  return set;
}

/** Conjunto de itemKeys presentes num payload (para marcar sincronizado). */
function collectItemKeysPresentes(payload) {
  const set = new Set();
  const root = payload && typeof payload === "object" ? payload : {};
  const locs = indexLocacoes(root.dk_locacoes_cadastro);
  for (const [k, loc] of locs.entries()) {
    const nc = onlyDigits(loc.numeroContrato || loc.protocolo) || "SEM";
    set.add("contrato:" + (k || nc));
    if (locFim(loc) || !locAtivo(loc)) set.add("encerramento:" + (k || nc));
    for (const pag of Array.isArray(loc.portalLancamentosAluguel) ? loc.portalLancamentosAluguel : []) {
      const pk = pagamentoKey(loc, pag);
      if (pk) set.add(pk);
    }
  }
  for (const m of collectMultas(root)) {
    const mk = multaKey(m);
    if (mk) set.add("multa:" + mk);
  }
  for (const c of Array.isArray(root.dk_clientes_cadastro) ? root.dk_clientes_cadastro : []) {
    const cpf = onlyDigits(c && (c.cpf || c.documento || c.cnpj));
    if (cpf.length >= 11) set.add("cli:" + cpf);
  }
  for (const v of Array.isArray(root.dk_veiculos_cadastro) ? root.dk_veiculos_cadastro : []) {
    const placa = String((v && v.placa) || "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    if (placa) set.add("vei:" + placa);
  }
  return set;
}

function multaKey(m) {
  if (!m || typeof m !== "object") return "";
  const id = String(m.id || m._id || m.createdAt || "").trim();
  const ait = String(m.autoInfracao || m.ait || m.numeroAuto || m.numero || m.aitNumero || "").trim();
  const placa = String(m.placa || "").trim().toUpperCase();
  const data = String(m.data || m.dataInfracao || m.dataMulta || "").trim();
  return [id, ait, placa, data].filter(Boolean).join("|");
}

function multaLabel(m) {
  const ait = String((m && (m.autoInfracao || m.ait || m.numeroAuto || m.numero || m.aitNumero)) || "").trim();
  const placa = String((m && m.placa) || "").trim().toUpperCase();
  if (ait && placa) return `${ait} (placa ${placa})`;
  if (ait) return ait;
  if (placa) return placa;
  return String((m && (m.id || m._id || "SEM NUMERO")) || "SEM NUMERO");
}

function collectMultas(payload) {
  const out = [];
  const root = payload && typeof payload === "object" ? payload : {};
  for (const key of ["dk_lancamentos_multas", "dk_multas_cadastro"]) {
    for (const m of Array.isArray(root[key]) ? root[key] : []) {
      if (m && typeof m === "object") out.push(m);
    }
  }
  for (const loc of Array.isArray(root.dk_locacoes_cadastro) ? root.dk_locacoes_cadastro : []) {
    for (const m of Array.isArray(loc && loc.portalMultasTransito) ? loc.portalMultasTransito : []) {
      if (m && typeof m === "object") out.push(m);
    }
  }
  return out;
}

/**
 * Diferença local vs nuvem → eventos estruturados (itemKey + texto).
 */
function listNovidadesUpload(cloudPayload, localPayload) {
  const eventos = [];
  const cloud = cloudPayload && typeof cloudPayload === "object" ? cloudPayload : {};
  const local = localPayload && typeof localPayload === "object" ? localPayload : {};
  const { byCod, byCpf } = indexClientes(local.dk_clientes_cadastro || local.dk_portal_clientes_cadastro);
  const cloudLoc = indexLocacoes(cloud.dk_locacoes_cadastro);
  const localLoc = indexLocacoes(local.dk_locacoes_cadastro);
  const cloudPag = indexPagamentos(cloud.dk_locacoes_cadastro);
  const cloudMultas = new Set(collectMultas(cloud).map(multaKey).filter(Boolean));
  const cloudCli = new Set(
    (Array.isArray(cloud.dk_clientes_cadastro) ? cloud.dk_clientes_cadastro : []).map((c) =>
      onlyDigits(c && (c.cpf || c.documento || c.cnpj))
    ).filter((d) => d.length >= 11)
  );
  const cloudVei = new Set(
    (Array.isArray(cloud.dk_veiculos_cadastro) ? cloud.dk_veiculos_cadastro : []).map((v) =>
      String((v && v.placa) || "")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
    ).filter(Boolean)
  );

  for (const [k, loc] of localLoc.entries()) {
    const prev = cloudLoc.get(k);
    const nc = onlyDigits(loc.numeroContrato || loc.protocolo) || "SEM PROTOCOLO";
    if (!prev) {
      eventos.push({
        tipo: "contrato",
        itemKey: "contrato:" + (k || nc),
        texto: `ENVIADO CONTRATO PROTOCOLO ${nc}`,
      });
    } else {
      const fimNovo = locFim(loc);
      const fimAntigo = locFim(prev);
      if ((fimNovo && !fimAntigo) || (!locAtivo(loc) && locAtivo(prev))) {
        eventos.push({
          tipo: "encerramento",
          itemKey: "encerramento:" + (k || nc),
          texto: `ENVIADO ENCERRAMENTO DE CONTRATO DO PROTOCOLO ${nc}`,
        });
      }
    }
    for (const pag of Array.isArray(loc.portalLancamentosAluguel) ? loc.portalLancamentosAluguel : []) {
      const pk = pagamentoKey(loc, pag);
      if (!pk || cloudPag.has(pk)) continue;
      const cliente = clienteLabel(loc, byCod, byCpf);
      const data = String(pag.data || pag.dataPagamento || "").trim();
      const valor = Number(pag.valor);
      const valorTxt = Number.isFinite(valor)
        ? valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
        : "";
      const extra = [data, valorTxt].filter(Boolean).join(" · ");
      eventos.push({
        tipo: "pagamento",
        itemKey: pk,
        texto:
          `ENVIADO PAGAMENTO DE ALUGUEL DO CLIENTE ${cliente}` + (extra ? ` — ${extra}` : ""),
      });
    }
  }

  for (const m of collectMultas(local)) {
    const mk = multaKey(m);
    if (!mk || cloudMultas.has(mk)) continue;
    eventos.push({
      tipo: "multa",
      itemKey: "multa:" + mk,
      texto: `CADASTRADO MULTA ${multaLabel(m)}`,
    });
  }

  for (const c of Array.isArray(local.dk_clientes_cadastro) ? local.dk_clientes_cadastro : []) {
    const cpf = onlyDigits(c && (c.cpf || c.documento || c.cnpj));
    if (cpf.length < 11 || cloudCli.has(cpf)) continue;
    const nome = String((c && (c.nome || c.nomeCompleto)) || "").trim() || cpf;
    const cod = onlyDigits(c && (c.codigo || c.clienteCodigo)).padStart(4, "0").slice(-4);
    eventos.push({
      tipo: "cliente",
      itemKey: "cli:" + cpf,
      texto: `ENVIADO CADASTRO DE CLIENTE ${nome}${cod && cod !== "0000" ? " (" + cod + ")" : ""}`,
    });
  }

  for (const v of Array.isArray(local.dk_veiculos_cadastro) ? local.dk_veiculos_cadastro : []) {
    const placa = String((v && v.placa) || "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    if (!placa || cloudVei.has(placa)) continue;
    eventos.push({
      tipo: "veiculo",
      itemKey: "vei:" + placa,
      texto: `ENVIADO CADASTRO DE VEICULO PLACA ${placa}`,
    });
  }

  return eventos;
}

function normalizarEventoEntrada(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return {
      itemKey: String(raw.itemKey || "").trim(),
      texto: String(raw.texto || raw.mensagem || raw.label || "").trim(),
      tipo: String(raw.tipo || "").trim(),
      protocoloEnvio: String(raw.protocoloEnvio || "").trim(),
      sincronizado: raw.sincronizado === true,
    };
  }
  const texto = String(raw || "").trim();
  if (!texto) return null;
  return { itemKey: "", texto, tipo: "", protocoloEnvio: "", sincronizado: false };
}

function formatEventoLinha(ev) {
  const proto = String((ev && ev.protocoloEnvio) || "").trim();
  const texto = String((ev && ev.texto) || "").trim();
  if (proto && texto) return `${proto} · ${texto}`;
  return proto || texto || "";
}

function recordHourUpload(opts) {
  const when = opts && opts.at ? new Date(opts.at) : new Date();
  const parts = brazilParts(when);
  const ymd = String((opts && opts.ymd) || parts.ymd);
  const hour = Number.isFinite(Number(opts && opts.hour)) ? Number(opts.hour) : parts.hour;
  const rawList = Array.isArray(opts && opts.eventos) ? opts.eventos : [];
  const eventos = [];
  const seenProto = new Set();
  for (const raw of rawList) {
    const n = normalizarEventoEntrada(raw);
    if (!n || (!n.texto && !n.itemKey)) continue;
    let protoInfo = null;
    if (n.itemKey) {
      protoInfo = ensureProtocoloEnvio(n.itemKey, n.texto, {
        at: when,
        ymd,
        hour,
        tipo: n.tipo,
      });
    }
    const protocoloEnvio = (protoInfo && protoInfo.protocoloEnvio) || n.protocoloEnvio || "";
    if (protocoloEnvio && seenProto.has(protocoloEnvio)) continue;
    if (protocoloEnvio) seenProto.add(protocoloEnvio);
    const sincronizado =
      protoInfo && protoInfo.sincronizado === true
        ? true
        : n.sincronizado === true;
    eventos.push({
      protocoloEnvio,
      itemKey: (protoInfo && protoInfo.itemKey) || n.itemKey || "",
      texto: (protoInfo && protoInfo.texto) || n.texto,
      tipo: n.tipo || "",
      sincronizado,
      sincronizadoAt: protoInfo && protoInfo.sincronizadoAt ? protoInfo.sincronizadoAt : null,
      linha: formatEventoLinha({
        protocoloEnvio,
        texto: (protoInfo && protoInfo.texto) || n.texto,
      }),
    });
  }
  const status = String((opts && opts.status) || (eventos.length ? "ok" : "vazio")).trim();
  const day = readDayJournal(ymd);
  day.hours[String(hour)] = {
    hour,
    at: when.toISOString(),
    status,
    ok: opts && opts.ok === true,
    motivo: opts && opts.motivo ? String(opts.motivo) : "",
    eventos,
    mensagemVazio: eventos.length ? "" : mensagemVazio(hour),
  };
  writeDayJournal(ymd, day);
  return day.hours[String(hour)];
}

/**
 * Marca protocolos como sincronizados quando o itemKey já existe na nuvem.
 * Actualiza o índice e todos os diários diários que referenciem esses protocolos.
 */
function marcarProtocolosSincronizadosNaNuvem(cloudPayload) {
  const presentes = collectItemKeysPresentes(cloudPayload);
  const idx = readEnvioIndex();
  const nowIso = new Date().toISOString();
  const marcados = [];
  for (const [itemKey, row] of Object.entries(idx.byItemKey || {})) {
    if (!row || row.sincronizado === true) continue;
    if (!presentes.has(itemKey)) continue;
    row.sincronizado = true;
    row.sincronizadoAt = nowIso;
    idx.byItemKey[itemKey] = row;
    marcados.push(String(row.protocoloEnvio || ""));
  }
  if (!marcados.length) {
    return { ok: true, marcados: 0, protocolos: [] };
  }
  writeEnvioIndex(idx);
  const protoSet = new Set(marcados.filter(Boolean));
  try {
    const files = fs.readdirSync(JOURNAL_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/i.test(f));
    for (const f of files) {
      const ymd = f.replace(/\.json$/i, "");
      const day = readDayJournal(ymd);
      let dirty = false;
      for (const slot of Object.values(day.hours || {})) {
        if (!slot || !Array.isArray(slot.eventos)) continue;
        for (let i = 0; i < slot.eventos.length; i += 1) {
          const ev = slot.eventos[i];
          if (!ev || typeof ev !== "object") continue;
          const p = String(ev.protocoloEnvio || "").trim();
          if (!p || !protoSet.has(p)) continue;
          if (ev.sincronizado === true) continue;
          ev.sincronizado = true;
          ev.sincronizadoAt = nowIso;
          dirty = true;
        }
      }
      if (dirty) writeDayJournal(ymd, day);
    }
  } catch {
    /* ignore journal walk */
  }
  return { ok: true, marcados: marcados.length, protocolos: marcados.filter(Boolean) };
}

function parseYmd(s) {
  const m = String(s || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]), ymd: `${m[1]}-${m[2]}-${m[3]}` };
}

function eachYmd(de, ate) {
  const a = parseYmd(de);
  const b = parseYmd(ate);
  if (!a || !b) return [];
  const out = [];
  const start = Date.UTC(a.y, a.mo - 1, a.d);
  const end = Date.UTC(b.y, b.mo - 1, b.d);
  if (end < start) return [];
  for (let t = start; t <= end; t += 86400000) {
    const dt = new Date(t);
    const y = dt.getUTCFullYear();
    const mo = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dt.getUTCDate()).padStart(2, "0");
    out.push(`${y}-${mo}-${d}`);
  }
  return out;
}

function ymdToBr(ymd) {
  const p = parseYmd(ymd);
  if (!p) return String(ymd || "");
  return `${String(p.d).padStart(2, "0")}/${String(p.mo).padStart(2, "0")}/${p.y}`;
}

function hydrateEventoComIndice(ev, idx) {
  if (typeof ev === "string") {
    return {
      protocoloEnvio: "",
      texto: String(ev),
      sincronizado: false,
      linha: String(ev),
    };
  }
  if (!ev || typeof ev !== "object") {
    return { protocoloEnvio: "", texto: "", sincronizado: false, linha: "" };
  }
  const protocoloEnvio = String(ev.protocoloEnvio || "").trim();
  let sincronizado = ev.sincronizado === true;
  let sincronizadoAt = ev.sincronizadoAt || null;
  if (protocoloEnvio && idx && idx.byProtocolo && idx.byItemKey) {
    const itemKey = idx.byProtocolo[protocoloEnvio] || ev.itemKey;
    const row = itemKey ? idx.byItemKey[itemKey] : null;
    if (row && row.sincronizado === true) {
      sincronizado = true;
      sincronizadoAt = row.sincronizadoAt || sincronizadoAt;
    }
  }
  const texto = String(ev.texto || "").trim();
  return {
    protocoloEnvio,
    itemKey: String(ev.itemKey || "").trim(),
    texto,
    tipo: String(ev.tipo || "").trim(),
    sincronizado,
    sincronizadoAt,
    linha: formatEventoLinha({ protocoloEnvio, texto }),
  };
}

/**
 * Relatório completo: cada dia do intervalo com as 24 horas (zerado se sem envio).
 */
function buildRelatorioIntervalo(de, ate) {
  const diasYmd = eachYmd(de, ate);
  if (!diasYmd.length) {
    return { ok: false, reason: "intervalo_invalido", dias: [] };
  }
  const idx = readEnvioIndex();
  const dias = diasYmd.map((ymd) => {
    const journal = readDayJournal(ymd);
    const horas = [];
    for (let h = 0; h < 24; h += 1) {
      const slot = journal.hours[String(h)];
      if (slot && Array.isArray(slot.eventos) && slot.eventos.length) {
        const eventos = slot.eventos.map((ev) => hydrateEventoComIndice(ev, idx));
        horas.push({
          hour: h,
          label: horaLabel(h),
          status: slot.status || "ok",
          ok: slot.ok === true,
          at: slot.at || null,
          eventos,
          vazio: false,
          mensagem: "",
        });
      } else if (slot && slot.status === "falhou") {
        const eventos = Array.isArray(slot.eventos)
          ? slot.eventos.map((ev) => hydrateEventoComIndice(ev, idx))
          : [];
        horas.push({
          hour: h,
          label: horaLabel(h),
          status: "falhou",
          ok: false,
          at: slot.at || null,
          eventos,
          vazio: !eventos.length,
          mensagem:
            eventos.length
              ? ""
              : mensagemVazio(h) + (slot.motivo ? ` (tentativa falhou: ${slot.motivo})` : " (tentativa de upload falhou)"),
        });
      } else {
        horas.push({
          hour: h,
          label: horaLabel(h),
          status: "vazio",
          ok: false,
          at: slot && slot.at ? slot.at : null,
          eventos: [],
          vazio: true,
          mensagem: mensagemVazio(h),
        });
      }
    }
    return { date: ymd, dateBr: ymdToBr(ymd), horas };
  });
  return { ok: true, de: diasYmd[0], ate: diasYmd[diasYmd.length - 1], dias };
}

module.exports = {
  JOURNAL_DIR,
  INDEX_FILE,
  brazilParts,
  horaLabel,
  mensagemVazio,
  listNovidadesUpload,
  recordHourUpload,
  readDayJournal,
  buildRelatorioIntervalo,
  ymdToBr,
  ensureProtocoloEnvio,
  marcarProtocolosSincronizadosNaNuvem,
  collectItemKeysPresentes,
  pagamentoKey,
};

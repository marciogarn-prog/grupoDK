/**
 * Sincronização localStorage DK ↔ nuvem:
 * 1) Redis Upstash via /api/dk-cloud-snapshot — oficial (login + token)
 * 2) Supabase dk_cloud_snapshots — cópia via porteiro no servidor (SERVICE_ROLE)
 *
 * O browser não fala com o Supabase. Se o Redis falhar, o GET tenta o porteiro.
 */
(function portalSupabaseSync() {
  const DK_SYNC_LOCAL_SERVER = window.DK_MODO_LOCAL === true;
  if (DK_SYNC_LOCAL_SERVER) {
    console.info(
      "[DK] Modo rede interna: este PC sincroniza só com o servidor local (nuvem fica a cargo do almoxarifado)."
    );
    window.__DK_SYNC_LOCAL_SERVER = true;
  }
  const REDUNDANT_SNAPSHOT_API = "dk-cloud-snapshot";

  function dkClientesPgAtiva() {
    if (window.__DK_CLIENTES_PG === true) return true;
    try {
      if (localStorage.getItem("dk_clientes_fonte_oficial") === "dk_clientes") {
        window.__DK_CLIENTES_PG = true;
        return true;
      }
    } catch (e) {
      return false;
    }
    return false;
  }

  function dkSnapshotLabel() {
    if (typeof window.__DK_deploySnapshotLabel === "function") {
      return window.__DK_deploySnapshotLabel();
    }
    return window.__DK_DEPLOY_CHANNEL__ === "demo" ? "demo" : "default";
  }

  function dkCloudChannelQuery() {
    const ch = dkSnapshotLabel();
    return ch === "demo" ? "?channel=demo" : "";
  }

  let cloudSyncHalted = false;
  let cloudHaltKind = "";

  function dkLoopShortStack() {
    try {
      return String(new Error().stack || "")
        .split("\n")
        .map((l) => String(l).trim())
        .filter(Boolean)
        .slice(2, 8)
        .join(" | ");
    } catch {
      return "";
    }
  }

  function dkLoopTrace(event, detail) {
    try {
      const safe = detail && typeof detail === "object" ? { ...detail } : {};
      delete safe.token;
      delete safe.senha;
      delete safe.password;
      delete safe.authorization;
      console.info("[DK LOOP TRACE] " + event, {
        timestamp: new Date().toISOString(),
        ...safe,
      });
    } catch {
      /* ignore */
    }
  }

  function hasUsableCloudToken() {
    if (DK_SYNC_LOCAL_SERVER || window.__DK_SYNC_LOCAL_SERVER === true) {
      try {
        window.DK_CLOUD_AUTHENTICATED = true;
      } catch {
        /* ignore */
      }
      return true;
    }
    let token = "";
    try {
      if (typeof window.__DK_portalApiTokenGet === "function") {
        token = String(window.__DK_portalApiTokenGet() || "").trim();
      }
    } catch {
      token = "";
    }
    const usable =
      Boolean(token) &&
      cloudHaltKind !== "unauthorized" &&
      cloudHaltKind !== "local_only";
    try {
      window.DK_CLOUD_AUTHENTICATED = usable;
    } catch {
      /* ignore */
    }
    return usable;
  }

  function applyRedeInternaUi() {
    try {
      document.documentElement.classList.add("dk-modo-rede-interna");
      if (document.body) document.body.classList.add("dk-modo-rede-interna");
    } catch {
      /* ignore */
    }
    const lead = document.getElementById("portal-cloud-sync-bar-lead");
    if (lead) {
      lead.innerHTML =
        "Rede interna: este PC trabalha <strong>100% com o servidor local</strong> (<strong>192.168.1.107</strong>). " +
        "Não precisa de internet. Use <strong>Guardar no servidor</strong> / <strong>Carregar do servidor</strong> para alinhar os postos. " +
        "Só o almoxarifado espelha para a nuvem de hora em hora (quem está fora da rede).";
    }
    const push = document.getElementById("btn-dk-cloud-push");
    const pull = document.getElementById("btn-dk-cloud-pull");
    if (push) push.textContent = "Guardar no servidor";
    if (pull) pull.textContent = "Carregar do servidor";
    const emailBtn = document.getElementById("btn-dk-backup-email");
    if (emailBtn) {
      emailBtn.classList.add("hidden");
      emailBtn.setAttribute("hidden", "");
    }
    const title = document.getElementById("dk-backup-last-info-title");
    if (title) title.textContent = "STATUS DO SERVIDOR";
    const killLead = document.getElementById("portal-session-kill-lead");
    if (killLead) {
      killLead.textContent =
        "Bloqueia no servidor local a autorização das outras sessões. Não apaga cadastros. A sessão do Administrador CEO neste computador não é encerrada.";
    }
    document.querySelectorAll("button").forEach((btn) => {
      const t = String(btn.textContent || "").trim();
      if (t === "Enviar para nuvem") btn.textContent = "Enviar ao servidor";
      if (t === "Atualizar da nuvem") btn.textContent = "Atualizar do servidor";
    });
  }

  async function refreshRedeInternaStatus() {
    const box = document.getElementById("portal-rede-interna-status");
    const el = document.getElementById("dk-cloud-oficial-agora");
    const textEl = document.getElementById("dk-backup-last-info-text");
    const panel = document.getElementById("dk-backup-last-info");
    const dataServer = "http://192.168.1.107:3000";
    /* Preferir /api relativo (launcher faz proxy). Fallback directo ao almoxarifado. */
    const metaUrls = [
      "/api/dk-cloud-snapshot?meta=1&nocache=" + Date.now(),
      dataServer + "/api/dk-cloud-snapshot?meta=1&nocache=" + Date.now(),
    ];
    if (box) {
      box.classList.remove("hidden");
      box.textContent = "A verificar ligação ao servidor…";
    }
    try {
      let r = null;
      let data = {};
      let lastErr = null;
      for (const url of metaUrls) {
        try {
          r = await fetch(url, { method: "GET", headers: { Accept: "application/json" }, cache: "no-store" });
          data = await r.json().catch(() => ({}));
          if (r.ok) break;
          lastErr = new Error("http_" + r.status);
        } catch (eFetch) {
          lastErr = eFetch;
          r = null;
        }
      }
      if (!r || !r.ok) throw lastErr || new Error("servidor_indisponivel");
      const rev = data && (data.updated_at || data.revision);
      const okMsg = "REDE INTERNA OK · CONECTADO COM SUCESSO AO SERVIDOR (192.168.1.107:3000)";
      if (box) {
        box.textContent = okMsg;
        box.classList.add("portal-rede-interna-status--ok");
      }
      if (el) {
        el.textContent = rev
          ? "Servidor local actualizado em " + formatBackupBrDateTime(rev) + "."
          : "Servidor local ligado. Ainda sem snapshot gravado.";
      }
      if (panel && textEl) {
        panel.classList.remove("dk-backup-last-info--empty");
        panel.classList.add("dk-backup-last-info--ok");
        textEl.innerHTML =
          "<strong>Servidor: 192.168.1.107:3000</strong><br>Modo: rede interna (sem internet)<br>" +
          (data && data.has_payload ? "Dados no servidor: disponíveis" : "Dados no servidor: a aguardar primeiro sync");
      }
      setMsg(okMsg, "ok");
      return { ok: true, rev };
    } catch (e) {
      const fail =
        "SEM LIGAÇÃO AO SERVIDOR · confira se o PC está na rede DK e se o almoxarifado (192.168.1.107) está ligado.";
      if (box) {
        box.textContent = fail;
        box.classList.remove("portal-rede-interna-status--ok");
        box.classList.add("portal-rede-interna-status--fail");
      }
      if (el) el.textContent = "Servidor local inacessível neste momento.";
      if (panel && textEl) {
        panel.classList.remove("dk-backup-last-info--ok");
        panel.classList.add("dk-backup-last-info--empty");
        textEl.textContent = fail;
      }
      setMsg(fail, null);
      return { ok: false, error: e };
    }
  }

  function markCloudLocalOnly() {
    if (DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true) {
      cloudHaltKind = "";
      cloudSyncHalted = false;
      try {
        window.DK_CLOUD_AUTHENTICATED = true;
      } catch {
        /* ignore */
      }
      applyRedeInternaUi();
      void refreshRedeInternaStatus();
      bootHydrateRedeInternaSeVazio();
      dkLoopTrace("rede interna activa", { servidor: window.DK_SERVIDOR_LOCAL || "" });
      return;
    }
    cloudHaltKind = "local_only";
    cloudSyncHalted = true;
    stopCloudTimers();
    try {
      window.DK_CLOUD_AUTHENTICATED = false;
    } catch {
      /* ignore */
    }
    setMsg("Portal local activo. Nuvem desligada até um login remoto com token.", "muted");
    dkLoopTrace("cloud local-only", { cloudSyncHalted: true, cloudHaltKind });
  }

  function resumeCloudSyncAfterRemoteLogin() {
    if (
      cloudHaltKind === "unauthorized" ||
      cloudHaltKind === "local_only" ||
      cloudHaltKind === "revoked" ||
      cloudHaltKind === "idle" ||
      cloudHaltKind === "replaced" ||
      cloudHaltKind === "stale"
    ) {
      cloudHaltKind = "";
      cloudSyncHalted = false;
    }
    try {
      window.DK_CLOUD_AUTHENTICATED = true;
    } catch {
      /* ignore */
    }
    hideSessionRevokedBanner();
    dkLoopTrace("cloud resume after remote login", { cloudSyncHalted, cloudHaltKind });
    const pullOpts =
      DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true
        ? { force: true, automatico: false, bypassLocalAuthority: true, completo: true, replaceLocal: true }
        : { force: true, automatico: true };
    /* Devolve a Promise para o login da rede interna poder AGUARDAR o banco. */
    return pullCloudSnapshotSilentMerge(pullOpts)
      .then((r) => {
        try {
          window.__DK_hydrateFuncionariosAccess?.();
        } catch {
          /* ignore */
        }
        try {
          window.__DK_portalRefreshOperacaoLocal?.();
        } catch {
          /* ignore */
        }
        return r;
      })
      .catch((e) => {
        console.warn("[DK cloud] pull no login", e);
        return { ok: false, error: e };
      });
  }

  function haltCloudSyncUnauthorized() {
    cloudHaltKind = "unauthorized";
    cloudSyncHalted = true;
    stopCloudTimers();
    if (typeof window.__DK_portalApiTokenClear === "function") {
      window.__DK_portalApiTokenClear();
    }
    try {
      window.DK_CLOUD_AUTHENTICATED = false;
    } catch {
      /* ignore */
    }
    setMsg(
      "Nuvem interrompida: token inválido ou ausente. O portal local continua. Faça login remoto para voltar a sincronizar.",
      "muted"
    );
    dkLoopTrace("cloud halt unauthorized", { cloudSyncHalted: true, cloudHaltKind });
  }

  function showSessionRevokedBanner(kind) {
    const el = document.getElementById("portalSessionRevokedBanner");
    if (!el) return;
    const titulo = document.getElementById("portalSessionRevokedTitulo");
    const texto = el.querySelector(".portal-session-revoked__text");
    if (kind === "idle") {
      if (titulo) titulo.textContent = "SESSÃO ENCERRADA POR INATIVIDADE";
      if (texto) texto.textContent = "Passaram 30 minutos sem uso. Faça login novamente.";
    } else if (kind === "stale") {
      if (titulo) titulo.textContent = "VERSÃO ANTIGA DO SISTEMA";
      if (texto) texto.textContent = "Atualize a página (Ctrl+F5) e faça login novamente.";
    } else if (kind === "replaced") {
      if (titulo) titulo.textContent = "SESSÃO ENCERRADA NESTE COMPUTADOR";
      if (texto) texto.textContent = "Este CPF entrou noutro computador. Esta máquina foi desconectada.";
    } else {
      if (titulo) titulo.textContent = "SESSÃO ENCERRADA PELO ADMINISTRADOR CEO";
      if (texto) texto.textContent = "Atualize o sistema e faça login novamente.";
    }
    el.classList.remove("hidden");
    el.removeAttribute("hidden");
  }

  function hideSessionRevokedBanner() {
    const el = document.getElementById("portalSessionRevokedBanner");
    if (!el) return;
    el.classList.add("hidden");
    el.setAttribute("hidden", "");
  }

  function stopCloudTimers() {
    try {
      if (typeof cloudPushTimer !== "undefined" && cloudPushTimer) {
        clearTimeout(cloudPushTimer);
        cloudPushTimer = null;
      }
    } catch {
      /* ignore */
    }
    cloudPushDirty = false;
    snapshotGetInFlight = null;
    screenPullInFlight = null;
    backgroundPullInFlight = null;
  }

  function haltCloudSyncRevoked() {
    cloudHaltKind = "revoked";
    cloudSyncHalted = true;
    if (typeof window.__DK_portalSessionMarkRevoked === "function") {
      window.__DK_portalSessionMarkRevoked();
    }
    stopCloudTimers();
    showSessionRevokedBanner("revoked");
    setMsg("SESSÃO ENCERRADA PELO ADMINISTRADOR CEO. Atualize o sistema e faça login novamente.", null);
  }

  function haltCloudBudget() {
    cloudHaltKind = "budget";
    cloudSyncHalted = true;
    stopCloudTimers();
    setMsg("Nuvem em proteção financeira. Este PC continua a trabalhar sem gastar Redis, Supabase ou Vercel.", "muted");
  }

  function haltCloudSyncIdleOrStale(kind) {
    cloudHaltKind = kind === "stale" ? "stale" : kind === "replaced" ? "replaced" : "idle";
    cloudSyncHalted = true;
    stopCloudTimers();
    showSessionRevokedBanner(cloudHaltKind);
    if (typeof window.__DK_portalApiTokenClear === "function") {
      window.__DK_portalApiTokenClear();
    }
    if (typeof window.__DK_portalForcarLogoutOperador === "function") {
      window.__DK_portalForcarLogoutOperador(cloudHaltKind);
    }
    setMsg(
      cloudHaltKind === "stale"
        ? "Versão antiga do sistema. Atualize (Ctrl+F5) e faça login novamente."
        : cloudHaltKind === "replaced"
          ? "Este CPF entrou noutro computador. Esta máquina foi desconectada."
          : "Sessão encerrada por inatividade (30 minutos). Faça login novamente.",
      null
    );
  }

  function noteCloudAuthFailure(res, data) {
    const reason = String((data && data.reason) || "");
    if (reason === "cloud_budget" || /max requests|quota|limit exceeded/i.test(reason + String((data && data.error) || ""))) {
      haltCloudBudget();
      return true;
    }
    if (reason === "client_stale") {
      haltCloudSyncIdleOrStale("stale");
      return true;
    }
    if (reason === "session_idle") {
      haltCloudSyncIdleOrStale("idle");
      return true;
    }
    if (reason === "session_replaced") {
      haltCloudSyncIdleOrStale("replaced");
      return true;
    }
    if (res.status === 401 && (reason === "unauthorized" || reason === "invalid_token" || reason === "")) {
      haltCloudSyncUnauthorized();
      return true;
    }
    if ((res.status === 401 || res.status === 403) && reason === "session_revoked") {
      if (portalSessaoEhCeoTitular()) {
        if (cloudHaltKind === "revoked") {
          cloudHaltKind = "";
          cloudSyncHalted = false;
        }
        if (typeof window.__DK_portalSessionClearRevoked === "function") {
          window.__DK_portalSessionClearRevoked();
        }
        hideSessionRevokedBanner();
        return false;
      }
      haltCloudSyncRevoked();
      return true;
    }
    return false;
  }

  function cloudSyncIsHalted() {
    if (
      cloudHaltKind === "idle" ||
      cloudHaltKind === "stale" ||
      cloudHaltKind === "replaced" ||
      cloudHaltKind === "budget" ||
      cloudHaltKind === "unauthorized" ||
      cloudHaltKind === "local_only"
    ) {
      return true;
    }
    if (portalSessaoEhCeoTitular()) {
      if (cloudHaltKind === "revoked") {
        cloudHaltKind = "";
        cloudSyncHalted = false;
      }
      if (typeof window.__DK_portalSessionClearRevoked === "function") {
        window.__DK_portalSessionClearRevoked();
      }
      return false;
    }
    if (cloudSyncHalted) return true;
    if (typeof window.__DK_portalSessionIsRevoked === "function" && window.__DK_portalSessionIsRevoked()) {
      haltCloudSyncRevoked();
      return true;
    }
    return false;
  }

  function dkCloudFetchHeaders() {
    const ch = dkSnapshotLabel();
    const extra = ch === "demo" ? { "X-DK-Deploy-Channel": "demo" } : {};
    if (typeof window.__DK_portalApiHeaders === "function") {
      return window.__DK_portalApiHeaders(extra);
    }
    return extra;
  }

  /** Merge documentos de locação — preferir PDF (arquivoBase64) e enviadoCliente. Usado no portal e no app cliente. */
  function mergeLocacaoDocumentosV1(localArr, cloudArr) {
    const byId = new Map();
    const pick = (rec) => {
      if (!rec?.id) return;
      const prev = byId.get(rec.id);
      if (!prev) {
        byId.set(rec.id, rec);
        return;
      }
      /* tombstone: doc excluído no portal não pode ressuscitar pelo merge */
      if (rec.excluido === true || prev.excluido === true) {
        const tsAct = (x) => Number(x.excluidoEm || x.enviadoClienteEm || x.createdAt) || 0;
        if (tsAct(rec) >= tsAct(prev)) byId.set(rec.id, rec);
        return;
      }
      const prevHas = Boolean(String(prev.arquivoBase64 || "").trim());
      const recHas = Boolean(String(rec.arquivoBase64 || "").trim());
      const prevTs = Number(prev.enviadoClienteEm || prev.createdAt) || 0;
      const recTs = Number(rec.enviadoClienteEm || rec.createdAt) || 0;
      if (recHas && !prevHas) {
        byId.set(rec.id, rec);
        return;
      }
      if (prevHas && !recHas) return;
      if (rec.enviadoCliente === true && prev.enviadoCliente !== true) {
        byId.set(rec.id, rec);
        return;
      }
      if (prev.enviadoCliente === true && rec.enviadoCliente !== true) return;
      if (recTs >= prevTs) byId.set(rec.id, rec);
    };
    (Array.isArray(cloudArr) ? cloudArr : []).forEach(pick);
    (Array.isArray(localArr) ? localArr : []).forEach(pick);
    return Array.from(byId.values());
  }

  function dedupeLocacaoDocumentosStore(arr) {
    return mergeLocacaoDocumentosV1([], Array.isArray(arr) ? arr : []);
  }

  function inferDocTipoCompact(d) {
    const t = String(d?.tipo || d?.origemDepositoCategoria || "").trim().toLowerCase();
    if (t === "contrato" || t === "crlv" || t === "multa") return t;
    const nome = String(d?.nome || "");
    if (/^contrato\b|contrato\s*—/i.test(nome)) return "contrato";
    if (/crlv/i.test(nome)) return "crlv";
    if (/multa/i.test(nome)) return "multa";
    return "";
  }

  function docLocacaoScore(d) {
    const has = Boolean(String(d?.arquivoBase64 || "").trim());
    const env = d?.enviadoCliente === true;
    const ts = Number(d?.enviadoClienteEm || d?.createdAt) || 0;
    return (has ? 1e16 : 0) + (env ? 1e15 : 0) + ts;
  }

  /** App cliente: 1 contrato + 1 CRLV por protocolo/CPF; multas mantêm-se todas. */
  function compactLocacaoDocumentosClienteStore(arr) {
    const merged = dedupeLocacaoDocumentosStore(arr).filter((d) => d?.excluido !== true);
    const canonKeys = new Map();
    const rest = [];
    for (const d of merged) {
      const tipo = inferDocTipoCompact(d);
      if (tipo === "contrato" || tipo === "crlv") {
        const nc = String(d?.numeroContrato ?? "")
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, "");
        const dig = String(d?.cpf ?? "")
          .replace(/\D/g, "")
          .slice(0, 11);
        const key = `${nc}|${dig}|${tipo}`;
        const prev = canonKeys.get(key);
        if (!prev || docLocacaoScore(d) > docLocacaoScore(prev)) canonKeys.set(key, d);
      } else {
        rest.push(d);
      }
    }
    return [...canonKeys.values(), ...rest];
  }

  function sanitizeLocacaoDocumentosLocalStorage() {
    const arr = readLocalJsonArray("dk_locacao_documentos_v1");
    const clean = isClienteAppPage() ? compactLocacaoDocumentosClienteStore(arr) : dedupeLocacaoDocumentosStore(arr);
    if (JSON.stringify(clean) !== JSON.stringify(arr)) {
      localStorage.setItem("dk_locacao_documentos_v1", JSON.stringify(clean));
    }
    return clean;
  }

  function withCloudTimeout(promise, ms, label) {
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        window.setTimeout(() => reject(new Error(label || "cloud_timeout")), ms);
      }),
    ]);
  }

  function fetchWithCloudTimeout(url, init, ms) {
    const timeoutMs = ms || 30000;
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl
      ? window.setTimeout(() => {
          try {
            ctrl.abort();
          } catch {
            /* ignore */
          }
        }, timeoutMs)
      : null;
    const mergedInit = ctrl ? { ...init, signal: ctrl.signal } : init;
    return fetch(url, mergedInit).finally(() => {
      if (timer) window.clearTimeout(timer);
    });
  }

  const DK_STORAGE_KEYS = [
    "dk_clientes_cadastro",
    "dk_clientes_validacao_pendente",
    "dk_veiculos_cadastro",
    "dk_portal_clientes_cadastro",
    "dk_portal_veiculos_cadastro",
    "dk_veiculos_frota_planilha",
    "dk_locacoes_cadastro",
    "dk_locacoes_quadro_geral",
    "dk_manutencoes_cadastro",
    "dk_manutencoes_rapidas_v1",
    "dk_manutencao_rapida_sugestao_oleo_v1",
    "dk_portal_checklist_historico_v1",
    "dk_portal_checklist_movimentacoes_v1",
    "dk_portal_setor_movimentacoes_v1",
    "dk_cliente_docs_v1",
    "dk_lancamentos_aluguel",
    "dk_quadro_receita_overrides",
    "dk_comprovantes_banco",
    "dk_comprovantes_cliente_pendentes",
    "dk_cliente_notificacoes",
    "dk_financeiro_extratos_v1",
    "dk_financeiro_despesas_v1",
    "dk_financeiro_ceo_despesas_v1",
    "dk_financeiro_ceo_fontes_v1",
    "dk_financeiro_ceo_cartoes_v1",
    "dk_financeiro_ceo_situacao_pag_v1",
    "dk_unidade_financeiro_v1",
    "dk_documentos_deposito_v1",
    "dk_audit_log",
    "dk_funcionarios_access",
    "dk_locacao_documentos_v1",
    "dk_pagamentos_auditoria_v1",
    "dk_comunicacao_operacao_v1",
    "dk_protocolo_nc_remap_v1",
  ];

  const DK_CLOUD_KEYS = new Set(DK_STORAGE_KEYS);
  /** Movimentações / histórico de check-list: espelham a nuvem (inclui limpar local quando cloud = []). */
  const DK_CONSULTA_SYNC_KEYS = [
    "dk_portal_checklist_movimentacoes_v1",
    "dk_portal_checklist_historico_v1",
    "dk_portal_setor_movimentacoes_v1",
  ];
  const DK_CLOUD_RELOAD_GUARD_KEY = "dkCloudAutopullReloadCount";
  /** Após importar backup: não sobrescrever local com nuvem/Redis antigos (ms desde epoch). */
  const DK_LOCAL_AUTHORITY_KEY = "dkLocalDataAuthorityUntil";
  const DK_LOCAL_AUTHORITY_MS = 45 * 60 * 1000;
  const DK_CLOUD_LAST_PUSH_AT_KEY = "dkCloudLastPushedAt";
  /** Revisão da nuvem já gravada neste computador. Não usa a hora do upload: o servidor pode ter juntado o que outro PC gravou. */
  const DK_CLOUD_LAST_PULL_AT_KEY = "dkCloudLastPullAppliedAt";

  function isClienteAppPage() {
    try {
      const p = String(location.pathname || "").toLowerCase();
      return p === "/cliente" || p.endsWith("/cliente") || p.endsWith("/cliente.html");
    } catch {
      return false;
    }
  }

  function countCadastroRecordsInPayload(p) {
    if (!p || typeof p !== "object") return 0;
    const keys = [
      "dk_clientes_cadastro",
      "dk_portal_clientes_cadastro",
      "dk_veiculos_cadastro",
      "dk_portal_veiculos_cadastro",
      "dk_veiculos_frota_planilha",
      "dk_locacoes_cadastro",
      "dk_lancamentos_aluguel",
      "dk_lancamentos_aluguel_cadastro",
    ];
    return keys.reduce((n, k) => n + (Array.isArray(p[k]) ? p[k].length : 0), 0);
  }

  const CLOUD_PUSH_DEBOUNCE_MS = 60000;
  const BACKGROUND_PULL_MIN_INTERVAL_MS = 5 * 60 * 1000;
  /** Sem intervalo mínimo gerava loop na nuvem; o automático espera 60s. */
  const SCREEN_PULL_MIN_INTERVAL_MS = 60000;
  const SNAPSHOT_GET_CACHE_MS = 60000;

  let backgroundPullLastAt = 0;
  let backgroundPullInFlight = null;
  let screenPullLastAt = 0;
  let screenPullInFlight = null;
  let screenPullAgain = false;
  let snapshotGetInFlight = null;
  let snapshotGetCache = { at: 0, data: null };
  let snapshotGetGen = 0;
  let lastGoodSnapshot = null;
  let lastSnapshotEtag = "";
  let snapshotFailStreak = 0;
  let snapshotAutoBlockedUntil = 0;
  let lastPushedFingerprint = "";
  let cloudBaseRevision = "";
  let cloudPushDirty = false;
  let cloudBackoffUntil = 0;
  /** 409 de placa: um aviso só, sem reenviar a mesma cópia em loop. */
  let cloudPlateConflictHold = false;
  let cloudPlateConflictAlerted = false;
  let cloudPaymentConflictAlerted = false;
  let cloudPlateConflictRecovery = null;

  let cloudPushTimer = null;
  /** Promise do upload automático em curso (ou a última cadeia ainda a concluir). */
  let cloudPushInFlight = null;
  let suppressCloudHook = false;
  let autoPullFromCloudRan = false;

  function runAutoPullFromCloudOnce() {
    if (autoPullFromCloudRan) return;
    autoPullFromCloudRan = true;
    return autoPullFromCloudOnStartup();
  }

  /** Demo: browser sem cadastros completos — puxar da nuvem (387 locações na demo). */
  const DEMO_MIN_LOCACOES_LOCAL = 300;

  function demoNeedsCloudCadastroBootstrap() {
    if (window.__DK_IS_DEMO_DEPLOY__ !== true) return false;
    let c = 0;
    let v = 0;
    let l = 0;
    try {
      const rawC = localStorage.getItem("dk_clientes_cadastro");
      const rawV = localStorage.getItem("dk_veiculos_cadastro");
      const rawL = localStorage.getItem("dk_locacoes_cadastro");
      if (rawC) c = (JSON.parse(rawC) || []).length;
      if (rawV) v = (JSON.parse(rawV) || []).length;
      if (rawL) l = (JSON.parse(rawL) || []).length;
    } catch {
      /* ignore */
    }
    if (c === 0 || v === 0 || l === 0) return true;
    if (l < DEMO_MIN_LOCACOES_LOCAL) return true;
    return false;
  }

  async function ensurePortalCadastrosFromCloud(opts) {
    if (isClienteAppPage()) {
      return { ok: true, skipped: true, reason: "cliente_app" };
    }
    const force = Boolean(opts && opts.force);
    const localL = readLocalJsonArray("dk_locacoes_cadastro").length;
    if (!force && window.__DK_IS_DEMO_DEPLOY__ !== true && localL > 0) {
      const rev = await fetchCloudSnapshotRevision();
      if (rev && rev === readCloudPullAppliedTimestamp()) {
        return { ok: true, skipped: true, reason: "oficial_ja_alinhado" };
      }
    }
    if (!force && window.__DK_IS_DEMO_DEPLOY__ === true && !demoNeedsCloudCadastroBootstrap()) {
      return { ok: true, skipped: true, reason: "cadastros_ok" };
    }
    const data = await fetchCloudSnapshotPayload();
    if (!data?.payload) return { ok: false, reason: "no_cloud" };
    const p = data.payload;
    const hasData =
      (p.dk_clientes_cadastro || []).length > 0 ||
      (p.dk_veiculos_cadastro || []).length > 0 ||
      (p.dk_locacoes_cadastro || []).length > 0;
    if (!hasData) return { ok: false, reason: "cloud_empty" };
    suppressCloudHook = true;
    try {
      applyPayloadToLocalStorage(data.payload, { replace: false, lightSanitize: true });
    } finally {
      suppressCloudHook = false;
    }
    try {
      window.dispatchEvent(new CustomEvent("dk-locacoes-synced"));
    } catch {
      /* ignore */
    }
    if (typeof window.__DK_portalRefreshOperacaoLocal === "function") {
      window.__DK_portalRefreshOperacaoLocal();
    }
    noteCloudPullAppliedTimestamp(data.updated_at);
    const afterL = readLocalJsonArray("dk_locacoes_cadastro").length;
    return { ok: true, applied: true, locacoes: afterL, source: data.source || "cloud" };
  }

  async function bootstrapDemoCadastrosFromCloudIfEmpty() {
    return ensurePortalCadastrosFromCloud({ force: false });
  }

  function markLocalDataAuthority(ms = DK_LOCAL_AUTHORITY_MS) {
    try {
      sessionStorage.setItem(DK_LOCAL_AUTHORITY_KEY, String(Date.now() + ms));
    } catch {
      /* ignore */
    }
  }

  function isLocalDataAuthorityActive() {
    try {
      const until = parseInt(sessionStorage.getItem(DK_LOCAL_AUTHORITY_KEY) || "0", 10) || 0;
      return until > Date.now();
    } catch {
      return false;
    }
  }

  function noteCloudPushTimestamp(iso) {
    try {
      localStorage.setItem(DK_CLOUD_LAST_PUSH_AT_KEY, iso || new Date().toISOString());
    } catch {
      /* ignore */
    }
  }

  function readCloudPushTimestamp() {
    try {
      return String(localStorage.getItem(DK_CLOUD_LAST_PUSH_AT_KEY) || "").trim();
    } catch {
      return "";
    }
  }

  function noteCloudPullAppliedTimestamp(iso) {
    const rev = String(iso || "").trim();
    if (!rev) return;
    try {
      localStorage.setItem(DK_CLOUD_LAST_PULL_AT_KEY, rev);
    } catch {
      /* ignore */
    }
  }

  function readCloudPullAppliedTimestamp() {
    try {
      return String(localStorage.getItem(DK_CLOUD_LAST_PULL_AT_KEY) || "").trim();
    } catch {
      return "";
    }
  }

  function isCloudSnapshotNewerThanLocal(cloudUpdatedAt) {
    const cloudTs = Date.parse(String(cloudUpdatedAt || ""));
    const localTs = Date.parse(readCloudPushTimestamp());
    if (!Number.isFinite(cloudTs)) return true;
    if (!Number.isFinite(localTs)) return true;
    return cloudTs > localTs + 500;
  }

  function collectPayloadFromLocalStorage() {
    const payload = {};
    for (const k of DK_STORAGE_KEYS) {
      const raw = localStorage.getItem(k);
      if (raw == null) continue;
      try {
        payload[k] = JSON.parse(raw);
      } catch {
        payload[k] = raw;
      }
    }
    if (typeof window.__DK_sanitizeOficialCloudPayload === "function" && !isClienteAppPage()) {
      Object.assign(payload, window.__DK_sanitizeOficialCloudPayload(payload) || payload);
    }
    if (Array.isArray(payload.dk_locacoes_cadastro)) {
      const remapNuvem =
        payload.dk_protocolo_nc_remap_v1 && typeof payload.dk_protocolo_nc_remap_v1 === "object"
          ? payload.dk_protocolo_nc_remap_v1
          : {};
      const remap = { ...remapNuvem, ...lerMapaRemapProtocoloLocal() };
      payload.dk_locacoes_cadastro = aplicarRemapProtocoloLocacoes(payload.dk_locacoes_cadastro, remap);
      if (!isClienteAppPage() && window.__DK_IS_DEMO_DEPLOY__ !== true && window.__DK_locacoesNuvemOk !== true) {
        const dig = (v) => String(v || "").replace(/\D/g, "");
        const renomeadas = payload.dk_locacoes_cadastro.filter((l) => {
          const nc = dig(l?.numeroContrato);
          const ant = dig(l?.protocoloAnterior);
          return Boolean(ant && nc && ant !== nc && dig(remap[ant]) === nc);
        });
        if (renomeadas.length) payload.dk_locacoes_cadastro = renomeadas;
        else delete payload.dk_locacoes_cadastro;
      }
    }
    if (payload.dk_patrimonio_crlv_v1) {
      payload.dk_patrimonio_crlv_v1 = normalizePatrimonioPayloadForSync(
        payload.dk_patrimonio_crlv_v1,
        payload.dk_patrimonio_fotos_excluidas_v1
      );
    }
    if (window.__DK_LOCACAO_PG === true) delete payload.dk_locacoes_cadastro;
    return payload;
  }

  function parseExclusoesPatrimonioLista(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    if (typeof raw === "string") {
      try {
        const p = JSON.parse(raw);
        return Array.isArray(p) ? p : [];
      } catch {
        return [];
      }
    }
    return [];
  }

  /** Cópia Redis: sem imagens PDF/JPEG pesadas (limite ~4,5 MB na Vercel). */
  function stripHeavyBinaryFromPayload(payload, opts) {
    const keepLocacaoPdf = Boolean(opts && opts.keepLocacaoPdf);
    if (!payload || typeof payload !== "object") return payload;
    const out = { ...payload };
    if (Array.isArray(out.dk_comprovantes_cliente_pendentes)) {
      out.dk_comprovantes_cliente_pendentes = out.dk_comprovantes_cliente_pendentes.map((rec) => {
        if (!rec || typeof rec !== "object") return rec;
        if (!rec.arquivoBase64) return rec;
        const { arquivoBase64, ...rest } = rec;
        return rest;
      });
    }
    if (Array.isArray(out.dk_locacao_documentos_v1)) {
      out.dk_locacao_documentos_v1 = out.dk_locacao_documentos_v1.map((rec) => {
        if (!rec || typeof rec !== "object") return rec;
        if (keepLocacaoPdf || !String(rec.arquivoBase64 || "").trim()) return { ...rec };
        const { arquivoBase64, ...rest } = rec;
        return { ...rest, pdfNaCopiaRedis: true };
      });
      if (!keepLocacaoPdf) {
        /* Supabase: metadados de todos; Redis shrink: só enviados ao cliente */
      }
    }
    if (out.dk_patrimonio_crlv_v1?.documentos && Array.isArray(out.dk_patrimonio_crlv_v1.documentos)) {
      const stripDocImg = (d) => {
        if (!d || typeof d !== "object") return d;
        const img = String(d.imagemRecortada || "");
        if (img.length > 350000) {
          const { imagemRecortada, ...rest } = d;
          return rest;
        }
        return d;
      };
      const stripFotoImg = (f) => {
        if (!f || typeof f !== "object") return f;
        const img = String(f.imagem || "");
        const imgOrig = String(f.imagemOriginal || "");
        if (img.length > 350000 || imgOrig.length > 350000) {
          return {
            ...f,
            imagem: img.length > 350000 ? "" : f.imagem,
            imagemOriginal: imgOrig.length > 350000 ? undefined : f.imagemOriginal,
            imagemIndisponivel: img.length > 350000,
          };
        }
        return f;
      };
      out.dk_patrimonio_crlv_v1 = {
        documentos: out.dk_patrimonio_crlv_v1.documentos.map(stripDocImg),
        fotosCapturas: Array.isArray(out.dk_patrimonio_crlv_v1.fotosCapturas)
          ? out.dk_patrimonio_crlv_v1.fotosCapturas.map(stripFotoImg)
          : [],
        fotosCapturasExcluidas: Array.isArray(out.dk_patrimonio_crlv_v1.fotosCapturasExcluidas)
          ? out.dk_patrimonio_crlv_v1.fotosCapturasExcluidas
          : [],
      };
    }
    if (Array.isArray(out.dk_patrimonio_fotos_excluidas_v1)) {
      out.dk_patrimonio_fotos_excluidas_v1 = out.dk_patrimonio_fotos_excluidas_v1.slice(-600);
    }
    return out;
  }

  /** Supabase: cadastros + metadados; PDFs de CRLV/contrato ficam na cópia Redis. */
  function shrinkPayloadForSupabaseStorage(payload) {
    return stripHeavyBinaryFromPayload(payload, { keepLocacaoPdf: false });
  }

  function shrinkPayloadForRedundantCloud(payload) {
    if (!payload || typeof payload !== "object") return payload;
    const out = stripHeavyBinaryFromPayload(payload, { keepLocacaoPdf: true });
    if (Array.isArray(out.dk_locacao_documentos_v1)) {
      out.dk_locacao_documentos_v1 = out.dk_locacao_documentos_v1.filter(
        (rec) => rec && (rec.enviadoCliente === true || rec.excluido === true)
      );
    }
    return out;
  }

  const cloudSupabaseState = { down: false, reason: "", code: "", quietFailLogged: false };

  function describeSupabasePushError(raw) {
    const text = String(raw || "").trim();
    const lower = text.toLowerCase();
    if (
      text.includes("PGRST002") ||
      lower.includes("schema cache") ||
      lower.includes("could not query the database for the schema cache")
    ) {
      return {
        code: "PGRST002",
        userMessage:
          "Supabase REST indisponível (erro PGRST002 — cache de esquema). Os dados estão na cópia Redis. Abra o painel Supabase → reinicie o projeto ou execute NOTIFY pgrst, 'reload schema';",
        isOutage: true,
      };
    }
    if (lower.includes("supabase_upsert_timeout") || lower.includes("timeout")) {
      return {
        code: "timeout",
        userMessage:
          "Supabase demorou demais a responder (snapshot grande). Metadados vão para Redis; tente «Guardar na nuvem» de novo mais tarde.",
        isOutage: false,
      };
    }
    if (lower.includes("doorman_key_missing")) {
      return {
        code: "doorman_key",
        userMessage:
          "Cópia Supabase sem chave no servidor. Os dados estão no Redis (nuvem principal).",
        isOutage: false,
      };
    }
    if (
      lower === "doorman" ||
      lower.includes("doorman") ||
      lower.includes("supabase_http") ||
      lower.includes("supabase_empty")
    ) {
      return {
        code: "doorman",
        userMessage:
          "Cópia Supabase não confirmou. Os dados estão no Redis (nuvem principal).",
        isOutage: false,
      };
    }
    if (lower.includes("rate_limited") || lower === "429") {
      return {
        code: "rate_limited",
        userMessage: "A nuvem pediu espera breve. Os dados ficam neste PC e sobem a seguir.",
        isOutage: false,
      };
    }
    if (lower.includes("42501") || lower.includes("permission denied")) {
      return {
        code: "42501",
        userMessage:
          "Dados no Redis. A cópia Supabase do servidor precisa do GRANT a service_role (SQL do porteiro).",
        isOutage: false,
      };
    }
    if (lower.includes("payload too large") || lower.includes("413")) {
      return {
        code: "payload_large",
        userMessage:
          "Snapshot demasiado grande para o Supabase neste pedido. Cadastros e metadados ficam na cópia Redis.",
        isOutage: false,
      };
    }
    if (!text) {
      return {
        code: "unknown",
        userMessage: "Supabase não respondeu — cópia Redis activa.",
        isOutage: true,
      };
    }
    return {
      code: "error",
      userMessage: "Cópia Supabase não confirmou. Os dados estão no Redis (nuvem principal).",
      isOutage: false,
    };
  }

  function updateSupabaseStatusBanner(supaOk, supaErr) {
    const el = document.getElementById("portal-cloud-supabase-status");
    if (!el) return;
    if (supaOk) {
      cloudSupabaseState.down = false;
      cloudSupabaseState.reason = "";
      cloudSupabaseState.code = "";
      cloudSupabaseState.quietFailLogged = false;
      el.classList.add("hidden");
      el.textContent = "";
      return;
    }
    const info = describeSupabasePushError(supaErr);
    if (info.code === "timeout" || info.code === "rate_limited") {
      return;
    }
    cloudSupabaseState.down = true;
    cloudSupabaseState.reason = info.userMessage;
    cloudSupabaseState.code = info.code;
    el.textContent = info.userMessage;
    el.classList.remove("hidden");
  }

  function attachComprovanteMediaFromSecondary(primary, secondary) {
    const out = { ...primary };
    if (
      secondary &&
      !String(out.arquivoBase64 || "").trim() &&
      String(secondary.arquivoBase64 || "").trim()
    ) {
      out.arquivoBase64 = secondary.arquivoBase64;
      if (!out.mimeType && secondary.mimeType) out.mimeType = secondary.mimeType;
    }
    return out;
  }

  function mergeComprovanteClienteRecords(prev, rec) {
    if (!prev) return rec;
    if (!rec) return prev;
    let winner;
    let loser;
    if (comprovanteClienteRank(rec) >= comprovanteClienteRank(prev)) {
      winner = rec;
      loser = prev;
    } else {
      winner = prev;
      loser = rec;
    }
    let out = attachComprovanteMediaFromSecondary(winner, loser);
    const inv = prev?.pagamentoInvalidado ? prev : rec?.pagamentoInvalidado ? rec : null;
    if (inv) {
      out = {
        ...out,
        pagamentoInvalidado: true,
        pagamentoInvalidadoEm: inv.pagamentoInvalidadoEm || inv.rejeitadoEm,
        pagamentoInvalidadoPor: inv.pagamentoInvalidadoPor || inv.rejeitadoPorNome,
        status: "rejeitado",
        rejeitadoEm: inv.rejeitadoEm || inv.pagamentoInvalidadoEm,
        rejeitadoAutomatico: false,
        rejeitadoMotivo: inv.rejeitadoMotivo,
        rejeitadoMotivoCliente: inv.rejeitadoMotivoCliente,
        rejeitadoPorNome: inv.rejeitadoPorNome,
        rejeitadoPorCpf: inv.rejeitadoPorCpf,
      };
    }
    const deAcordoA = String(prev?.clienteDeAcordoEm || "").trim();
    const deAcordoB = String(rec?.clienteDeAcordoEm || "").trim();
    if (deAcordoA || deAcordoB) {
      const tsA = Date.parse(deAcordoA) || 0;
      const tsB = Date.parse(deAcordoB) || 0;
      out = { ...out, clienteDeAcordoEm: tsB >= tsA ? deAcordoB || deAcordoA : deAcordoA || deAcordoB };
    }
    return out;
  }

  const DK_IMMUTABLE_CADASTRO_KEYS = new Set([
    "dk_clientes_cadastro",
    "dk_portal_clientes_cadastro",
    "dk_veiculos_cadastro",
    "dk_portal_veiculos_cadastro",
    "dk_veiculos_frota_planilha",
    "dk_locacoes_cadastro",
    "dk_manutencoes_cadastro",
    "dk_manutencoes_rapidas_v1",
    "dk_financeiro_ceo_despesas_v1",
    "dk_financeiro_despesas_v1",
    "dk_financeiro_ceo_fontes_v1",
    "dk_financeiro_ceo_cartoes_v1",
    "dk_financeiro_ceo_situacao_pag_v1",
  ]);

  function normalizeLocacoesContratoAtivoList(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.map((loc) => {
      if (!loc || typeof loc !== "object") return loc;
      const st = String(loc.statusLocacao || loc.status || "")
        .trim()
        .toUpperCase();
      if (st.includes("CANCEL") || loc.contratoCancelado) {
        const inicio = String(loc.inicio || "").trim();
        return {
          ...loc,
          statusLocacao: "CANCELADO",
          contratoCancelado: true,
          fim: String(loc.fim || inicio || "").trim(),
          tempoDiasContrato: 0,
        };
      }
      const fim = String(loc.fim || loc.dataFim || "").trim();
      if (!fim || fim === "...") {
        return { ...loc, fim: "", statusLocacao: "ATIVO" };
      }
      return { ...loc, statusLocacao: "FINALIZADO", fim };
    });
  }

  function normalizeLocacoesContratoAtivoStore() {
    try {
      const cpf = clienteAppSessaoCpf();
      if (cpf && isClienteAppPage()) {
        const raw = localStorage.getItem("dk_locacoes_cadastro");
        if (!raw) return;
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr)) return;
        let changed = false;
        const next = arr.map((loc) => {
          if (!loc || typeof loc !== "object") return loc;
          if (String(loc.cpf || "").replace(/\D/g, "").slice(0, 11) !== cpf) return loc;
          const normalized = normalizeLocacoesContratoAtivoList([loc])[0];
          if (JSON.stringify(normalized) !== JSON.stringify(loc)) changed = true;
          return normalized;
        });
        if (changed) localStorage.setItem("dk_locacoes_cadastro", JSON.stringify(next));
        return;
      }
      const raw = localStorage.getItem("dk_locacoes_cadastro");
      if (!raw) return;
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return;
      const next = normalizeLocacoesContratoAtivoList(arr);
      if (JSON.stringify(next) !== JSON.stringify(arr)) {
        localStorage.setItem("dk_locacoes_cadastro", JSON.stringify(next));
      }
    } catch {
      /* ignore */
    }
  }

  function clienteAppSessaoCpf() {
    if (!isClienteAppPage()) return "";
    try {
      if (typeof window.__DK_getClienteSessaoCpf === "function") {
        const cpfFn = String(window.__DK_getClienteSessaoCpf() || "")
          .replace(/\D/g, "")
          .slice(0, 11);
        if (cpfFn.length === 11) return cpfFn;
      }
      const raw = localStorage.getItem("dk_sessao_cliente_app");
      const s = raw ? JSON.parse(raw) : null;
      return String(s?.cpf || "")
        .replace(/\D/g, "")
        .slice(0, 11);
    } catch {
      /* ignore */
    }
    return "";
  }

  function filterCloudLocacoesForCliente(cpf, cloudArr, proto) {
    const dig = String(cpf || "")
      .replace(/\D/g, "")
      .slice(0, 11);
    const protoFull = String(proto || "").replace(/\D/g, "");
    if ((!dig || dig.length !== 11) && !protoFull) return [];
    if (!Array.isArray(cloudArr)) return [];
    return cloudArr.filter((l) => {
      const c = String(l?.cpf || "")
        .replace(/\D/g, "")
        .slice(0, 11);
      if (dig.length === 11 && c === dig) return true;
      const nc = String(l?.numeroContrato || l?.protocolo || "").replace(/\D/g, "");
      if (protoFull && nc === protoFull) return true;
      return false;
    });
  }

  function clienteAppSessaoProto() {
    if (!isClienteAppPage()) return "";
    try {
      const raw =
        sessionStorage.getItem("dk_cliente_app_gate") ||
        localStorage.getItem("dk_cliente_gate_persist");
      const g = raw ? JSON.parse(raw) : null;
      return String(g?.proto || g?.protocolo || "").replace(/\D/g, "");
    } catch {
      return "";
    }
  }

  /** App cliente: não baixar frota inteira da demo — só dados do CPF logado. */
  function filterCloudPayloadForClienteApp(payload, cpf) {
    if (!payload || typeof payload !== "object") return payload;
    const dig = String(cpf || clienteAppSessaoCpf() || "")
      .replace(/\D/g, "")
      .slice(0, 11);
    if (!dig) return payload;
    const out = { ...payload };
    if (Array.isArray(out.dk_locacoes_cadastro)) {
      out.dk_locacoes_cadastro = filterCloudLocacoesForCliente(
        dig,
        out.dk_locacoes_cadastro,
        clienteAppSessaoProto()
      );
    }
    if (Array.isArray(out.dk_comunicacao_operacao_v1)) {
      out.dk_comunicacao_operacao_v1 = out.dk_comunicacao_operacao_v1.filter(
        (m) => String(m?.cpf || "").replace(/\D/g, "").slice(0, 11) === dig
      );
    }
    if (Array.isArray(out.dk_cliente_notificacoes)) {
      out.dk_cliente_notificacoes = out.dk_cliente_notificacoes.filter(
        (n) => String(n?.cpf || "").replace(/\D/g, "").slice(0, 11) === dig
      );
    }
    if (Array.isArray(out.dk_comprovantes_cliente_pendentes)) {
      out.dk_comprovantes_cliente_pendentes = out.dk_comprovantes_cliente_pendentes.filter(
        (r) => String(r?.cpf || "").replace(/\D/g, "").slice(0, 11) === dig
      );
    }
    if (Array.isArray(out.dk_locacao_documentos_v1)) {
      /* enviados + tombstones (excluído) — o tombstone remove o doc antigo do app */
      out.dk_locacao_documentos_v1 = out.dk_locacao_documentos_v1.filter(
        (d) =>
          (d?.enviadoCliente === true || d?.excluido === true) &&
          String(d?.cpf || "")
            .replace(/\D/g, "")
            .slice(0, 11) === dig
      );
    }
    if (Array.isArray(out.dk_clientes_cadastro)) {
      out.dk_clientes_cadastro = out.dk_clientes_cadastro.filter(
        (c) =>
          String(c?.cpf || "")
            .replace(/\D/g, "")
            .slice(0, 11) === dig
      );
    } else {
      delete out.dk_clientes_cadastro;
    }
    delete out.dk_portal_clientes_cadastro;
    delete out.dk_veiculos_cadastro;
    delete out.dk_portal_veiculos_cadastro;
    delete out.dk_veiculos_frota_planilha;
    return out;
  }

  const CLIENTE_CLOUD_PULL_KEYS = new Set([
    "dk_clientes_cadastro",
    "dk_locacoes_cadastro",
    "dk_locacao_documentos_v1",
    "dk_comunicacao_operacao_v1",
    "dk_cliente_notificacoes",
    "dk_comprovantes_cliente_pendentes",
  ]);

  /** App cliente: nunca consolidar no pull — o filtro estrito do oficial apagava pagamentos sem protocolo. */
  function shouldSkipConsolidateLocacoesOnApply() {
    return isClienteAppPage();
  }

  function consolidateLocacoesPagamentosInPlace(arr, opts) {
    if (!Array.isArray(arr) || typeof window.__DK_consolidarLancamentosAluguelLoc !== "function") return arr;
    if (shouldSkipConsolidateLocacoesOnApply(opts)) return arr;
    const cpfFilter = String(opts?.cpfFilter || clienteAppSessaoCpf() || "")
      .replace(/\D/g, "")
      .slice(0, 11);
    for (const loc of arr) {
      if (!loc || typeof loc !== "object") continue;
      if (cpfFilter && String(loc.cpf || "").replace(/\D/g, "").slice(0, 11) !== cpfFilter) continue;
      window.__DK_consolidarLancamentosAluguelLoc(loc, { mutate: true });
    }
    return arr;
  }

  function placaCadastroKeySync(v) {
    const raw = String(v?.placa || "");
    if (typeof normalizePlacaParaCadastro === "function") {
      return normalizePlacaParaCadastro(raw) || raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
    }
    if (typeof normalizePlate === "function") return normalizePlate(raw);
    return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  }

  /** Nuvem manda no que já existe. Placa nova deste PC, marcada pelo portal, não some num pull atrasado. */
  function unirFrotaNuvemComVeiculosNovosLocais(cloudArr, localArr) {
    const by = new Map();
    for (const v of Array.isArray(cloudArr) ? cloudArr : []) {
      const pl = placaCadastroKeySync(v);
      if (pl) by.set(pl, v);
    }
    for (const v of Array.isArray(localArr) ? localArr : []) {
      const pl = placaCadastroKeySync(v);
      if (!pl || by.has(pl)) continue;
      if (!v || v.origemPortal !== true) continue;
      if (
        typeof window.__DK_isVeiculoFantasmaCadastro === "function" &&
        window.__DK_isVeiculoFantasmaCadastro(v)
      ) {
        continue;
      }
      by.set(pl, v);
    }
    return Array.from(by.values());
  }

  function applyPayloadToLocalStorage(payload, opts) {
    if (!payload || typeof payload !== "object") return;
    if (dkClientesPgAtiva()) {
      delete payload.dk_clientes_cadastro;
      delete payload.dk_portal_clientes_cadastro;
    }
    if (typeof window.__DK_sanitizeOficialCloudPayload === "function" && !isClienteAppPage()) {
      payload = window.__DK_sanitizeOficialCloudPayload(payload);
    }
    const lightSanitize = Boolean(opts && opts.lightSanitize);
    const clientePage = lightSanitize && isClienteAppPage();
    const cpfCliente = clientePage ? clienteAppSessaoCpf() : "";
    if (clientePage && cpfCliente) {
      payload = filterCloudPayloadForClienteApp(payload, cpfCliente);
    }
    if (payload.dk_cadastro_manual_portal_v1 === true && typeof window.__DK_enableCadastroManualPortalMode === "function") {
      try {
        window.__DK_enableCadastroManualPortalMode();
      } catch {
        /* ignore */
      }
    }
    const replace =
      Boolean(opts && opts.replace) ||
      Boolean(payload.dk_demo_cadastro_10_v1) ||
      Boolean(payload.dk_oficial_sem_protocolos_v1);
    const demoTenReplace = Boolean(payload.dk_demo_cadastro_10_v1);
    const oficialFrotaPlanilha =
      Boolean(payload.dk_oficial_frota_planilha_v1) && window.__DK_IS_DEMO_DEPLOY__ !== true;
    const veiculoKeysReplace = new Set([
      "dk_veiculos_cadastro",
      "dk_portal_veiculos_cadastro",
      "dk_veiculos_frota_planilha",
    ]);

    for (const k of DK_STORAGE_KEYS) {
      if (k === "dk_locacoes_cadastro" && window.__DK_LOCACAO_PG === true) continue;
      if (clientePage && !CLIENTE_CLOUD_PULL_KEYS.has(k)) continue;
      if (replace && !Object.prototype.hasOwnProperty.call(payload, k)) {
        if (DK_IMMUTABLE_CADASTRO_KEYS.has(k) && !demoTenReplace && !oficialFrotaPlanilha) continue;
        if (oficialFrotaPlanilha && veiculoKeysReplace.has(k)) {
          localStorage.removeItem(k);
          continue;
        }
        if (k === "dk_funcionarios_access") continue;
        localStorage.removeItem(k);
        continue;
      }
      if (!Object.prototype.hasOwnProperty.call(payload, k)) continue;
      const v = payload[k];
      if (v === undefined || v === null) {
        if (DK_IMMUTABLE_CADASTRO_KEYS.has(k) && !demoTenReplace && !(oficialFrotaPlanilha && veiculoKeysReplace.has(k)))
          continue;
        if (k === "dk_funcionarios_access") continue;
        localStorage.removeItem(k);
        continue;
      }
      if (DK_IMMUTABLE_CADASTRO_KEYS.has(k) && typeof saveCadastro === "function") {
        let arr = [];
        if (Array.isArray(v)) arr = v;
        else if (typeof v === "string") {
          try {
            const p = JSON.parse(v);
            arr = Array.isArray(p) ? p : [];
          } catch {
            arr = [];
          }
        }
        if (k === "dk_locacoes_cadastro") {
          if (isClienteAppPage() && !arr.length) continue;
          arr = normalizeLocacoesContratoAtivoList(arr);
          if (isClienteAppPage() || window.__DK_IS_DEMO_DEPLOY__ === true) {
            const localArr = readLocalJsonArray(k);
            const mergeFn =
              typeof window.__DK_mergeLocacoesCadastroCliente === "function"
                ? window.__DK_mergeLocacoesCadastroCliente
                : mergeLocacoesCadastroBeforePush;
            arr = mergeFn(localArr, arr);
          }
          consolidateLocacoesPagamentosInPlace(arr, opts);
        } else if (oficialFrotaPlanilha && veiculoKeysReplace.has(k) && Array.isArray(arr)) {
          arr = unirFrotaNuvemComVeiculosNovosLocais(arr, readLocalJsonArray(k));
        } else if (typeof mergeCadastroHistoricoImutavel === "function") {
          arr = mergeCadastroHistoricoImutavel(k, readLocalJsonArray(k), arr);
        }
        if (
          demoTenReplace ||
          (oficialFrotaPlanilha && veiculoKeysReplace.has(k)) ||
          (k === "dk_locacoes_cadastro" && !isClienteAppPage() && window.__DK_IS_DEMO_DEPLOY__ !== true)
        ) {
          if (k === "dk_locacoes_cadastro" && !isClienteAppPage() && window.__DK_IS_DEMO_DEPLOY__ !== true) {
            const remapNuvem =
              payload.dk_protocolo_nc_remap_v1 && typeof payload.dk_protocolo_nc_remap_v1 === "object"
                ? payload.dk_protocolo_nc_remap_v1
                : {};
            arr = aplicarRemapProtocoloLocacoes(arr, { ...remapNuvem, ...lerMapaRemapProtocoloLocal() });
            arr = fundirPagamentosLocaisAusentesNaNuvem(arr);
          }
          saveCadastro(k, arr, { bypassImmutabilidadeCadastro: true, allowShrink: true });
        } else {
          saveCadastro(k, arr);
        }
        continue;
      }
      if (DK_IMMUTABLE_CADASTRO_KEYS.has(k)) {
        let cloudArr = [];
        if (Array.isArray(v)) cloudArr = v;
        else if (typeof v === "string") {
          try {
            const p = JSON.parse(v);
            cloudArr = Array.isArray(p) ? p : [];
          } catch {
            cloudArr = [];
          }
        }
        if (k === "dk_locacoes_cadastro") {
          if (isClienteAppPage() && !cloudArr.length) continue;
          cloudArr = normalizeLocacoesContratoAtivoList(cloudArr);
          if (isClienteAppPage() || window.__DK_IS_DEMO_DEPLOY__ === true) {
            const localArr = readLocalJsonArray(k);
            const mergeFn =
              typeof window.__DK_mergeLocacoesCadastroCliente === "function"
                ? window.__DK_mergeLocacoesCadastroCliente
                : mergeLocacoesCadastroBeforePush;
            cloudArr = mergeFn(localArr, cloudArr);
          }
          consolidateLocacoesPagamentosInPlace(cloudArr, opts);
        } else if (k === "dk_manutencoes_cadastro" && window.__DK_IS_DEMO_DEPLOY__ !== true && cloudArr.length) {
          const localArr = readLocalJsonArray(k);
          cloudArr =
            typeof window.__DK_mergeManutencoesCloudManda === "function"
              ? window.__DK_mergeManutencoesCloudManda(localArr, cloudArr)
              : typeof mergeCadastroHistoricoImutavel === "function"
                ? mergeCadastroHistoricoImutavel(k, cloudArr, localArr)
                : cloudArr;
        } else if (typeof mergeCadastroHistoricoImutavel === "function") {
          cloudArr = mergeCadastroHistoricoImutavel(k, readLocalJsonArray(k), cloudArr);
        }
        if (demoTenReplace) {
          localStorage.setItem(k, JSON.stringify(cloudArr));
        } else if (k === "dk_locacoes_cadastro") {
          const gravar =
            isClienteAppPage() || window.__DK_IS_DEMO_DEPLOY__ === true
              ? cloudArr
              : fundirPagamentosLocaisAusentesNaNuvem(cloudArr);
          localStorage.setItem(k, JSON.stringify(gravar));
        } else if (k === "dk_manutencoes_cadastro" && window.__DK_IS_DEMO_DEPLOY__ !== true) {
          if (typeof saveCadastro === "function") {
            saveCadastro(k, cloudArr, { bypassImmutabilidadeCadastro: true, allowShrink: true });
          } else {
            localStorage.setItem(k, JSON.stringify(cloudArr));
          }
        } else {
          const localArr = readLocalJsonArray(k);
          const mergedCli =
            typeof mergeCadastroHistoricoImutavel === "function"
              ? mergeCadastroHistoricoImutavel(k, localArr, cloudArr)
              : [...(localArr || []), ...cloudArr];
          const gravado =
            k === "dk_clientes_cadastro" || k === "dk_portal_clientes_cadastro"
              ? listaSemSenhaDisco(mergedCli)
              : mergedCli;
          localStorage.setItem(k, JSON.stringify(gravado));
        }
        continue;
      }
      if (k === "dk_funcionarios_access") {
        let cloudArr = [];
        if (Array.isArray(v)) cloudArr = v;
        else if (typeof v === "string") {
          try {
            const p = JSON.parse(v);
            cloudArr = Array.isArray(p) ? p : [];
          } catch {
            cloudArr = [];
          }
        }
        const localArr = readLocalJsonArray(k);
        const mergeFn =
          typeof window.__DK_mergeFuncionariosAccess === "function"
            ? window.__DK_mergeFuncionariosAccess
            : (prev, inc) => {
                const byCpf = new Map();
                const put = (f) => {
                  if (!f || typeof f !== "object") return;
                  const cpf = String(f.cpf || "").replace(/\D/g, "").slice(0, 11);
                  if (cpf.length !== 11) return;
                  const ex = byCpf.get(cpf);
                  byCpf.set(cpf, ex ? { ...ex, ...f, cpf } : { ...f, cpf });
                };
                (Array.isArray(prev) ? prev : []).forEach(put);
                (Array.isArray(inc) ? inc : []).forEach(put);
                return Array.from(byCpf.values());
              };
        localStorage.setItem(k, JSON.stringify(listaSemSenhaDisco(mergeFn(localArr, cloudArr))));
        continue;
      }
      if (k === "dk_comprovantes_cliente_pendentes") {
        let cloudArr = [];
        if (Array.isArray(v)) cloudArr = v;
        else if (typeof v === "string") {
          try {
            const p = JSON.parse(v);
            cloudArr = Array.isArray(p) ? p : [];
          } catch {
            cloudArr = [];
          }
        }
        if (replace) {
          localStorage.setItem(k, JSON.stringify(cloudArr));
        } else {
          const localArr = readLocalJsonArray(k);
          localStorage.setItem(k, JSON.stringify(mergeComprovantesClientePendentes(localArr, cloudArr)));
        }
        continue;
      }
      if (k === "dk_cliente_notificacoes") {
        let cloudArr = [];
        if (Array.isArray(v)) cloudArr = v;
        else if (typeof v === "string") {
          try {
            const p = JSON.parse(v);
            cloudArr = Array.isArray(p) ? p : [];
          } catch {
            cloudArr = [];
          }
        }
        if (replace) {
          localStorage.setItem(k, JSON.stringify(cloudArr));
        } else {
          const localArr = readLocalJsonArray(k);
          localStorage.setItem(k, JSON.stringify(mergeClienteNotificacoes(localArr, cloudArr)));
        }
        continue;
      }
      if (k === "dk_comunicacao_operacao_v1") {
        let cloudArr = [];
        if (Array.isArray(v)) cloudArr = v;
        else if (typeof v === "string") {
          try {
            const p = JSON.parse(v);
            cloudArr = Array.isArray(p) ? p : [];
          } catch {
            cloudArr = [];
          }
        }
        const mergeFn =
          typeof window.__DK_comunicacaoOperacaoMerge === "function"
            ? window.__DK_comunicacaoOperacaoMerge
            : (localArr, inc) => [...(localArr || []), ...(inc || [])];
        if (replace) {
          localStorage.setItem(k, JSON.stringify(cloudArr));
        } else {
          const localArr = readLocalJsonArray(k);
          localStorage.setItem(k, JSON.stringify(mergeFn(localArr, cloudArr)));
        }
        continue;
      }
      if (k === "dk_cliente_docs_v1") {
        const parseDocsMap = (raw) => {
          if (!raw) return {};
          if (typeof raw === "object" && !Array.isArray(raw)) return { ...raw };
          if (typeof raw === "string") {
            try {
              const p = JSON.parse(raw);
              return p && typeof p === "object" && !Array.isArray(p) ? p : {};
            } catch {
              return {};
            }
          }
          return {};
        };
        const pickDoc = (a, b) => {
          if (!a) return b || null;
          if (!b) return a;
          return (Number(a.updatedAt) || 0) >= (Number(b.updatedAt) || 0) ? a : b;
        };
        let localMap = {};
        try {
          localMap = parseDocsMap(localStorage.getItem(k));
        } catch {
          localMap = {};
        }
        const cloudMap = parseDocsMap(v);
        const merged = { ...cloudMap };
        for (const [cpf, row] of Object.entries(localMap)) {
          const cloudRow = merged[cpf] && typeof merged[cpf] === "object" ? merged[cpf] : {};
          const localRow = row && typeof row === "object" ? row : {};
          merged[cpf] = {
            ...cloudRow,
            ...localRow,
            residencia: pickDoc(localRow.residencia, cloudRow.residencia),
            cnh: pickDoc(localRow.cnh, cloudRow.cnh),
          };
        }
        localStorage.setItem(k, JSON.stringify(replace ? cloudMap : merged));
        continue;
      }
      if (k === "dk_protocolo_nc_remap_v1") {
        const parseMap = (raw) => {
          if (!raw) return {};
          if (typeof raw === "object" && !Array.isArray(raw)) return { ...raw };
          if (typeof raw === "string") {
            try {
              const p = JSON.parse(raw);
              return p && typeof p === "object" && !Array.isArray(p) ? p : {};
            } catch {
              return {};
            }
          }
          return {};
        };
        let localMap = {};
        try {
          localMap = parseMap(localStorage.getItem(k));
        } catch {
          localMap = {};
        }
        const cloudMap = parseMap(v);
        localStorage.setItem(k, JSON.stringify({ ...cloudMap, ...localMap }));
        continue;
      }
      if (k === "dk_pagamentos_auditoria_v1") {
        let cloudArr = [];
        if (Array.isArray(v)) cloudArr = v;
        else if (typeof v === "string") {
          try {
            const p = JSON.parse(v);
            cloudArr = Array.isArray(p) ? p : [];
          } catch {
            cloudArr = [];
          }
        }
        const localArr = readLocalJsonArray(k);
        localStorage.setItem(k, JSON.stringify(mergePagamentosAuditoriaArrays(localArr, cloudArr)));
        continue;
      }
      if (k === "dk_financeiro_despesas_v1") {
        let cloudArr = [];
        if (Array.isArray(v)) cloudArr = v;
        else if (typeof v === "string") {
          try {
            const p = JSON.parse(v);
            cloudArr = Array.isArray(p) ? p : [];
          } catch {
            cloudArr = [];
          }
        }
        const localArr = readLocalJsonArray(k);
        localStorage.setItem(k, JSON.stringify(mergeFinanceiroDespesasArrays(localArr, cloudArr)));
        continue;
      }
      if (k === "dk_financeiro_ceo_despesas_v1") {
        let cloudArr = [];
        if (Array.isArray(v)) cloudArr = v;
        else if (typeof v === "string") {
          try {
            const p = JSON.parse(v);
            cloudArr = Array.isArray(p) ? p : [];
          } catch {
            cloudArr = [];
          }
        }
        const localArr = readLocalJsonArray(k);
        localStorage.setItem(k, JSON.stringify(mergeFinanceiroCeoDespesasArrays(localArr, cloudArr)));
        continue;
      }
      if (k === "dk_financeiro_ceo_fontes_v1") {
        let cloudArr = [];
        if (Array.isArray(v)) cloudArr = v;
        else if (typeof v === "string") {
          try {
            const p = JSON.parse(v);
            cloudArr = Array.isArray(p) ? p : [];
          } catch {
            cloudArr = [];
          }
        }
        const localArr = readLocalJsonArray(k);
        localStorage.setItem(k, JSON.stringify(mergeFinanceiroCeoFontesArrays(localArr, cloudArr)));
        continue;
      }
      if (k === "dk_financeiro_ceo_cartoes_v1") {
        let cloudArr = [];
        if (Array.isArray(v)) cloudArr = v;
        else if (typeof v === "string") {
          try {
            const p = JSON.parse(v);
            cloudArr = Array.isArray(p) ? p : [];
          } catch {
            cloudArr = [];
          }
        }
        const localArr = readLocalJsonArray(k);
        localStorage.setItem(k, JSON.stringify(mergeFinanceiroCeoCartoesArrays(localArr, cloudArr)));
        continue;
      }
      if (k === "dk_financeiro_ceo_situacao_pag_v1") {
        let cloudArr = [];
        if (Array.isArray(v)) cloudArr = v;
        else if (typeof v === "string") {
          try {
            const p = JSON.parse(v);
            cloudArr = Array.isArray(p) ? p : [];
          } catch {
            cloudArr = [];
          }
        }
        const localArr = readLocalJsonArray(k);
        localStorage.setItem(k, JSON.stringify(mergeFinanceiroCeoSituacaoPagArrays(localArr, cloudArr)));
        continue;
      }
      if (k === "dk_unidade_financeiro_v1") {
        let cloudArr = [];
        if (Array.isArray(v)) cloudArr = v;
        else if (typeof v === "string") {
          try {
            const p = JSON.parse(v);
            cloudArr = Array.isArray(p) ? p : [];
          } catch {
            cloudArr = [];
          }
        }
        const localArr = readLocalJsonArray(k);
        const mergeUf =
          typeof window.__DK_mergeUnidadeFinanceiro === "function"
            ? window.__DK_mergeUnidadeFinanceiro
            : mergeFinanceiroCeoDespesasArrays;
        localStorage.setItem(k, JSON.stringify(mergeUf(localArr, cloudArr)));
        continue;
      }
      if (k === "dk_financeiro_extratos_v1") {
        let cloudObj = v;
        if (typeof v === "string") {
          try {
            cloudObj = JSON.parse(v);
          } catch {
            cloudObj = null;
          }
        }
        let localObj = null;
        try {
          const raw = localStorage.getItem(k);
          localObj = raw ? JSON.parse(raw) : null;
        } catch {
          localObj = null;
        }
        const merged = replace
          ? parseFinanceiroStore(cloudObj)
          : mergeFinanceiroExtratos(localObj, cloudObj);
        localStorage.setItem(k, JSON.stringify(merged));
        continue;
      }
      if (k === "dk_manutencao_rapida_sugestao_oleo_v1") {
        let cloudObj = v;
        if (typeof v === "string") {
          try {
            cloudObj = JSON.parse(v);
          } catch {
            cloudObj = null;
          }
        }
        let localObj = null;
        try {
          const raw = localStorage.getItem(k);
          localObj = raw ? JSON.parse(raw) : null;
        } catch {
          localObj = null;
        }
        const asObj = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : null);
        const a = asObj(localObj);
        const b = asObj(cloudObj);
        let winner = b || a;
        if (a && b && !replace) {
          const tsA = Date.parse(a.updatedAt || 0) || 0;
          const tsB = Date.parse(b.updatedAt || 0) || 0;
          winner = tsB >= tsA ? b : a;
        } else if (replace) {
          winner = b || a;
        }
        if (winner) localStorage.setItem(k, JSON.stringify(winner));
        continue;
      }
      if (k === "dk_patrimonio_crlv_v1" || k === "dk_patrimonio_fotos_excluidas_v1") continue;
      if (k === "dk_documentos_deposito_v1") {
        let cloudDep = v;
        if (typeof v === "string") {
          try {
            cloudDep = JSON.parse(v);
          } catch {
            cloudDep = null;
          }
        }
        let localDep = null;
        try {
          const raw = localStorage.getItem(k);
          localDep = raw ? JSON.parse(raw) : null;
        } catch {
          localDep = null;
        }
        const mergeFn =
          typeof window.__DK_documentosMergeDeposit === "function"
            ? window.__DK_documentosMergeDeposit
            : (_, c) => c;
        const merged = replace ? cloudDep : mergeFn(localDep, cloudDep);
        if (merged && typeof merged === "object") {
          localStorage.setItem(k, JSON.stringify(merged));
        }
        continue;
      }
      if (k === "dk_locacao_documentos_v1") {
        let cloudArr = [];
        if (Array.isArray(v)) cloudArr = v;
        else if (typeof v === "string") {
          try {
            const p = JSON.parse(v);
            cloudArr = Array.isArray(p) ? p : [];
          } catch {
            cloudArr = [];
          }
        }
        if (replace) {
          localStorage.setItem(k, JSON.stringify(dedupeLocacaoDocumentosStore(cloudArr)));
        } else {
          const localArr = readLocalJsonArray(k);
          localStorage.setItem(
            k,
            JSON.stringify(mergeLocacaoDocumentosV1(localArr, cloudArr))
          );
        }
        continue;
      }
      if (k === "dk_patrimonio_crlv_v1") {
        let cloudObj = v;
        if (typeof v === "string") {
          try {
            cloudObj = JSON.parse(v);
          } catch {
            cloudObj = null;
          }
        }
        let localObj = null;
        try {
          const raw = localStorage.getItem(k);
          localObj = raw ? JSON.parse(raw) : null;
        } catch {
          localObj = null;
        }
        const merged = mergePatrimonioCrlv(
          localObj,
          cloudObj,
          payload.dk_patrimonio_fotos_excluidas_v1
        );
        localStorage.setItem(k, JSON.stringify(merged));
        localStorage.setItem(
          "dk_patrimonio_fotos_excluidas_v1",
          JSON.stringify(merged.fotosCapturasExcluidas || [])
        );
        continue;
      }
      if (k === "dk_patrimonio_fotos_excluidas_v1") {
        let cloudArr = [];
        if (Array.isArray(v)) cloudArr = v;
        else if (typeof v === "string") {
          cloudArr = parseExclusoesPatrimonioLista(v);
        }
        const localArr = parseExclusoesPatrimonioLista(
          localStorage.getItem("dk_patrimonio_fotos_excluidas_v1")
        );
        localStorage.setItem(
          "dk_patrimonio_fotos_excluidas_v1",
          JSON.stringify(mergeFotosCapturasExcluidas(localArr, cloudArr))
        );
        continue;
      }
      if (typeof v === "string") {
        localStorage.setItem(k, v);
      } else {
        let stored = v;
        if (k === "dk_locacoes_cadastro" && Array.isArray(v)) {
          stored = normalizeLocacoesContratoAtivoList(v);
      }
        localStorage.setItem(k, JSON.stringify(stored));
    }
    }
    normalizeLocacoesContratoAtivoStore();
    runLocacoesSanitizeAfterCloudApply({ light: lightSanitize });
    if (typeof window.__DK_capDemoCadastro10LocalArrays === "function") {
      try {
        window.__DK_capDemoCadastro10LocalArrays();
      } catch {
        /* ignore */
      }
    }
    if (
      window.__DK_LOCACAO_PG !== true &&
      !isClienteAppPage() &&
      window.__DK_IS_DEMO_DEPLOY__ !== true &&
      Array.isArray(payload?.dk_locacoes_cadastro) &&
      payload.dk_locacoes_cadastro.length
    ) {
      marcarLocacoesConfirmadasNaNuvem(payload.dk_locacoes_cadastro);
    }
    if (typeof window.__DK_invalidatePesquisaLinhasCache === "function") {
      try {
        window.__DK_invalidatePesquisaLinhasCache();
      } catch {
        /* ignore */
      }
    }
    if (typeof window.__DK_invalidateCadastroParseCache === "function") {
      try {
        window.__DK_invalidateCadastroParseCache();
      } catch {
        /* ignore */
      }
    }
    if (typeof window.__DK_financeiroCeoRefreshReceita === "function") {
      try {
        window.__DK_financeiroCeoRefreshReceita();
      } catch {
        /* ignore */
      }
    }
    if (typeof window.__DK_financeiroCeoRefreshDespesas === "function") {
      try {
        window.__DK_financeiroCeoRefreshDespesas();
      } catch {
        /* ignore */
      }
    }
    if (typeof window.__DK_portalRefreshOperacaoDeferred === "function") {
      try {
        window.__DK_portalRefreshOperacaoDeferred(["locacao", "aluguel"]);
      } catch {
        /* ignore */
      }
    }
    if (Object.prototype.hasOwnProperty.call(payload, "dk_funcionarios_access")) {
      try {
        window.__DK_hydrateFuncionariosAccess?.();
        window.__DK_portalRenderColaboradoresLista?.();
      } catch {
        /* ignore */
      }
    }
    if (window.__DK_IS_DEMO_DEPLOY__ !== true && typeof window.__DK_purgeGlobalLancamentoKeysOficial === "function") {
      try {
        window.__DK_purgeGlobalLancamentoKeysOficial();
      } catch {
        /* ignore */
      }
    }
  }

  function runLocacoesSanitizeAfterCloudApply(opts) {
    const light = Boolean(opts && opts.light);
    if (typeof window.__DK_isCadastroManualPortalMode === "function" && window.__DK_isCadastroManualPortalMode()) {
      if (typeof window.__DK_sanitizeLocacoesCadastro === "function") {
        try {
          window.__DK_sanitizeLocacoesCadastro({ pushCloud: false });
        } catch (e) {
          console.warn("[DK cloud] sanitize locações", e);
        }
      }
      return;
    }
    if (light) {
      if (typeof window.__DK_sanitizeLocacoesCadastro === "function") {
        try {
          window.__DK_sanitizeLocacoesCadastro({ pushCloud: false });
        } catch (e) {
          console.warn("[DK cloud] sanitize locações", e);
        }
      }
      return;
    }
    if (typeof window.__DK_forceLocacoesFromExcelReceita2026 === "function") {
      try {
        window.__DK_forceLocacoesFromExcelReceita2026();
      } catch (e) {
        console.warn("[DK cloud] force Excel locações", e);
      }
    }
    if (typeof window.__DK_reconcileLocacoesCadastro === "function") {
      try {
        window.__DK_reconcileLocacoesCadastro();
      } catch (e) {
        console.warn("[DK cloud] reconcile locações", e);
      }
    }
    if (typeof window.__DK_sanitizeLocacoesCadastro === "function") {
      try {
        window.__DK_sanitizeLocacoesCadastro({ pushCloud: false });
      } catch (e) {
        console.warn("[DK cloud] sanitize locações", e);
      }
    }
  }

  function setMsg(text, tone) {
    const el = document.getElementById("portal-cloud-sync-msg");
    if (!el) return;
    el.textContent = text || "";
    el.classList.remove("portal-feedback--cloud-ok", "portal-feedback--cloud-muted");
    if (tone === "ok") el.classList.add("portal-feedback--cloud-ok");
    else if (tone === "muted") el.classList.add("portal-feedback--cloud-muted");
  }

  function portalSessaoEhAdministradorNuvem() {
    if (typeof window.__DK_isPortalTitularAdministrador === "function") {
      return Boolean(window.__DK_isPortalTitularAdministrador());
    }
    if (typeof window.__DK_getPortalSessaoAdminRole === "function") {
      return window.__DK_getPortalSessaoAdminRole() === "owner";
    }
    return false;
  }

  /** Administrador e colaborador na área da equipa. */
  function portalSessaoPodeUsarNuvem() {
    if (typeof window.__DK_getPortalSessaoAdminRole === "function") {
      const role = String(window.__DK_getPortalSessaoAdminRole() || "").trim();
      return role === "owner" || role === "operacao";
    }
    return portalSessaoEhAdministradorNuvem();
  }

  function recusarOpcaoNuvemSeNaoAdmin() {
    if (portalSessaoPodeUsarNuvem()) return false;
    setMsg("Inicie sessão na área da equipa para guardar, carregar ou fazer backup.", null);
    return true;
  }

  function portalSessaoEhCeoTitular() {
    return typeof window.__DK_isPortalAdministradorTitularCeo === "function"
      ? Boolean(window.__DK_isPortalAdministradorTitularCeo())
      : false;
  }

  let locacoesIntegrityLastCheckAt = 0;
  let locacoesIntegrityInFlight = null;
  let locacoesIntegrityLastAudit = null;

  function escIntegridadeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatIntegridadeQuando(iso) {
    const raw = String(iso || "").trim();
    if (!raw) return "—";
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return raw;
    return d.toLocaleString("pt-BR");
  }

  function textoMotivoIntegridade(data) {
    const reason = String(data?.reason || "").trim();
    const mirrorReason = String(data?.mirror?.reason || "").trim();
    if (reason === "active_plate_conflict") {
      return "Há placa(s) em mais de um protocolo ativo ao mesmo tempo.";
    }
    if (reason === "mirror_unavailable") {
      if (mirrorReason === "cloud_budget") {
        return "O espelho Supabase não foi lido agora por proteção de custo (cloud_budget). A fonte oficial continua no Redis.";
      }
      if (mirrorReason === "supabase_timeout") {
        return "O espelho Supabase não respondeu a tempo. A fonte oficial continua no Redis.";
      }
      return `O espelho Supabase está indisponível (${mirrorReason || "sem detalhe"}). A fonte oficial continua no Redis.`;
    }
    if (reason === "channels_diverged") {
      return "Redis e Supabase responderam, mas as listas de locações não são iguais.";
    }
    if (reason === "canonical_missing") {
      return "A fonte oficial (Redis) não devolveu o snapshot de locações.";
    }
    if (reason === "audit_failed" || !data) {
      return "Não foi possível completar a auditoria (rede, sessão ou API).";
    }
    return reason ? `Motivo técnico: ${reason}.` : "Auditoria sem detalhe adicional.";
  }

  function textoAlertaIntegridade(data) {
    if (!data) return "ALERTA: NÃO FOI POSSÍVEL CONFIRMAR A INTEGRIDADE DAS LOCAÇÕES. (clique para detalhe)";
    const conflicts = Array.isArray(data.activePlateConflicts) ? data.activePlateConflicts : [];
    if (conflicts.length) {
      const first = conflicts[0];
      const protocolos = (first.contratos || []).map((item) => item.protocolo).join(" / ");
      return `ALERTA: PLACA ${first.placa} EM PROTOCOLOS ATIVOS ${protocolos}. BLOQUEIE NOVAS LOCAÇÕES. (clique para detalhe)`;
    }
    if (data.reason === "mirror_unavailable") {
      const motivo = String(data.mirror?.reason || "indisponível");
      return (
        `ALERTA: ESPELHO SUPABASE INDISPONÍVEL (${motivo}). REDIS OFICIAL: ${data.canonical?.count ?? "?"}. ` +
        `(clique para detalhe)`
      );
    }
    if (data.reason === "channels_diverged") {
      return (
        `ALERTA: LOCAÇÕES DIVERGENTES ENTRE REDIS (${data.canonical?.count ?? "?"}) ` +
        `E SUPABASE (${data.mirror?.count ?? "?"}). (clique para detalhe)`
      );
    }
    return `ALERTA: AUDITORIA DE LOCAÇÕES — ${String(data.reason || "falha de integridade")}. (clique para detalhe)`;
  }

  function renderLocacoesIntegridadeModalBody(data) {
    const body = document.getElementById("portalLocacoesIntegridadeBody");
    const lead = document.getElementById("portalLocacoesIntegridadeLead");
    if (!body) return;
    if (lead) {
      lead.textContent = data?.ok
        ? "Última auditoria: Redis e Supabase estão alinhados."
        : "Última auditoria encontrou diferença ou não conseguiu ler o espelho. Clique em Rechecar para atualizar.";
    }
    if (!data) {
      body.innerHTML =
        `<p class="portal-locacoes-integridade-aviso">${escIntegridadeHtml(
          "Sem resultado de auditoria ainda. Clique em «Rechecar agora»."
        )}</p>`;
      return;
    }
    const conflicts = Array.isArray(data.activePlateConflicts) ? data.activePlateConflicts : [];
    const diff = data.protocolDiff && typeof data.protocolDiff === "object" ? data.protocolDiff : {};
    const onlyRedis = Array.isArray(diff.onlyRedis) ? diff.onlyRedis : [];
    const onlySb = Array.isArray(diff.onlySupabase) ? diff.onlySupabase : [];
    const rows = [
      ["Situação", data.ok ? "OK — canais alinhados" : "Atenção — ver motivo abaixo"],
      ["Verificado em", formatIntegridadeQuando(data.checkedAt)],
      ["Motivo", textoMotivoIntegridade(data)],
      ["Redis (oficial)", `${data.canonical?.count ?? "?"} locações · ${data.canonical?.source || "—"}`],
      ["Supabase (espelho)", data.mirror?.available
        ? `${data.mirror?.count ?? "?"} locações`
        : `não lido (${data.mirror?.reason || "indisponível"})`],
      ["Canais iguais", data.channelsEqual ? "Sim" : "Não"],
    ];
    let html = `<div class="portal-locacoes-integridade-aviso">${escIntegridadeHtml(textoMotivoIntegridade(data))}</div>`;
    html += "<dl>";
    for (const [k, v] of rows) {
      html += `<dt>${escIntegridadeHtml(k)}</dt><dd>${escIntegridadeHtml(v)}</dd>`;
    }
    html += "</dl>";
    if (conflicts.length) {
      html += `<h4>Placas em mais de um protocolo ativo (${conflicts.length})</h4><ul>`;
      for (const c of conflicts.slice(0, 30)) {
        const protos = (c.contratos || [])
          .map((x) => `${x.protocolo} (${x.cliente || "—"})`)
          .join(" · ");
        html += `<li><strong>${escIntegridadeHtml(c.placa)}</strong> — ${escIntegridadeHtml(protos)}</li>`;
      }
      html += "</ul>";
    }
    if (data.mirror?.available && (Number(diff.onlyRedisCount) || Number(diff.onlySupabaseCount))) {
      html += `<h4>Diferença por protocolo</h4>`;
      html += `<p class="subtext">Só no Redis: ${Number(diff.onlyRedisCount) || 0} · Só no Supabase: ${Number(diff.onlySupabaseCount) || 0}</p>`;
      if (onlyRedis.length) {
        html += "<ul>";
        for (const row of onlyRedis) {
          html += `<li>Redis: ${escIntegridadeHtml(row.protocolo)} · ${escIntegridadeHtml(row.nome)} · ${escIntegridadeHtml(row.placa || "—")}</li>`;
        }
        if (Number(diff.onlyRedisCount) > onlyRedis.length) {
          html += `<li>… e mais ${Number(diff.onlyRedisCount) - onlyRedis.length}</li>`;
        }
        html += "</ul>";
      }
      if (onlySb.length) {
        html += "<ul>";
        for (const row of onlySb) {
          html += `<li>Supabase: ${escIntegridadeHtml(row.protocolo)} · ${escIntegridadeHtml(row.nome)} · ${escIntegridadeHtml(row.placa || "—")}</li>`;
        }
        if (Number(diff.onlySupabaseCount) > onlySb.length) {
          html += `<li>… e mais ${Number(diff.onlySupabaseCount) - onlySb.length}</li>`;
        }
        html += "</ul>";
      }
    } else if (data.reason === "mirror_unavailable") {
      html +=
        `<p class="subtext">Isto <strong>não apaga</strong> locações. O portal e o backup usam o Redis como fonte oficial ` +
        `(${escIntegridadeHtml(String(data.canonical?.count ?? "?"))} protocolos). ` +
        `A mensagem verde «Nuvem actualizada» só confirma o último envio deste PC — não substitui esta auditoria.</p>`;
    }
    body.innerHTML = html;
  }

  function closePortalLocacoesIntegridadeModal() {
    const modal = document.getElementById("portalLocacoesIntegridadeModal");
    if (!modal) return;
    modal.classList.add("hidden");
    modal.setAttribute("hidden", "");
    modal.setAttribute("aria-hidden", "true");
  }

  function openPortalLocacoesIntegridadeModal(data) {
    const modal = document.getElementById("portalLocacoesIntegridadeModal");
    if (!modal) return;
    renderLocacoesIntegridadeModalBody(data || locacoesIntegrityLastAudit);
    modal.classList.remove("hidden");
    modal.removeAttribute("hidden");
    modal.setAttribute("aria-hidden", "false");
  }

  function applyLocacoesIntegrityAlertUi(data) {
    const alertEl = document.getElementById("portalLocacoesIntegridadeAlerta");
    if (!alertEl) return;
    if (!data || data.ok) {
      alertEl.textContent = "";
      alertEl.classList.add("hidden");
      alertEl.setAttribute("hidden", "");
      return;
    }
    alertEl.textContent = textoAlertaIntegridade(data);
    alertEl.title = `Auditoria: ${String(data.checkedAt || "")} — clique para ver o detalhe`;
    alertEl.classList.remove("hidden");
    alertEl.removeAttribute("hidden");
  }

  async function refreshLocacoesIntegrityAlert(opts = {}) {
    const alertEl = document.getElementById("portalLocacoesIntegridadeAlerta");
    if (!alertEl) return null;
    /* Rede interna: não audita Redis×Supabase — o servidor local é a base. */
    if (DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true) {
      alertEl.textContent = "";
      alertEl.classList.add("hidden");
      alertEl.setAttribute("hidden", "");
      return { ok: true, local: true, reason: "servidor_local" };
    }
    if (!portalSessaoEhCeoTitular()) {
      alertEl.textContent = "";
      alertEl.classList.add("hidden");
      alertEl.setAttribute("hidden", "");
      return null;
    }
    const force = opts.force === true;
    if (!force && Date.now() - locacoesIntegrityLastCheckAt < 60000) return locacoesIntegrityLastAudit;
    if (locacoesIntegrityInFlight) return locacoesIntegrityInFlight;
    locacoesIntegrityLastCheckAt = Date.now();
    locacoesIntegrityInFlight = fetch("/api/dk-locacoes-integridade?nocache=" + Date.now(), {
      method: "GET",
      headers: { Accept: "application/json", ...dkCloudFetchHeaders() },
      cache: "no-store",
    })
      .then(async (res) => ({ res, data: await res.json().catch(() => ({})) }))
      .then(({ res, data }) => {
        if (noteCloudAuthFailure(res, data)) return null;
        if (!res.ok) throw new Error(data?.error || data?.reason || `HTTP ${res.status}`);
        locacoesIntegrityLastAudit = data;
        applyLocacoesIntegrityAlertUi(data);
        const modal = document.getElementById("portalLocacoesIntegridadeModal");
        if (modal && !modal.classList.contains("hidden")) {
          renderLocacoesIntegridadeModalBody(data);
        }
        return data;
      })
      .catch((error) => {
        console.warn("[DK locações] auditoria de integridade", error);
        locacoesIntegrityLastAudit = {
          ok: false,
          reason: "audit_failed",
          checkedAt: new Date().toISOString(),
          error: String(error?.message || error),
          canonical: locacoesIntegrityLastAudit?.canonical || null,
          mirror: locacoesIntegrityLastAudit?.mirror || null,
        };
        applyLocacoesIntegrityAlertUi(locacoesIntegrityLastAudit);
        return null;
      })
      .finally(() => {
        locacoesIntegrityInFlight = null;
      });
    return locacoesIntegrityInFlight;
  }

  document.getElementById("portalLocacoesIntegridadeAlerta")?.addEventListener("click", (e) => {
    e.preventDefault();
    openPortalLocacoesIntegridadeModal(locacoesIntegrityLastAudit);
  });
  document.getElementById("portalLocacoesIntegridadeRechecarBtn")?.addEventListener("click", (e) => {
    e.preventDefault();
    const body = document.getElementById("portalLocacoesIntegridadeBody");
    if (body) body.innerHTML = "<p class=\"subtext\">A rechecar…</p>";
    void refreshLocacoesIntegrityAlert({ force: true }).then((data) => {
      renderLocacoesIntegridadeModalBody(data || locacoesIntegrityLastAudit);
    });
  });
  document.querySelectorAll("[data-close-locacoes-integridade]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      closePortalLocacoesIntegridadeModal();
    });
  });

  function refreshSessionKillBox() {
    const box = document.getElementById("portal-session-kill-box");
    if (!box) return;
    const ceo = portalSessaoEhCeoTitular();
    box.classList.toggle("hidden", !ceo);
    if (ceo) box.removeAttribute("hidden");
    else box.setAttribute("hidden", "");
    if (ceo) loadSessionKillStatus().catch((e) => console.warn("[DK sessão] status", e));
  }

  async function loadSessionKillStatus() {
    if (!portalSessaoEhCeoTitular()) return;
    const res = await fetch("/api/dk-session-kill", {
      method: "GET",
      headers: { Accept: "application/json", ...dkCloudFetchHeaders() },
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (noteCloudAuthFailure(res, data)) return;
    if (!res.ok || !data.ok) return;
    const status = document.getElementById("portal-session-kill-status");
    if (!status) return;
    const when = data.blockedAt
      ? new Date(data.blockedAt).toLocaleString("pt-BR")
      : "nenhum bloqueio ainda";
    const origins =
      data.recentOrigins == null
        ? ""
        : ` Origens recentes na API: ${data.recentOrigins}.`;
    status.textContent = `Geração de sessão: ${data.generation}. Último bloqueio: ${when}.${origins}`;
  }

  function setSessionKillModalOpen(open) {
    const modal = document.getElementById("portalSessionKillModal");
    if (!modal) return;
    modal.classList.toggle("hidden", !open);
    if (open) {
      modal.removeAttribute("hidden");
      modal.setAttribute("aria-hidden", "false");
    } else {
      modal.setAttribute("hidden", "");
      modal.setAttribute("aria-hidden", "true");
    }
  }

  async function confirmarBloqueioOutrasSessoes() {
    if (!portalSessaoEhCeoTitular()) {
      setMsg("Só o Administrador CEO pode bloquear sessões.", null);
      return;
    }
    const btn = document.getElementById("portalSessionKillConfirmarBtn");
    if (btn) btn.disabled = true;
    try {
      const res = await fetch("/api/dk-session-kill", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json", ...dkCloudFetchHeaders() },
      });
      const data = await res.json().catch(() => ({}));
      if (noteCloudAuthFailure(res, data)) return;
      if (!res.ok || !data.ok) {
        setMsg("Não foi possível bloquear as outras sessões.", null);
        return;
      }
      if (data.token && typeof window.__DK_portalApiTokenSet === "function") {
        window.__DK_portalApiTokenSet(data.token);
      }
      const status = document.getElementById("portal-session-kill-status");
      const when = data.blockedAt
        ? new Date(data.blockedAt).toLocaleString("pt-BR")
        : new Date().toLocaleString("pt-BR");
      const origins =
        data.recentOrigins == null ? "" : ` Origens recentes na API: ${data.recentOrigins}.`;
      const text = `OUTRAS SESSÕES BLOQUEADAS COM SUCESSO. Horário: ${when}. Geração: ${data.generation}.${origins}`;
      if (status) status.textContent = text;
      setMsg(text, "ok");
      setSessionKillModalOpen(false);
    } catch (e) {
      console.warn("[DK sessão] bloqueio", e);
      setMsg("Não foi possível bloquear as outras sessões.", null);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function refreshCloudBarVisibility() {
    const bar = document.getElementById("portal-cloud-sync-bar");
    if (!bar) return;
    const pode = portalSessaoPodeUsarNuvem();
    bar.classList.toggle("hidden", !pode);
    if (pode) bar.removeAttribute("hidden");
    else bar.setAttribute("hidden", "");
    refreshSessionKillBox();
    if (!pode) return;
    if (DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true) {
      applyRedeInternaUi();
      refreshRedeInternaStatus().catch((e) => console.warn("[DK rede interna] status", e));
      return;
    }
    refreshLastBackupPanel().catch((e) => console.warn("[DK backup] panel", e));
    probeSupabaseCloudHealth().catch((e) => console.warn("[DK cloud] health", e));
  }

  window.__DK_refreshCloudBarVisibility = refreshCloudBarVisibility;
  window.__DK_haltCloudSyncIdle = () => haltCloudSyncIdleOrStale("idle");
  window.__DK_haltCloudSyncStale = () => haltCloudSyncIdleOrStale("stale");
  window.__DK_haltCloudSyncReplaced = () => haltCloudSyncIdleOrStale("replaced");
  window.__DK_haltCloudBudget = haltCloudBudget;
  window.__DK_markCloudLocalOnly = markCloudLocalOnly;
  window.__DK_resumeCloudSyncAfterRemoteLogin = resumeCloudSyncAfterRemoteLogin;
  try {
    window.DK_CLOUD_AUTHENTICATED = hasUsableCloudToken();
  } catch {
    window.DK_CLOUD_AUTHENTICATED = false;
  }

  async function probeSupabaseCloudHealth() {
    /* Porteiro: o browser não fala com o Supabase. A faixa 42501 some. */
    updateSupabaseStatusBanner(true, "");
    return { ok: true, reason: "doorman_server" };
  }

  function resolveRedundantSnapshotApiUrls() {
    const q = dkCloudChannelQuery();
    const localUrl = `${window.location.origin}/api/${REDUNDANT_SNAPSHOT_API}${q}`;
    /* APP offline / rede interna: NUNCA aponta para a nuvem (evita timeout de 1+ min). */
    if (DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true) {
      return [localUrl];
    }
    const meta = document
      .querySelector('meta[name="dk-cadastro-sync-origin"]')
      ?.getAttribute("content")
      ?.trim()
      .replace(/\/$/, "");
    const h = window.location.hostname;
    const isLocal = h === "localhost" || h === "127.0.0.1";
    if (isLocal && meta) return [localUrl, `${meta}/api/${REDUNDANT_SNAPSHOT_API}${q}`];
    return [localUrl];
  }

  function noteCloudRateLimit(res, data) {
    const reason = String((data && data.reason) || "");
    const ra = Number(res && res.headers && res.headers.get && res.headers.get("Retry-After")) ||
      Number(data && data.retryAfter) ||
      8;
    const orcamento = reason === "cloud_budget" || (res && res.status === 429);
    const tetoMs = orcamento ? 3600000 : 120000;
    const pisoMs = orcamento ? 60000 : 10000;
    const ate = Date.now() + Math.min(tetoMs, Math.max(pisoMs, ra * 1000));
    cloudBackoffUntil = Math.max(cloudBackoffUntil || 0, ate);
    snapshotAutoBlockedUntil = Math.max(snapshotAutoBlockedUntil || 0, ate);
  }

  function esperaBackoffSnapshot(streak) {
    if (streak <= 1) return 10000;
    if (streak === 2) return 30000;
    if (streak === 3) return 60000;
    return 120000;
  }

  function registrarSnapshotOk() {
    snapshotFailStreak = 0;
    snapshotAutoBlockedUntil = 0;
  }

  function registrarSnapshotFalha(res, data) {
    const reason = String((data && data.reason) || "");
    if (reason === "cloud_budget" || (res && res.status === 429)) {
      noteCloudRateLimit(res, data);
      return;
    }
    snapshotFailStreak += 1;
    const ra = Number(res && res.headers && res.headers.get && res.headers.get("Retry-After")) || 0;
    const wait = Math.max(esperaBackoffSnapshot(snapshotFailStreak), ra > 0 ? ra * 1000 : 0);
    snapshotAutoBlockedUntil = Date.now() + wait;
    cloudBackoffUntil = Math.max(cloudBackoffUntil || 0, snapshotAutoBlockedUntil);
  }

  function snapshotAutomaticoPausado() {
    if (typeof document !== "undefined" && document.hidden) return true;
    return Date.now() < snapshotAutoBlockedUntil;
  }

  function dkCloudGetHeaders() {
    const headers = dkCloudFetchHeaders();
    if (lastSnapshotEtag) headers["If-None-Match"] = lastSnapshotEtag;
    return headers;
  }

  function guardarEtagResposta(res) {
    try {
      const etag = res && res.headers && res.headers.get && res.headers.get("etag");
      if (etag) lastSnapshotEtag = etag;
    } catch {
      /* ignore */
    }
  }

  function snapshotHttpInstavel(status) {
    return status === 500 || status === 502 || status === 503 || status === 504;
  }

  function fingerprintCloudPayload(payload) {
    try {
      const s = JSON.stringify(payload || {});
      let h = 0;
      for (let i = 0; i < s.length; i += 97) h = (Math.imul(h, 33) + s.charCodeAt(i)) | 0;
      return `${s.length}:${h}`;
    } catch {
      return "";
    }
  }

  async function fetchCloudSnapshotRevision() {
    if (cloudSyncIsHalted() || !hasUsableCloudToken()) return "";
    if (snapshotAutomaticoPausado() && cloudBaseRevision) return cloudBaseRevision;
    const urls = resolveRedundantSnapshotApiUrls();
    for (let i = 0; i < urls.length; i += 1) {
      const join = urls[i].includes("?") ? "&" : "?";
      try {
        const res = await fetchWithCloudTimeout(
          `${urls[i]}${join}meta=1&nocache=${Date.now()}`,
          { method: "GET", cache: "no-store", headers: dkCloudGetHeaders() },
          8000
        );
        guardarEtagResposta(res);
        if (res.status === 304) {
          registrarSnapshotOk();
          return cloudBaseRevision || "";
        }
        const data = await res.json().catch(() => ({}));
        if (snapshotHttpInstavel(res.status)) {
          registrarSnapshotFalha(res, data);
          return cloudBaseRevision || "";
        }
        if (!res.ok || data?.success !== true) continue;
        const rev = String(data.revision || data.updated_at || "").trim();
        if (rev) {
          cloudBaseRevision = rev;
          try {
            window.__DK_CLOUD_REVISION = rev;
          } catch {
            /* ignore */
          }
        }
        registrarSnapshotOk();
        return rev;
      } catch {
        registrarSnapshotFalha(null, null);
        return cloudBaseRevision || "";
      }
    }
    return "";
  }

  function urlComPacote(url, opts) {
    if (!opts || !opts.pacote) return url;
    const join = url.includes("?") ? "&" : "?";
    let extra = "pacote=" + encodeURIComponent(opts.pacote);
    if (opts.dia) extra += "&dia=" + encodeURIComponent(opts.dia);
    if (opts.chave) extra += "&chave=" + encodeURIComponent(opts.chave);
    if (opts.id) extra += "&id=" + encodeURIComponent(opts.id);
    return url + join + extra;
  }

  async function fetchRedundantSnapshotPayloadUncached(opts) {
    if (cloudSyncIsHalted()) return null;
    if (!hasUsableCloudToken()) {
      markCloudLocalOnly();
      return null;
    }
    const urls = resolveRedundantSnapshotApiUrls();
    for (let i = 0; i < urls.length; i += 1) {
      try {
        const res = await fetchWithCloudTimeout(
          urlComPacote(urls[i], opts),
          {
            method: "GET",
            headers: dkCloudGetHeaders(),
          },
          15000
        );
        if (!(opts && opts.pacote)) guardarEtagResposta(res);
        if (res.status === 304) {
          if (opts && opts.pacote) continue;
          registrarSnapshotOk();
          return lastGoodSnapshot || snapshotGetCache.data || null;
        }
        const data = await res.json().catch(() => ({}));
        if (noteCloudAuthFailure(res, data)) return null;
        if (res.status === 429) {
          noteCloudRateLimit(res, data);
          return lastGoodSnapshot || snapshotGetCache.data || null;
        }
        if (snapshotHttpInstavel(res.status)) {
          registrarSnapshotFalha(res, data);
          return lastGoodSnapshot || snapshotGetCache.data || null;
        }
        const fonteRaw = String(data?.source || "").trim().toLowerCase();
        const fonte =
          fonteRaw === "redis" ||
          fonteRaw === "supabase" ||
          fonteRaw === "local" ||
          fonteRaw === "servidor_local"
            ? fonteRaw === "servidor_local"
              ? "local"
              : fonteRaw
            : "";
        /* success pode faltar no servidor local — ok:true basta. */
        const okBody = data?.success === true || data?.ok === true;
        if (!res.ok || !okBody || !fonte) continue;
        const rev = String(data.revision || data.updated_at || "").trim();
        if (rev) {
          cloudBaseRevision = rev;
          try {
            window.__DK_CLOUD_REVISION = rev;
          } catch {
            /* ignore */
          }
        }
        if (!data.payload || typeof data.payload !== "object") return null;
        registrarSnapshotOk();
        const row = {
          payload: data.payload,
          updated_at: data.updated_at || null,
          revision: rev || null,
          source: fonte,
          pacote: data.pacote || "",
          dia: data.dia || "",
        };
        if (!(opts && opts.pacote)) lastGoodSnapshot = row;
        return row;
      } catch (e) {
        registrarSnapshotFalha(null, null);
        if (lastGoodSnapshot) return lastGoodSnapshot;
        if (i === urls.length - 1) console.warn("[DK cloud] Redis snapshot GET", e);
      }
    }
    return null;
  }

  function invalidateSnapshotGetCache() {
    snapshotGetGen += 1;
    snapshotGetCache = { at: 0, data: null };
  }

  async function fetchRedundantSnapshotPayload(opts) {
    const parcial = Boolean(opts && opts.pacote);
    if (parcial) return fetchRedundantSnapshotPayloadUncached(opts);
    const userAction = Boolean(opts && (opts.userAction || opts.fresh));
    if (!userAction && snapshotGetCache.data && Date.now() - snapshotGetCache.at < SNAPSHOT_GET_CACHE_MS) {
      return snapshotGetCache.data;
    }
    if (!userAction && snapshotAutomaticoPausado() && (snapshotGetCache.data || lastGoodSnapshot)) {
      return snapshotGetCache.data || lastGoodSnapshot;
    }
    if (snapshotGetInFlight && !userAction) return snapshotGetInFlight;
    const gen = snapshotGetGen;
    const flight = fetchRedundantSnapshotPayloadUncached(opts).then((row) => {
      if (row && row.payload && gen === snapshotGetGen) snapshotGetCache = { at: Date.now(), data: row };
      return row;
    });
    snapshotGetInFlight = flight.finally(() => {
      if (snapshotGetInFlight === flight) snapshotGetInFlight = null;
    });
    return snapshotGetInFlight;
  }

  async function fetchRedisSnapshotFresh() {
    invalidateSnapshotGetCache();
    return fetchRedundantSnapshotPayload({ fresh: true });
  }

  let reporLocacoesOficiaisFlight = null;
  let pagamentosLocaisReanexados = 0;

  function lerApagadosDoDiaParaSync() {
    try {
      const state = JSON.parse(localStorage.getItem("dk_lanc_aluguel_pagamentos_dia_v1") || "null");
      const hoje = new Date();
      const dia = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
      if (!state || state.dia !== dia || !Array.isArray(state.itens)) return [];
      return state.itens.filter((item) => item && (item.apagado || Number(item.valor) < 0 || String(item.comentario || "").toUpperCase().includes("APAGADO PELO ADMINISTRADOR")));
    } catch {
      return [];
    }
  }

  function localComApagadosDoDia(localLoc, cloudLoc, log) {
    const base = localLoc && typeof localLoc === "object" ? localLoc : cloudLoc;
    if (!base || !Array.isArray(log) || !log.length) return localLoc || null;
    const nc = ncLocacaoSync(base);
    const extra = [];
    for (const item of log) {
      if (String(item.protocolo || "").replace(/\D/g, "") !== nc) continue;
      const chave = String(item.chave || "");
      const resto = chave.startsWith("apagado|") ? chave.slice("apagado|".length) : "";
      const proto = /^\d{14}-\d{3}$/.test(resto) ? resto : "";
      extra.push({
        protocoloLancamento: proto,
        data: String(item.dataPagamento || "").trim(),
        valor: Math.abs(Number(item.valor) || 0),
        removedAt: Number(item.ts) || Date.now(),
      });
    }
    if (!extra.length) return localLoc || null;
    return {
      ...base,
      portalLancamentosAluguelRemovidos: [
        ...(Array.isArray(base.portalLancamentosAluguelRemovidos) ? base.portalLancamentosAluguelRemovidos : []),
        ...extra,
      ],
    };
  }

  function ncLocacaoSync(loc) {
    return String(loc?.numeroContrato || loc?.protocolo || "").replace(/\D/g, "");
  }

  function chavesLancamentoSimilar(row) {
    const keys = [];
    const proto = String(row?.protocoloLancamento || row?.protocolo || "").trim();
    if (/^\d{14}-\d{3}$/.test(proto)) keys.push("p:" + proto);
    const data = String(row?.data || row?.dataPagamento || "").trim();
    const br = data.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    const iso = data.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const dia = br
      ? `${String(Number(br[1])).padStart(2, "0")}/${String(Number(br[2])).padStart(2, "0")}/${br[3]}`
      : iso
        ? `${iso[3]}/${iso[2]}/${iso[1]}`
        : data;
    const abs = Math.abs(Number(row?.valor) || 0);
    if (dia && abs > 0) keys.push("s:" + dia + "|" + abs.toFixed(2) + "|" + (Number(row?.valor) < 0 ? "DEV" : "PAG"));
    return keys;
  }

  /**
   * A nuvem e este PC entram na mesma lista. Lançamento parecido (mesmo dia e
   * mesmo valor) fica com a data/hora mais recente. Pagamento que só existe
   * num dos computadores permanece, para os dois mostrarem o mesmo histórico.
   */
  function fundirPagamentosLocaisAusentesNaNuvem(cloudArr) {
    const cloud = Array.isArray(cloudArr) ? cloudArr : [];
    if (isClienteAppPage() || window.__DK_IS_DEMO_DEPLOY__ === true) return cloud;
    const local = readLocalJsonArray("dk_locacoes_cadastro");
    const logApagados = lerApagadosDoDiaParaSync();
    if ((!local.length && !logApagados.length) || typeof window.__DK_anexarLancamentosMergeNaLocacao !== "function") return cloud;
    const localPorNc = new Map();
    for (const loc of local) {
      const nc = ncLocacaoSync(loc);
      if (nc && !localPorNc.has(nc)) localPorNc.set(nc, loc);
    }
    const alterados = [];
    const out = cloud.map((loc) => {
      if (!loc || typeof loc !== "object") return loc;
      const localLoc = localComApagadosDoDia(localPorNc.get(ncLocacaoSync(loc)), loc, logApagados);
      if (!localLoc) return loc;
      const cloudPays = Array.isArray(loc.portalLancamentosAluguel) ? loc.portalLancamentosAluguel : [];
      const localPays = Array.isArray(localLoc.portalLancamentosAluguel) ? localLoc.portalLancamentosAluguel : [];
      const mergedPl = mergeLancamentosAluguelLocacaoPar([cloudPays, localPays]);
      const row = { ...loc };
      window.__DK_anexarLancamentosMergeNaLocacao(row, localLoc, loc, mergedPl);
      const antes = cloudPays.map((p) => String(p?.protocoloLancamento || "") + "|" + Number(p?.valor) + "|" + String(p?.data || "")).sort().join(";");
      const depois = row.portalLancamentosAluguel
        .map((p) => String(p?.protocoloLancamento || "") + "|" + Number(p?.valor) + "|" + String(p?.data || ""))
        .sort()
        .join(";");
      const remAntes = (Array.isArray(loc.portalLancamentosAluguelRemovidos) ? loc.portalLancamentosAluguelRemovidos : [])
        .map((p) => Number(p?.removedAt || 0))
        .sort()
        .join(",");
      const remDepois = (Array.isArray(row.portalLancamentosAluguelRemovidos) ? row.portalLancamentosAluguelRemovidos : [])
        .map((p) => Number(p?.removedAt || 0))
        .sort()
        .join(",");
      if (antes !== depois || remAntes !== remDepois) alterados.push(row);
      return row;
    });
    /* Não regravar o snapshot a partir daqui. A diferença fica neste PC
       até um Guardar explícito. O reenvio automático reescrevia o JSON
       inteiro de default sem um salvamento novo. */
    void alterados;
    return out;
  }

  let regravacaoLocacoesTimer = 0;
  function agendarRegravacaoLocacoesMaisRecentes(locs) {
    const pend = Array.isArray(window.__DK_locacoesRegravar) ? window.__DK_locacoesRegravar : [];
    const seen = new Set(pend.map((l) => ncLocacaoSync(l)));
    for (const loc of locs) {
      const nc = ncLocacaoSync(loc);
      if (!nc || seen.has(nc)) continue;
      seen.add(nc);
      pend.push(loc);
    }
    pend.sort((a, b) => Number(b?.updatedAt || b?.createdAt || 0) - Number(a?.updatedAt || a?.createdAt || 0));
    window.__DK_locacoesRegravar = pend.slice(0, 24);
    if (regravacaoLocacoesTimer) return;
    regravacaoLocacoesTimer = window.setTimeout(() => {
      regravacaoLocacoesTimer = 0;
      const fila = Array.isArray(window.__DK_locacoesRegravar) ? window.__DK_locacoesRegravar.splice(0, 4) : [];
      for (const loc of fila) {
        void enviarLocacaoMaisRecenteNaNuvem(loc);
      }
      if (window.__DK_locacoesRegravar && window.__DK_locacoesRegravar.length) agendarRegravacaoLocacoesMaisRecentes([]);
    }, 800);
  }

  async function enviarLocacaoMaisRecenteNaNuvem(loc) {
    const nc = ncLocacaoSync(loc);
    if (!nc || !hasUsableCloudToken()) return;
    /* Cutover PG: não regravar em silêncio — cada POST gera Log# e parecia «3 atualizações». */
    if (window.__DK_LOCACAO_PG === true || typeof window.__DK_locacaoSalvarConfirmada === "function") {
      return;
    }
    console.warn("[DK cloud] regravar locação ignorada: módulo /api/dk-locacao ainda não carregou");
  }

  function enviarPagamentosReanexadosSeHouver() {
    pagamentosLocaisReanexados = 0;
    /* pagamento_local_ausente_na_nuvem não é mais fila de sincronização. */
  }

  function juntarFilaNasLocacoes(arr, itens) {
    const lista = Array.isArray(arr) ? arr : [];
    const extras = Array.isArray(itens) ? itens : [];
    if (!extras.length) return lista;
    const porNc = new Map();
    const ncDe = (v) => String(v || "").replace(/\D/g, "");
    for (const item of extras) {
      const nc = ncDe(item?.nc);
      const pagamento = item?.pagamento;
      if (!nc || !pagamento || typeof pagamento !== "object") continue;
      if (!porNc.has(nc)) porNc.set(nc, []);
      porNc.get(nc).push(pagamento);
    }
    if (!porNc.size) return lista;
    return lista.map((loc) => {
      if (!loc || typeof loc !== "object") return loc;
      const extra = porNc.get(ncDe(loc.numeroContrato || loc.protocolo));
      if (!extra) return loc;
      const mergedPl = mergeLancamentosAluguelLocacaoPar([loc.portalLancamentosAluguel, extra]);
      const row = { ...loc };
      if (typeof window.__DK_anexarLancamentosMergeNaLocacao === "function") {
        window.__DK_anexarLancamentosMergeNaLocacao(row, loc, { portalLancamentosAluguel: extra }, mergedPl);
      } else {
        row.portalLancamentosAluguel = mergedPl;
      }
      return row;
    });
  }

  async function mesclarFilaLancamentosNoPc() {
    if (isClienteAppPage() || window.__DK_IS_DEMO_DEPLOY__ === true) return 0;
    if (!hasUsableCloudToken()) return 0;
    let itens = [];
    try {
      const r = await fetch("/api/dk-lancamento-nuvem?nocache=" + Date.now(), {
        cache: "no-store",
        headers: dkCloudFetchHeaders(),
      });
      if (!r.ok) return 0;
      const data = await r.json().catch(() => ({}));
      itens = Array.isArray(data?.itens) ? data.itens : [];
    } catch {
      return 0;
    }
    if (!itens.length) return 0;
    const local = readLocalJsonArray("dk_locacoes_cadastro");
    const next = juntarFilaNasLocacoes(local, itens);
    if (JSON.stringify(next) === JSON.stringify(local)) return 0;
    runWithoutCloudPush(() => {
      if (typeof saveCadastro === "function") {
        saveCadastro("dk_locacoes_cadastro", next, {
          bypassImmutabilidadeCadastro: true,
          allowShrink: true,
        });
      } else {
        localStorage.setItem("dk_locacoes_cadastro", JSON.stringify(next));
      }
    });
    return itens.length;
  }

  function lerMapaRemapProtocoloLocal() {
    try {
      const raw = localStorage.getItem("dk_protocolo_nc_remap_v1");
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  function aplicarRemapProtocoloLocacoes(list, remap) {
    const arr = Array.isArray(list) ? list.map((l) => (l && typeof l === "object" ? { ...l } : l)) : [];
    const map = remap && typeof remap === "object" && !Array.isArray(remap) ? remap : {};
    const ncOf = (l) => String(l?.numeroContrato || l?.protocolo || "").replace(/\D/g, "");
    const cpfOf = (l) => String(l?.cpf || "").replace(/\D/g, "").slice(0, 11);
    const plOf = (l) => String(l?.placa || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const byNc = new Map();
    const noNc = [];
    for (const l of arr) {
      if (!l || typeof l !== "object") continue;
      const nc = ncOf(l);
      if (!nc) {
        noNc.push(l);
        continue;
      }
      if (!byNc.has(nc)) byNc.set(nc, l);
    }
    for (const [deRaw, paraRaw] of Object.entries(map)) {
      const de = String(deRaw || "").replace(/\D/g, "");
      const para = String(paraRaw || "").replace(/\D/g, "");
      if (!de || !para || de === para) continue;
      const from = byNc.get(de);
      if (!from) continue;
      const to = byNc.get(para);
      if (to) {
        const mesmo =
          cpfOf(from).length === 11 &&
          cpfOf(from) === cpfOf(to) &&
          (!plOf(from) || !plOf(to) || plOf(from) === plOf(to));
        if (!mesmo) continue;
        const score = (l) => Number(l?.updatedAt || l?.createdAt || 0);
        const keep = score(to) >= score(from) ? { ...from, ...to } : { ...to, ...from };
        keep.numeroContrato = para;
        keep.protocoloAnterior = keep.protocoloAnterior || de;
        byNc.set(para, keep);
        byNc.delete(de);
        continue;
      }
      byNc.set(para, { ...from, numeroContrato: para, protocoloAnterior: from.protocoloAnterior || de });
      byNc.delete(de);
    }
    const out = [...byNc.values(), ...noNc];
    return typeof window.__DK_dropLocacoesProtocoloSubstituido === "function"
      ? window.__DK_dropLocacoesProtocoloSubstituido(out)
      : out;
  }

  function gravarLocacoesOficiaisNoPc(arr) {
    const remapeadas = aplicarRemapProtocoloLocacoes(arr, lerMapaRemapProtocoloLocal());
    const next = fundirPagamentosLocaisAusentesNaNuvem(
      normalizeLocacoesContratoAtivoList(remapeadas.map((loc) => ({ ...loc })))
    );
    runWithoutCloudPush(() => {
      if (typeof saveCadastro === "function") {
        saveCadastro("dk_locacoes_cadastro", next, {
          bypassImmutabilidadeCadastro: true,
          allowShrink: true,
        });
      } else {
        localStorage.setItem("dk_locacoes_cadastro", JSON.stringify(next));
      }
    });
    if (typeof window.__DK_invalidateCadastroParseCache === "function") {
      try {
        window.__DK_invalidateCadastroParseCache("dk_locacoes_cadastro");
      } catch {
        /* ignore */
      }
    }
    if (typeof window.__DK_invalidatePesquisaLinhasCache === "function") {
      try {
        window.__DK_invalidatePesquisaLinhasCache();
      } catch {
        /* ignore */
      }
    }
    return next.length;
  }

  function marcarLocacoesConfirmadasNaNuvem(arr) {
    if (window.__DK_LOCACAO_PG === true) return;
    const set = new Set();
    (Array.isArray(arr) ? arr : []).forEach((loc) => {
      const nc = String(loc?.numeroContrato || loc?.protocolo || "").replace(/\D/g, "");
      if (nc) set.add(nc);
    });
    if (!set.size) return;
    window.__DK_locacoesNuvemOk = true;
    window.__DK_locacoesNuvemProtocolos = set;
    if (typeof window.__DK_contratoLocacaoRefreshBotao === "function") {
      window.__DK_contratoLocacaoRefreshBotao();
    }
  }

  function recusarLocacoesSemNuvem() {
    if (window.__DK_LOCACAO_PG === true) return;
    window.__DK_locacoesNuvemOk = false;
    window.__DK_locacoesNuvemProtocolos = new Set();
    if (typeof window.__DK_contratoLocacaoRefreshBotao === "function") {
      window.__DK_contratoLocacaoRefreshBotao();
    }
    if (typeof window.__DK_invalidatePesquisaLinhasCache === "function") {
      try {
        window.__DK_invalidatePesquisaLinhasCache();
      } catch {
        /* ignore */
      }
    }
  }

  /** Copia as locações oficiais para este PC e avisa a pesquisa. */
  function reporLocacoesOficiaisAgora() {
    if (window.__DK_LOCACAO_PG === true) return Promise.resolve({ ok: true, fonte: "dk_locacao" });
    if (reporLocacoesOficiaisFlight) return reporLocacoesOficiaisFlight;
    reporLocacoesOficiaisFlight = (async () => {
      /* Rede interna: lista leve do servidor local — nunca Redis/Supabase. */
      if (DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true) {
        const res = await fetchWithCloudTimeout(
          `/api/cadastro-locacoes?nocache=${Date.now()}`,
          { method: "GET", headers: dkCloudGetHeaders(), cache: "no-store" },
          90000
        );
        const data = await res.json().catch(() => ({}));
        const arr = res.ok && Array.isArray(data.data) ? data.data : null;
        if (!arr || !arr.length) {
          recusarLocacoesSemNuvem();
          return { ok: false, reason: "sem_locacoes", source: "servidor_local" };
        }
        marcarLocacoesConfirmadasNaNuvem(arr);
        const n = gravarLocacoesOficiaisNoPc(arr);
        try {
          window.dispatchEvent(new CustomEvent("dk-locacoes-synced"));
        } catch {
          /* ignore */
        }
        if (typeof window.__DK_portalRefreshOperacaoLocal === "function") {
          try {
            window.__DK_portalRefreshOperacaoLocal();
          } catch {
            /* ignore */
          }
        }
        return { ok: true, locacoes: n, source: "servidor_local" };
      }
      const gate = await awaitAutoCloudPushConfirmed();
      if (!gate.ok) return { ok: false, reason: gate.reason || "push_failed" };
      const row = await fetchRedisSnapshotFresh();
      const arr =
        row && row.payload && Array.isArray(row.payload.dk_locacoes_cadastro)
          ? row.payload.dk_locacoes_cadastro
          : null;
      if (!arr || !arr.length) {
        recusarLocacoesSemNuvem();
        return { ok: false, reason: "sem_locacoes" };
      }
      marcarLocacoesConfirmadasNaNuvem(arr);
      const n = gravarLocacoesOficiaisNoPc(arr);
      await mesclarFilaLancamentosNoPc();
      enviarPagamentosReanexadosSeHouver();
      if (row.updated_at) noteCloudPullAppliedTimestamp(row.updated_at);
      try {
        window.dispatchEvent(new CustomEvent("dk-locacoes-synced"));
      } catch {
        /* ignore */
      }
      if (typeof window.__DK_portalRefreshOperacaoLocal === "function") {
        try {
          window.__DK_portalRefreshOperacaoLocal();
        } catch {
          /* ignore */
        }
      }
      return { ok: true, locacoes: n };
    })()
      .catch((e) => {
        console.warn("[DK cloud] repor locações oficiais", e);
        recusarLocacoesSemNuvem();
        return { ok: false, reason: "falha" };
      })
      .finally(() => {
        reporLocacoesOficiaisFlight = null;
        window.__DK_reporLocacoesOficiaisFlight = null;
      });
    window.__DK_reporLocacoesOficiaisFlight = reporLocacoesOficiaisFlight;
    return reporLocacoesOficiaisFlight;
  }

  /**
   * A nuvem recusou o envio porque a cópia deste PC pôs a mesma placa em dois
   * protocolos ativos. A lista oficial não foi alterada. Repõe essa lista aqui
   * e não volta a enviar a cópia rejeitada.
   */
  function recuperarLocacoesOficiaisAposConflito(data) {
    cloudPushDirty = false;
    cloudPlateConflictHold = true;
    if (!cloudPlateConflictAlerted && data && data.message) {
      cloudPlateConflictAlerted = true;
      window.alert(String(data.message));
    }
    void refreshLocacoesIntegrityAlert({ force: true });
    if (cloudPlateConflictRecovery) return cloudPlateConflictRecovery;
    cloudPlateConflictRecovery = (async () => {
      try {
        const row = await fetchRedisSnapshotFresh();
        const arr =
          row && row.payload && Array.isArray(row.payload.dk_locacoes_cadastro)
            ? row.payload.dk_locacoes_cadastro
            : null;
        if (!arr || !arr.length) return;
        const next = normalizeLocacoesContratoAtivoList(arr.map((loc) => ({ ...loc })));
        runWithoutCloudPush(() => {
          if (typeof saveCadastro === "function") {
            saveCadastro("dk_locacoes_cadastro", next, {
              bypassImmutabilidadeCadastro: true,
              allowShrink: true,
            });
          } else {
            localStorage.setItem("dk_locacoes_cadastro", JSON.stringify(next));
          }
        });
        if (row.updated_at) noteCloudPullAppliedTimestamp(row.updated_at);
      } catch (e) {
        console.warn("[DK cloud] conflito de placa: locações oficiais não repostas", e);
      } finally {
        cloudPushDirty = false;
        cloudPlateConflictHold = false;
        cloudPlateConflictRecovery = null;
      }
    })();
    return cloudPlateConflictRecovery;
  }

  function dataPagamentoChaveNuvem(raw) {
    const s = String(raw || "").trim();
    const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (br) return `${String(Number(br[1])).padStart(2, "0")}/${String(Number(br[2])).padStart(2, "0")}/${br[3]}`;
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
    return s;
  }

  /**
   * O 409 de pagamento repetido recusava o snapshot inteiro. Retira só o
   * lançamento repetido (fica o mais antigo) para o resto poder subir.
   */
  function retirarPagamentosDuplicadosLocais(duplicates) {
    const grupos = Array.isArray(duplicates) ? duplicates : [];
    if (!grupos.length) return 0;
    const locs = readLocalJsonArray("dk_locacoes_cadastro").map((loc) =>
      loc && typeof loc === "object" ? { ...loc } : loc
    );
    let retirados = 0;
    const ncDe = (v) => String(v || "").replace(/\D/g, "");
    const ehAluguel = (p) => {
      const tipo = String(p?.tipoMovimento || "")
        .trim()
        .toUpperCase();
      return (
        tipo !== "DEVOLUCAO_INVESTIMENTO" &&
        tipo !== "CREDITO_MANUTENCAO" &&
        tipo !== "CREDITO_DE_MANUTENCAO" &&
        tipo !== "CAUCAO" &&
        tipo !== "CAUÇÃO" &&
        tipo !== "CAUÇAO"
      );
    };
    grupos.forEach((grupo) => {
      const nc = ncDe(grupo?.protocoloContrato);
      const data = dataPagamentoChaveNuvem(grupo?.data);
      const cents = Math.round(Number(grupo?.valor) * 100);
      if (!nc || !data || !Number.isFinite(cents)) return;
      const loc = locs.find((item) => ncDe(item?.numeroContrato || item?.protocolo) === nc);
      if (!loc || !Array.isArray(loc.portalLancamentosAluguel)) return;
      const hits = loc.portalLancamentosAluguel
        .map((p, index) => ({ p, index }))
        .filter(
          ({ p }) =>
            p &&
            ehAluguel(p) &&
            dataPagamentoChaveNuvem(p.data || p.dataPagamento) === data &&
            Math.round(Number(p.valor) * 100) === cents
        )
        .sort((a, b) => Number(a.p.createdAt || 0) - Number(b.p.createdAt || 0));
      if (!hits.length) return;
      const drop = new Set((hits.length > 1 ? hits.slice(1) : hits).map((h) => h.index));
      loc.portalLancamentosAluguel = loc.portalLancamentosAluguel.filter((_, index) => !drop.has(index));
      retirados += drop.size;
    });
    if (!retirados) return 0;
    runWithoutCloudPush(() => {
      if (typeof saveCadastro === "function") {
        saveCadastro("dk_locacoes_cadastro", locs, {
          bypassImmutabilidadeCadastro: true,
          allowShrink: true,
        });
      } else {
        localStorage.setItem("dk_locacoes_cadastro", JSON.stringify(locs));
      }
    });
    return retirados;
  }

  async function pushRedundantSnapshotPayload(payload, updatedAt, opts) {
    if (cloudSyncIsHalted()) return { ok: false, error: "session_revoked" };
    if (!hasUsableCloudToken()) {
      markCloudLocalOnly();
      return { ok: false, error: "unauthorized", skipped: true };
    }
    const replace = Boolean(opts && opts.replace);
    const fullReplaceComprovantes = Boolean(opts && opts.fullReplaceComprovantes);
    const urls = resolveRedundantSnapshotApiUrls();
    let anyOk = false;
    let lastErr = null;
    const bodyPayload =
      opts && opts.skipShrink ? payload : shrinkPayloadForRedundantCloud(payload);
    if (replace) {
      bodyPayload._dkFullReplaceKeys = [
        "dk_comprovantes_cliente_pendentes",
        "dk_cliente_notificacoes",
        "dk_lancamentos_aluguel",
        "dk_lancamentos_aluguel_cadastro",
        "dk_comprovantes_banco_assinaturas",
        "dk_comprovantes_banco",
        "dk_cliente_comprovantes_enviados",
      ];
    } else if (fullReplaceComprovantes) {
      bodyPayload._dkFullReplaceKeys = ["dk_comprovantes_cliente_pendentes"];
    }
    const postTimeoutMs = opts && opts.skipShrink ? 90000 : 45000;
    let lastSupabase = { ok: false, reason: "" };
    let lastRedisOk = false;
    let confirmed;
    let revisaoTentativas = 0;
    for (let i = 0; i < urls.length; i += 1) {
      let repetirRevisao = true;
      while (repetirRevisao) {
        repetirRevisao = false;
      try {
        const started = Date.now();
        dkLoopTrace("snapshot POST start", {
          origem: (opts && opts.origin) || "pushRedundantSnapshotPayload",
          temToken: hasUsableCloudToken(),
        });
        const res = await fetchWithCloudTimeout(
          urls[i],
          {
            method: "POST",
            headers: { "Content-Type": "application/json", ...dkCloudFetchHeaders() },
            body: JSON.stringify({
              payload: bodyPayload,
              updated_at: updatedAt,
              base_revision: cloudBaseRevision,
              replace,
              ...(opts && opts.pacote ? { pacote: opts.pacote } : {}),
              ...(opts && opts.dia ? { dia: opts.dia } : {}),
              ...(opts && opts.chave ? { chave: opts.chave } : {}),
              ...(opts && opts.registro ? { registro: opts.registro } : {}),
              ...(opts && opts.confirm ? { confirm: opts.confirm } : {}),
              ...(opts && opts.operador ? { operador: true } : {}),
            }),
          },
          postTimeoutMs
        );
        const data = await res.json().catch(() => ({}));
        dkLoopTrace("snapshot POST result", {
          status: res.status,
          reason: String((data && data.reason) || ""),
          duracaoMs: Date.now() - started,
        });
        if (noteCloudAuthFailure(res, data)) {
          lastErr = String((data && data.reason) || "unauthorized");
          break;
        }
        if (res.status === 429) {
          noteCloudRateLimit(res, data);
          lastErr = "rate_limited";
          cloudPushDirty = true;
          break;
        }
        if (data?.reason === "locacoes_write_busy") {
          cloudPushDirty = true;
        }
        if (res.status === 409 && data?.reason === "revisao_conflito") {
          const rev = String(data.revision || data.updated_at || "").trim();
          if (rev && revisaoTentativas < 2) {
            revisaoTentativas += 1;
            cloudBaseRevision = rev;
            try {
              window.__DK_CLOUD_REVISION = rev;
            } catch {
              /* ignore */
            }
            repetirRevisao = true;
            continue;
          }
          lastErr = data.message || "revisao_conflito";
          cloudPushDirty = true;
          break;
        }
        if (res.ok && data?.success === true && (data?.supabase?.ok === true || data?.redis?.ok === true)) {
          anyOk = true;
          lastRedisOk = Boolean(data.redis && data.redis.ok);
          const rev = String(data.revision || data.updated_at || "").trim();
          if (rev) {
            cloudBaseRevision = rev;
            try {
              window.__DK_CLOUD_REVISION = rev;
            } catch {
              /* ignore */
            }
          }
          invalidateSnapshotGetCache();
          lastSupabase = {
            ok: data?.supabase?.ok === true,
            reason: String(data?.supabase?.reason || ""),
          };
          if (typeof data.confirmed === "boolean") confirmed = data.confirmed;
        } else {
          lastErr = data?.message || data?.reason || data?.error || res.statusText;
          if (data?.reason === "duplicate_payment_same_day_value") {
            const retirados = retirarPagamentosDuplicadosLocais(data.duplicates);
            if (data.message && !cloudPaymentConflictAlerted) {
              cloudPaymentConflictAlerted = true;
              window.alert(String(data.message));
            }
            if (retirados > 0) cloudPushDirty = true;
          }
          if (data?.reason === "active_plate_conflict") {
            void recuperarLocacoesOficiaisAposConflito(data);
          }
        }
      } catch (e) {
        lastErr = e;
        if (i === urls.length - 1) console.warn("[DK cloud] Redis snapshot POST", e);
      }
      }
    }
    return { ok: anyOk, success: anyOk, error: lastErr, supabase: lastSupabase, redisOk: lastRedisOk, confirmed };
  }

  async function pushLocacaoDocumentoSupabaseBackground() {
    /* Porteiro: o POST da API já espelha no Supabase. */
    return false;
  }

  /** Push parcial: só o documento enviado (PDF incluído) — evita falha do snapshot completo. */
  async function pushLocacaoDocumentoNuvem(doc) {
    if (!doc || typeof doc !== "object" || !doc.id) {
      return { ok: false, error: "doc_invalid" };
    }
    if (!String(doc.arquivoBase64 || "").trim()) {
      return { ok: false, error: "doc_sem_pdf" };
    }
    const updatedAt = new Date().toISOString();
    const patch = {
      dk_locacao_documentos_v1: [{ ...doc, enviadoCliente: true }],
    };
    let redisOk = false;
    let lastErr = null;
    for (let attempt = 0; attempt < 3 && !redisOk; attempt += 1) {
      const red = await pushRedundantSnapshotPayload(patch, updatedAt, { skipShrink: true });
      redisOk = red.ok;
      lastErr = red.error || null;
      if (!redisOk && (String(lastErr) === "rate_limited" || String(lastErr) === "unauthorized")) break;
      if (!redisOk && attempt < 2) {
        await new Promise((r) => window.setTimeout(r, 450 * (attempt + 1)));
      }
    }
    if (redisOk) {
      noteCloudPushTimestamp(updatedAt);
      void pushLocacaoDocumentoSupabaseBackground(doc, updatedAt).catch((e) =>
        console.warn("[DK docs locação] Supabase background", e)
      );
      return { ok: true, redisOk: true, supaOk: false, supaPending: true, error: null };
    }
    const supaOk = await pushLocacaoDocumentoSupabaseBackground(doc, updatedAt);
    if (supaOk) noteCloudPushTimestamp(updatedAt);
    return { ok: supaOk, redisOk: false, supaOk, error: lastErr };
  }

  function pickNewestCloudRow(rows) {
    const list = (rows || []).filter((r) => r?.payload && typeof r.payload === "object");
    if (!list.length) return null;
    list.sort((a, b) => {
      const ta = Date.parse(a.updated_at || "") || 0;
      const tb = Date.parse(b.updated_at || "") || 0;
      return tb - ta;
    });
    return list[0];
  }

  async function fetchSupabaseSnapshotPayload() {
    /* Porteiro: leitura anónima bloqueada. O GET da API (Redis) é a nuvem oficial. */
    return null;
  }

  let clienteSnapshotCache = { at: 0, data: null };

  function mergeRemoteSnapshotsForClienteApp(supa, redis) {
    const a = supa?.payload;
    const b = redis?.payload;
    if (!a && !b) return null;
    if (!a) return b;
    if (!b) return a;
    const out = { ...a, ...b };
    const mergeFn =
      typeof window.__DK_mergeLocacoesCadastroCliente === "function"
        ? window.__DK_mergeLocacoesCadastroCliente
        : mergeLocacoesCadastroBeforePush;
    out.dk_locacoes_cadastro = mergeFn(
      Array.isArray(a.dk_locacoes_cadastro) ? a.dk_locacoes_cadastro : [],
      Array.isArray(b.dk_locacoes_cadastro) ? b.dk_locacoes_cadastro : []
    );
    return out;
  }

  async function fetchCloudSnapshotPayloadClienteApp() {
    const row = await fetchRedundantSnapshotPayload();
    if (!row?.payload || (row.source !== "supabase" && row.source !== "redis")) return null;
    const data = {
      payload: row.payload,
      updated_at: row.updated_at || null,
      revision: row.revision || row.updated_at || null,
      source: row.source,
    };
    clienteSnapshotCache = { at: Date.now(), data };
    return data;
  }

  async function fetchCloudSnapshotPayload(opts) {
    if (isClienteAppPage()) {
      return fetchCloudSnapshotPayloadClienteApp();
    }
    const row = await fetchRedundantSnapshotPayload(opts);
    const src = String(row?.source || "").toLowerCase();
    const fonteOk =
      src === "supabase" || src === "redis" || src === "local" || src === "servidor_local";
    if (!row?.payload || !fonteOk) return null;
    if (row.revision || row.updated_at) {
      cloudBaseRevision = String(row.revision || row.updated_at);
      try {
        window.__DK_CLOUD_REVISION = cloudBaseRevision;
      } catch {
        /* ignore */
      }
    }
    return {
      payload: row.payload,
      updated_at: row.updated_at || null,
      revision: row.revision || row.updated_at || null,
      source: row.source,
    };
  }

  function lerListaLocalCadastro(key) {
    try {
      if (typeof loadCadastro === "function") {
        const arr = loadCadastro(key);
        if (Array.isArray(arr)) return arr;
      }
    } catch {
      /* ignore */
    }
    try {
      const raw = localStorage.getItem(key);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  async function lerMetaServidorLocal() {
    try {
      const metaRes = await fetchWithCloudTimeout(
        `/api/dk-cloud-snapshot?meta=1&nocache=${Date.now()}`,
        { method: "GET", headers: dkCloudGetHeaders(), cache: "no-store" },
        15000
      );
      const meta = await metaRes.json().catch(() => ({}));
      if (!metaRes.ok) return null;
      const rev = String(meta.updated_at || meta.revision || "").trim();
      if (rev) {
        cloudBaseRevision = rev;
        try {
          window.__DK_CLOUD_REVISION = rev;
        } catch {
          /* ignore */
        }
        noteCloudPullAppliedTimestamp(rev);
      }
      return { ...meta, revision: rev || null };
    } catch {
      return null;
    }
  }

  /**
   * Rede interna — DOWNLOAD: banco operacional do servidor → este PC.
   * Só cadastros (~2MB). Nunca o snapshot inteiro (~7MB → estoura localStorage).
   */
  async function hydrateCadastrosRedeInterna(opts) {
    /* Por defeito: listas leves (rápido). Snapshot completo (~10MB) só com fullSnapshot:true. */
    if (!(opts && opts.fullSnapshot === true)) {
      return puxarListasLevesServidorLocal({
        silent: Boolean(opts && opts.silent),
        somenteLocacoes: false,
      });
    }
    const headers = dkCloudGetHeaders();
    const timeoutMs = 120000;
    const statusFn = opts && typeof opts.onStatus === "function" ? opts.onStatus : null;
    const say = (t) => {
      try {
        if (statusFn) statusFn(t);
        else setMsg(t, "muted");
      } catch {
        /* ignore */
      }
    };
    const saveList = (keys, list) => {
      if (!Array.isArray(list)) return;
      /* Escrita direta: evita filtros/imutabilidade a zerar a frota no login. */
      const prev = window.__DK_suppressPortalCadastroPush;
      window.__DK_suppressPortalCadastroPush = true;
      try {
        const raw = JSON.stringify(list);
        for (const k of keys) {
          try {
            localStorage.setItem(k, raw);
          } catch (e) {
            console.warn("[DK rede interna] quota/localStorage", k, e);
            throw e;
          }
          try {
            if (typeof window.__DK_invalidateCadastroParseCache === "function") {
              window.__DK_invalidateCadastroParseCache(k);
            }
          } catch {
            /* ignore */
          }
        }
      } finally {
        window.__DK_suppressPortalCadastroPush = prev;
      }
    };
    const pullLista = async (apiFile, keys, rotulo) => {
      if (rotulo) say(`A baixar ${rotulo} do servidor…`);
      const res = await fetchWithCloudTimeout(
        `/api/${apiFile}?nocache=${Date.now()}`,
        { method: "GET", headers, cache: "no-store" },
        timeoutMs
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data.data)) return 0;
      saveList(keys, data.data);
      return data.data.length;
    };
    const countKey = (payload, key) => (Array.isArray(payload && payload[key]) ? payload[key].length : 0);
    try {
      /* Espelho completo: o servidor local já tem a cópia oficial — o APP tem de
         aplicar o snapshot inteiro (não só 4 listas), senão manutenção/financeiro
         /checklist ficam vazios offline. */
      say("A sincronizar o banco completo com o servidor…");
      let appliedFull = false;
      let revision = "";
      let clientes = 0;
      let veiculos = 0;
      let locacoes = 0;
      let funcionarios = 0;
      let manutencoes = 0;
      let manutencoesRapidas = 0;
      let finDespesas = 0;
      let finSituacao = 0;
      try {
        const resSnap = await fetchWithCloudTimeout(
          `/api/dk-cloud-snapshot?nocache=${Date.now()}`,
          { method: "GET", headers, cache: "no-store" },
          timeoutMs
        );
        const snap = await resSnap.json().catch(() => ({}));
        const payload = snap && snap.payload && typeof snap.payload === "object" ? snap.payload : null;
        if (resSnap.ok && payload && isMeaningfulCloudPayload(payload)) {
          say("A gravar o espelho completo neste PC…");
          const prevPg = window.__DK_LOCACAO_PG;
          const prevSuppress = window.__DK_suppressPortalCadastroPush;
          window.__DK_suppressPortalCadastroPush = true;
          /* Rede interna: a fonte é o snapshot do servidor, não o PostgreSQL remoto. */
          try {
            window.__DK_LOCACAO_PG = false;
            applyPayloadToLocalStorage(payload, { replace: true, lightSanitize: false });
          } finally {
            window.__DK_LOCACAO_PG = prevPg;
            window.__DK_suppressPortalCadastroPush = prevSuppress;
          }
          appliedFull = true;
          revision = String(snap.updated_at || snap.revision || "");
          clientes = countKey(payload, "dk_clientes_cadastro");
          veiculos = countKey(payload, "dk_veiculos_cadastro");
          locacoes = countKey(payload, "dk_locacoes_cadastro");
          funcionarios = countKey(payload, "dk_funcionarios_access");
          manutencoes = countKey(payload, "dk_manutencoes_cadastro");
          manutencoesRapidas = countKey(payload, "dk_manutencoes_rapidas_v1");
          finDespesas = countKey(payload, "dk_financeiro_ceo_despesas_v1");
          finSituacao = countKey(payload, "dk_financeiro_ceo_situacao_pag_v1");
        }
      } catch (eSnap) {
        console.warn("[DK rede interna] snapshot completo", eSnap);
      }

      if (!appliedFull) {
        say("Snapshot completo indisponível — a baixar listas essenciais…");
        clientes = await pullLista(
          "cadastro-clientes",
          ["dk_clientes_cadastro", "dk_portal_clientes_cadastro"],
          "clientes"
        );
        veiculos = await pullLista(
          "cadastro-veiculos",
          ["dk_veiculos_cadastro", "dk_portal_veiculos_cadastro"],
          "veículos"
        );
        locacoes = await pullLista("cadastro-locacoes", ["dk_locacoes_cadastro"], "locações");
        try {
          funcionarios = await pullLista(
            "cadastro-funcionarios",
            ["dk_funcionarios_access"],
            "funcionários"
          );
        } catch (eFunc) {
          console.warn("[DK rede interna] funcionarios", eFunc);
        }
        try {
          manutencoesRapidas = await pullLista(
            "cadastro-manutencoes-rapidas",
            ["dk_manutencoes_rapidas_v1"],
            "manutenções"
          );
        } catch (eMan) {
          console.warn("[DK rede interna] manutencoes", eMan);
        }
        try {
          const resFin = await fetchWithCloudTimeout(
            `/api/cadastro-financeiro-ceo?nocache=${Date.now()}`,
            { method: "GET", headers, cache: "no-store" },
            timeoutMs
          );
          const fin = await resFin.json().catch(() => ({}));
          const bundle = fin && fin.data && typeof fin.data === "object" ? fin.data : null;
          if (resFin.ok && bundle) {
            const prev = window.__DK_suppressPortalCadastroPush;
            window.__DK_suppressPortalCadastroPush = true;
            try {
              applyPayloadToLocalStorage(bundle, { replace: true, lightSanitize: false });
            } finally {
              window.__DK_suppressPortalCadastroPush = prev;
            }
            finDespesas = countKey(bundle, "dk_financeiro_ceo_despesas_v1");
            finSituacao = countKey(bundle, "dk_financeiro_ceo_situacao_pag_v1");
          }
        } catch (eFin) {
          console.warn("[DK rede interna] financeiro", eFin);
        }
        const meta = await lerMetaServidorLocal();
        revision = meta && meta.revision ? String(meta.revision) : "";
      }

      try {
        const locs = lerListaLocalCadastro("dk_locacoes_cadastro");
        if (locs.length) marcarLocacoesConfirmadasNaNuvem(locs);
      } catch {
        /* ignore */
      }
      if (revision) gravarRevisaoPagamentosLocal(revision);
      try {
        window.dispatchEvent(new CustomEvent("dk-locacoes-synced"));
        window.dispatchEvent(new CustomEvent("dk-cloud-snapshot-applied"));
      } catch {
        /* ignore */
      }
      try {
        window.__DK_hydrateFuncionariosAccess?.();
      } catch {
        /* ignore */
      }
      try {
        window.__DK_portalRefreshOperacaoLocal?.();
      } catch {
        /* ignore */
      }
      say(
        `Servidor espelhado · ${clientes} clientes · ${veiculos} veículos · ${locacoes} locações` +
          (finDespesas ? ` · ${finDespesas} despesas` : "") +
          (manutencoesRapidas ? ` · ${manutencoesRapidas} manutenções` : "") +
          "."
      );
      return {
        ok: true,
        applied: true,
        fullSnapshot: appliedFull,
        source: "servidor_local",
        clientes,
        veiculos,
        locacoes,
        funcionarios,
        manutencoes,
        manutencoesRapidas,
        finDespesas,
        finSituacao,
        revision,
        force: Boolean(opts && opts.force),
      };
    } catch (e) {
      console.warn("[DK rede interna] hydrate", e);
      return { ok: false, error: e, source: "servidor_local" };
    }
  }

  /**
   * Rede interna — UPLOAD: banco deste PC → servidor (salvar cadastro).
   * Depois o sync horário do almoxarifado espelha a nuvem.
   */
  async function pushCadastrosRedeInterna(opts) {
    const headers = {
      "Content-Type": "application/json",
      ...dkCloudFetchHeaders(),
    };
    const timeoutMs = 45000;
    const silent = Boolean(opts && opts.silent);
    const postLista = async (apiFile, key) => {
      const list = lerListaLocalCadastro(key);
      const res = await fetchWithCloudTimeout(
        `/api/${apiFile}?nocache=${Date.now()}`,
        { method: "POST", headers, body: JSON.stringify({ data: list }), cache: "no-store" },
        timeoutMs
      );
      const data = await res.json().catch(() => ({}));
      return {
        ok: Boolean(res.ok && data && data.ok !== false),
        n: list.length,
        apiFile,
        updated_at: data && data.updated_at ? String(data.updated_at) : "",
      };
    };
    try {
      /* Em paralelo: 3 POSTs em série bloqueavam a UI ~15–30s. */
      const [rCli, rVei, rLoc] = await Promise.all([
        postLista("cadastro-clientes", "dk_clientes_cadastro"),
        postLista("cadastro-veiculos", "dk_veiculos_cadastro"),
        postLista("cadastro-locacoes", "dk_locacoes_cadastro"),
      ]);
      let rFun = { ok: true, n: 0, apiFile: "cadastro-funcionarios" };
      try {
        /* Preferir a lista em memória (ainda pode ter senha). localStorage grava sem segredo. */
        let funcs = [];
        try {
          if (typeof funcionariosAccess !== "undefined" && Array.isArray(funcionariosAccess) && funcionariosAccess.length) {
            funcs = funcionariosAccess.slice();
          }
        } catch {
          funcs = [];
        }
        if (!funcs.length) {
          try {
            const raw = localStorage.getItem("dk_funcionarios_access");
            const arr = raw ? JSON.parse(raw) : [];
            funcs = Array.isArray(arr) ? arr : [];
          } catch {
            funcs = [];
          }
        }
        /*
         * Sempre envia colaboradores quando há lista: o servidor faz merge e
         * mantém senha/hash antigos se o POST vier sem segredo.
         * Antes, o push era saltado quando o localStorage não tinha senha —
         * e os ACESSOS alterados pelo CEO nunca chegavam ao almox / login.
         */
        if (funcs.length) {
          const res = await fetchWithCloudTimeout(
            `/api/cadastro-funcionarios?nocache=${Date.now()}`,
            { method: "POST", headers, body: JSON.stringify({ data: funcs }), cache: "no-store" },
            timeoutMs
          );
          const data = await res.json().catch(() => ({}));
          rFun = {
            ok: Boolean(res.ok && data && data.ok !== false),
            n: funcs.length,
            apiFile: "cadastro-funcionarios",
          };
        }
      } catch (eFun) {
        console.warn("[DK rede interna] push funcionarios", eFun);
        rFun = { ok: false, n: 0, apiFile: "cadastro-funcionarios" };
      }
      const meta = await lerMetaServidorLocal();
      const revision = meta && meta.revision ? String(meta.revision) : "";
      if (revision) {
        gravarRevisaoPagamentosLocal(revision);
        noteCloudPushTimestamp(revision);
      }
      const ok = rCli.ok && rVei.ok && rLoc.ok;
      if (!silent) {
        if (ok) {
          setMsg(
            `Guardado no servidor · ${rVei.n} veículos · ${rCli.n} clientes · ${rLoc.n} locações.`,
            "ok"
          );
        } else {
          setMsg("Falha ao guardar no servidor local. Verifique a rede DK.", null);
        }
      }
      if (ok) {
        try {
          window.dispatchEvent(
            new CustomEvent("dk-servidor-local-atualizado", {
              detail: { revision, locacoes: rLoc.n, pushed: true },
            })
          );
          window.__DK_portalRefreshMalhaAposDados?.({ reason: "push_local_ok" });
        } catch {
          /* ignore */
        }
      }
      return {
        ok,
        success: ok,
        source: "servidor_local",
        revision,
        clientes: rCli.n,
        veiculos: rVei.n,
        locacoes: rLoc.n,
        funcionarios: rFun.n,
        force: Boolean(opts && opts.force),
        redisOk: ok,
        supaOk: ok,
        durable: ok,
      };
    } catch (e) {
      console.warn("[DK rede interna] push", e);
      setMsg("Falha ao guardar no servidor local.", null);
      return { ok: false, success: false, error: e, source: "servidor_local" };
    }
  }

  function bootHydrateRedeInternaSeVazio() {
    if (!(DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true)) return;
    const vei = lerListaLocalCadastro("dk_veiculos_cadastro").length;
    const cli = lerListaLocalCadastro("dk_clientes_cadastro").length;
    if (vei > 0 && cli > 0) {
      startPollRevisaoServidorLocal();
      return;
    }
    void hydrateCadastrosRedeInterna({ force: true })
      .catch((e) => console.warn("[DK rede interna] boot hydrate", e))
      .finally(() => startPollRevisaoServidorLocal());
  }

  /**
   * Intranet rápida: só listas essenciais (locações/clientes/veículos), sem snapshot ~7MB.
   * Usado entre PCs da LAN quando a revisão do servidor muda.
   */
  async function puxarListasLevesServidorLocal(opts) {
    const headers = dkCloudGetHeaders();
    const timeoutMs = 45000;
    const silent = Boolean(opts && opts.silent);
    const saveList = (keys, list) => {
      if (!Array.isArray(list)) return;
      const prev = window.__DK_suppressPortalCadastroPush;
      window.__DK_suppressPortalCadastroPush = true;
      try {
        const raw = JSON.stringify(list);
        for (const k of keys) {
          try {
            localStorage.setItem(k, raw);
          } catch (e) {
            console.warn("[DK rede interna] quota/localStorage", k, e);
            throw e;
          }
          try {
            if (typeof window.__DK_invalidateCadastroParseCache === "function") {
              window.__DK_invalidateCadastroParseCache(k);
            }
          } catch {
            /* ignore */
          }
        }
      } finally {
        window.__DK_suppressPortalCadastroPush = prev;
      }
    };
    const pullLista = async (apiFile, keys) => {
      const res = await fetchWithCloudTimeout(
        `/api/${apiFile}?nocache=${Date.now()}`,
        { method: "GET", headers, cache: "no-store" },
        timeoutMs
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data.data)) return 0;
      saveList(keys, data.data);
      return data.data.length;
    };
    try {
      let locacoes = 0;
      let clientes = 0;
      let veiculos = 0;
      if (opts && opts.somenteLocacoes) {
        locacoes = await pullLista("cadastro-locacoes", ["dk_locacoes_cadastro"]);
      } else {
        const [nLoc, nCli, nVei] = await Promise.all([
          pullLista("cadastro-locacoes", ["dk_locacoes_cadastro"]),
          pullLista("cadastro-clientes", ["dk_clientes_cadastro", "dk_portal_clientes_cadastro"]),
          pullLista("cadastro-veiculos", ["dk_veiculos_cadastro", "dk_portal_veiculos_cadastro"]),
        ]);
        locacoes = nLoc;
        clientes = nCli;
        veiculos = nVei;
      }
      const meta = await lerMetaServidorLocal();
      const revision = meta && meta.revision ? String(meta.revision) : "";
      if (revision) gravarRevisaoPagamentosLocal(revision);
      try {
        const locs = lerListaLocalCadastro("dk_locacoes_cadastro");
        if (locs.length) marcarLocacoesConfirmadasNaNuvem(locs);
      } catch {
        /* ignore */
      }
      try {
        window.dispatchEvent(new CustomEvent("dk-locacoes-synced"));
        window.dispatchEvent(
          new CustomEvent("dk-servidor-local-atualizado", { detail: { revision, locacoes, light: true } })
        );
      } catch {
        /* ignore */
      }
      try {
        window.__DK_portalRefreshOperacaoLocal?.();
      } catch {
        /* ignore */
      }
      try {
        window.__DK_portalRefreshMalhaAposDados?.({ reason: "pull_leve" });
      } catch {
        /* ignore */
      }
      if (!silent) {
        setMsg(
          `Servidor local · ${locacoes} locações` +
            (clientes ? ` · ${clientes} clientes` : "") +
            (veiculos ? ` · ${veiculos} veículos` : "") +
            ".",
          "muted"
        );
      }
      return {
        ok: true,
        light: true,
        changed: true,
        applied: true,
        locacoes,
        clientes,
        veiculos,
        revision,
        source: "servidor_local",
      };
    } catch (e) {
      console.warn("[DK rede interna] pull leve", e);
      return { ok: false, light: true, error: e, reason: String(e && e.message ? e.message : e) };
    }
  }

  function startPollRevisaoServidorLocal() {
    if (!(DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true)) return;
    if (window.__DK_lanRevPollStarted) return;
    window.__DK_lanRevPollStarted = true;
    let busy = false;
    const tick = async () => {
      if (busy) return;
      if (document.hidden) return;
      busy = true;
      try {
        await compararRevisaoPagamentosAgora({ poll: true });
      } catch (e) {
        console.warn("[DK rede interna] poll revisão", e);
      } finally {
        busy = false;
      }
    };
    /* Meta local ~50ms: poll curto para a malha entre PCs circular rápido. */
    window.setInterval(() => {
      void tick();
    }, 1500);
    window.setTimeout(() => {
      void tick();
    }, 400);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) void tick();
    });
  }

  function mergeRemoteSnapshotsBeforePush(supa, redis) {
    let cloudMerged = null;
    if (supa?.payload) cloudMerged = supa.payload;
    if (redis?.payload) {
      cloudMerged = cloudMerged
        ? mergePayloadWithCloudBeforePush(cloudMerged, redis.payload)
        : redis.payload;
    }
    return cloudMerged;
  }

  function pickNewestCloudPayloadWithMeta(supa, redis) {
    const row = pickNewestCloudRow([supa, redis]);
    if (!row?.payload) return null;
    return { payload: row.payload, updated_at: row.updated_at || null };
  }

  function cloudSnapshotIsNewerThanLastPush(cloudUpdatedAt) {
    const cloudTs = Date.parse(String(cloudUpdatedAt || "")) || 0;
    if (!cloudTs) return false;
    let lastPush = 0;
    try {
      lastPush = Date.parse(localStorage.getItem(DK_CLOUD_LAST_PUSH_AT_KEY) || "") || 0;
    } catch {
      lastPush = 0;
    }
    return cloudTs > lastPush + 500;
  }

  function applyCloudComprovantesIfNewer(localPayload, cloudMeta) {
    if (!cloudMeta?.payload) return localPayload;
    if (isLocalDataAuthorityActive()) {
      return mergePayloadWithCloudBeforePush(localPayload, cloudMeta.payload);
    }
    if (!cloudSnapshotIsNewerThanLastPush(cloudMeta.updated_at)) {
      return mergePayloadWithCloudBeforePush(localPayload, cloudMeta.payload);
    }
    const out = { ...localPayload };
    if (Object.prototype.hasOwnProperty.call(cloudMeta.payload, "dk_comprovantes_cliente_pendentes")) {
      const localArr = Array.isArray(localPayload.dk_comprovantes_cliente_pendentes)
        ? localPayload.dk_comprovantes_cliente_pendentes
        : [];
      const cloudArr = Array.isArray(cloudMeta.payload.dk_comprovantes_cliente_pendentes)
        ? cloudMeta.payload.dk_comprovantes_cliente_pendentes
        : [];
      out.dk_comprovantes_cliente_pendentes = mergeComprovantesClientePendentes(localArr, cloudArr);
    }
    if (Object.prototype.hasOwnProperty.call(cloudMeta.payload, "dk_cliente_notificacoes")) {
      out.dk_cliente_notificacoes = mergeClienteNotificacoes(
        localPayload.dk_cliente_notificacoes,
        cloudMeta.payload.dk_cliente_notificacoes
      );
    }
    if (typeof mergeCadastroHistoricoImutavel === "function") {
      for (const k of ["dk_clientes_cadastro", "dk_portal_clientes_cadastro"]) {
        out[k] = mergeCadastroHistoricoImutavel(k, localPayload[k], cloudMeta.payload[k]);
      }
    }
    return out;
  }

  function formatPushResultMessage(supaOk, redisOk, supaErr, redisErr) {
    if (supaOk && redisOk) {
      return { text: "Dados guardados na nuvem (Supabase).", tone: "ok" };
    }
    if (supaOk && !redisOk) {
      return {
        text: `Guardado no Supabase. Cópia Redis indisponível${redisErr ? `: ${redisErr}` : ""}.`,
        tone: "muted",
      };
    }
    if (!supaOk && redisOk) {
      return {
        text: "Enviado para a nuvem. No outro computador clique em Carregar da nuvem.",
        tone: "ok",
      };
    }
    const detail = supaErr || "Supabase não confirmou a gravação";
    return { text: `Erro ao guardar na nuvem: ${detail}`, tone: null };
  }

  function runWithoutCloudPush(fn) {
    const prev = suppressCloudHook;
    suppressCloudHook = true;
    try {
      return fn();
    } finally {
      suppressCloudHook = prev;
    }
  }

  function scheduleCloudPushDebounced(meta) {
    /* Salvar no PC → agenda upload à VM do operador (independente do push do hub). */
    if (typeof window.__DK_vmAposSalvar === "function" && window.__DK_vmAplicandoDelta !== true) {
      try {
        window.__DK_vmAposSalvar();
      } catch {
        /* ignore */
      }
    }
    cloudPushDirty = false;
    if (cloudPushTimer) {
      clearTimeout(cloudPushTimer);
      cloudPushTimer = null;
    }
    return;
    const motivo = meta && meta.motivo ? String(meta.motivo) : "unspecified";
    const chave = meta && meta.key ? String(meta.key) : "";
    dkLoopTrace("scheduleCloudPushDebounced", {
      motivo,
      chave,
      cloudPushInFlight: Boolean(cloudPushInFlight),
      cloudPushDirty,
      cloudSyncHalted,
      cloudHaltKind,
      cloudAuthenticated: Boolean(window.DK_CLOUD_AUTHENTICATED),
    });
    if (cloudSyncIsHalted()) return;
    if (cloudPlateConflictHold) return;
    if (!hasUsableCloudToken()) {
      markCloudLocalOnly();
      return;
    }
    if (suppressCloudHook || window.__DK_suppressPortalCadastroPush === true) return;
    if (window.__DK_IS_OFFLINE_MODE__ === true) {
      if (typeof window.__DK_offlineOnLocalChange === "function") {
        window.__DK_offlineOnLocalChange();
      }
      return;
    }
    if (typeof document !== "undefined" && document.hidden) {
      cloudPushDirty = true;
      return;
    }
    if (cloudPushInFlight) {
      cloudPushDirty = true;
      return;
    }
    const adiarAte = Number(window.__DK_lancUploadAdiarPushAte || 0);
    const adiarMs = adiarAte > Date.now() ? adiarAte - Date.now() : 0;
    const wait = Math.max(
      CLOUD_PUSH_DEBOUNCE_MS,
      adiarMs,
      cloudBackoffUntil > Date.now() ? cloudBackoffUntil - Date.now() : 0
    );
    clearTimeout(cloudPushTimer);
    cloudPushTimer = setTimeout(() => {
      cloudPushTimer = null;
      runTrackedCloudPush(() => pushSnapshotQuiet(), "debounce").catch((e) => {
        console.error(e);
        setMsg(String(e?.message || e), null);
      });
    }, wait);
  }

  /** Empurra o snapshot completo para depois do upload curto do lançamento. */
  function adiarPushSnapshotCheio(ms) {
    const extra = Math.max(1000, Number(ms) || 15000);
    window.__DK_lancUploadAdiarPushAte = Date.now() + extra;
    if (!cloudPushTimer) return;
    clearTimeout(cloudPushTimer);
    cloudPushTimer = setTimeout(() => {
      cloudPushTimer = null;
      runTrackedCloudPush(() => pushSnapshotQuiet(), "debounce").catch((e) => {
        console.error(e);
      });
    }, extra);
  }
  window.__DK_adiarPushSnapshotCheio = adiarPushSnapshotCheio;

  /**
   * Encadeia uploads para o pull ao trocar de tela poder esperar a confirmação.
   * Vários saves seguidos partilham a mesma cadeia (o último estado local é enviado).
   */
  function runTrackedCloudPush(runFn, origem) {
    const prev = cloudPushInFlight;
    const p = Promise.resolve(prev)
      .catch(() => null)
      .then(() => runFn())
      .then((r) => {
        if (r && r.ok === false) return r;
        return r || { ok: true };
      })
      .catch((e) => {
        console.warn("[DK cloud] push rastreado", e);
        if (window.__DK_IS_OFFLINE_MODE__ === true && typeof window.__DK_offlineOnLocalChange === "function") {
          window.__DK_offlineOnLocalChange();
        }
        return { ok: false, error: e };
      });
    cloudPushInFlight = p.finally(() => {
      if (cloudPushInFlight === p) cloudPushInFlight = null;
      if (cloudSyncHalted || cloudSyncIsHalted() || cloudPlateConflictHold) {
        cloudPushDirty = false;
        dkLoopTrace("tracked push finally halted", {
          origem: origem || "unspecified",
          cloudSyncHalted,
          cloudHaltKind,
          cloudPlateConflictHold,
        });
        return;
      }
      if (cloudPushDirty) {
        cloudPushDirty = false;
        scheduleCloudPushDebounced({ motivo: "dirty_after_push", key: origem || "" });
      }
    });
    return cloudPushInFlight;
  }

  /**
   * Antes de carregar da nuvem neste PC: se houver upload pendente/debounce,
   * força o envio e só continua após confirmação de sucesso.
   */
  async function awaitAutoCloudPushConfirmed() {
    if (Number(window.__DK_lancUploadAdiarPushAte || 0) > Date.now()) {
      return { ok: false, reason: "lancamento_em_envio" };
    }
    const withTimeout = (p, ms) =>
      Promise.race([
        Promise.resolve(p),
        new Promise((resolve) => setTimeout(() => resolve({ ok: false, reason: "push_timeout" }), ms)),
      ]);
    if (cloudPushTimer) {
      clearTimeout(cloudPushTimer);
      cloudPushTimer = null;
      const flushed = await withTimeout(runTrackedCloudPush(() => pushSnapshotQuiet({ force: true })), 20000);
      if (!flushed || flushed.ok === false) {
        return { ok: false, reason: flushed?.reason || "push_failed", result: flushed };
      }
      return { ok: true, reason: "flushed", result: flushed };
    }
    if (cloudPushInFlight) {
      const r = await withTimeout(cloudPushInFlight, 20000);
      if (!r || r.ok === false) {
        return { ok: false, reason: r?.reason || "push_failed", result: r };
      }
      return { ok: true, reason: "awaited", result: r };
    }
    return { ok: true, reason: "idle" };
  }

  function installLocalStorageCloudHook() {
    const proto = Storage.prototype;
    if (proto.__dkCloudHookInstalled) return;
    proto.__dkCloudHookInstalled = true;

    const origSet = proto.setItem;
    const origGet = proto.getItem;
    const origRemove = proto.removeItem;

    proto.setItem = function dkCloudHookSetItem(key, value) {
      const k = String(key);
      let prev = null;
      if (this === localStorage) {
        try {
          prev = origGet.call(this, k);
        } catch {
          prev = null;
        }
      }
      origSet.apply(this, arguments);
      if (this !== localStorage) return;
      if (!DK_CLOUD_KEYS.has(k)) return;
      const next = value == null ? "" : String(value);
      const prevStr = prev == null ? "" : String(prev);
      const changed = prevStr !== next;
      dkLoopTrace("localStorage mutation", {
        key: k,
        changed,
        tamanhoAnterior: prevStr.length,
        tamanhoNovo: next.length,
        stack: dkLoopShortStack(),
      });
      if (!changed) return;
      scheduleCloudPushDebounced({ motivo: "localStorage.setItem", key: k });
    };

    proto.removeItem = function dkCloudHookRemoveItem(key) {
      const k = String(key);
      let prev = null;
      if (this === localStorage) {
        try {
          prev = origGet.call(this, k);
        } catch {
          prev = null;
        }
      }
      origRemove.apply(this, arguments);
      if (this !== localStorage) return;
      if (!DK_CLOUD_KEYS.has(k)) return;
      const prevStr = prev == null ? "" : String(prev);
      dkLoopTrace("localStorage mutation", {
        key: k,
        changed: prev != null,
        tamanhoAnterior: prevStr.length,
        tamanhoNovo: 0,
        stack: dkLoopShortStack(),
      });
      if (prev == null) return;
      scheduleCloudPushDebounced({ motivo: "localStorage.removeItem", key: k });
    };
  }

  function isMeaningfulCloudPayload(payload) {
    if (!payload || typeof payload !== "object") return false;
    return DK_STORAGE_KEYS.some((k) =>
      Object.prototype.hasOwnProperty.call(payload, k)
    );
  }

  function locacoesCloudMergeWouldChangeLocal(cloudPayload) {
    if (!cloudPayload || typeof cloudPayload !== "object") return false;
    if (!Object.prototype.hasOwnProperty.call(cloudPayload, "dk_locacoes_cadastro")) return false;
    let cloudArr = Array.isArray(cloudPayload.dk_locacoes_cadastro) ? cloudPayload.dk_locacoes_cadastro : [];
    const localArr = readLocalJsonArray("dk_locacoes_cadastro");
    if (!isClienteAppPage() && window.__DK_IS_DEMO_DEPLOY__ !== true) {
      return JSON.stringify(localArr) !== JSON.stringify(cloudArr);
    }
    if (!cloudArr.length) return false;
    const cpf = isClienteAppPage() ? clienteAppSessaoCpf() : "";
    if (cpf) cloudArr = filterCloudLocacoesForCliente(cpf, cloudArr);
    if (!cloudArr.length) return false;
    const mergeFn =
      typeof window.__DK_mergeLocacoesCadastroCliente === "function"
        ? window.__DK_mergeLocacoesCadastroCliente
        : mergeLocacoesCadastroBeforePush;
    const merged = mergeFn(localArr, cloudArr);
    if (JSON.stringify(merged) !== JSON.stringify(localArr)) return true;
    const lancCountByNc = (arr) => {
      const m = new Map();
      for (const loc of arr || []) {
        if (!loc || typeof loc !== "object") continue;
        const nc = String(loc.numeroContrato || "")
          .replace(/\D/g, "")
          .trim();
        if (!nc) continue;
        const n = Array.isArray(loc.portalLancamentosAluguel) ? loc.portalLancamentosAluguel.length : 0;
        m.set(nc, Math.max(m.get(nc) || 0, n));
      }
      return m;
    };
    const localCounts = lancCountByNc(localArr);
    const cloudCounts = lancCountByNc(cloudArr);
    for (const [nc, cloudN] of cloudCounts) {
      if (cloudN > (localCounts.get(nc) || 0)) return true;
    }
    return false;
  }

  function cloudPullWouldChangeAnything(cloudPayload) {
    if (typeof window.__DK_cloudSnapshotWouldMutateLocal === "function") {
      return window.__DK_cloudSnapshotWouldMutateLocal(cloudPayload);
    }
    const localObj = collectPayloadFromLocalStorage();
    for (const k of Object.keys(cloudPayload)) {
      if (!DK_CLOUD_KEYS.has(k)) continue;
      const a = cloudPayload[k];
      const b = Object.prototype.hasOwnProperty.call(localObj, k) ? localObj[k] : undefined;
      if (k === "dk_locacoes_cadastro") {
        if (locacoesCloudMergeWouldChangeLocal(cloudPayload)) return true;
        continue;
      }
      if (k === "dk_clientes_cadastro" || k === "dk_portal_clientes_cadastro") {
        if (typeof mergeCadastroHistoricoImutavel === "function") {
          const merged = mergeCadastroHistoricoImutavel(k, Array.isArray(b) ? b : [], Array.isArray(a) ? a : []);
          if (JSON.stringify(merged) !== JSON.stringify(Array.isArray(b) ? b : [])) return true;
        } else if (JSON.stringify(a) !== JSON.stringify(b)) return true;
        continue;
      }
      if (k === "dk_comprovantes_cliente_pendentes") {
        const merged = mergeComprovantesClientePendentes(b, a);
        if (JSON.stringify(merged) !== JSON.stringify(Array.isArray(b) ? b : [])) return true;
        continue;
      }
      if (k === "dk_cliente_notificacoes") {
        const merged = mergeClienteNotificacoes(b, a);
        if (JSON.stringify(merged) !== JSON.stringify(Array.isArray(b) ? b : [])) return true;
        continue;
      }
      if (k === "dk_comunicacao_operacao_v1") {
        const mergeCom =
          typeof window.__DK_comunicacaoOperacaoMerge === "function"
            ? window.__DK_comunicacaoOperacaoMerge
            : (localArr, cloudArr) => [...(localArr || []), ...(cloudArr || [])];
        const merged = mergeCom(Array.isArray(b) ? b : [], Array.isArray(a) ? a : []);
        if (JSON.stringify(merged) !== JSON.stringify(Array.isArray(b) ? b : [])) return true;
        continue;
      }
      if (k === "dk_locacao_documentos_v1") {
        const merged = mergeLocacaoDocumentosV1(Array.isArray(b) ? b : [], Array.isArray(a) ? a : []);
        if (JSON.stringify(merged) !== JSON.stringify(Array.isArray(b) ? b : [])) return true;
        continue;
      }
      if (k === "dk_financeiro_despesas_v1") {
        const merged = mergeFinanceiroDespesasArrays(Array.isArray(b) ? b : [], Array.isArray(a) ? a : []);
        if (JSON.stringify(merged) !== JSON.stringify(Array.isArray(b) ? b : [])) return true;
        continue;
      }
      if (k === "dk_financeiro_ceo_despesas_v1") {
        const merged = mergeFinanceiroCeoDespesasArrays(Array.isArray(b) ? b : [], Array.isArray(a) ? a : []);
        if (JSON.stringify(merged) !== JSON.stringify(Array.isArray(b) ? b : [])) return true;
        continue;
      }
      if (k === "dk_financeiro_ceo_fontes_v1") {
        const merged = mergeFinanceiroCeoFontesArrays(Array.isArray(b) ? b : [], Array.isArray(a) ? a : []);
        if (JSON.stringify(merged) !== JSON.stringify(Array.isArray(b) ? b : [])) return true;
        continue;
      }
      if (k === "dk_financeiro_ceo_cartoes_v1") {
        const merged = mergeFinanceiroCeoCartoesArrays(Array.isArray(b) ? b : [], Array.isArray(a) ? a : []);
        if (JSON.stringify(merged) !== JSON.stringify(Array.isArray(b) ? b : [])) return true;
        continue;
      }
      if (k === "dk_financeiro_ceo_situacao_pag_v1") {
        const merged = mergeFinanceiroCeoSituacaoPagArrays(Array.isArray(b) ? b : [], Array.isArray(a) ? a : []);
        if (JSON.stringify(merged) !== JSON.stringify(Array.isArray(b) ? b : [])) return true;
        continue;
      }
      if (k === "dk_unidade_financeiro_v1") {
        const mergeUf =
          typeof window.__DK_mergeUnidadeFinanceiro === "function"
            ? window.__DK_mergeUnidadeFinanceiro
            : mergeFinanceiroCeoDespesasArrays;
        const merged = mergeUf(Array.isArray(b) ? b : [], Array.isArray(a) ? a : []);
        if (JSON.stringify(merged) !== JSON.stringify(Array.isArray(b) ? b : [])) return true;
        continue;
      }
      if (k === "dk_financeiro_extratos_v1") {
        let localObj = b;
        if (typeof b === "string") {
          try {
            localObj = JSON.parse(b);
          } catch {
            localObj = null;
          }
        }
        const merged = mergeFinanceiroExtratos(localObj, a);
        const prev = parseFinanceiroStore(localObj);
        if (JSON.stringify(merged) !== JSON.stringify(prev)) return true;
        continue;
      }
      if (k === "dk_patrimonio_crlv_v1") {
        const merged = mergePatrimonioCrlv(b, a, cloudPayload.dk_patrimonio_fotos_excluidas_v1);
        const prev = parsePatrimonioStore(b);
        if (JSON.stringify(merged) !== JSON.stringify(prev)) return true;
        continue;
      }
      if (JSON.stringify(a) !== JSON.stringify(b)) return true;
    }
    return false;
  }

  const CC_STATUS_RANK = { confirmado: 40, ia_validado: 30, pendente: 20, rejeitado: 10 };

  function comprovanteClienteDecisiveTs(rec) {
    const st = String(rec?.status || "").trim();
    if (st === "confirmado") return Date.parse(rec.confirmadoEm || 0) || 0;
    if (st === "rejeitado") return Date.parse(rec.rejeitadoEm || 0) || 0;
    if (st === "ia_validado") {
      return (
        Date.parse(rec.reabertoParaOperadorEm || rec.iaValidacao?.validadoEm || rec.enviadoEm || 0) || 0
      );
    }
    return Date.parse(rec.enviadoEm || 0) || 0;
  }

  function comprovanteClienteRank(rec) {
    if (rec?.pagamentoInvalidado) {
      return 1e18 + (Date.parse(rec.pagamentoInvalidadoEm || rec.rejeitadoEm || 0) || 0);
    }
    const st = String(rec?.status || "").trim();
    const ts = comprovanteClienteDecisiveTs(rec);
    if (st === "rejeitado" && rec.rejeitadoAutomatico === false) {
      return 5e16 + ts;
    }
    if (st === "confirmado") {
      return 4e16 + ts;
    }
    const base = CC_STATUS_RANK[st] || 0;
    return base * 1e15 + ts;
  }

  function mergeComprovantesClientePendentes(localArr, cloudArr) {
    const byId = new Map();
    const push = (rec) => {
      if (!rec || typeof rec !== "object" || !rec.id) return;
      const prev = byId.get(rec.id);
      byId.set(rec.id, mergeComprovanteClienteRecords(prev, rec));
    };
    (Array.isArray(localArr) ? localArr : []).forEach(push);
    (Array.isArray(cloudArr) ? cloudArr : []).forEach(push);
    let list = Array.from(byId.values());
    const porFp = new Map();
    for (const r of list) {
      const fp = String(r.comprovanteFp || "").trim();
      if (!fp) continue;
      if (!porFp.has(fp)) porFp.set(fp, []);
      porFp.get(fp).push(r);
    }
    for (const grupo of porFp.values()) {
      if (grupo.length <= 1) continue;
      grupo.sort((a, b) => comprovanteClienteRank(b) - comprovanteClienteRank(a));
      const winner = grupo[0];
      for (let i = 1; i < grupo.length; i++) {
        const loser = grupo[i];
        if (comprovanteClienteRank(loser) >= comprovanteClienteRank(winner)) continue;
        const idx = list.findIndex((x) => x.id === loser.id);
        if (idx < 0) continue;
        list[idx] = {
          ...list[idx],
          status: "rejeitado",
          rejeitadoAutomatico: true,
          rejeitadoMotivoCliente:
            "Esta imagem de comprovante já foi enviada ao sistema. Envie outra captura ou comprovante diferente.",
          rejeitadoMotivo: `Comprovante duplicado — mesma imagem (mantido ${winner.id}).`,
          rejeitadoEm: new Date().toISOString(),
        };
      }
    }
    const confirmados = list.filter((r) => String(r.status) === "confirmado");
    const rest = list.filter((r) => String(r.status) !== "confirmado");
    return [...confirmados, ...rest]
      .sort((a, b) => (Date.parse(b.enviadoEm || 0) || 0) - (Date.parse(a.enviadoEm || 0) || 0))
      .slice(0, 500);
  }

  function mergeClienteNotificacaoRecord(prev, next) {
    if (!prev) return next;
    if (!next) return prev;
    const lido = Boolean(prev.lido) || Boolean(next.lido);
    const base = Date.parse(next.criadoEm || 0) >= Date.parse(prev.criadoEm || 0) ? next : prev;
    const older = base === next ? prev : next;
    return {
      ...older,
      ...base,
      id: prev.id || next.id,
      cpf: base.cpf || older.cpf,
      lido,
      lidaEm:
        prev.lidaEm ||
        next.lidaEm ||
        (lido ? new Date().toISOString() : ""),
      criadoEm: prev.criadoEm || next.criadoEm,
      mensagem: base.mensagem || older.mensagem,
      protocolo: base.protocolo || older.protocolo,
    };
  }

  function mergeClienteNotificacoes(localArr, cloudArr) {
    const byId = new Map();
    const push = (n) => {
      if (!n || typeof n !== "object" || !n.id) return;
      byId.set(n.id, mergeClienteNotificacaoRecord(byId.get(n.id), n));
    };
    (Array.isArray(cloudArr) ? cloudArr : []).forEach(push);
    (Array.isArray(localArr) ? localArr : []).forEach(push);
    return Array.from(byId.values())
      .sort((a, b) => (Date.parse(b.criadoEm || 0) || 0) - (Date.parse(a.criadoEm || 0) || 0))
      .slice(0, 500);
  }

  function normFinanceiroBucket(b) {
    if (Array.isArray(b)) return { uploads: b };
    if (b && Array.isArray(b.uploads)) return { uploads: b.uploads };
    return { uploads: [] };
  }

  function parseFinanceiroStore(raw) {
    if (!raw) return { santander: { uploads: [] }, sicredi: { uploads: [] } };
    let o = raw;
    if (typeof raw === "string") {
      try {
        o = JSON.parse(raw);
      } catch {
        return { santander: { uploads: [] }, sicredi: { uploads: [] } };
      }
    }
    if (!o || typeof o !== "object") return { santander: { uploads: [] }, sicredi: { uploads: [] } };
    return {
      santander: normFinanceiroBucket(o.santander),
      sicredi: normFinanceiroBucket(o.sicredi),
    };
  }

  function financeiroNormDesc(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/\b(PIX|TED|DOC|TEF|TRANSF)\b/g, " ")
      .replace(/\d{2}:\d{2}(:\d{2})?/g, " ")
      .replace(/\bE\d{10,}\b/g, " ")
      .replace(/[^A-Z0-9 ]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function financeiroMovFp(m) {
    const desc = financeiroNormDesc(m?.descricao);
    const data = String(m?.data || "").trim();
    const tipo = String(m?.tipo || "").toLowerCase();
    const valor = Number(m?.valor);
    const cpf = String(m?.pagadorCpf || m?.cpfPagador || "").replace(/\D/g, "");
    return `${data}|${tipo}|${Number.isFinite(valor) ? valor.toFixed(2) : "0"}|${desc.slice(0, 80)}|${cpf}`;
  }

  function financeiroMovFpLoose(m) {
    const data = String(m?.data || "").trim();
    const tipo = String(m?.tipo || "").toLowerCase();
    const valor = Number(m?.valor);
    const base = `${data}|${tipo}|${Number.isFinite(valor) ? valor.toFixed(2) : "0"}`;
    const cpf = String(m?.pagadorCpf || m?.cpfPagador || "").replace(/\D/g, "");
    if (cpf.length === 11) return `${base}|cpf:${cpf}`;
    const nome = financeiroNormDesc(m?.pagadorNome || m?.nomePagador).slice(0, 36);
    if (nome.length >= 4) return `${base}|nome:${nome}`;
    return `${base}|d:${financeiroNormDesc(m?.descricao).slice(0, 40)}`;
  }

  function dedupeMovimentosUpload(movs) {
    const seenExact = new Set();
    const seenLoose = new Set();
    const out = [];
    for (const m of movs || []) {
      const ex = financeiroMovFp(m);
      const lo = financeiroMovFpLoose(m);
      if (seenExact.has(ex) || seenLoose.has(lo)) continue;
      seenExact.add(ex);
      seenLoose.add(lo);
      out.push(m);
    }
    return out;
  }

  function mergeFinanceiroUploadList(localList, cloudList) {
    const byId = new Map();
    const push = (u) => {
      if (!u || typeof u !== "object" || !u.id) return;
      const prev = byId.get(u.id);
      if (!prev) {
        byId.set(u.id, { ...u, movimentos: dedupeMovimentosUpload(u.movimentos) });
        return;
      }
      const movs = [...(prev.movimentos || []), ...(u.movimentos || [])];
      byId.set(u.id, {
        ...prev,
        ...u,
        movimentos: dedupeMovimentosUpload(movs),
      });
    };
    (Array.isArray(cloudList) ? cloudList : []).forEach(push);
    (Array.isArray(localList) ? localList : []).forEach(push);
    return Array.from(byId.values()).sort(
      (a, b) => (Date.parse(b.processadoEm || 0) || 0) - (Date.parse(a.processadoEm || 0) || 0)
    );
  }

  /** Acumula extratos financeiros (Santander/Sicredi) — nunca descarta uploads antigos. */
  function mergeFinanceiroExtratos(localRaw, cloudRaw) {
    const local = parseFinanceiroStore(localRaw);
    const cloud = parseFinanceiroStore(cloudRaw);
    return {
      santander: {
        uploads: mergeFinanceiroUploadList(local.santander.uploads, cloud.santander.uploads),
      },
      sicredi: {
        uploads: mergeFinanceiroUploadList(local.sicredi.uploads, cloud.sicredi.uploads),
      },
    };
  }

  function parsePatrimonioStore(raw) {
    if (!raw) return { documentos: [], fotosCapturas: [] };
    if (typeof raw === "string") {
      try {
        raw = JSON.parse(raw);
      } catch {
        return { documentos: [] };
      }
    }
    if (Array.isArray(raw?.documentos)) {
      return {
        documentos: raw.documentos,
        fotosCapturas: raw.fotosCapturas || [],
        fotosCapturasExcluidas: raw.fotosCapturasExcluidas || [],
      };
    }
    if (Array.isArray(raw)) return { documentos: raw, fotosCapturas: [], fotosCapturasExcluidas: [] };
    return { documentos: [], fotosCapturas: [], fotosCapturasExcluidas: [] };
  }

  function mergeFotosCapturasExcluidas(localList, cloudList) {
    const map = new Map();
    for (const item of [...(cloudList || []), ...(localList || [])]) {
      const id = String(item?.id || item || "").trim();
      if (!id) continue;
      const excluidoEm = String(item?.excluidoEm || new Date().toISOString());
      const prev = map.get(id);
      if (!prev || Date.parse(excluidoEm) >= Date.parse(prev.excluidoEm || 0)) {
        map.set(id, { id, excluidoEm });
      }
    }
    return [...map.values()].slice(-400);
  }

  function aplicarExclusoesFotosCapturas(fotos, exclusoes) {
    const ids = new Set();
    const tags = new Set();
    for (const e of exclusoes || []) {
      const id = String(e?.id || "").trim();
      if (id) ids.add(id);
      const tag = String(e?.tag || "").trim();
      if (tag) tags.add(tag);
    }
    return (fotos || []).filter((f) => {
      if (!f?.id) return false;
      if (ids.has(f.id)) return false;
      const tag = String(f.tag || "").trim();
      if (tag && tags.has(tag)) return false;
      return true;
    });
  }

  /** Fila pendente na nuvem sem imagem, com leitura consumida ou antiga — não ressuscitar no cliente. */
  function patrimonioFotoFilaOrfaSync(f) {
    if (!f || typeof f !== "object") return false;
    const st = String(f.statusIa || "").toLowerCase();
    if (st === "ok") return false;
    const pendente = st === "fila" || st === "processando" || st === "pendente" || st === "falhou";
    if (!pendente) return false;
    if (st === "falhou") return true;
    if (Number(f.leiturasIa) >= 1 || Number(f.tentativasIa) >= 1) return true;
    const img = String(f.imagem || "");
    if (f.imagemIndisponivel && !img.startsWith("data:image/")) return true;
    const ms = Date.parse(String(f.atualizadoEm || f.registradoEm || "")) || 0;
    if (ms && Date.now() - ms >= 15 * 60 * 1000) return true;
    return false;
  }

  function expurgarFotosCapturasOrfaosSync(fotosCapturas, exclusoes) {
    const agora = new Date().toISOString();
    let exclusoesOut = mergeFotosCapturasExcluidas(exclusoes, []);
    const orfaos = (fotosCapturas || []).filter(patrimonioFotoFilaOrfaSync);
    for (const f of orfaos) {
      const id = String(f.id || "").trim();
      if (!id) continue;
      exclusoesOut = mergeFotosCapturasExcluidas(exclusoesOut, [
        {
          id,
          tag: String(f.tag || "").trim() || undefined,
          excluidoEm: agora,
          motivo: "Fila órfã removida na sincronização.",
        },
      ]);
    }
    return {
      fotosCapturas: aplicarExclusoesFotosCapturas(fotosCapturas, exclusoesOut),
      fotosCapturasExcluidas: exclusoesOut,
    };
  }

  function normalizePatrimonioPayloadForSync(raw, exclusoesExtra) {
    const parsed = parsePatrimonioStore(raw);
    const exclusoes = mergeFotosCapturasExcluidas(
      parsed.fotosCapturasExcluidas,
      parseExclusoesPatrimonioLista(exclusoesExtra)
    );
    let fotosCapturas = mergeFotosCapturasPatrimonio([], parsed.fotosCapturas);
    const expurgado = expurgarFotosCapturasOrfaosSync(fotosCapturas, exclusoes);
    fotosCapturas = expurgado.fotosCapturas;
    fotosCapturas = aplicarExclusoesFotosCapturas(fotosCapturas, expurgado.fotosCapturasExcluidas);
    return {
      documentos: parsed.documentos,
      fotosCapturas,
      fotosCapturasExcluidas: expurgado.fotosCapturasExcluidas,
      depositoLote: Array.isArray(raw?.depositoLote) ? raw.depositoLote : [],
    };
  }

  function mergeFotoCapturaPar(a, b) {
    const msA = Date.parse(String(a?.atualizadoEm || a?.registradoEm || "")) || 0;
    const msB = Date.parse(String(b?.atualizadoEm || b?.registradoEm || "")) || 0;
    const winner = msB >= msA ? b : a;
    const loser = msB >= msA ? a : b;
    const imgW = String(winner?.imagem || "");
    const imgL = String(loser?.imagem || "");
    return {
      ...loser,
      ...winner,
      imagem: imgW.startsWith("data:image/") ? winner.imagem : loser.imagem || "",
      imagemOriginal: winner.imagemOriginal || loser.imagemOriginal,
      imagemIndisponivel: !imgW.startsWith("data:image/") && !imgL.startsWith("data:image/"),
    };
  }

  function mergeFotosCapturasPatrimonio(localList, cloudList, exclusoes) {
    const map = new Map();
    for (const f of [...(cloudList || []), ...(localList || [])]) {
      if (!f || typeof f !== "object") continue;
      const id = String(f.id || "").trim();
      if (!id) continue;
      const prev = map.get(id);
      map.set(id, prev ? mergeFotoCapturaPar(prev, f) : f);
    }
    let fotos = [...map.values()];
    if (exclusoes) fotos = aplicarExclusoesFotosCapturas(fotos, exclusoes);
    return fotos.sort((a, b) => {
      const msA = Date.parse(String(a.registradoEm || "")) || 0;
      const msB = Date.parse(String(b.registradoEm || "")) || 0;
      return msB - msA;
    });
  }

  function normPatrimonioPlaca(s) {
    return String(s || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
  }

  function patrimonioEnvioMs(d) {
    for (const k of ["atualizadoEm", "processadoEm", "cadastradoEm"]) {
      const t = Date.parse(String(d?.[k] || ""));
      if (Number.isFinite(t)) return t;
    }
    return 0;
  }

  function normPatrimonioRenavam(s) {
    return String(s || "").replace(/\D/g, "").slice(0, 11);
  }

  function normPatrimonioChassi(s) {
    return String(s || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
  }

  function normPatrimonioMotor(s) {
    return String(s || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
  }

  function chavesIdentidadePatrimonioSync(d) {
    const placa = normPatrimonioPlaca(d.placaNorm || d.placa);
    return placa ? [`placa:${placa}`] : [];
  }

  function deduplicarPatrimonioUnionFind(documentos, pickWinner) {
    const docs = (documentos || []).filter((d) => d && typeof d === "object");
    if (docs.length <= 1) return docs;

    const parent = docs.map((_, i) => i);
    function find(i) {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    }
    function union(i, j) {
      const ri = find(i);
      const rj = find(j);
      if (ri !== rj) parent[rj] = ri;
    }

    const keyToIdx = new Map();
    for (let i = 0; i < docs.length; i++) {
      for (const k of chavesIdentidadePatrimonioSync(docs[i])) {
        if (keyToIdx.has(k)) union(i, keyToIdx.get(k));
        else keyToIdx.set(k, i);
      }
    }

    const groups = new Map();
    for (let i = 0; i < docs.length; i++) {
      const root = find(i);
      if (!groups.has(root)) groups.set(root, []);
      groups.get(root).push(docs[i]);
    }

    const choose =
      pickWinner ||
      ((group) =>
        group.reduce((best, d) => (patrimonioEnvioMs(d) >= patrimonioEnvioMs(best) ? d : best)));

    return Array.from(groups.values()).map((group) => {
      const winner = choose(group);
      const placa = normPatrimonioPlaca(winner.placaNorm || winner.placa);
      return placa ? { ...winner, placa, placaNorm: placa } : winner;
    });
  }

  function deduplicarDocumentosPatrimonio(documentos) {
    return deduplicarPatrimonioUnionFind(documentos);
  }

  /** Mescla dois registros — registro mais recente substitui foto e campos. */
  function mergePatrimonioPar(antigo, novo, preferirNovoEmEmpate) {
    const placa = normPatrimonioPlaca(novo.placaNorm || novo.placa || antigo.placa);
    const msAntigo = patrimonioEnvioMs(antigo);
    const msNovo = patrimonioEnvioMs(novo);
    let winner;
    let loser;
    if (msNovo > msAntigo) {
      winner = novo;
      loser = antigo;
    } else if (msAntigo > msNovo) {
      winner = antigo;
      loser = novo;
    } else {
      winner = preferirNovoEmEmpate ? novo : antigo;
      loser = preferirNovoEmEmpate ? antigo : novo;
    }
    const out = {
      ...loser,
      ...winner,
      placa,
      placaNorm: placa,
      id: winner.id || loser.id,
    };
    if (patrimonioEnvioMs(winner) >= patrimonioEnvioMs(loser)) {
      out.imagemRecortada = String(winner.imagemRecortada || "");
      if (winner.imagemAtualizadaEm) out.imagemAtualizadaEm = winner.imagemAtualizadaEm;
    } else {
      out.imagemRecortada = String(winner.imagemRecortada || loser.imagemRecortada || "");
    }
    return out;
  }

  /** Uma entrada por placa Mercosul — prevalece o envio mais recente. */
  function mergePatrimonioCrlv(localRaw, cloudRaw, cloudExclusoesStandalone) {
    const cloudDocs = parsePatrimonioStore(cloudRaw).documentos.map((d) => ({ ...d, _dkSyncLocal: false }));
    const localDocs = parsePatrimonioStore(localRaw).documentos.map((d) => ({ ...d, _dkSyncLocal: true }));
    const all = [...cloudDocs, ...localDocs];

    const merged = deduplicarPatrimonioUnionFind(all, (group) =>
      group.reduce((best, d) => {
        const msD = patrimonioEnvioMs(d);
        const msB = patrimonioEnvioMs(best);
        if (msD !== msB) return msD > msB ? d : best;
        if (d._dkSyncLocal && !best._dkSyncLocal) return d;
        if (!d._dkSyncLocal && best._dkSyncLocal) return best;
        return d;
      })
    );

    const localP = parsePatrimonioStore(localRaw);
    const cloudP = parsePatrimonioStore(cloudRaw);
    let exLocalStandalone = [];
    try {
      exLocalStandalone = parseExclusoesPatrimonioLista(
        localStorage.getItem("dk_patrimonio_fotos_excluidas_v1")
      );
    } catch {
      exLocalStandalone = [];
    }
    const exclusoes = mergeFotosCapturasExcluidas(
      localP.fotosCapturasExcluidas,
      cloudP.fotosCapturasExcluidas,
      exLocalStandalone,
      parseExclusoesPatrimonioLista(cloudExclusoesStandalone)
    );
    let fotosCapturas = mergeFotosCapturasPatrimonio(localP.fotosCapturas, cloudP.fotosCapturas, exclusoes);
    fotosCapturas = aplicarExclusoesFotosCapturas(fotosCapturas, exclusoes);

    const depositoLote = Array.isArray(localRaw?.depositoLote) ? localRaw.depositoLote : [];
    return {
      ...normalizePatrimonioPayloadForSync({
        documentos: merged.map(({ _dkSyncLocal, ...rest }) => rest),
        fotosCapturas,
        fotosCapturasExcluidas: exclusoes,
        depositoLote,
      }),
      depositoLote,
    };
  }

  function readLocalJsonArray(key) {
    try {
      const raw = localStorage.getItem(key);
      const p = raw ? JSON.parse(raw) : [];
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }

  /** Antes do push: copia `dk_lancamentos_*` para `portalLancamentosAluguel` em cada locação (app cliente lê da locação). */
  function hydrateLocacoesCadastroPagamentosParaNuvem(payload) {
    if (!payload || typeof payload !== "object") return payload;
    if (window.__DK_IS_DEMO_DEPLOY__ !== true) {
      return typeof window.__DK_sanitizeCloudPayloadLancamentosOficial === "function"
        ? window.__DK_sanitizeCloudPayloadLancamentosOficial(payload)
        : payload;
    }
    const locs = payload.dk_locacoes_cadastro;
    if (!Array.isArray(locs) || !locs.length) return payload;
    const globalPools = [
      payload.dk_lancamentos_aluguel,
      payload.dk_lancamentos_aluguel_cadastro,
      payload.dk_lancamento_aluguel,
      payload.dk_lancamento_aluguel_cadastro,
    ].filter((a) => Array.isArray(a) && a.length);
    if (!globalPools.length) return payload;
    const dig = (s) => String(s ?? "").replace(/\D/g, "");
    const normPlate = (p) =>
      String(p ?? "")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
    const normNc = (v) =>
      String(v ?? "")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
    const rowsForLoc = (loc) => {
      const cpf = dig(loc.cpf).slice(0, 11);
      const nc = normNc(loc.numeroContrato);
      const placa = normPlate(loc.placa);
      if (cpf.length !== 11 || !nc || !placa) return [];
      const out = [];
      for (const pool of globalPools) {
        for (const item of pool) {
          if (!item || typeof item !== "object") continue;
          if (dig(item.cpf).slice(0, 11) !== cpf) continue;
          if (normNc(item.numeroContrato) !== nc) continue;
          if (normPlate(item.placa) !== placa) continue;
          const data = String(item.data || item.dataPagamento || item.semanaInicio || "").trim();
          if (!data) continue;
          let valor = typeof item.valor === "number" ? item.valor : Number(item.valorPago);
          const MEIOS = ["valorEspecie", "valorPix", "valorCartao"];
          if (MEIOS.some((k) => Object.prototype.hasOwnProperty.call(item, k))) {
            const sum = MEIOS.reduce((s, k) => s + (Number(item[k]) || 0), 0);
            if (sum > 0) valor = sum;
          }
          if (!Number.isFinite(valor) || valor <= 0) continue;
    const row = {
            data,
            valor,
            createdAt: Number(item.createdAt || item.id || 0) || Date.now(),
            registradoPorCpf: dig(item.registradoPorCpf).slice(0, 11),
            registradoPorNome: String(item.registradoPorNome || "").trim(),
          };
          if (MEIOS.some((k) => Object.prototype.hasOwnProperty.call(item, k))) {
            row.valorEspecie = Number(item.valorEspecie) || 0;
            row.valorPix = Number(item.valorPix) || 0;
            row.valorCartao = Number(item.valorCartao) || 0;
          }
          out.push(row);
        }
      }
      return out;
    };
    const outLocs = locs.map((loc) => {
      if (!loc || typeof loc !== "object") return loc;
      const globalRows = rowsForLoc(loc);
      const embedded = Array.isArray(loc.portalLancamentosAluguel) ? loc.portalLancamentosAluguel : [];
      if (!globalRows.length && !embedded.length) return loc;
      const mergedPl = mergeLancamentosAluguelLocacaoPar([embedded, globalRows]);
      if (!mergedPl.length) return loc;
      return { ...loc, portalLancamentosAluguel: mergedPl };
    });
    return { ...payload, dk_locacoes_cadastro: outLocs };
  }

  function mergeLancamentosAluguelLocacaoPar(arrays) {
    if (typeof window.__DK_mergePortalLancamentosAluguelEmbutidos === "function") {
      return window.__DK_mergePortalLancamentosAluguelEmbutidos(arrays);
    }
    if (typeof window.__DK_mergeLocacoesCadastroCliente === "function") {
      const fakeA = { numeroContrato: "__dk__", portalLancamentosAluguel: arrays?.[0] };
      const fakeB = { numeroContrato: "__dk__", portalLancamentosAluguel: arrays?.[1] };
      const merged = window.__DK_mergeLocacoesCadastroCliente([fakeA], [fakeB])[0];
      return Array.isArray(merged?.portalLancamentosAluguel) ? merged.portalLancamentosAluguel : [];
    }
    const out = [];
    for (const arr of arrays || []) {
      if (!Array.isArray(arr)) continue;
      for (const row of arr) {
        if (row && typeof row === "object") out.push(row);
      }
    }
    return out;
  }

  function mergeLocacaoCadastroParSync(ex, incoming) {
    const mergedPl = mergeLancamentosAluguelLocacaoPar([
      ex?.portalLancamentosAluguel,
      incoming?.portalLancamentosAluguel,
    ]);
    const score = (l) => Number(l?.updatedAt || l?.createdAt || l?.id || 0);
    const keepIncoming = score(incoming) >= score(ex);
    const merged = keepIncoming
      ? { ...ex, ...incoming, numeroContrato: ex?.numeroContrato || incoming?.numeroContrato }
      : { ...incoming, ...ex, numeroContrato: ex?.numeroContrato || incoming?.numeroContrato };
    if (typeof window.__DK_anexarLancamentosMergeNaLocacao === "function") {
      window.__DK_anexarLancamentosMergeNaLocacao(merged, ex, incoming, mergedPl);
    } else if (mergedPl.length) {
      merged.portalLancamentosAluguel = mergedPl;
    }
    if (!isClienteAppPage() && typeof window.__DK_consolidarLancamentosAluguelLoc === "function") {
      window.__DK_consolidarLancamentosAluguelLoc(merged, { mutate: true });
    }
    const winner = keepIncoming ? incoming : ex;
    const wFim = String(winner?.fim || winner?.dataFim || "").trim();
    const wSt = String(winner?.statusLocacao || winner?.status || "")
      .trim()
      .toUpperCase();
    const wCancel = wSt.includes("CANCEL") || Boolean(winner?.contratoCancelado);
    if (!wCancel && (!wFim || wFim === "...") && wSt !== "FINALIZADO" && !wSt.includes("INATIV")) {
      merged.fim = "";
      merged.statusLocacao = "ATIVO";
      merged.portalLocacaoFinalizadoEmMs = 0;
      merged.portalLocacaoFinalizadoPorCpf = "";
      merged.portalLocacaoFinalizadoPorNome = "";
    }
    return merged;
  }

  function mergePagamentosAuditoriaArrays(localArr, cloudArr) {
    if (typeof window.__DK_mergePagamentosAuditoria === "function") {
      return window.__DK_mergePagamentosAuditoria([localArr, cloudArr]);
    }
    const byId = new Map();
    for (const arr of [localArr, cloudArr]) {
      if (!Array.isArray(arr)) continue;
      for (const row of arr) {
        if (!row || typeof row !== "object") continue;
        const id = String(row.id || [row.at, row.acao, row.protocoloLancamento, row.numeroContrato].join("|"));
        if (!id || byId.has(id)) continue;
        byId.set(id, row);
      }
    }
    return Array.from(byId.values()).sort((a, b) => Number(a.at || 0) - Number(b.at || 0));
  }

  function mergeFinanceiroDespesasArrays(localArr, cloudArr) {
    if (typeof window.__DK_mergeFinanceiroDespesas === "function") {
      return window.__DK_mergeFinanceiroDespesas(localArr, cloudArr);
    }
    const byId = new Map();
    for (const arr of [localArr, cloudArr]) {
      if (!Array.isArray(arr)) continue;
      for (const row of arr) {
        if (!row || typeof row !== "object") continue;
        const id = String(row.id || "");
        if (!id) continue;
        const prev = byId.get(id);
        if (!prev || Number(row.updatedAt || 0) >= Number(prev.updatedAt || 0)) byId.set(id, row);
      }
    }
    return Array.from(byId.values()).filter((x) => !x.deleted);
  }

  function mergeFinanceiroCeoCartoesArrays(localArr, cloudArr) {
    if (typeof window.__DK_mergeFinanceiroCeoCartoes === "function") {
      return window.__DK_mergeFinanceiroCeoCartoes(localArr, cloudArr);
    }
    return mergeFinanceiroCeoFontesArrays(localArr, cloudArr);
  }

  function mergeFinanceiroCeoFontesArrays(localArr, cloudArr) {
    if (typeof window.__DK_mergeFinanceiroCeoFontes === "function") {
      return window.__DK_mergeFinanceiroCeoFontes(localArr, cloudArr);
    }
    const byId = new Map();
    for (const arr of [localArr, cloudArr]) {
      if (!Array.isArray(arr)) continue;
      for (const row of arr) {
        if (!row || typeof row !== "object") continue;
        const id = String(row.id || "");
        if (!id) continue;
        byId.set(id, row);
      }
    }
    return Array.from(byId.values());
  }

  function mergeFinanceiroCeoDespesasArrays(localArr, cloudArr) {
    if (typeof window.__DK_mergeFinanceiroCeoDespesas === "function") {
      return window.__DK_mergeFinanceiroCeoDespesas(localArr, cloudArr);
    }
    const score = (x) => Number(x?.updatedAt || 0) || Date.parse(x?.cadastradoEm || 0) || 0;
    const byId = new Map();
    for (const arr of [cloudArr, localArr]) {
      if (!Array.isArray(arr)) continue;
      for (const row of arr) {
        if (!row || typeof row !== "object") continue;
        const id = String(row.id || "");
        if (!id) continue;
        const ex = byId.get(id);
        if (!ex) {
          byId.set(id, row);
          continue;
        }
        const se = score(ex);
        const sr = score(row);
        byId.set(id, sr > se ? { ...ex, ...row } : se > sr ? { ...row, ...ex } : ex);
      }
    }
    return Array.from(byId.values());
  }

  function mergeFinanceiroCeoSituacaoPagArrays(localArr, cloudArr) {
    if (typeof window.__DK_mergeFinanceiroCeoSituacaoPag === "function") {
      return window.__DK_mergeFinanceiroCeoSituacaoPag(localArr, cloudArr);
    }
    const byChave = new Map();
    for (const arr of [localArr, cloudArr]) {
      if (!Array.isArray(arr)) continue;
      for (const row of arr) {
        if (!row || typeof row !== "object") continue;
        const chave = String(row.chave || "").trim();
        if (!chave) continue;
        const ex = byChave.get(chave);
        if (!ex) {
          byChave.set(chave, { ...row, chave });
          continue;
        }
        const pago = ex.situacao === "PAGO" || row.situacao === "PAGO";
        const pagoEm = [ex.pagoEm, row.pagoEm].filter(Boolean).sort().slice(-1)[0] || "";
        byChave.set(chave, { chave, situacao: pago ? "PAGO" : "A_PAGAR", pagoEm });
      }
    }
    return Array.from(byChave.values());
  }

  function mergeLocacoesCadastroBeforePush(localArr, cloudArr) {
    if (typeof window.__DK_mergeLocacoesCadastroCliente === "function") {
      return window.__DK_mergeLocacoesCadastroCliente(localArr, cloudArr);
    }
    const isGhost =
      typeof window.__DK_isLocacaoFantasmaCadastro === "function"
        ? window.__DK_isLocacaoFantasmaCadastro
        : () => false;
    const byNc = new Map();
    const noNc = [];
    const normNc = (v) =>
      String(v ?? "")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
    const add = (loc) => {
      if (!loc || typeof loc !== "object") return;
      if (isGhost(loc)) return;
      const nc = normNc(loc.numeroContrato);
      if (!nc) {
        noNc.push({ ...loc });
        return;
      }
      const prev = byNc.get(nc);
      byNc.set(
        nc,
        prev
          ? mergeLocacaoCadastroParSync(prev, loc)
          : { ...loc, numeroContrato: loc.numeroContrato || nc }
      );
    };
    (Array.isArray(localArr) ? localArr : []).forEach(add);
    (Array.isArray(cloudArr) ? cloudArr : []).forEach(add);
    const merged = [...byNc.values(), ...noNc];
    if (typeof window.__DK_dropLocacoesProtocoloSubstituido === "function") {
      return window.__DK_dropLocacoesProtocoloSubstituido(merged);
    }
    return merged;
  }

  function isCloudCadastroLockedEmpty(cloudPayload) {
    if (!cloudPayload || typeof cloudPayload !== "object") return false;
    const lockUntil = Date.parse(String(cloudPayload.dk_cadastro_lock_v1 || "")) || 0;
    if (!lockUntil || Date.now() >= lockUntil) return false;
    if (cloudPayload.dk_cadastro_manual_portal_v1 !== true) return false;
    return ["dk_clientes_cadastro", "dk_veiculos_cadastro", "dk_locacoes_cadastro"].every(
      (k) => !Array.isArray(cloudPayload[k]) || cloudPayload[k].length === 0
    );
  }

  function mergePayloadWithCloudBeforePush(localPayload, cloudPayload) {
    const out = { ...localPayload };
    if (!cloudPayload || typeof cloudPayload !== "object") return out;
    if (isCloudCadastroLockedEmpty(cloudPayload)) {
      out.dk_cadastro_manual_portal_v1 = true;
      out.dk_cadastro_lock_v1 = cloudPayload.dk_cadastro_lock_v1;
    }
    if (cloudPayload.dk_demo_cadastro_10_v1) {
      for (const k of DK_STORAGE_KEYS) {
        if (!Object.prototype.hasOwnProperty.call(cloudPayload, k)) continue;
        const v = cloudPayload[k];
        out[k] = Array.isArray(v) ? [...v] : v && typeof v === "object" ? { ...v } : v;
      }
      out.dk_demo_cadastro_10_v1 = cloudPayload.dk_demo_cadastro_10_v1;
      out.dk_cadastro_manual_portal_v1 = true;
      if (cloudPayload.dk_cadastro_lock_v1) out.dk_cadastro_lock_v1 = cloudPayload.dk_cadastro_lock_v1;
      delete out.dk_patrimonio_crlv_v1;
      delete out.dk_patrimonio_fotos_excluidas_v1;
      return out;
    }
    if (cloudPayload.dk_oficial_frota_planilha_v1 === true && window.__DK_IS_DEMO_DEPLOY__ !== true) {
      out.dk_oficial_frota_planilha_v1 = true;
      for (const k of ["dk_veiculos_cadastro", "dk_portal_veiculos_cadastro", "dk_veiculos_frota_planilha"]) {
        if (
          !Object.prototype.hasOwnProperty.call(cloudPayload, k) &&
          !Object.prototype.hasOwnProperty.call(localPayload, k)
        ) {
          continue;
        }
        out[k] = unirFrotaNuvemComVeiculosNovosLocais(cloudPayload[k], localPayload[k]);
      }
    }
    const oficialVirgin = cloudPayload.dk_oficial_sem_protocolos_v1 === true;
    if (Object.prototype.hasOwnProperty.call(cloudPayload, "dk_oficial_sem_protocolos_v1")) {
      out.dk_oficial_sem_protocolos_v1 = cloudPayload.dk_oficial_sem_protocolos_v1 === true;
    }
    if (oficialVirgin) {
      const localLocs = Array.isArray(localPayload.dk_locacoes_cadastro)
        ? localPayload.dk_locacoes_cadastro
        : [];
      const cloudLocs = Array.isArray(cloudPayload.dk_locacoes_cadastro)
        ? cloudPayload.dk_locacoes_cadastro
        : [];
      const filterFn =
        typeof window.__DK_filterOficialCadastroArray === "function"
          ? window.__DK_filterOficialCadastroArray
          : (_k, a) => a;
      out.dk_locacoes_cadastro = mergeLocacoesCadastroBeforePush(
        filterFn("dk_locacoes_cadastro", localLocs),
        cloudLocs
      );
      out.dk_lancamentos_aluguel = [];
      out.dk_lancamentos_aluguel_cadastro = [];
      out.dk_locacoes_quadro_geral = [];
      out.dk_oficial_sem_protocolos_v1 = true;
      out.dk_cadastro_manual_portal_v1 = true;
      const lock = cloudPayload.dk_cadastro_lock_v1 || localPayload.dk_cadastro_lock_v1;
      if (lock) out.dk_cadastro_lock_v1 = lock;
    } else if (
      Object.prototype.hasOwnProperty.call(localPayload, "dk_locacoes_cadastro") ||
      Object.prototype.hasOwnProperty.call(cloudPayload, "dk_locacoes_cadastro")
    ) {
      out.dk_locacoes_cadastro = mergeLocacoesCadastroBeforePush(
        localPayload.dk_locacoes_cadastro,
        cloudPayload.dk_locacoes_cadastro
      );
    }
    if (!cloudPayload.dk_demo_cadastro_10_v1 && typeof mergeCadastroHistoricoImutavel === "function") {
      const frotaLock =
        cloudPayload.dk_oficial_frota_planilha_v1 === true && window.__DK_IS_DEMO_DEPLOY__ !== true;
      const veiculoKeys = new Set([
        "dk_veiculos_cadastro",
        "dk_portal_veiculos_cadastro",
        "dk_veiculos_frota_planilha",
      ]);
      for (const k of DK_IMMUTABLE_CADASTRO_KEYS) {
        if (k === "dk_locacoes_cadastro") continue;
        if (frotaLock && veiculoKeys.has(k)) continue;
        if (
          !Object.prototype.hasOwnProperty.call(localPayload, k) &&
          !Object.prototype.hasOwnProperty.call(cloudPayload, k)
        ) {
          continue;
        }
        out[k] = mergeCadastroHistoricoImutavel(k, localPayload[k], cloudPayload[k]);
      }
    }
    if (Object.prototype.hasOwnProperty.call(cloudPayload, "dk_comprovantes_cliente_pendentes")) {
      out.dk_comprovantes_cliente_pendentes = mergeComprovantesClientePendentes(
        localPayload.dk_comprovantes_cliente_pendentes,
        cloudPayload.dk_comprovantes_cliente_pendentes
      );
    }
    if (Object.prototype.hasOwnProperty.call(cloudPayload, "dk_cliente_notificacoes")) {
      out.dk_cliente_notificacoes = mergeClienteNotificacoes(
        localPayload.dk_cliente_notificacoes,
        cloudPayload.dk_cliente_notificacoes
      );
    }
    if (
      Object.prototype.hasOwnProperty.call(localPayload, "dk_comunicacao_operacao_v1") ||
      Object.prototype.hasOwnProperty.call(cloudPayload, "dk_comunicacao_operacao_v1")
    ) {
      out.dk_comunicacao_operacao_v1 = mergeComunicacaoOperacaoArrays(
        localPayload.dk_comunicacao_operacao_v1,
        cloudPayload.dk_comunicacao_operacao_v1
      );
    }
    {
      const asMap = (v) =>
        v && typeof v === "object" && !Array.isArray(v) ? { ...v } : {};
      if (
        Object.prototype.hasOwnProperty.call(localPayload, "dk_protocolo_nc_remap_v1") ||
        Object.prototype.hasOwnProperty.call(cloudPayload, "dk_protocolo_nc_remap_v1")
      ) {
        out.dk_protocolo_nc_remap_v1 = {
          ...asMap(cloudPayload.dk_protocolo_nc_remap_v1),
          ...asMap(localPayload.dk_protocolo_nc_remap_v1),
        };
      }
    }
    if (Object.prototype.hasOwnProperty.call(cloudPayload, "dk_financeiro_extratos_v1")) {
      out.dk_financeiro_extratos_v1 = mergeFinanceiroExtratos(
        localPayload.dk_financeiro_extratos_v1,
        cloudPayload.dk_financeiro_extratos_v1
      );
    }
    if (
      Object.prototype.hasOwnProperty.call(localPayload, "dk_financeiro_despesas_v1") ||
      Object.prototype.hasOwnProperty.call(cloudPayload, "dk_financeiro_despesas_v1")
    ) {
      out.dk_financeiro_despesas_v1 = mergeFinanceiroDespesasArrays(
        localPayload.dk_financeiro_despesas_v1,
        cloudPayload.dk_financeiro_despesas_v1
      );
    }
    if (
      Object.prototype.hasOwnProperty.call(localPayload, "dk_financeiro_ceo_despesas_v1") ||
      Object.prototype.hasOwnProperty.call(cloudPayload, "dk_financeiro_ceo_despesas_v1")
    ) {
      out.dk_financeiro_ceo_despesas_v1 = mergeFinanceiroCeoDespesasArrays(
        localPayload.dk_financeiro_ceo_despesas_v1,
        cloudPayload.dk_financeiro_ceo_despesas_v1
      );
    }
    if (
      Object.prototype.hasOwnProperty.call(localPayload, "dk_financeiro_ceo_fontes_v1") ||
      Object.prototype.hasOwnProperty.call(cloudPayload, "dk_financeiro_ceo_fontes_v1")
    ) {
      out.dk_financeiro_ceo_fontes_v1 = mergeFinanceiroCeoFontesArrays(
        localPayload.dk_financeiro_ceo_fontes_v1,
        cloudPayload.dk_financeiro_ceo_fontes_v1
      );
    }
    if (
      Object.prototype.hasOwnProperty.call(localPayload, "dk_financeiro_ceo_cartoes_v1") ||
      Object.prototype.hasOwnProperty.call(cloudPayload, "dk_financeiro_ceo_cartoes_v1")
    ) {
      out.dk_financeiro_ceo_cartoes_v1 = mergeFinanceiroCeoCartoesArrays(
        localPayload.dk_financeiro_ceo_cartoes_v1,
        cloudPayload.dk_financeiro_ceo_cartoes_v1
      );
    }
    if (
      Object.prototype.hasOwnProperty.call(localPayload, "dk_financeiro_ceo_situacao_pag_v1") ||
      Object.prototype.hasOwnProperty.call(cloudPayload, "dk_financeiro_ceo_situacao_pag_v1")
    ) {
      out.dk_financeiro_ceo_situacao_pag_v1 = mergeFinanceiroCeoSituacaoPagArrays(
        localPayload.dk_financeiro_ceo_situacao_pag_v1,
        cloudPayload.dk_financeiro_ceo_situacao_pag_v1
      );
    }
    if (
      Object.prototype.hasOwnProperty.call(localPayload, "dk_unidade_financeiro_v1") ||
      Object.prototype.hasOwnProperty.call(cloudPayload, "dk_unidade_financeiro_v1")
    ) {
      const mergeUf =
        typeof window.__DK_mergeUnidadeFinanceiro === "function"
          ? window.__DK_mergeUnidadeFinanceiro
          : mergeFinanceiroCeoDespesasArrays;
      out.dk_unidade_financeiro_v1 = mergeUf(
        localPayload.dk_unidade_financeiro_v1,
        cloudPayload.dk_unidade_financeiro_v1
      );
    }
    if (
      Object.prototype.hasOwnProperty.call(localPayload, "dk_documentos_deposito_v1") ||
      Object.prototype.hasOwnProperty.call(cloudPayload, "dk_documentos_deposito_v1")
    ) {
      const mergeFn =
        typeof window.__DK_documentosMergeDeposit === "function"
          ? window.__DK_documentosMergeDeposit
          : (_, c) => c;
      out.dk_documentos_deposito_v1 = mergeFn(
        localPayload.dk_documentos_deposito_v1,
        cloudPayload.dk_documentos_deposito_v1
      );
    }
    if (
      !oficialVirgin &&
      (Object.prototype.hasOwnProperty.call(localPayload, "dk_locacao_documentos_v1") ||
        Object.prototype.hasOwnProperty.call(cloudPayload, "dk_locacao_documentos_v1"))
    ) {
      out.dk_locacao_documentos_v1 = mergeLocacaoDocumentosV1(
        localPayload.dk_locacao_documentos_v1,
        cloudPayload.dk_locacao_documentos_v1
      );
    }
    if (
      Object.prototype.hasOwnProperty.call(localPayload, "dk_pagamentos_auditoria_v1") ||
      Object.prototype.hasOwnProperty.call(cloudPayload, "dk_pagamentos_auditoria_v1")
    ) {
      out.dk_pagamentos_auditoria_v1 = mergePagamentosAuditoriaArrays(
        localPayload.dk_pagamentos_auditoria_v1,
        cloudPayload.dk_pagamentos_auditoria_v1
      );
    }
    delete out.dk_patrimonio_crlv_v1;
    delete out.dk_patrimonio_fotos_excluidas_v1;
    out.dk_dados_seguros_v1 = true;
    return out;
  }

  function countClientesCpfUnicos(arr) {
    const seen = new Set();
    for (const c of Array.isArray(arr) ? arr : []) {
      const cpf = String(c?.cpf || "").replace(/\D/g, "");
      if (cpf.length === 11) seen.add(cpf);
    }
    return seen.size;
  }

  function unifyLocalClientesCadastroKeys() {
    const a = readLocalJsonArray("dk_clientes_cadastro");
    const b = readLocalJsonArray("dk_portal_clientes_cadastro");
    const unified =
      typeof mergeCadastroHistoricoImutavel === "function"
        ? mergeCadastroHistoricoImutavel("dk_clientes_cadastro", a, b)
        : a;
    const sameA = JSON.stringify(unified) === JSON.stringify(a);
    const sameB = JSON.stringify(unified) === JSON.stringify(b);
    if (sameA && sameB) return unified;
    for (const k of ["dk_clientes_cadastro", "dk_portal_clientes_cadastro"]) {
      if (typeof saveCadastro === "function") saveCadastro(k, unified);
      else localStorage.setItem(k, JSON.stringify(unified));
    }
    return unified;
  }

  function persistCadastroOperacionalFromMerged(mergedPayload) {
    if (!mergedPayload || typeof mergedPayload !== "object") return;
    const keys = [
      "dk_clientes_cadastro",
      "dk_portal_clientes_cadastro",
      "dk_veiculos_cadastro",
      "dk_portal_veiculos_cadastro",
      "dk_locacoes_cadastro",
      "dk_manutencoes_rapidas_v1",
    ];
    const prevHook = suppressCloudHook;
    suppressCloudHook = true;
    try {
      for (const k of keys) {
        if (!Array.isArray(mergedPayload[k])) continue;
        const atual = readLocalJsonArray(k);
        let merged = mergedPayload[k];
        if (k === "dk_locacoes_cadastro") {
          const mergeFn =
            typeof window.__DK_mergeLocacoesCadastroCliente === "function"
              ? window.__DK_mergeLocacoesCadastroCliente
              : mergeLocacoesCadastroBeforePush;
          merged = mergeFn(atual, mergedPayload[k]);
        } else if (typeof mergeCadastroHistoricoImutavel === "function") {
          merged = mergeCadastroHistoricoImutavel(k, atual, mergedPayload[k]);
        }
        if (typeof saveCadastro === "function") {
          saveCadastro(k, merged);
        } else {
          localStorage.setItem(k, JSON.stringify(merged));
        }
      }
      unifyLocalClientesCadastroKeys();
    } finally {
      suppressCloudHook = prevHook;
    }
    if (typeof window.__DK_refreshOperacaoClienteCodigoEditavel === "function") {
      try {
        window.__DK_refreshOperacaoClienteCodigoEditavel();
      } catch {
        /* ignore */
      }
    }
  }

  function persistMergedPayloadToLocal(mergedPayload) {
    const prevHook = suppressCloudHook;
    suppressCloudHook = true;
    try {
      if (mergedPayload.dk_comprovantes_cliente_pendentes) {
        localStorage.setItem(
          "dk_comprovantes_cliente_pendentes",
          JSON.stringify(mergedPayload.dk_comprovantes_cliente_pendentes)
        );
      }
      if (mergedPayload.dk_cliente_notificacoes) {
        localStorage.setItem(
          "dk_cliente_notificacoes",
          JSON.stringify(mergedPayload.dk_cliente_notificacoes)
        );
      }
      if (mergedPayload.dk_comunicacao_operacao_v1) {
        localStorage.setItem(
          "dk_comunicacao_operacao_v1",
          JSON.stringify(mergedPayload.dk_comunicacao_operacao_v1)
        );
      }
      if (mergedPayload.dk_pagamentos_auditoria_v1) {
        const atual = readLocalJsonArray("dk_pagamentos_auditoria_v1");
        localStorage.setItem(
          "dk_pagamentos_auditoria_v1",
          JSON.stringify(mergePagamentosAuditoriaArrays(atual, mergedPayload.dk_pagamentos_auditoria_v1))
        );
      }
      if (mergedPayload.dk_financeiro_extratos_v1) {
        localStorage.setItem(
          "dk_financeiro_extratos_v1",
          JSON.stringify(mergedPayload.dk_financeiro_extratos_v1)
        );
      }
      if (mergedPayload.dk_financeiro_despesas_v1) {
        const atual = readLocalJsonArray("dk_financeiro_despesas_v1");
        localStorage.setItem(
          "dk_financeiro_despesas_v1",
          JSON.stringify(mergeFinanceiroDespesasArrays(atual, mergedPayload.dk_financeiro_despesas_v1))
        );
      }
      if (mergedPayload.dk_financeiro_ceo_despesas_v1) {
        const atual = readLocalJsonArray("dk_financeiro_ceo_despesas_v1");
        localStorage.setItem(
          "dk_financeiro_ceo_despesas_v1",
          JSON.stringify(mergeFinanceiroCeoDespesasArrays(atual, mergedPayload.dk_financeiro_ceo_despesas_v1))
        );
      }
      if (mergedPayload.dk_financeiro_ceo_fontes_v1) {
        const atual = readLocalJsonArray("dk_financeiro_ceo_fontes_v1");
        localStorage.setItem(
          "dk_financeiro_ceo_fontes_v1",
          JSON.stringify(mergeFinanceiroCeoFontesArrays(atual, mergedPayload.dk_financeiro_ceo_fontes_v1))
        );
      }
      if (mergedPayload.dk_financeiro_ceo_cartoes_v1) {
        const atual = readLocalJsonArray("dk_financeiro_ceo_cartoes_v1");
        localStorage.setItem(
          "dk_financeiro_ceo_cartoes_v1",
          JSON.stringify(mergeFinanceiroCeoCartoesArrays(atual, mergedPayload.dk_financeiro_ceo_cartoes_v1))
        );
      }
      if (mergedPayload.dk_financeiro_ceo_situacao_pag_v1) {
        const atual = readLocalJsonArray("dk_financeiro_ceo_situacao_pag_v1");
        localStorage.setItem(
          "dk_financeiro_ceo_situacao_pag_v1",
          JSON.stringify(mergeFinanceiroCeoSituacaoPagArrays(atual, mergedPayload.dk_financeiro_ceo_situacao_pag_v1))
        );
      }
      if (mergedPayload.dk_unidade_financeiro_v1) {
        const atual = readLocalJsonArray("dk_unidade_financeiro_v1");
        const mergeUf =
          typeof window.__DK_mergeUnidadeFinanceiro === "function"
            ? window.__DK_mergeUnidadeFinanceiro
            : mergeFinanceiroCeoDespesasArrays;
        localStorage.setItem(
          "dk_unidade_financeiro_v1",
          JSON.stringify(mergeUf(atual, mergedPayload.dk_unidade_financeiro_v1))
        );
      }
      if (mergedPayload.dk_documentos_deposito_v1) {
        /* merge com o estado ACTUAL — ficheiros depositados durante o push não podem desaparecer */
        const mergeDepFn =
          typeof window.__DK_documentosMergeDeposit === "function"
            ? window.__DK_documentosMergeDeposit
            : (_, c) => c;
        let depAtual = null;
        try {
          depAtual = JSON.parse(localStorage.getItem("dk_documentos_deposito_v1") || "null");
        } catch {
          depAtual = null;
        }
        localStorage.setItem(
          "dk_documentos_deposito_v1",
          JSON.stringify(mergeDepFn(depAtual, mergedPayload.dk_documentos_deposito_v1))
        );
      }
      if (mergedPayload.dk_locacao_documentos_v1) {
        /* merge com o estado ACTUAL — docs importados durante o push (ex.: multas) não podem desaparecer */
        const docsAtuais = readLocalJsonArray("dk_locacao_documentos_v1");
        localStorage.setItem(
          "dk_locacao_documentos_v1",
          JSON.stringify(mergeLocacaoDocumentosV1(docsAtuais, mergedPayload.dk_locacao_documentos_v1))
        );
      }
      localStorage.removeItem("dk_patrimonio_crlv_v1");
      localStorage.removeItem("dk_patrimonio_fotos_excluidas_v1");
    } finally {
      suppressCloudHook = prevHook;
    }
    if (typeof window.__DK_financeiroRefreshFromStorage === "function") {
      try {
        window.__DK_financeiroRefreshFromStorage();
      } catch {
        /* ignore */
      }
    }
    if (typeof window.__DK_comprovantesClienteInvalidateCache === "function") {
      window.__DK_comprovantesClienteInvalidateCache();
    }
    try {
      window.dispatchEvent(new CustomEvent("dk-comprovantes-synced"));
    } catch {
      /* ignore */
    }
  }

  function mergeComunicacaoOperacaoArrays(localArr, cloudArr) {
    if (typeof window.__DK_comunicacaoOperacaoMerge === "function") {
      return window.__DK_comunicacaoOperacaoMerge(localArr, cloudArr);
    }
    const byId = new Map();
    const push = (m) => {
      if (!m || typeof m !== "object" || !m.id) return;
      byId.set(m.id, m);
    };
    (Array.isArray(cloudArr) ? cloudArr : []).forEach(push);
    (Array.isArray(localArr) ? localArr : []).forEach(push);
    return Array.from(byId.values());
  }

  async function pushComunicacaoSupabaseBackground() {
    /* Porteiro: o POST da API já espelha no Supabase. */
    return false;
  }

  /** Push leve: uma ou todas as mensagens cliente↔operação. */
  async function pushComunicacaoMensagemNow(recOrArr) {
    const arr = Array.isArray(recOrArr) ? recOrArr.filter(Boolean) : recOrArr ? [recOrArr] : [];
    if (!arr.length) return pushComunicacaoSnapshotNow();
    const patch = { dk_comunicacao_operacao_v1: arr };
    const updatedAt = new Date().toISOString();
    let redisOk = false;
    let lastErr = null;
    for (let attempt = 0; attempt < 3 && !redisOk; attempt += 1) {
      const red = await pushRedundantSnapshotPayload(patch, updatedAt);
      redisOk = red.ok;
      lastErr = red.error || null;
      if (!redisOk && attempt < 2) {
        await new Promise((r) => window.setTimeout(r, 400 * (attempt + 1)));
      }
    }
    if (redisOk) {
      noteCloudPushTimestamp(updatedAt);
      void pushComunicacaoSupabaseBackground(arr, updatedAt);
      return { ok: true, supaOk: false, redisOk: true, count: arr.length, error: null };
    }
    const supaOk = await pushComunicacaoSupabaseBackground(arr, updatedAt);
    if (supaOk) noteCloudPushTimestamp(updatedAt);
    else console.warn("[DK comunicacao] push mensagem falhou", lastErr);
    return { ok: supaOk, supaOk, redisOk: false, count: arr.length, error: lastErr };
  }

  /** Push leve: só mensagens cliente↔operação (app cliente não envia snapshot gigante). */
  async function pushComunicacaoSnapshotNow() {
    const localArr = readLocalJsonArray("dk_comunicacao_operacao_v1");
    if (!localArr.length) return { ok: true, skipped: true, reason: "empty_local" };
    const patch = { dk_comunicacao_operacao_v1: localArr };
    const updatedAt = new Date().toISOString();
    let redisOk = false;
    for (let attempt = 0; attempt < 3 && !redisOk; attempt += 1) {
      const red = await pushRedundantSnapshotPayload(patch, updatedAt);
      redisOk = red.ok;
      if (!redisOk && attempt < 2) {
        await new Promise((r) => window.setTimeout(r, 350 * (attempt + 1)));
      }
    }
    if (redisOk) {
      noteCloudPushTimestamp(updatedAt);
      void pushComunicacaoSupabaseBackground(localArr, updatedAt);
      return { ok: true, supaOk: false, redisOk: true, count: localArr.length };
    }
    const supaOk = await pushComunicacaoSupabaseBackground(localArr, updatedAt);
    if (supaOk) noteCloudPushTimestamp(updatedAt);
    else console.warn("[DK comunicacao] push falhou — mensagem só neste telemóvel");
    return { ok: supaOk, supaOk, redisOk: false, count: localArr.length };
  }

  function comunicacaoStorageFingerprint(arr) {
    if (!Array.isArray(arr) || !arr.length) return "0";
    let maxTs = 0;
    let maxId = "";
    let unreadCliente = 0;
    for (const m of arr) {
      if (!m || typeof m !== "object") continue;
      const ts = Date.parse(m.criadoEm || "") || 0;
      if (ts >= maxTs) {
        maxTs = ts;
        maxId = String(m.id || "");
      }
      if (m.autor === "cliente" && !m.lidaOperacaoEm) unreadCliente += 1;
    }
    return `${arr.length}|${maxTs}|${maxId}|u${unreadCliente}`;
  }

  /** Portal com autoridade local: ainda assim traz mensagens novas da nuvem. */
  const COM_PULL_MIN_INTERVAL_MS = 20_000;
  let comPullLastAt = 0;

  async function pullComunicacaoOperacaoFromCloudMerge(opts) {
    const force = Boolean(opts && opts.force);
    const now = Date.now();
    if (!force && now - comPullLastAt < COM_PULL_MIN_INTERVAL_MS) {
      return { ok: true, skipped: true, reason: "throttled" };
    }
    comPullLastAt = now;
    let cloudArr = [];
    const redisRow = await fetchRedundantSnapshotPayload();
    if (Array.isArray(redisRow?.payload?.dk_comunicacao_operacao_v1)) {
      cloudArr = redisRow.payload.dk_comunicacao_operacao_v1;
    }
    const localArr = readLocalJsonArray("dk_comunicacao_operacao_v1");
    let mergedFromRedis = mergeComunicacaoOperacaoArrays(localArr, cloudArr);
    const fpLocal = comunicacaoStorageFingerprint(localArr);
    const fpRedisMerged = comunicacaoStorageFingerprint(mergedFromRedis);
    const redisTs = Date.parse(String(redisRow?.updated_at || "")) || 0;
    let lastPush = 0;
    try {
      lastPush = Date.parse(localStorage.getItem(DK_CLOUD_LAST_PUSH_AT_KEY) || "") || 0;
    } catch {
      lastPush = 0;
    }
    const redisFreshEnough = !redisTs || redisTs <= lastPush + 500;
    if (
      !force &&
      fpLocal === fpRedisMerged &&
      localArr.length === mergedFromRedis.length &&
      cloudArr.length > 0 &&
      redisFreshEnough
    ) {
      return { ok: true, unchanged: true, count: mergedFromRedis.length, source: "redis" };
    }
    try {
      const data = await withCloudTimeout(fetchCloudSnapshotPayload(), 8000, "cloud_snapshot_timeout");
      const mergedCloud = data?.payload?.dk_comunicacao_operacao_v1;
      if (Array.isArray(mergedCloud) && mergedCloud.length) {
        cloudArr = mergeComunicacaoOperacaoArrays(cloudArr, mergedCloud);
      }
    } catch (e) {
      console.warn("[DK comunicacao] pull cloud timeout — usando Redis", e?.message || e);
    }
    if (!Array.isArray(cloudArr) || !cloudArr.length) {
      return { ok: true, skipped: true, reason: "no_cloud_comunicacao" };
    }
    const merged = mergeComunicacaoOperacaoArrays(localArr, cloudArr);
    const fpMerged = comunicacaoStorageFingerprint(merged);
    if (fpLocal === fpMerged && localArr.length === merged.length) {
      return { ok: true, unchanged: true, count: merged.length };
    }
    suppressCloudHook = true;
    try {
      localStorage.setItem("dk_comunicacao_operacao_v1", JSON.stringify(merged));
    } finally {
      suppressCloudHook = false;
    }
    try {
      window.dispatchEvent(new CustomEvent("dk-comunicacao-operacao-changed"));
    } catch {
      /* ignore */
    }
    return { ok: true, applied: true, count: merged.length };
  }

  async function pullFinanceiroCeoKeysFromCloud() {
    if (typeof window.__DK_portalPullFinanceiroCeo === "function") {
      try {
        const ok = await window.__DK_portalPullFinanceiroCeo();
        if (ok) return { ok: true, source: "cadastro-financeiro-ceo" };
      } catch {
        /* cai no snapshot */
      }
    }
    const data = await fetchCloudSnapshotPayload();
    if (!data || !data.payload || !isMeaningfulCloudPayload(data.payload)) {
      return { ok: false, skipped: true, reason: "no_cloud_snapshot" };
    }
    const payload = data.payload;
    const pairs = [
      ["dk_financeiro_ceo_despesas_v1", mergeFinanceiroCeoDespesasArrays],
      ["dk_financeiro_despesas_v1", mergeFinanceiroDespesasArrays],
      ["dk_financeiro_ceo_fontes_v1", mergeFinanceiroCeoFontesArrays],
      ["dk_financeiro_ceo_cartoes_v1", mergeFinanceiroCeoCartoesArrays],
      ["dk_financeiro_ceo_situacao_pag_v1", mergeFinanceiroCeoSituacaoPagArrays],
    ];
    let changed = false;
    for (const [k, mergeFn] of pairs) {
      if (!Object.prototype.hasOwnProperty.call(payload, k)) continue;
      const cloudArr = Array.isArray(payload[k]) ? payload[k] : [];
      const localArr = readLocalJsonArray(k);
      const merged = mergeFn(localArr, cloudArr);
      if (JSON.stringify(merged) !== JSON.stringify(localArr)) {
        localStorage.setItem(k, JSON.stringify(merged));
        if (typeof window.__DK_invalidateCadastroParseCache === "function") {
          try {
            window.__DK_invalidateCadastroParseCache(k);
          } catch {
            /* ignore */
          }
        }
        changed = true;
      }
    }
    if (changed && typeof window.__DK_financeiroCeoRefreshDespesas === "function") {
      try {
        window.__DK_financeiroCeoRefreshDespesas();
      } catch {
        /* ignore */
      }
    }
    return { ok: true, applied: changed };
  }

  async function pullCadastroOperacionalFromCloud() {
    const data = await fetchCloudSnapshotPayload();
    if (!data || !data.payload || !isMeaningfulCloudPayload(data.payload)) {
      return { ok: false, skipped: true, reason: "no_cloud_snapshot" };
    }
    const payload = data.payload;
    const keys = [
      "dk_clientes_cadastro",
      "dk_portal_clientes_cadastro",
      "dk_veiculos_cadastro",
      "dk_portal_veiculos_cadastro",
      "dk_locacoes_cadastro",
      "dk_manutencoes_cadastro",
      "dk_manutencoes_rapidas_v1",
    ];
    let changed = false;
    suppressCloudHook = true;
    try {
      for (const k of keys) {
        if (!Object.prototype.hasOwnProperty.call(payload, k)) continue;
        const cloudArr = Array.isArray(payload[k]) ? payload[k] : [];
        const localArr = readLocalJsonArray(k);
        let merged;
        if (k === "dk_locacoes_cadastro") {
          // Oficial: o snapshot/default é a fonte canônica; não reanexa resíduos locais.
          merged =
            window.__DK_IS_DEMO_DEPLOY__ === true
              ? mergeLocacoesCadastroBeforePush(localArr, cloudArr)
              : fundirPagamentosLocaisAusentesNaNuvem(normalizeLocacoesContratoAtivoList(cloudArr));
        } else if (k === "dk_manutencoes_cadastro") {
          // Oficial: activos da nuvem mandam (todas as máquinas iguais na Oficina 7).
          if (window.__DK_IS_DEMO_DEPLOY__ !== true && cloudArr.length > 0) {
            merged =
              typeof window.__DK_mergeManutencoesCloudManda === "function"
                ? window.__DK_mergeManutencoesCloudManda(localArr, cloudArr)
                : typeof mergeCadastroHistoricoImutavel === "function"
                  ? mergeCadastroHistoricoImutavel(k, cloudArr, localArr)
                  : cloudArr;
          } else {
            merged =
              typeof mergeCadastroHistoricoImutavel === "function"
                ? mergeCadastroHistoricoImutavel(k, localArr, cloudArr)
                : localArr.length
                  ? localArr
                  : cloudArr;
          }
        } else if (typeof mergeCadastroHistoricoImutavel === "function") {
          merged = mergeCadastroHistoricoImutavel(k, localArr, cloudArr);
        } else {
          merged = localArr;
        }
        if (JSON.stringify(merged) === JSON.stringify(localArr)) continue;
        if (typeof saveCadastro === "function") {
          if (
            (k === "dk_locacoes_cadastro" || k === "dk_manutencoes_cadastro") &&
            window.__DK_IS_DEMO_DEPLOY__ !== true
          ) {
            saveCadastro(k, merged, { bypassImmutabilidadeCadastro: true, allowShrink: true });
          } else {
            saveCadastro(k, merged);
          }
        } else {
          localStorage.setItem(k, JSON.stringify(merged));
        }
        if (typeof window.__DK_invalidateCadastroParseCache === "function") {
          try {
            window.__DK_invalidateCadastroParseCache(k);
          } catch {
            /* ignore */
          }
        }
        changed = true;
      }
      const unified = unifyLocalClientesCadastroKeys();
      const cloudCli = [
        ...(Array.isArray(payload.dk_clientes_cadastro) ? payload.dk_clientes_cadastro : []),
        ...(Array.isArray(payload.dk_portal_clientes_cadastro) ? payload.dk_portal_clientes_cadastro : []),
      ];
      if (countClientesCpfUnicos(unified) > countClientesCpfUnicos(cloudCli)) {
        changed = true;
      }
    } finally {
      suppressCloudHook = false;
    }
    enviarPagamentosReanexadosSeHouver();
    await mesclarFilaLancamentosNoPc();
    if (typeof window.__DK_portalPurgarClientesExcluidosLocal === "function") {
      try {
        window.__DK_portalPurgarClientesExcluidosLocal();
      } catch {
        /* ignore */
      }
    }
    if (typeof window.__DK_refreshOperacaoClienteTotalCadastrados === "function") {
      try {
        window.__DK_refreshOperacaoClienteTotalCadastrados();
      } catch {
        /* ignore */
      }
    }
    if (changed) {
      try {
        window.dispatchEvent(new CustomEvent("dk-locacoes-synced"));
      } catch {
        /* ignore */
      }
      if (typeof window.__DK_refreshOperacaoClienteCodigoEditavel === "function") {
        try {
          window.__DK_refreshOperacaoClienteCodigoEditavel();
        } catch {
          /* ignore */
        }
      }
      if (typeof window.__DK_portalRefreshOperacaoLocal === "function") {
        try {
          window.__DK_portalRefreshOperacaoLocal();
        } catch {
          /* ignore */
        }
      }
    }
    noteCloudPullAppliedTimestamp(data.updated_at);
    void refreshLocacoesIntegrityAlert({ force: true });
    return { ok: true, applied: changed };
  }

  async function pullAppendOnlyKeysFromCloud() {
    const com = await pullComunicacaoOperacaoFromCloudMerge();
    const fin = await pullFinanceiroCeoKeysFromCloud();
    const cad = await pullCadastroOperacionalFromCloud();
    if (typeof window.__DK_portalSyncManutencoesRapidas === "function") {
      try {
        await window.__DK_portalSyncManutencoesRapidas();
      } catch {
        /* ignore */
      }
    }
    return { ...com, financeiro: fin, cadastro: cad };
  }

  function preserveCloudCadastrosWhenLocalEmpty(localPayload, cloudPayload) {
    if (!cloudPayload || typeof cloudPayload !== "object") return localPayload;
    if (window.__DK_IS_DEMO_DEPLOY__ !== true) return localPayload;
    const out = { ...localPayload };
    for (const k of DK_IMMUTABLE_CADASTRO_KEYS) {
      const localArr = Array.isArray(out[k]) ? out[k] : [];
      const cloudArr = Array.isArray(cloudPayload[k]) ? cloudPayload[k] : [];
      if (localArr.length === 0 && cloudArr.length > 0) out[k] = cloudArr;
    }
    return out;
  }

  /** Demo: arrays vazios no local não entram no POST (evita merge na API apagar a nuvem). */
  function omitEmptyDemoCadastroKeysForPush(payload) {
    if (window.__DK_IS_DEMO_DEPLOY__ !== true || !payload || typeof payload !== "object") return payload;
    const out = { ...payload };
    for (const k of DK_IMMUTABLE_CADASTRO_KEYS) {
      if (Array.isArray(out[k]) && out[k].length === 0) delete out[k];
    }
    return out;
  }

  function parseDepositForPush(raw) {
    if (!raw) return { crlv: [], contrato: [], multa: [] };
    if (typeof raw === "string") {
      try {
        const p = JSON.parse(raw);
        return p && typeof p === "object" ? p : { crlv: [], contrato: [], multa: [] };
      } catch {
        return { crlv: [], contrato: [], multa: [] };
      }
    }
    return raw && typeof raw === "object" ? raw : { crlv: [], contrato: [], multa: [] };
  }

  function depositoStatsForPush(dep) {
    const p = parseDepositForPush(dep);
    let total = 0;
    let visible = 0;
    let tombstones = 0;
    for (const cat of ["crlv", "contrato", "multa"]) {
      for (const e of p[cat] || []) {
        if (!e?.id) continue;
        total += 1;
        if (e.excluido === true) tombstones += 1;
        else visible += 1;
      }
    }
    return { total, visible, tombstones };
  }

  /** Fase 3: push nunca apaga tombstones nem encolhe o catálogo da nuvem. */
  function applyDepositPushGuard(payload, cloudPayload) {
    if (!payload || typeof payload !== "object") return payload;
    const out = { ...payload };
    const mergeFn =
      typeof window.__DK_documentosMergeDeposit === "function"
        ? window.__DK_documentosMergeDeposit
        : null;
    const cloudDep = cloudPayload?.dk_documentos_deposito_v1;
    const localDep = out.dk_documentos_deposito_v1;
    if (!cloudDep && !localDep) return out;
    if (mergeFn) {
      out.dk_documentos_deposito_v1 = mergeFn(localDep, cloudDep);
      return out;
    }
    const lc = depositoStatsForPush(localDep);
    const cc = depositoStatsForPush(cloudDep);
    if (cc.total > lc.total || cc.tombstones > lc.tombstones) {
      out.dk_documentos_deposito_v1 = cloudDep;
    }
    return out;
  }

  /** Local sem depósito não envia chave vazia que substituiria a nuvem. */
  function omitEmptyDepositForPush(payload, cloudPayload) {
    if (!payload || typeof payload !== "object" || !cloudPayload?.dk_documentos_deposito_v1) {
      return payload;
    }
    const lc = depositoStatsForPush(payload.dk_documentos_deposito_v1);
    const cc = depositoStatsForPush(cloudPayload.dk_documentos_deposito_v1);
    const out = { ...payload };
    if (lc.total === 0 && cc.total > 0) {
      delete out.dk_documentos_deposito_v1;
    }
    return out;
  }

  function scheduleDepositoSyncAfterCloudPull(reason) {
    if (isClienteAppPage()) return;
    if (typeof window.__DK_documentosSyncBidireccional !== "function") return;
    void window.__DK_documentosSyncBidireccional().then((r) => {
      if (!r || r.skipped) return;
      if (r.baixados > 0 || r.enviados > 0) {
        try {
          window.dispatchEvent(new CustomEvent("dk-documentos-synced", { detail: { reason, ...r } }));
        } catch {
          /* ignore */
        }
      }
      const el = document.getElementById("documentosSyncStatus");
      if (el && typeof window.__DK_documentosSyncStatusResumo === "function") {
        el.textContent = window.__DK_documentosSyncStatusResumo(r);
      }
    });
  }

  function listaSemSenhaDisco(list) {
    if (typeof window.__DK_copiaListaSemSenha === "function") return window.__DK_copiaListaSemSenha(list);
    if (!Array.isArray(list)) return list;
    return list.map((row) => {
      if (!row || typeof row !== "object") return row;
      if (!Object.prototype.hasOwnProperty.call(row, "senha") && !Object.prototype.hasOwnProperty.call(row, "senhaHash")) {
        return row;
      }
      const copy = { ...row };
      delete copy.senha;
      delete copy.senhaHash;
      return copy;
    });
  }

  function anexarSenhaDaMemoria(payload) {
    if (!payload || typeof payload !== "object") return payload;
    const porCpf = (list) => {
      const map = new Map();
      (Array.isArray(list) ? list : []).forEach((row) => {
        if (!row || typeof row !== "object") return;
        const cpf = String(row.cpf || "").replace(/\D/g, "").slice(0, 11);
        const senha = String(row.senha || "").trim();
        const senhaHash = String(row.senhaHash || "").trim();
        if (cpf.length === 11 && (senha || senhaHash)) map.set(cpf, { senha, senhaHash });
      });
      return map;
    };
    const aplicar = (key, list) => {
      const mem = porCpf(list);
      if (!mem.size || !Array.isArray(payload[key])) return;
      payload[key] = payload[key].map((row) => {
        if (!row || typeof row !== "object") return row;
        const cpf = String(row.cpf || "").replace(/\D/g, "").slice(0, 11);
        const cred = mem.get(cpf);
        if (!cred) return row;
        const next = { ...row };
        if (cred.senha) next.senha = cred.senha;
        if (cred.senhaHash) next.senhaHash = cred.senhaHash;
        return next;
      });
    };
    try {
      if (typeof funcionariosAccess !== "undefined") aplicar("dk_funcionarios_access", funcionariosAccess);
    } catch {
      /* ignore */
    }
    try {
      if (typeof loadCadastro === "function") {
        aplicar("dk_clientes_cadastro", loadCadastro("dk_clientes_cadastro"));
        aplicar("dk_portal_clientes_cadastro", loadCadastro("dk_portal_clientes_cadastro"));
      }
    } catch {
      /* ignore */
    }
    return payload;
  }

  async function upsertSnapshotRow(showUserMessages, opts) {
    if (cloudSyncIsHalted()) return { ok: false, error: "session_revoked" };
    if (!hasUsableCloudToken()) {
      markCloudLocalOnly();
      return { ok: false, error: "unauthorized", skipped: true };
    }
    const forceReplace = Boolean(opts && opts.replace);
    const fullReplaceComprovantes = Boolean(opts && opts.fullReplaceComprovantes);
    let payload = collectPayloadFromLocalStorage();
    if (
      typeof window.__DK_isCadastroManualPortalMode === "function" &&
      window.__DK_isCadastroManualPortalMode()
    ) {
      payload.dk_cadastro_manual_portal_v1 = true;
    }
    if (
      typeof window.__DK_comprovantesClientePayloadParaNuvem === "function" &&
      payload.dk_comprovantes_cliente_pendentes
    ) {
      try {
        payload.dk_comprovantes_cliente_pendentes = await window.__DK_comprovantesClientePayloadParaNuvem(
          payload.dk_comprovantes_cliente_pendentes
        );
      } catch (e) {
        console.warn("[DK cloud] hydrate comprovantes para nuvem", e);
      }
    }
    /* POST envia só o estado local. GET+persist aqui criava o ciclo
       GET → grava localStorage → hook → POST → GET. O servidor já une (neverLose). */
    payload = preserveCloudCadastrosWhenLocalEmpty(payload, null);
    payload = applyDepositPushGuard(payload, null);
    payload = omitEmptyDepositForPush(payload, null);
    payload =
      window.__DK_IS_DEMO_DEPLOY__ === true
        ? hydrateLocacoesCadastroPagamentosParaNuvem(payload)
        : typeof window.__DK_sanitizeCloudPayloadLancamentosOficial === "function"
          ? window.__DK_sanitizeCloudPayloadLancamentosOficial(payload)
          : payload;
    payload = omitEmptyDemoCadastroKeysForPush(payload);
    if (payload.dk_patrimonio_crlv_v1) {
      payload.dk_patrimonio_crlv_v1 = normalizePatrimonioPayloadForSync(
        payload.dk_patrimonio_crlv_v1,
        payload.dk_patrimonio_fotos_excluidas_v1
      );
      payload.dk_patrimonio_fotos_excluidas_v1 =
        payload.dk_patrimonio_crlv_v1.fotosCapturasExcluidas || [];
    }
    payload = anexarSenhaDaMemoria(payload);
    const updatedAt = new Date().toISOString();
    let supaOk = false;
    let redisOk = false;
    let supaErr = "";
    let redisErr = "";

    const fp = fingerprintCloudPayload(payload);
    const forceSend = Boolean(opts && opts.force);
    if (fp && fp === lastPushedFingerprint && !forceReplace && !forceSend && !(opts && opts.pacote === "dia")) {
      return { ok: true, skipped: true, reason: "unchanged", supaOk: true, redisOk: true, source: "unchanged" };
    }
    let ficheirosDia = [];
    let payloadEnvio = payload;
    if (opts && opts.pacote === "dia" && opts.dia && window.__DK_pacotes) {
      const extraido = window.__DK_pacotes.extrairPacoteDia(payload, opts.dia);
      payloadEnvio = extraido.payload;
      ficheirosDia = extraido.ficheiros || [];
    }

    const red = await pushRedundantSnapshotPayload(payloadEnvio, updatedAt, {
      replace: forceReplace,
      fullReplaceComprovantes,
      confirm: opts && opts.confirm ? opts.confirm : undefined,
      operador: showUserMessages === true,
      pacote: opts && opts.pacote === "dia" ? "dia" : undefined,
      dia: opts && opts.pacote === "dia" ? opts.dia : undefined,
    });
    supaOk = red.success === true && Boolean(red.supabase && red.supabase.ok);
    redisOk = red.redisOk === true;
    if (!supaOk) supaErr = String(red.error || (red.supabase && red.supabase.reason) || "supabase_falhou");
    if (supaOk && !redisOk) redisErr = "cache_indisponivel";

    updateSupabaseStatusBanner(supaOk || redisOk, redisOk ? "" : supaErr);

    if (!supaOk && !redisOk) {
      const msg = formatPushResultMessage(supaOk, redisOk, supaErr, redisErr);
      if (showUserMessages) setMsg(msg.text, msg.tone);
      return { ok: false, success: false, error: new Error(msg.text), supaOk, redisOk };
    }

    noteCloudPushTimestamp(updatedAt);
    void refreshLocacoesIntegrityAlert({ force: true });
    if (fp) lastPushedFingerprint = fp;
    const msg = formatPushResultMessage(supaOk, redisOk, supaErr, redisErr);
    if (showUserMessages) setMsg(msg.text, msg.tone);
    return {
      ok: true,
      success: true,
      updatedAt,
      revision: cloudBaseRevision,
      supaOk,
      redisOk,
      confirmed: red.confirmed,
      source: supaOk ? "supabase" : "redis",
      ficheiros: ficheirosDia,
    };
  }

  async function pushSnapshotQuiet(opts) {
    const r = await upsertSnapshotRow(false, opts);
    if (!r.ok || r.success !== true) return { ...r, ok: false, success: false };
    if (r.supaOk && r.redisOk) {
      setMsg("Nuvem actualizada (Supabase).", "ok");
      return r;
    }
    if (r.supaOk && !r.redisOk) {
      setMsg("Nuvem actualizada (Supabase; cópia Redis indisponível).", "muted");
      return r;
    }
    if (r.redisOk && !r.supaOk) {
      setMsg("Enviado para a nuvem. No outro computador clique em Carregar da nuvem.", "ok");
      return r;
    }
    return { ...r, ok: false, success: false };
  }

  /** Cancela o debounce do hook e envia o snapshot já (útil após ações explícitas «Guardar»). */
  const DK_PACOTES_BASE_KEY = "dk_pacotes_base_v1";

  function marcarBasePacotes() {
    try {
      localStorage.setItem(DK_PACOTES_BASE_KEY, "1");
    } catch {
      /* ignore */
    }
  }

  function basePacotesPronta() {
    try {
      return localStorage.getItem(DK_PACOTES_BASE_KEY) === "1" && window.__DK_pacotes;
    } catch {
      return false;
    }
  }

  async function enviarFicheiroDireto(chave, registro) {
    if (!chave || !registro) return { ok: false };
    const headers = typeof window.__DK_portalApiHeaders === "function" ? window.__DK_portalApiHeaders() : {};
    const r = await fetch("/api/dk-cloud-snapshot?nocache=" + Date.now(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({
        pacote: "ficheiro",
        chave,
        registro,
        payload: {},
        updated_at: new Date().toISOString(),
        base_revision: cloudBaseRevision,
      }),
    });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok && data && data.success === true, data };
  }

  async function puxarPacoteDoDia(dia) {
    const ymd = String(dia || (window.__DK_pacotes && window.__DK_pacotes.hojeYmd()) || "");
    if (!ymd || !window.__DK_pacotes) return { ok: false, reason: "sem_pacote" };
    const row = await fetchRedundantSnapshotPayload({ pacote: "dia", dia: ymd, fresh: true });
    if (!row || !row.payload) return { ok: false, reason: "sem_dia" };
    const local = collectPayloadFromLocalStorage();
    const merged = window.__DK_pacotes.fundirPacoteDia(local, ymd, row.payload);
    suppressCloudHook = true;
    try {
      Object.keys(row.payload).forEach((chave) => {
        if (merged[chave] == null) return;
        localStorage.setItem(chave, JSON.stringify(merged[chave]));
      });
    } finally {
      suppressCloudHook = false;
    }
    return { ok: true, applied: true, pacote: "dia", dia: ymd, source: row.source || "cloud" };
  }

  async function pushCloudSnapshotNow(opts) {
    if (!(opts && opts.manual)) {
      return { ok: true, skipped: true, reason: "manual_only" };
    }
    /* Rede interna: salvar no APP = upload ao servidor local (não à nuvem). */
    if (DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true) {
      return pushCadastrosRedeInterna(opts);
    }
    if (cloudSyncIsHalted()) return { ok: false, skipped: true, reason: "cloud_halted" };
    if (!hasUsableCloudToken()) {
      markCloudLocalOnly();
      return { ok: false, skipped: true, reason: "unauthorized" };
    }
    presencaAoSincronizarNuvem();
    if (typeof window.__DK_portalAndroidSomenteLeitura === "function" && window.__DK_portalAndroidSomenteLeitura()) {
      return { ok: true, skipped: true, reason: "android_somente_leitura" };
    }
    if (window.__DK_IS_OFFLINE_MODE__ === true && !(opts && opts.force)) {
      if (typeof window.__DK_offlineOnLocalChange === "function") {
        window.__DK_offlineOnLocalChange();
      }
      return { ok: true, skipped: true, reason: "offline_mode" };
    }
    if (window.__DK_IS_DEMO_DEPLOY__ === true && !(opts && opts.force)) {
      if (typeof loadCadastro === "function") {
        const c = (loadCadastro("dk_clientes_cadastro") || []).length;
        const v = (loadCadastro("dk_veiculos_cadastro") || []).length;
        if (c === 0 && v === 0) {
          return { ok: true, skipped: true, reason: "demo_empty_clientes_veiculos_no_push" };
        }
      }
    }
    clearTimeout(cloudPushTimer);
    cloudPushTimer = null;
    const temBase = basePacotesPronta();
    const dia = temBase ? window.__DK_pacotes.hojeYmd() : "";
    const optsEnvio = temBase ? { ...opts, pacote: "dia", dia } : { ...opts, pacote: "completo" };
    const enviado = await runTrackedCloudPush(() => pushSnapshotQuiet(optsEnvio), "pushCloudSnapshotNow");
    if (!temBase && enviado && enviado.ok !== false && (enviado.success === true || enviado.skipped === true)) {
      marcarBasePacotes();
    }
    if (temBase && enviado && enviado.ok && Array.isArray(enviado.ficheiros)) {
      for (let i = 0; i < enviado.ficheiros.length; i += 1) {
        const f = enviado.ficheiros[i];
        try {
          await enviarFicheiroDireto(f.chave, f.registro);
        } catch (e) {
          console.warn("[DK pacotes] ficheiro", e);
        }
      }
    }
    if (enviado && enviado.ok !== false && (enviado.success === true || enviado.skipped === true)) {
      /* Salvar confirmado na nuvem → sobe para a VM do operador e redistribui. */
      if (typeof window.__DK_vmAposSalvar === "function") {
        window.__DK_vmAposSalvar();
      } else if (typeof window.__DK_vmSincronizarPc === "function") {
        window.__DK_vmSincronizarPc().catch((e) => console.warn("[DK VM] sync PC→clone", e));
      }
    }
    return enviado;
  }

  try {
    window.__DK_pushCloudSnapshotNow = pushCloudSnapshotNow;
    window.__DK_hydrateCadastrosRedeInterna = hydrateCadastrosRedeInterna;
    window.__DK_pushCadastrosRedeInterna = pushCadastrosRedeInterna;
    window.__DK_baixarPacoteDia = puxarPacoteDoDia;
    window.__DK_enviarFicheiro = enviarFicheiroDireto;
    window.__DK_baixarFicheiro = async (chave, id) => {
      const row = await fetchRedundantSnapshotPayload({
        pacote: "ficheiro",
        chave: String(chave || ""),
        id: String(id || ""),
        fresh: true,
      });
      const registro = row && row.payload ? row.payload.registro : null;
      return registro || null;
    };
    window.__DK_awaitAutoCloudPushConfirmed = awaitAutoCloudPushConfirmed;
    window.__DK_runWithoutCloudPush = runWithoutCloudPush;
  } catch {
    /* ignore */
  }

  /**
   * Lê o snapshot na nuvem e aplica ao localStorage (merge nos cadastros imutáveis) sem recarregar a página.
   * Usado ao mudar de ecrã na Operação; não substitui «Carregar da nuvem» (que pede confirmação e dá F5).
   */
  function trimLocalLocacoesToClienteCpf() {
    const cpf = clienteAppSessaoCpf();
    if (!cpf || !isClienteAppPage()) return false;
    const arr = readLocalJsonArray("dk_locacoes_cadastro");
    if (!arr.length) return false;
    const proto = clienteAppSessaoProto();
    const kept = arr.filter((l) => {
      const c = String(l?.cpf || "")
        .replace(/\D/g, "")
        .slice(0, 11);
      if (c === cpf) return true;
      const nc = String(l?.numeroContrato || l?.protocolo || "").replace(/\D/g, "");
      if (proto && nc === proto) return true;
      return false;
    });
    if (kept.length === arr.length) return false;
    localStorage.setItem("dk_locacoes_cadastro", JSON.stringify(kept));
    return true;
  }

  /**
   * App cliente: pull leve — só locação/comunicação/notificações do CPF logado (evita travar com frota demo).
   */
  async function pullClienteCloudSnapshotLight(opts) {
    const force = Boolean(opts && opts.force);
    const cpf = clienteAppSessaoCpf();
    if (!cpf) return { ok: true, skipped: true, reason: "no_sessao" };
    trimLocalLocacoesToClienteCpf();
    const data = await fetchCloudSnapshotPayload();
    if (!data?.payload) return { ok: false, skipped: true, reason: "no_cloud_snapshot" };
    const filtered = filterCloudPayloadForClienteApp(data.payload, cpf);
    const mini = {};
    for (const k of CLIENTE_CLOUD_PULL_KEYS) {
      if (Object.prototype.hasOwnProperty.call(filtered, k)) mini[k] = filtered[k];
    }
    if (!Object.keys(mini).length) return { ok: true, skipped: true, reason: "empty_filtered" };
    suppressCloudHook = true;
    try {
      applyPayloadToLocalStorage(mini, { replace: false, lightSanitize: true });
      sanitizeLocacaoDocumentosLocalStorage();
      trimLocalLocacoesToClienteCpf();
    } finally {
      suppressCloudHook = false;
    }
    try {
      window.dispatchEvent(new CustomEvent("dk-comunicacao-operacao-changed"));
    } catch {
      /* ignore */
    }
    try {
      window.dispatchEvent(new CustomEvent("dk-locacoes-synced"));
    } catch {
      /* ignore */
    }
    return { ok: true, applied: true, source: data.source || "cloud" };
  }

  function syncConsultaKeysFromCloudPayload(cloudPayload) {
    if (!cloudPayload || typeof cloudPayload !== "object") return false;
    let changed = false;
    for (const k of DK_CONSULTA_SYNC_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(cloudPayload, k)) continue;
      const next = Array.isArray(cloudPayload[k]) ? cloudPayload[k] : [];
      const cur = readLocalJsonArray(k);
      if (JSON.stringify(cur) !== JSON.stringify(next)) {
        const prevHook = suppressCloudHook;
        suppressCloudHook = true;
        try {
          if (typeof saveCadastro === "function") {
            saveCadastro(k, next, { bypassImmutabilidadeCadastro: true });
          } else {
            localStorage.setItem(k, JSON.stringify(next));
          }
        } finally {
          suppressCloudHook = prevHook;
        }
        changed = true;
      }
    }
    return changed;
  }

  async function pullConsultaKeysFromCloud() {
    const data = await fetchCloudSnapshotPayload();
    if (!data?.payload) return { ok: false, skipped: true, reason: "no_cloud_snapshot" };
    const changed = syncConsultaKeysFromCloudPayload(data.payload);
    return { ok: true, changed, source: data.source || "cloud" };
  }

  function dkBgLeituraInterativa() {
    if (typeof window.__DK_bgLeituraInterativa === "function") return window.__DK_bgLeituraInterativa() === true;
    return Boolean(window.__DK_BG_READ_STATE && window.__DK_BG_READ_STATE.interactiveReads > 0);
  }

  function presencaAoSincronizarNuvem() {
    try {
      if (typeof window.__DK_portalPresencaAoSincronizar === "function") {
        window.__DK_portalPresencaAoSincronizar();
      }
    } catch {
      /* ignore */
    }
  }

  async function pullCloudSnapshotSilentMerge(opts) {
    if (opts && opts.automatico && dkBgLeituraInterativa()) {
      return { ok: true, skipped: true, reason: "leitura_interativa" };
    }
    if (!isClienteAppPage()) presencaAoSincronizarNuvem();
    const modoRedeInterna = DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true;
    /* Rede interna: NÃO meter o JSON de 7MB no localStorage (quota ~5MB). Só cadastros. */
    if (modoRedeInterna) {
      return hydrateCadastrosRedeInterna(opts);
    }
    if (basePacotesPronta() && !(opts && opts.completo) && !modoRedeInterna) {
      try {
        return await puxarPacoteDoDia(window.__DK_pacotes.hojeYmd());
      } catch (e) {
        console.warn("[DK pacotes] download do dia", e);
        return { ok: false, error: e, pacote: "dia" };
      }
    }
    const force = Boolean(opts && opts.force) || modoRedeInterna;
    const bypassLocalAuthority = Boolean(opts && opts.bypassLocalAuthority) || modoRedeInterna;
    const replaceLocal = Boolean(opts && opts.replaceLocal) || modoRedeInterna;
    const clientePage = isClienteAppPage();
    if (clientePage) {
      return pullClienteCloudSnapshotLight(opts);
    }
    const data = await fetchCloudSnapshotPayload(force ? { fresh: true } : undefined);
    const consultaSync = data?.payload
      ? { ok: true, changed: syncConsultaKeysFromCloudPayload(data.payload), source: data.source || "cloud" }
      : { ok: false, skipped: true, reason: "no_cloud_snapshot" };
    if (isLocalDataAuthorityActive() && !clientePage && !bypassLocalAuthority) {
      const com = await pullAppendOnlyKeysFromCloud();
      return { ...com, consultaSync };
    }
    if (!data || !data.payload || !isMeaningfulCloudPayload(data.payload)) {
      return { ok: false, skipped: true, reason: "no_cloud_snapshot" };
    }
    let mergeNeeded = cloudPullWouldChangeAnything(data.payload);
    if (!force && !isCloudSnapshotNewerThanLocal(data.updated_at) && !mergeNeeded) {
      return { ok: true, skipped: true, reason: "cloud_not_newer" };
    }
    if (!mergeNeeded && !replaceLocal) {
      noteCloudPullAppliedTimestamp(data.updated_at);
      return { ok: true, unchanged: true, revision: String(data.updated_at || data.revision || "") };
    }
    suppressCloudHook = true;
    try {
      applyPayloadToLocalStorage(data.payload, {
        replace: replaceLocal,
        lightSanitize: !modoRedeInterna,
      });
    } finally {
      suppressCloudHook = false;
    }
    enviarPagamentosReanexadosSeHouver();
    await mesclarFilaLancamentosNoPc();
    if (typeof window.__DK_comprovantesClienteInvalidateCache === "function") {
      window.__DK_comprovantesClienteInvalidateCache();
    }
    try {
      window.dispatchEvent(new CustomEvent("dk-comprovantes-synced"));
    } catch {
      /* ignore */
    }
    try {
      window.dispatchEvent(new CustomEvent("dk-comunicacao-operacao-changed"));
    } catch {
      /* ignore */
    }
    try {
      window.dispatchEvent(new CustomEvent("dk-documentos-synced"));
    } catch {
      /* ignore */
    }
    if (!clientePage) {
      scheduleDepositoSyncAfterCloudPull("pull");
    }
    noteCloudPullAppliedTimestamp(data.updated_at);
    try {
      window.dispatchEvent(new CustomEvent("dk-locacoes-synced"));
    } catch {
      /* ignore */
    }
    if (
      !clientePage &&
      typeof window.__DK_comprovantesClienteRepararHistorico === "function"
    ) {
      void Promise.resolve(window.__DK_comprovantesClienteRepararHistorico());
    }
    if (
      !clientePage &&
      typeof window.__DK_comprovantesClienteProcessarFilaAutomatica === "function"
    ) {
      void window.__DK_comprovantesClienteProcessarFilaAutomatica().then(() => {
        if (typeof window.__DK_comprovantesClienteRepararHistorico === "function") {
          void Promise.resolve(window.__DK_comprovantesClienteRepararHistorico());
        }
        if (typeof window.__DK_refreshComprovantesClienteLista === "function") {
          void window.__DK_refreshComprovantesClienteLista();
        }
      });
    }
    try {
      window.dispatchEvent(new CustomEvent("dk-cloud-snapshot-applied"));
    } catch {
      /* ignore */
    }
    return {
      ok: true,
      applied: true,
      source: data.source || "cloud",
      revision: String(data.updated_at || data.revision || ""),
    };
  }

  const DK_SYNC_REVISAO_PAGAMENTOS_KEY = "dk_sync_revisao_pagamentos_v1";

  function lerRevisaoPagamentosLocal() {
    try {
      return String(localStorage.getItem(DK_SYNC_REVISAO_PAGAMENTOS_KEY) || "").trim();
    } catch {
      return "";
    }
  }

  function gravarRevisaoPagamentosLocal(id) {
    const rev = String(id || "").trim();
    if (!rev) return;
    try {
      localStorage.setItem(DK_SYNC_REVISAO_PAGAMENTOS_KEY, rev);
    } catch {
      /* ignore */
    }
  }

  /** Revisão do servidor (rede interna) ou da nuvem (site online). */
  async function lerRevisaoSyncNuvem() {
    /* Intranet: só meta leve do servidor local — sem timeout à nuvem. */
    if (DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true) {
      try {
        const meta = await lerMetaServidorLocal();
        const rev = meta && (meta.revision || meta.updated_at) ? String(meta.revision || meta.updated_at).trim() : "";
        if (rev) {
          try {
            window.__DK_CLOUD_REVISION = rev;
          } catch {
            /* ignore */
          }
        }
        return rev;
      } catch {
        return "";
      }
    }
    if (cloudSyncIsHalted() || !hasUsableCloudToken()) return "";
    const urls = resolveRedundantSnapshotApiUrls();
    for (let i = 0; i < urls.length; i += 1) {
      try {
        const base = urls[i];
        const join = base.includes("?") ? "&" : "?";
        const res = await fetchWithCloudTimeout(
          base + join + "meta=1&nocache=" + Date.now(),
          { method: "GET", headers: dkCloudGetHeaders() },
          8000
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || (data?.success !== true && data?.ok !== true)) continue;
        const rev = String(data.revision || data.updated_at || "").trim();
        if (rev) {
          try {
            window.__DK_CLOUD_REVISION = rev;
          } catch {
            /* ignore */
          }
          return rev;
        }
      } catch {
        /* tenta a próxima origem */
      }
    }
    return "";
  }

  /**
   * Download da nuvem ao trocar de ecrã na Operação (ex.: cliente → veículo).
   * Neste PC: só após o upload automático (se houver) terminar com sucesso —
   * evita carregar snapshot antigo por cima do lançamento ainda a subir.
   * O ID (data e hora) da nuvem é comparado com o deste computador. Se mudou,
   * baixa o cadastro inteiro e une os pagamentos pela alteração mais recente.
   */
  async function pullFromCloudOnScreenChangeCore() {
    /* Rede interna: mudar de tela = listas leves do servidor (rápido). Sem snapshot 7MB. */
    if (DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true) {
      if (dkBgLeituraInterativa()) return { ok: true, skipped: true, reason: "leitura_interativa" };
      const revNuvem = await lerRevisaoSyncNuvem();
      const revLocal = lerRevisaoPagamentosLocal();
      if (revNuvem && revLocal && revNuvem === revLocal) {
        const vei = lerListaLocalCadastro("dk_veiculos_cadastro").length;
        if (vei > 0) return { ok: true, unchanged: true, revision: revNuvem, mesmaRevisao: true };
      }
      const leve = await puxarListasLevesServidorLocal({ silent: true });
      const aplicada = String((leve && leve.revision) || revNuvem || "").trim();
      if (leve && leve.ok !== false && aplicada) gravarRevisaoPagamentosLocal(aplicada);
      return leve;
    }
    presencaAoSincronizarNuvem();
    const gate = await Promise.race([
      awaitAutoCloudPushConfirmed(),
      new Promise((resolve) => setTimeout(() => resolve({ ok: true, reason: "download_nao_espera_envio" }), 800)),
    ]);
    if (!gate.ok && gate.reason === "lancamento_em_envio") {
      console.warn("[DK cloud] download adiado: lançamento ainda a subir", gate.reason);
      return { ok: false, reason: "await_push_failed", skipped: true };
    }
    if (!gate.ok) {
      console.warn("[DK cloud] a tela baixa mesmo com um envio ainda pendente", gate.reason);
    }
    if (dkBgLeituraInterativa()) return { ok: true, skipped: true, reason: "leitura_interativa" };
    let cadastroFalhou = false;
    const cadastro =
      typeof window.__DK_portalPullCadastroFromCloud === "function"
        ? Promise.resolve(window.__DK_portalPullCadastroFromCloud()).catch((e) => {
            cadastroFalhou = true;
            console.warn("[DK cloud] pull cadastro API ao mudar ecrã", e);
            return { ok: false, error: e };
          })
        : Promise.resolve({ ok: true, skipped: true });
    const revNuvem = await lerRevisaoSyncNuvem();
    const revLocal = lerRevisaoPagamentosLocal();
    if (revNuvem && revLocal && revNuvem === revLocal) {
      await Promise.race([cadastro, new Promise((resolve) => setTimeout(resolve, 4000))]);
      return { ok: true, unchanged: true, revision: revNuvem, mesmaRevisao: true };
    }
    if (dkBgLeituraInterativa()) return { ok: true, skipped: true, reason: "leitura_interativa" };
    let snapshot = null;
    try {
      snapshot = await pullCloudSnapshotSilentMerge({
        force: true,
        bypassLocalAuthority: true,
        completo: true,
        automatico: true,
      });
    } catch (e) {
      console.warn("[DK cloud] snapshot ao mudar ecrã", e);
      snapshot = { ok: false, error: e, reason: "snapshot_erro" };
    }
    const aplicada = String((snapshot && snapshot.revision) || revNuvem || "").trim();
    if (snapshot && snapshot.ok !== false && aplicada) gravarRevisaoPagamentosLocal(aplicada);
    await Promise.race([cadastro, new Promise((resolve) => setTimeout(resolve, 4000))]);
    /* Cutover PG: clientes/veículos/locação oficiais não dependem do snapshot legado.
       Não bloquear a Operação com «não foi possível receber a nuvem» se a API PG respondeu
       ou se o snapshot só foi skipped. */
    if (snapshot && snapshot.ok !== false) return snapshot;
    const pgOficial =
      window.__DK_CLIENTES_PG === true ||
      window.__DK_LOCACAO_PG === true ||
      window.__DK_VEICULOS_PG === true ||
      typeof window.__DK_locacaoSalvarConfirmada === "function";
    if (snapshot && snapshot.skipped) {
      return { ok: true, skipped: true, reason: snapshot.reason || "snapshot_skipped", warning: true };
    }
    if (pgOficial && !cadastroFalhou) {
      return {
        ok: true,
        degraded: true,
        reason: (snapshot && snapshot.reason) || "snapshot_legado",
        revision: aplicada || revLocal || "",
      };
    }
    return snapshot || { ok: false, reason: "snapshot_erro" };
  }

  function pullFromCloudOnScreenChangeAgora() {
    if (cloudSyncIsHalted()) return Promise.resolve({ ok: false, reason: "session_revoked" });
    if (window.__DK_BG_READ_STATE && window.__DK_BG_READ_STATE.interactiveReads > 0) {
      return Promise.resolve({ ok: true, skipped: true, reason: "leitura_interativa" });
    }
    const now = Date.now();
    void SCREEN_PULL_MIN_INTERVAL_MS;
    if (screenPullInFlight) {
      return Promise.resolve({ ok: true, skipped: true, reason: "pull_em_curso" });
    }
    const segurouPull = typeof window.__DK_bgTentarPull === "function";
    if (segurouPull && !window.__DK_bgTentarPull()) {
      return Promise.resolve({ ok: true, skipped: true, reason: "pull_em_curso" });
    }
    screenPullLastAt = now;
    screenPullInFlight = pullFromCloudOnScreenChangeCore()
      .catch((e) => {
        console.warn("[DK cloud] pull ao mudar ecrã", e);
        return { ok: false, error: e };
      })
      .finally(() => {
        screenPullInFlight = null;
        if (segurouPull) window.__DK_bgSoltarPull();
      });
    return screenPullInFlight;
  }

  let screenPullDebounceTimer = 0;
  let screenPullDebounceResolve = null;
  function pullFromCloudOnScreenChange() {
    if (cloudSyncIsHalted()) return Promise.resolve({ ok: false, reason: "session_revoked" });
    if (screenPullDebounceResolve) {
      screenPullDebounceResolve({ ok: true, skipped: true, reason: "adiado" });
      screenPullDebounceResolve = null;
    }
    if (screenPullDebounceTimer) clearTimeout(screenPullDebounceTimer);
    return new Promise((resolve) => {
      screenPullDebounceResolve = resolve;
      screenPullDebounceTimer = window.setTimeout(() => {
        screenPullDebounceTimer = 0;
        const done = screenPullDebounceResolve;
        screenPullDebounceResolve = null;
        Promise.resolve(pullFromCloudOnScreenChangeAgora()).then(done, (e) => done({ ok: false, error: e }));
      }, 0);
    });
  }

  /** Enquanto a lista de pagamentos está aberta, compara o ID (data e hora) sem baixar o cadastro inteiro. */
  async function compararRevisaoPagamentosAgora(opts) {
    if (cloudSyncIsHalted() && !(DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true)) {
      return { ok: false, reason: "session_revoked" };
    }
    const revNuvem = await lerRevisaoSyncNuvem();
    const revLocal = lerRevisaoPagamentosLocal();
    if (revNuvem && revLocal && revNuvem === revLocal) {
      return { ok: true, unchanged: true, revision: revNuvem, mesmaRevisao: true };
    }
    /* Intranet: só locações (pagamentos) — segundos, não minutos. */
    if (DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true) {
      const leve = await puxarListasLevesServidorLocal({
        silent: Boolean(opts && opts.poll),
        somenteLocacoes: Boolean(opts && opts.poll),
      });
      return leve;
    }
    return pullFromCloudOnScreenChangeAgora();
  }

  /** Supabase em segundo plano (máx. 1× / 5 min), sem Redis nem recarregar página. */
  async function scheduleBackgroundCloudPullIfStale() {
    return { ok: true, skipped: true, reason: "manual_only" };
    if (cloudSyncIsHalted()) return { ok: false, reason: "session_revoked" };
    if (isLocalDataAuthorityActive() && !isClienteAppPage()) {
      return pullAppendOnlyKeysFromCloud();
    }
    if (snapshotAutomaticoPausado()) return { ok: true, skipped: true, reason: "pausado" };
    const forceDemoBootstrap = demoNeedsCloudCadastroBootstrap();
    const now = Date.now();
    if (!forceDemoBootstrap && now - backgroundPullLastAt < BACKGROUND_PULL_MIN_INTERVAL_MS) {
      return backgroundPullInFlight || { ok: true, skipped: true, reason: "throttled" };
    }
    if (backgroundPullInFlight) return backgroundPullInFlight;
    backgroundPullLastAt = now;
    backgroundPullInFlight = pullCloudSnapshotSilentMerge()
      .catch((e) => {
        console.warn("[DK cloud] pull em segundo plano", e);
        return { ok: false, error: e };
      })
      .finally(() => {
        backgroundPullInFlight = null;
      });
    return backgroundPullInFlight;
  }

  function pushToCloudAfterSave() {
    return pushCloudSnapshotNow({ manual: true, force: true });
  }

  async function pushLocalSnapshotAfterImport() {
    if (typeof window.__DK_portalPushCadastroToCloud === "function") {
      try {
        await window.__DK_portalPushCadastroToCloud();
      } catch (e) {
        console.warn("[DK cloud] push Redis após import", e);
      }
    }
    if (typeof window.__DK_pushCloudSnapshotNow === "function") {
      await window.__DK_pushCloudSnapshotNow({ manual: true });
    }
  }

  async function upsertClienteCadastroFromCloud(cpf, proto) {
    const dig = String(cpf || "")
      .replace(/\D/g, "")
      .slice(0, 11);
    if (dig.length !== 11) return { ok: false, reason: "cpf" };
    const data = await fetchCloudSnapshotPayload();
    const list = Array.isArray(data?.payload?.dk_clientes_cadastro) ? data.payload.dk_clientes_cadastro : [];
    const row = list.find((c) => String(c?.cpf || "").replace(/\D/g, "").slice(0, 11) === dig);
    if (!row || typeof row !== "object") return { ok: false, reason: "not_found" };
    let local = [];
    try {
      const raw = localStorage.getItem("dk_clientes_cadastro");
      local = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(local)) local = [];
    } catch {
      local = [];
    }
    const idx = local.findIndex((c) => String(c?.cpf || "").replace(/\D/g, "").slice(0, 11) === dig);
    const next = { ...(idx >= 0 ? local[idx] : {}), ...row };
    if (idx >= 0) local[idx] = next;
    else local.push(next);
    if (typeof saveCadastro === "function") {
      saveCadastro("dk_clientes_cadastro", local);
    } else {
      localStorage.setItem("dk_clientes_cadastro", JSON.stringify(listaSemSenhaDisco(local)));
    }
    const locs = filterCloudLocacoesForCliente(
      dig,
      data?.payload?.dk_locacoes_cadastro,
      proto || clienteAppSessaoProto()
    );
    const localLocs = readLocalJsonArray("dk_locacoes_cadastro");
    const mergedLocs = mergeLocacoesCadastroBeforePush(localLocs, locs);
    if (mergedLocs.length) {
      if (typeof saveCadastro === "function") {
        saveCadastro("dk_locacoes_cadastro", mergedLocs);
      } else {
        localStorage.setItem("dk_locacoes_cadastro", JSON.stringify(mergedLocs));
      }
    }
    return { ok: true, locacoes: mergedLocs.length };
  }

  try {
    window.__DK_pullCloudSnapshotSilentMerge = pullCloudSnapshotSilentMerge;
    window.__DK_pullClienteCloudSnapshotLight = pullClienteCloudSnapshotLight;
    window.__DK_ensurePortalCadastrosFromCloud = ensurePortalCadastrosFromCloud;
    window.__DK_trimClienteLocacoesLocal = trimLocalLocacoesToClienteCpf;
    window.__DK_pullFromCloudOnScreenChange = pullFromCloudOnScreenChange;
    window.__DK_pullCadastroOperacionalFromCloud = pullCadastroOperacionalFromCloud;
    window.__DK_compararRevisaoPagamentos = compararRevisaoPagamentosAgora;
    window.__DK_puxarListasLevesServidorLocal = puxarListasLevesServidorLocal;
    window.__DK_startPollRevisaoServidorLocal = startPollRevisaoServidorLocal;
    window.__DK_scheduleBackgroundCloudPull = scheduleBackgroundCloudPullIfStale;
    window.__DK_pushToCloudAfterSave = pushToCloudAfterSave;
    window.__DK_awaitAutoCloudPushConfirmed = awaitAutoCloudPushConfirmed;
    window.__DK_pullComunicacaoOperacaoFromCloudMerge = pullComunicacaoOperacaoFromCloudMerge;
    window.__DK_pushComunicacaoSnapshotNow = pushComunicacaoSnapshotNow;
    window.__DK_pushComunicacaoMensagemNow = pushComunicacaoMensagemNow;
    window.__DK_markLocalDataAuthority = markLocalDataAuthority;
    window.__DK_isLocalDataAuthorityActive = isLocalDataAuthorityActive;
    window.__DK_normalizeLocacoesContratoAtivoStore = normalizeLocacoesContratoAtivoStore;
    window.__DK_fetchCloudSnapshotPayload = fetchCloudSnapshotPayload;
    window.__DK_fetchRedisSnapshotFresh = fetchRedisSnapshotFresh;
    window.__DK_reporLocacoesOficiaisAgora = reporLocacoesOficiaisAgora;
    window.__DK_invalidateCloudSnapshotGetCache = invalidateSnapshotGetCache;
    window.__DK_collectPayloadFromLocalStorage = collectPayloadFromLocalStorage;
    window.__DK_applyPayloadToLocalStorage = applyPayloadToLocalStorage;
    window.__DK_upsertClienteCadastroFromCloud = upsertClienteCadastroFromCloud;
    window.__DK_fetchRedundantSnapshotPayload = fetchRedundantSnapshotPayload;
    window.__DK_pushLocacaoDocumentoNuvem = pushLocacaoDocumentoNuvem;
    window.__DK_docsLocacaoMerge = mergeLocacaoDocumentosV1;
    window.__DK_bootstrapDemoCadastrosFromCloud = bootstrapDemoCadastrosFromCloudIfEmpty;
  } catch {
    /* ignore */
  }

  async function pushSnapshot() {
    if (recusarOpcaoNuvemSeNaoAdmin()) return;
    clearTimeout(cloudPushTimer);
    cloudPushTimer = null;
    /* Rede interna: o botão «Guardar no servidor» NUNCA vai à nuvem. */
    if (DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true) {
      setMsg("A guardar no servidor local…", "muted");
      const rLocal = await pushCadastrosRedeInterna({ force: true, manual: true });
      if (!rLocal || rLocal.ok === false) {
        setMsg("Falha ao guardar no servidor local. Verifique a rede DK.", null);
      }
      return;
    }
    setMsg("A enviar para a nuvem…", "muted");
    const r = await runTrackedCloudPush(() => upsertSnapshotRow(true));
    if (!r || !r.ok) return;
    setMsg("Enviado para a nuvem. No outro computador clique em Carregar da nuvem.", "ok");
  }

  function readBackupSendSecret() {
    return String(document.querySelector('meta[name="dk-backup-send-secret"]')?.getAttribute("content") || "").trim();
  }

  function resolveBackupEmailApiUrl() {
    const origin = String(window.location.origin || "").replace(/\/$/, "");
    if (origin && origin !== "null") return `${origin}/api/dk-backup-email`;
    return "/api/dk-backup-email";
  }

  function resolveBackupLatestApiUrl(full) {
    const origin = String(window.location.origin || "").replace(/\/$/, "");
    const base = origin && origin !== "null" ? origin : "";
    const params = new URLSearchParams();
    if (dkSnapshotLabel() === "demo") params.set("channel", "demo");
    if (full) params.set("full", "1");
    const qs = params.toString();
    return `${base}/api/dk-backup-latest${qs ? `?${qs}` : ""}`;
  }

  function formatBackupBrDateTime(isoOrBr) {
    if (!isoOrBr) return "—";
    const s = String(isoOrBr);
    /* ISO (UTC) → hora do Brasil; sem isto o painel mostrava hora "no futuro" */
    if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
      const d = new Date(s);
      if (!Number.isNaN(d.getTime())) {
        try {
          return new Intl.DateTimeFormat("pt-BR", {
            timeZone: "America/Sao_Paulo",
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })
            .format(d)
            .replace(",", "");
        } catch {
          /* fallback abaixo */
        }
      }
      const m = s.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
      if (m) return `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}`;
    }
    return s.slice(0, 16).replace("T", " ");
  }

  function summarizeBackupCounts(counts) {
    if (!counts || typeof counts !== "object") return "";
    const loc = counts.dk_locacoes_cadastro ?? counts.dk_portal_locacoes_cadastro;
    const cli = counts.dk_clientes_cadastro ?? counts.dk_portal_clientes_cadastro;
    const vei = counts.dk_veiculos_cadastro ?? counts.dk_portal_veiculos_cadastro;
    const parts = [];
    if (loc != null) parts.push(`${loc} locações`);
    if (cli != null) parts.push(`${cli} clientes`);
    if (vei != null) parts.push(`${vei} veículos`);
    return parts.length ? parts.join(" · ") : Object.keys(counts).length ? "dados na nuvem" : "";
  }

  let lastBackupMetaCache = null;

  async function refreshLiveCloudStamp() {
    const el = document.getElementById("dk-cloud-oficial-agora");
    if (!el) return;
    if (DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true) {
      await refreshRedeInternaStatus();
      return;
    }
    try {
      const rev = await fetchCloudSnapshotRevision();
      if (!rev) {
        el.textContent = "Nuvem oficial: sem hora de atualização.";
        return;
      }
      el.textContent = `Nuvem oficial (Redis): atualizada em ${formatBackupBrDateTime(rev)}. O quadro acima é só o backup por e-mail.`;
    } catch (e) {
      console.warn("[DK cloud] hora oficial", e);
      el.textContent = "Nuvem oficial: não foi possível consultar agora.";
    }
  }

  async function refreshLastBackupPanel() {
    if (DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true) {
      applyRedeInternaUi();
      await refreshRedeInternaStatus();
      return;
    }
    const panel = document.getElementById("dk-backup-last-info");
    const textEl = document.getElementById("dk-backup-last-info-text");
    void refreshLiveCloudStamp();
    if (!panel || !textEl) return;
    textEl.textContent = "A carregar…";
    panel.classList.remove("dk-backup-last-info--ok", "dk-backup-last-info--empty");
    try {
      const res = await fetch(resolveBackupLatestApiUrl(false), {
        method: "GET",
        headers: dkCloudFetchHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok || !data.hasBackup || !data.meta) {
        lastBackupMetaCache = null;
        panel.classList.add("dk-backup-last-info--empty");
        textEl.textContent =
          "Ainda não há backup guardado neste ambiente. Use «Gerar backup» ou aguarde o envio diário (02:00).";
        return;
      }
      lastBackupMetaCache = data.meta;
      const when = formatBackupBrDateTime(data.meta.emailSentAt || data.meta.exportedAtBr);
      const counts = summarizeBackupCounts(data.meta.counts);
      const envLabel = dkSnapshotLabel() === "demo" ? "Demo" : "Oficial";
      const to = data.meta.emailTo
        ? Array.isArray(data.meta.emailTo)
          ? data.meta.emailTo.join(", ")
          : String(data.meta.emailTo)
        : "marciogarn@gmail.com";
      panel.classList.add("dk-backup-last-info--ok");
      textEl.innerHTML = `<strong>${when}</strong> (${envLabel})<br>Enviado para ${to}${counts ? `<br>${counts}` : ""}`;
    } catch (e) {
      console.warn("[DK backup] último backup", e);
      lastBackupMetaCache = null;
      panel.classList.add("dk-backup-last-info--empty");
      textEl.textContent = "Não foi possível carregar o último backup.";
    }
  }

  function openBackupImportChoiceModal() {
    const modal = document.getElementById("portalBackupImportChoiceModal");
    if (!modal) {
      promptImportBackupFile();
      return;
    }
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
  }

  function closeBackupImportChoiceModal() {
    const modal = document.getElementById("portalBackupImportChoiceModal");
    if (!modal) return;
    modal.classList.add("hidden");
    modal.setAttribute("aria-hidden", "true");
  }

  function promptImportBackupChoice() {
    if (recusarOpcaoNuvemSeNaoAdmin()) return;
    if (lastBackupMetaCache) {
      openBackupImportChoiceModal();
      return;
    }
    refreshLastBackupPanel().then(() => {
      if (lastBackupMetaCache) openBackupImportChoiceModal();
      else promptImportBackupFile();
    });
  }

  function normalizeBackupFileToCloudPayload(parsed) {
    if (!parsed || typeof parsed !== "object") return null;
    let data = null;
    if (parsed.data && typeof parsed.data === "object" && !Array.isArray(parsed.data)) {
      data = parsed.data;
    } else if (Object.keys(parsed).some((k) => DK_CLOUD_KEYS.has(k))) {
      data = parsed;
    }
    if (!data) return null;
    const out = {};
    for (const k of DK_STORAGE_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(data, k)) continue;
      out[k] = data[k];
    }
    for (const k of Object.keys(data)) {
      if (k.startsWith("dk_") && !Object.prototype.hasOwnProperty.call(out, k)) {
        out[k] = data[k];
      }
    }
    return Object.keys(out).length ? out : null;
  }

  function countBackupPayloadKeys(payload) {
    if (!payload) return 0;
    return DK_STORAGE_KEYS.filter((k) => Object.prototype.hasOwnProperty.call(payload, k)).length;
  }

  async function readBackupJsonFile(file) {
    const name = String(file?.name || "").toLowerCase();
    if (name.endsWith(".gz")) {
      if (typeof DecompressionStream === "undefined") {
        throw new Error(
          "Este navegador não abre .json.gz. Extraia o ficheiro no PC ou use o .json sem compactar."
        );
      }
      const stream = file.stream().pipeThrough(new DecompressionStream("gzip"));
      const text = await new Response(stream).text();
      return JSON.parse(text);
    }
    const text = await file.text();
    return JSON.parse(text);
  }

  function promptImportBackupFile() {
    closeBackupImportChoiceModal();
    const input = document.getElementById("dk-backup-import-input");
    if (!input) {
      setMsg("Importação não disponível (input em falta).", null);
      return;
    }
    input.value = "";
    input.click();
  }

  async function applyImportedBackupParsed(parsed) {
    let payload = normalizeBackupFileToCloudPayload(parsed);
    if (!payload) {
      setMsg(
        "Ficheiro inválido. Use o JSON anexo do e-mail «DK Backup» (ou exportado por «Gerar backup»).",
        null
      );
      return false;
    }
    if (typeof window.__DK_sanitizeOficialCloudPayload === "function") {
      const before = countCadastroRecordsInPayload(payload);
      payload = window.__DK_sanitizeOficialCloudPayload(payload);
      const after = countCadastroRecordsInPayload(payload);
      if (
        window.__DK_isOficialCadastroGuardActive &&
        window.__DK_isOficialCadastroGuardActive() &&
        before > 0 &&
        after === 0
      ) {
        setMsg(
          "No site oficial só entram cadastros com data de hoje. Este backup tem apenas registos antigos.",
          null
        );
        return false;
      }
    }
    const nKeys = countBackupPayloadKeys(payload);
    suppressCloudHook = true;
    try {
      applyPayloadToLocalStorage(payload, { replace: true });
    } finally {
      suppressCloudHook = false;
    }
    markLocalDataAuthority();
    setMsg("Backup importado. A guardar na nuvem…", "muted");
    try {
      await pushLocalSnapshotAfterImport();
      noteCloudPushTimestamp(new Date().toISOString());
    } catch (e) {
      console.warn("[DK cloud] push após import", e);
      setMsg(
        "Backup importado localmente, mas falhou guardar na nuvem. Use «Guardar na nuvem» antes de mudar de ecrã.",
        null
      );
      return true;
    }
    try {
      sessionStorage.removeItem(DK_CLOUD_RELOAD_GUARD_KEY);
    } catch {
      /* ignore */
    }
    const src =
      parsed && typeof parsed === "object" && parsed.exportedAtBr
        ? String(parsed.exportedAtBr).slice(0, 10)
        : "";
    setMsg(
      `Backup importado (${nKeys} blocos${src ? `, de ${src}` : ""}) e enviado à nuvem. A página vai recarregar.`,
      "ok"
    );
    setTimeout(() => {
      try {
        window.location.reload();
      } catch {
        /* ignore */
      }
    }, 800);
    return true;
  }

  async function applyImportedBackupFile(file) {
    if (recusarOpcaoNuvemSeNaoAdmin()) return;
    if (!file) return;
    if (
      !window.confirm(
        "Isto substitui os dados deste navegador pelo conteúdo do ficheiro de backup. Continuar?"
      )
    ) {
      return;
    }
    const btn = document.getElementById("btn-dk-backup-import");
    if (btn) btn.disabled = true;
    setMsg("A importar backup…", "muted");
    try {
      const parsed = await readBackupJsonFile(file);
      await applyImportedBackupParsed(parsed);
    } catch (e) {
      console.error(e);
      const msg = String(e?.message || e);
      if (msg.includes("JSON")) {
        setMsg("Ficheiro JSON inválido. Confirme que é o anexo do e-mail de backup.", null);
      } else {
        setMsg(`Erro ao importar: ${msg}`, null);
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function importLastStoredBackup() {
    if (recusarOpcaoNuvemSeNaoAdmin()) return;
    closeBackupImportChoiceModal();
    const secret = readBackupSendSecret();
    const hasToken = typeof window.__DK_portalApiTokenGet === "function" && window.__DK_portalApiTokenGet();
    if (!secret && !hasToken) {
      setMsg(
        "Inicie sessão de administrador para importar o último backup.",
        null
      );
      return;
    }
    if (
      !window.confirm(
        "Isto substitui os dados deste navegador pelo último backup guardado no servidor. Continuar?"
      )
    ) {
      return;
    }
    const btn = document.getElementById("btn-dk-backup-import");
    const ultimoBtn = document.getElementById("portalBackupImportUltimoBtn");
    if (btn) btn.disabled = true;
    if (ultimoBtn) ultimoBtn.disabled = true;
    setMsg("A importar último backup…", "muted");
    try {
      const res = await fetch(resolveBackupLatestApiUrl(true), {
        method: "GET",
        headers: {
          ...dkCloudFetchHeaders(),
          ...(secret ? { "x-dk-backup-secret": secret } : {}),
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok || !data.payload) {
        const detail = data.reason || data.error || res.statusText || "erro";
        setMsg(`Não foi possível obter o último backup: ${detail}`, null);
        return;
      }
      await applyImportedBackupParsed(data.payload);
    } catch (e) {
      console.error(e);
      setMsg(`Erro ao importar último backup: ${String(e?.message || e)}`, null);
    } finally {
      if (btn) btn.disabled = false;
      if (ultimoBtn) ultimoBtn.disabled = false;
    }
  }

  async function sendBackupEmailFromBrowser() {
    if (recusarOpcaoNuvemSeNaoAdmin()) return;
    const secret = readBackupSendSecret();
    const hasToken = typeof window.__DK_portalApiTokenGet === "function" && window.__DK_portalApiTokenGet();
    if (!secret && !hasToken) {
      setMsg("Inicie sessão de administrador para gerar o backup.", null);
      return;
    }
    if (
      !window.confirm(
        "Gerar backup dos dados deste navegador e enviar por e-mail para marciogarn@gmail.com?"
      )
    ) {
      return;
    }
    const btn = document.getElementById("btn-dk-backup-email");
    if (btn) btn.disabled = true;
    setMsg("A gerar backup e a enviar por e-mail…", "muted");
    try {
      const browserData = collectPayloadFromLocalStorage();
      const res = await fetch(resolveBackupEmailApiUrl(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(secret ? { "x-dk-backup-secret": secret } : {}),
          ...dkCloudFetchHeaders(),
        },
        body: JSON.stringify({ browserData }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        const detail = data.reason || data.error || res.statusText || "erro";
        setMsg(`Não foi possível enviar o backup: ${detail}`, null);
        return;
      }
      const toList = Array.isArray(data.to) ? data.to.join(", ") : data.to || "marciogarn@gmail.com";
      setMsg(`Backup enviado por e-mail para ${toList}.`, "ok");
      refreshLastBackupPanel().catch((e) => console.warn("[DK backup] refresh panel", e));
    } catch (e) {
      console.error(e);
      setMsg(`Erro ao enviar backup: ${String(e?.message || e)}`, null);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function pullSnapshot() {
    if (recusarOpcaoNuvemSeNaoAdmin()) return;
    /* Rede interna: o botão «Carregar do servidor» NUNCA consulta Supabase/Redis. */
    if (DK_SYNC_LOCAL_SERVER || window.DK_MODO_LOCAL === true) {
      if (
        !window.confirm(
          "Isto substitui os cadastros deste PC pelos dados do servidor local (192.168.1.107). Continuar?"
        )
      ) {
        return;
      }
      setMsg("A carregar cadastros do servidor local…", "muted");
      const snap = await hydrateCadastrosRedeInterna({
        force: true,
        fullSnapshot: true,
        onStatus: (t) => setMsg(String(t || ""), "muted"),
      });
      if (!snap || snap.ok === false) {
        setMsg("Falha ao carregar do servidor local. Verifique a rede DK.", null);
        return;
      }
      const cli = Number(snap.clientes || 0);
      const vei = Number(snap.veiculos || 0);
      const loc = Number(snap.locacoes || 0);
      if (cli < 1 && vei < 1) {
        setMsg("Servidor local sem cadastros úteis neste momento.", null);
        return;
      }
      try {
        sessionStorage.removeItem(DK_CLOUD_RELOAD_GUARD_KEY);
      } catch {
        /* ignore */
      }
      setMsg(
        `Carregado do servidor · ${cli} clientes · ${vei} veículos · ${loc} locações. A página vai recarregar.`,
        "ok"
      );
      try {
        window.location.reload();
      } catch {
        /* ignore */
      }
      return;
    }
    if (
      !window.confirm(
        "Isto substitui os dados deste navegador pelos dados guardados na nuvem. Continuar?"
      )
    ) {
      return;
    }
    setMsg("A carregar da nuvem (Supabase ou cópia Redis)…", "muted");
    const data = await fetchCloudSnapshotPayload();
    if (!data || !data.payload) {
      setMsg(
        "Ainda não há dados na nuvem (Supabase e Redis vazios ou indisponíveis). Use «Guardar na nuvem» neste ou noutro PC.",
        null
      );
      return;
    }
    suppressCloudHook = true;
    try {
      applyPayloadToLocalStorage(data.payload, { replace: true });
    } finally {
      suppressCloudHook = false;
    }
    noteCloudPullAppliedTimestamp(data.updated_at);
    try {
      sessionStorage.removeItem(DK_CLOUD_RELOAD_GUARD_KEY);
    } catch {
      /* ignore */
    }
    setMsg("Dados carregados (substituição total). A página vai recarregar.", "ok");
    try {
      window.location.reload();
    } catch {
      /* ignore */
    }
  }

  function autoPullFromCloudOnStartup() {
    if (cloudSyncIsHalted()) return;
    if (isClienteAppPage() && clienteAppSessaoCpf()) {
      return pullClienteCloudSnapshotLight().catch((e) => {
        console.warn("[DK cloud] cliente pull leve", e);
        return { ok: false, error: e };
      });
    }
    if (isLocalDataAuthorityActive()) return;
    const startSilentPull = () => {
      window.setTimeout(() => {
        const segurouPull = typeof window.__DK_bgTentarPull === "function";
        if (segurouPull && !window.__DK_bgTentarPull()) return;
        pullCloudSnapshotSilentMerge({ force: true, automatico: true })
          .then((r) => {
            if (r && r.applied) {
              try {
                window.__DK_hydrateFuncionariosAccess?.();
                window.__DK_portalRenderColaboradoresLista?.();
              } catch {
                /* ignore */
              }
              if (window.__DK_IS_DEMO_DEPLOY__ !== true) {
                scheduleDepositoSyncAfterCloudPull("startup");
              }
            }
            if (typeof window.__DK_portalRefreshOperacaoLocal === "function") {
              window.__DK_portalRefreshOperacaoLocal();
            }
          })
          .catch((e) => console.warn("[DK cloud] arranque pull", e))
          .finally(() => {
            if (segurouPull) window.__DK_bgSoltarPull();
          });
      }, window.__DK_IS_DEMO_DEPLOY__ === true ? 2000 : 1500);
    };
    if (window.__DK_IS_DEMO_DEPLOY__ === true) {
      return bootstrapDemoCadastrosFromCloudIfEmpty()
        .catch((e) => {
          console.warn("[DK cloud] demo bootstrap", e);
          return { ok: false, error: e };
        })
        .then(() => startSilentPull());
    }
    try {
      sessionStorage.removeItem(DK_CLOUD_RELOAD_GUARD_KEY);
    } catch {
      /* ignore */
    }
    startSilentPull();
  }

  let lastSeenCloudRev = "";
  /** Outros PCs logados: no máximo a cada 60s, se a nuvem mudou, trazem cliente, veículo e locação. */
  async function watchCadastroOutrosComputadores(opts) {
    const imediato = Boolean(opts && opts.imediato);
    if (isClienteAppPage() || cloudSyncIsHalted() || !hasUsableCloudToken()) return;
    if (typeof document !== "undefined" && document.hidden) return;
    if (!imediato && Date.now() < snapshotAutoBlockedUntil) return;
    if (snapshotGetInFlight) return;
    try {
      const res = await fetchWithCloudTimeout(
        "/api/dk-cloud-snapshot?meta=1&nocache=" + Date.now(),
        { method: "GET", cache: "no-store", headers: dkCloudGetHeaders() },
        8000
      );
      guardarEtagResposta(res);
      if (res.status === 304) {
        registrarSnapshotOk();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (snapshotHttpInstavel(res.status)) {
        registrarSnapshotFalha(res, data);
        return;
      }
      if (!res.ok || !data?.ok) return;
      registrarSnapshotOk();
      const rev = String(data.updated_at || "").trim();
      if (!rev || rev === lastSeenCloudRev) return;
      lastSeenCloudRev = rev;
      if (rev === readCloudPullAppliedTimestamp()) return;
      invalidateSnapshotGetCache();
      await pullCadastroOperacionalFromCloud();
    } catch (e) {
      registrarSnapshotFalha(null, null);
      console.warn("[DK cloud] acompanhamento do cadastro", e);
    }
  }

  function dkUploadHoraHojeYmd() {
    try {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
    } catch {
      const d = new Date();
      return (
        d.getFullYear() +
        "-" +
        String(d.getMonth() + 1).padStart(2, "0") +
        "-" +
        String(d.getDate()).padStart(2, "0")
      );
    }
  }

  function initRelatorioUploadHoraDatas() {
    const de = document.getElementById("dk-upload-hora-de");
    const ate = document.getElementById("dk-upload-hora-ate");
    if (!de && !ate) return;
    const hoje = dkUploadHoraHojeYmd();
    if (de && !de.value) de.value = hoje;
    if (ate && !ate.value) ate.value = hoje;
  }

  function setRelatorioUploadHoraMsg(text) {
    const el = document.getElementById("dk-relatorio-upload-hora-msg");
    if (el) el.textContent = text || "";
  }

  function escRelatorioUploadHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function buildRelatorioUploadHoraHtml(data) {
    const dias = Array.isArray(data && data.dias) ? data.dias : [];
    const deBr = dias[0] && dias[0].dateBr ? dias[0].dateBr : String((data && data.de) || "");
    const ateBr =
      dias.length && dias[dias.length - 1].dateBr
        ? dias[dias.length - 1].dateBr
        : String((data && data.ate) || "");
    const emitido = new Date().toLocaleString("pt-BR");
    let body = "";
    for (const dia of dias) {
      body += `<section class="dia"><h2>Dia ${escRelatorioUploadHtml(dia.dateBr || dia.date)}</h2>`;
      for (const hora of Array.isArray(dia.horas) ? dia.horas : []) {
        body += `<div class="hora"><h3>${escRelatorioUploadHtml(hora.label)}</h3>`;
        if (hora.vazio || !(hora.eventos && hora.eventos.length)) {
          body += `<p class="vazio">${escRelatorioUploadHtml(hora.mensagem || "Nada foi enviado neste horário.")}</p>`;
        } else {
          body += "<ul>";
          for (const ev of hora.eventos) {
            const obj = ev && typeof ev === "object" ? ev : { texto: String(ev || ""), protocoloEnvio: "", sincronizado: false };
            const proto = String(obj.protocoloEnvio || "").trim();
            const texto = String(obj.texto || obj.linha || "").trim();
            const syncOk = obj.sincronizado === true;
            const protoCls = syncOk ? "proto proto--ok" : "proto proto--pendente";
            const protoTitle = syncOk
              ? "Sincronizado na nuvem"
              : "Ainda não confirmado na nuvem";
            let textoLimpo = texto;
            if (proto && textoLimpo.indexOf(proto) === 0) {
              textoLimpo = textoLimpo.slice(proto.length).replace(/^\s*·\s*/, "");
            }
            body += "<li>";
            if (proto) {
              body += `<span class="${protoCls}" title="${escRelatorioUploadHtml(protoTitle)}">${escRelatorioUploadHtml(proto)}</span>`;
              body += " · ";
            }
            body += escRelatorioUploadHtml(textoLimpo);
            body += "</li>";
          }
          body += "</ul>";
          if (hora.status === "falhou") {
            body += `<p class="falha">Atenção: o upload desta hora falhou na nuvem (itens listados eram a diferença a enviar).</p>`;
          }
        }
        body += "</div>";
      }
      body += "</section>";
    }
    return `<!DOCTYPE html>
<html lang="pt-BR"><head>
<meta charset="utf-8">
<title>Relatório uploads horário nuvem ${escRelatorioUploadHtml(deBr)} a ${escRelatorioUploadHtml(ateBr)}</title>
<style>
  @page { margin: 14mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 11.5pt; line-height: 1.35; }
  h1 { font-size: 16pt; margin: 0 0 0.35rem; }
  .meta { color: #444; margin: 0 0 1.1rem; font-size: 10pt; }
  .dia { margin: 0 0 1.25rem; page-break-inside: avoid; }
  .dia h2 { font-size: 13pt; margin: 0 0 0.55rem; border-bottom: 1px solid #ccc; padding-bottom: 0.2rem; }
  .hora { margin: 0 0 0.7rem; }
  .hora h3 { margin: 0 0 0.25rem; font-size: 11.5pt; }
  ul { margin: 0.15rem 0 0 1.2rem; padding: 0; }
  li { margin: 0.12rem 0; }
  .proto { font-weight: 700; font-family: Consolas, "Courier New", monospace; }
  .proto--pendente { color: #c62828; }
  .proto--ok { color: #1565c0; }
  .legenda { font-size: 10pt; color: #444; margin: 0 0 0.9rem; }
  .legenda .proto--pendente, .legenda .proto--ok { margin-right: 0.15rem; }
  .vazio { margin: 0.1rem 0 0; color: #555; font-style: italic; }
  .falha { margin: 0.25rem 0 0; color: #9f1239; font-size: 10pt; }
  .toolbar { margin: 0 0 0.85rem; }
  @media print { .toolbar { display: none; } }
</style>
</head><body>
  <div class="toolbar"><button type="button" onclick="window.print()">Imprimir / Guardar PDF</button></div>
  <h1>Relatório de uploads horários para a nuvem</h1>
  <p class="meta">Intervalo: <strong>${escRelatorioUploadHtml(deBr)}</strong> a <strong>${escRelatorioUploadHtml(ateBr)}</strong>
  · 24 horários por dia · Emitido em ${escRelatorioUploadHtml(emitido)}</p>
  <p class="legenda"><span class="proto proto--pendente">ENV…</span> vermelho = ainda não sincronizado na nuvem ·
  <span class="proto proto--ok">ENV…</span> azul = sincronizado na nuvem</p>
  ${body || "<p>Sem dados no intervalo.</p>"}
</body></html>`;
  }

  let portalUploadHoraPdfBlobUrl = "";

  function openRelatorioUploadHoraPdf(html) {
    const iframe = document.getElementById("portalPdfIframe");
    const viewer = document.getElementById("portalRelatorioPdfViewer");
    if (!iframe || !viewer) {
      const w = window.open("", "_blank");
      if (w) {
        w.document.open();
        w.document.write(html);
        w.document.close();
      }
      return;
    }
    if (portalUploadHoraPdfBlobUrl) {
      try {
        URL.revokeObjectURL(portalUploadHoraPdfBlobUrl);
      } catch {
        /* ignore */
      }
      portalUploadHoraPdfBlobUrl = "";
    }
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    portalUploadHoraPdfBlobUrl = URL.createObjectURL(blob);
    iframe.src = portalUploadHoraPdfBlobUrl;
    viewer.classList.remove("hidden");
    viewer.setAttribute("aria-hidden", "false");
  }

  async function gerarRelatorioUploadHoraPdf() {
    if (recusarOpcaoNuvemSeNaoAdmin()) return;
    const deEl = document.getElementById("dk-upload-hora-de");
    const ateEl = document.getElementById("dk-upload-hora-ate");
    const de = String((deEl && deEl.value) || "").trim();
    const ate = String((ateEl && ateEl.value) || de).trim();
    if (!de || !ate) {
      setRelatorioUploadHoraMsg("Escolha as duas datas do intervalo.");
      return;
    }
    if (ate < de) {
      setRelatorioUploadHoraMsg("A data «Até» não pode ser anterior à data «De».");
      return;
    }
    setRelatorioUploadHoraMsg("A gerar relatório…");
    const q = `de=${encodeURIComponent(de)}&ate=${encodeURIComponent(ate)}&nocache=${Date.now()}`;
    const bases = [];
    try {
      bases.push("");
    } catch {
      /* ignore */
    }
    const srv = String(window.DK_SERVIDOR_LOCAL || "http://192.168.1.107:3000").replace(/\/$/, "");
    if (srv) bases.push(srv);
    let data = null;
    let lastErr = "";
    for (const base of bases) {
      try {
        const r = await fetch(`${base}/api/dk-relatorio-upload-hora?${q}`, {
          method: "GET",
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
        const json = await r.json().catch(() => null);
        if (r.ok && json && json.ok) {
          data = json;
          break;
        }
        lastErr = (json && (json.reason || json.detail)) || `http_${r.status}`;
      } catch (e) {
        lastErr = e && e.message ? String(e.message) : String(e);
      }
    }
    if (!data) {
      setRelatorioUploadHoraMsg("Não foi possível ler o diário no servidor (" + lastErr + ").");
      return;
    }
    const html = buildRelatorioUploadHoraHtml(data);
    openRelatorioUploadHoraPdf(html);
    const nDias = Array.isArray(data.dias) ? data.dias.length : 0;
    setRelatorioUploadHoraMsg(`Relatório pronto (${nDias} dia(s), 24 horários cada). Use Imprimir / Guardar PDF.`);
    setMsg("Relatório de uploads horários aberto.", "ok");
  }

  function bind() {
    installLocalStorageCloudHook();
    initRelatorioUploadHoraDatas();

    document.getElementById("btn-dk-session-kill")?.addEventListener("click", () => {
      if (!portalSessaoEhCeoTitular()) {
        setMsg("Só o Administrador CEO pode bloquear sessões.", null);
        return;
      }
      setSessionKillModalOpen(true);
    });
    document.getElementById("portalSessionKillConfirmarBtn")?.addEventListener("click", () => {
      confirmarBloqueioOutrasSessoes().catch((e) => console.warn("[DK sessão] confirmar", e));
    });
    document.querySelectorAll("[data-close-session-kill]").forEach((el) => {
      el.addEventListener("click", () => setSessionKillModalOpen(false));
    });
    if (typeof window.__DK_portalSessionIsRevoked === "function" && window.__DK_portalSessionIsRevoked()) {
      haltCloudSyncRevoked();
    }

    document.getElementById("btn-dk-cloud-push")?.addEventListener("click", () => {
      if (recusarOpcaoNuvemSeNaoAdmin()) return;
      pushSnapshot().catch((e) => {
        console.error(e);
        setMsg(String(e?.message || e));
      });
    });
    document.getElementById("btn-dk-cloud-pull")?.addEventListener("click", () => {
      if (recusarOpcaoNuvemSeNaoAdmin()) return;
      pullSnapshot().catch((e) => {
        console.error(e);
        setMsg(String(e?.message || e));
      });
    });
    document.getElementById("btn-dk-backup-email")?.addEventListener("click", () => {
      if (recusarOpcaoNuvemSeNaoAdmin()) return;
      sendBackupEmailFromBrowser().catch((e) => {
        console.error(e);
        setMsg(String(e?.message || e));
      });
    });
    document.getElementById("btn-dk-backup-import")?.addEventListener("click", () => {
      if (recusarOpcaoNuvemSeNaoAdmin()) return;
      promptImportBackupChoice();
    });
    document.getElementById("btn-dk-relatorio-upload-hora-pdf")?.addEventListener("click", () => {
      gerarRelatorioUploadHoraPdf().catch((e) => {
        console.error(e);
        setRelatorioUploadHoraMsg(String(e?.message || e));
      });
    });
    document.getElementById("portalBackupImportUltimoBtn")?.addEventListener("click", () => {
      importLastStoredBackup().catch((e) => {
        console.error(e);
        setMsg(String(e?.message || e));
      });
    });
    document.getElementById("portalBackupImportFileBtn")?.addEventListener("click", () => {
      promptImportBackupFile();
    });
    document.getElementById("portalBackupImportCancelBtn")?.addEventListener("click", () => {
      closeBackupImportChoiceModal();
    });
    document
      .querySelectorAll("[data-close-backup-import-choice]")
      .forEach((el) => el.addEventListener("click", closeBackupImportChoiceModal));
    document.getElementById("dk-backup-import-input")?.addEventListener("change", (ev) => {
      const file = ev.target?.files?.[0];
      applyImportedBackupFile(file).catch((e) => {
        console.error(e);
        setMsg(String(e?.message || e));
      });
    });
    refreshCloudBarVisibility();
    void refreshLocacoesIntegrityAlert({ force: true });
    window.addEventListener("dk-supabase-ready", () => {
      refreshCloudBarVisibility();
      void refreshLocacoesIntegrityAlert({ force: true });
      runAutoPullFromCloudOnce()?.catch((e) => console.warn("[DK cloud] auto pull", e));
    });
    window.addEventListener("load", () => {
      refreshCloudBarVisibility();
      void refreshLocacoesIntegrityAlert({ force: true });
    });
    window.addEventListener("storage", (ev) => {
      if (!ev.key || ev.key === "dk_sessao_cliente") {
        refreshCloudBarVisibility();
      }
    });
    const panelLogado = document.getElementById("panel-logado");
    if (panelLogado) {
      new MutationObserver(() => {
        refreshCloudBarVisibility();
      }).observe(panelLogado, {
        attributes: true,
        attributeFilter: ["class"],
      });
    }
    setTimeout(refreshCloudBarVisibility, 800);
    setTimeout(() => void refreshLocacoesIntegrityAlert({ force: true }), 1800);

    runAutoPullFromCloudOnce()?.catch((e) => console.warn("[DK cloud] auto pull", e));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bind);
  } else {
    bind();
  }
})();

/**
 * FINANCEIRO CEO — cadastro de despesas estratégicas, endividamento e projeção (2 anos).
 * Acesso restrito ao CPF titular (03037897430).
 */
(function portalFinanceiroCeo() {
  const DESPESAS_CEO_KEY = "dk_financeiro_ceo_despesas_v1";
  const SITUACAO_PAG_CEO_KEY = "dk_financeiro_ceo_situacao_pag_v1";
  const MSG_NUVEM_ERRO = "SISTEMA NÃO CONSEGUIU GUARDAR OS DADOS EM SEGURANÇA, TENTE MAIS TARDE";
  const MSG_NUVEM_OK = "DADOS GRAVADOS COM SEGURANÇA, SIGA PARA O PRÓXIMO LANÇAMENTO";
  const TITULAR_CEO_CPF = "03037897430";
  let finCeoGravacaoEmCurso = false;
  let finCeoNuvemWaitWatchdog = 0;
  /** Uma operação financeira explícita = um id + um resultado terminal. */
  let finCeoOpAtual = null;
  let finCeoPostAtivo = null;
  const CARTOES_CEO_KEY = "dk_financeiro_ceo_cartoes_v1";
  const FONTES_CEO_KEY = "dk_financeiro_ceo_fontes_v1";
  const CARTAO_FINAIS_MEM_KEY = "dk_financeiro_ceo_cartao_finais_v1";
  const CARTAO_BANCOS_MEM_KEY = "dk_financeiro_ceo_cartao_bancos_v1";
  const CARTAO_DOCS_MEM_KEY = "dk_financeiro_ceo_cartao_docs_v1";
  const CEO_LISTA_SORT_VENCIMENTO = "__vencimento_ceo";
  const CEO_LISTA_PAGINA = 80;
  let ceoListaLimiteVisivel = CEO_LISTA_PAGINA;
  let ceoTotaisBloco = null;
  const CEO_GRAF_SORT_NATURAL = "__natural_graf";
  const HORIZONTE_MESES = 24;
  /** Régua do Gráfico de despesas: último mês marcado (abril/2035). */
  const GRAFICO_DESPESAS_FIM = new Date(2035, 3, 1);
  const CEO_ANO_FIM_PAINEL = 2030;
  const CEO_ANOS_PAINEL = [2026, 2027, 2028, 2029, 2030];
  /** Tom de verde/vermelho das barras de saldo — um par por ano para ver onde começa e termina. */
  const CEO_ANO_SALDO_TONS = {
    2026: { pos: "#22c55e", neg: "#ef4444" },
    2027: { pos: "#86efac", neg: "#fda4af" },
    2028: { pos: "#15803d", neg: "#b91c1c" },
    2029: { pos: "#4ade80", neg: "#fb7185" },
    2030: { pos: "#14532d", neg: "#7f1d1d" },
  };

  const BANCOS_CARTAO_CEO = [
    "BANCO DO BRASIL",
    "SICREDI",
    "SANTANDER",
    "SICOOB",
    "PAN",
    "CAIXA",
    "NU",
    "ITAÚ",
    "MERCADO PAGO",
    "CEA",
    "CARREFOUR",
    "RENNER",
  ];

  const DOCS_CARTAO_CEO_SEED = [
    { label: "DK Locadora — 59.665.734/0001-32", digits: "59665734000132" },
    { label: "DK Construtora", digits: "" },
    { label: "DK Centro Automotivo", digits: "" },
  ];

  const CATEGORIAS_CEO = [
    { id: "DK_LOCADORA", label: "DK Locadora" },
    { id: "DK_CONSTRUTORA", label: "DK Construtora" },
    { id: "DK_CENTRO_AUTOMOTIVO", label: "DK Centro Automotivo" },
    { id: "PARTICULARES", label: "Particulares" },
  ];

  const RUBRICAS_DK = [
    { id: "ALUGUEL", label: "ALUGUEL" },
    { id: "DESPESAS_MANU", label: "DESPESAS MANU" },
    { id: "CONT_PROP", label: "CONT+PROP" },
    { id: "SEGURO", label: "SEGURO" },
    { id: "ADM", label: "ADM" },
    { id: "IMPOSTO", label: "IMPOSTO" },
    { id: "DOCUMENTOS", label: "DOCUMENTOS" },
    { id: "MULTAS", label: "MULTAS" },
    { id: "SALARIOS", label: "SALARIOS" },
    { id: "EMPRESTIMO", label: "EMPRÉSTIMO" },
    { id: "FINANCIAMENTO_VEICULOS", label: "FINANCIAMENTO DE VEÍCULOS" },
    { id: "FINANCIAMENTO_IMOVEIS", label: "FINANCIAMENTO DE IMÓVEIS" },
  ];

  const TIPOS_PARTICULARES = [
    { id: "CARTAO_CREDITO", label: "Cartão de crédito", exigeCartao: true },
    { id: "CONTA_ENERGIA", label: "Conta de energia" },
    { id: "CONTA_AGUA", label: "Conta de água" },
    { id: "ALUGUEL", label: "Aluguel" },
    { id: "FINANCIAMENTO_VEICULO", label: "Financiamento de veículo" },
    { id: "FINANCIAMENTO_IMOVEL", label: "Financiamento de imóvel" },
    { id: "CONSORCIO", label: "Consórcio" },
    { id: "EDUCACAO", label: "Educação" },
    { id: "FEIRA", label: "Feira" },
    { id: "PENSAO", label: "Pensão" },
    { id: "SAUDE", label: "Saúde" },
    { id: "INTERNET", label: "Internet" },
    { id: "SEGUROS", label: "Seguros" },
    { id: "EMPRESTIMO", label: "Empréstimo" },
    { id: "OUTROS", label: "Outros" },
  ];

  const LEGADO_CATEGORIA_LABEL = {
    FINANCIAMENTO: "Financiamento",
    CONSORCIO: "Consórcio",
    PESSOAIS: "Pessoais",
    DK_CONSTRUTORA: "DK Construtora",
    DK_OFICINA: "DK Oficina",
    DK_LOCADORA: "DK Locadora",
  };

  const CAT_DK_LOCADORA = "DK_LOCADORA";
  const LEAD_DESPESA_CEO =
    "Escolha a <strong>categoria</strong>, depois a rubrica (unidades DK) ou o tipo de despesa em Particulares. Use <strong>Detalhe da despesa</strong> para identificar quem ou o quê (ex.: nome do funcionário). Repetições mensais no mesmo dia.";
  const LEAD_DESPESA_ATALHO =
    "Atalho do FINANCEIRO: mesma base do FINANCEIRO CEO, filtrada automaticamente para <strong>DK Locadora</strong>. Novos lançamentos gravam só nessa categoria.";
  let modoAtalhoLocadora = false;
  const panel = document.getElementById("panel-financeiro-ceo-locadora");

  function isSessaoTitularCeoCpf() {
    if (typeof window.__DK_portalTitularPodeUsarVerComo === "function") {
      return window.__DK_portalTitularPodeUsarVerComo() === true;
    }
    try {
      const raw = localStorage.getItem("dk_sessao_cliente");
      const s = raw ? JSON.parse(raw) : null;
      const cpf = String(s?.cpf || "").replace(/\D/g, "").slice(0, 11);
      return cpf === TITULAR_CEO_CPF && String(s?.role || "").trim() === "owner";
    } catch {
      return false;
    }
  }

  function bloquearEscritaFinanceiroCeo(fb) {
    if (isSessaoTitularCeoCpf()) return false;
    const el = fb || document.getElementById("finCeoDespFeedback");
    if (el) {
      el.textContent =
        "Só o administrador CEO pode alterar o financeiro. Nuvem, sistema e operador não gravam nem desfazem o que o CEO salvou.";
    }
    return true;
  }

  function carimboCeoEscrita(extra) {
    return {
      ...(extra && typeof extra === "object" ? extra : {}),
      updatedAt: Date.now(),
      updatedByCpf: TITULAR_CEO_CPF,
      ceoAutoridade: true,
    };
  }

  function nuvemPushResultOk(push) {
    if (!push || push.ok === false) return false;
    if (push.skipped && (push.reason === "android_somente_leitura" || push.reason === "offline_mode")) {
      return true;
    }
    /* Sucesso financeiro = API própria /api/cadastro-financeiro-ceo. Snapshot não confirma. */
    return push.ok === true;
  }

  function novoOperationIdCeo(tipo, chave) {
    return `financeiro-ceo-${String(tipo || "op")}:${String(chave || "x").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80)}:${Date.now()}`;
  }

  function setBotoesGravacaoCeoDisabled(disabled) {
    const pago = document.getElementById("finCeoDespPagoSimBtn");
    const cad = document.getElementById("finCeoDespConfirmSimBtn");
    const excluirEste = document.getElementById("finCeoDespExcluirSoEsteBtn");
    const excluirSerie = document.getElementById("finCeoDespExcluirSerieBtn");
    const dupSim = document.getElementById("finCeoDespDupSimBtn");
    const pagarAtraso = document.getElementById("finCeoDespPagarAtrasoSimBtn");
    const pagarAtrasoBtn = document.getElementById("finCeoDespPagarTudoAtraso");
    if (pago) pago.disabled = Boolean(disabled);
    if (cad) cad.disabled = Boolean(disabled);
    if (excluirEste) excluirEste.disabled = Boolean(disabled);
    if (excluirSerie) excluirSerie.disabled = Boolean(disabled);
    if (dupSim) dupSim.disabled = Boolean(disabled);
    if (pagarAtraso) pagarAtraso.disabled = Boolean(disabled);
    if (pagarAtrasoBtn) pagarAtrasoBtn.disabled = Boolean(disabled);
  }

  function concluirResultadoCeo(opId, kind, texto) {
    if (!finCeoOpAtual || finCeoOpAtual.id !== opId) return false;
    if (kind === "ok") {
      if (finCeoOpAtual.status === "ok") return false;
      finCeoOpAtual.status = "ok";
      abrirModalResultadoNuvem("ok", texto);
      return true;
    }
    if (kind === "erro") {
      if (finCeoOpAtual.status === "ok") return false;
      if (finCeoOpAtual.status === "erro") return false;
      finCeoOpAtual.status = "erro";
      abrirModalResultadoNuvem("erro", texto);
      return true;
    }
    return false;
  }

  function lerCadastroArrayCru(key) {
    if (typeof window.loadCadastro === "function") {
      try {
        const arr = window.loadCadastro(key);
        return JSON.parse(JSON.stringify(Array.isArray(arr) ? arr : []));
      } catch {
        /* ignore */
      }
    }
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function snapshotFinanceiroCeoLocal() {
    return {
      despesas: lerCadastroArrayCru(DESPESAS_CEO_KEY),
      situacao: lerCadastroArrayCru(SITUACAO_PAG_CEO_KEY),
    };
  }

  function restaurarFinanceiroCeoLocal(snap) {
    if (!snap) return;
    const despesas = Array.isArray(snap.despesas) ? snap.despesas : [];
    const situacao = Array.isArray(snap.situacao) ? snap.situacao : [];
    if (typeof window.saveCadastro === "function") {
      try {
        window.saveCadastro(DESPESAS_CEO_KEY, despesas, { allowShrink: true });
        window.saveCadastro(SITUACAO_PAG_CEO_KEY, situacao, { allowShrink: true });
        return;
      } catch {
        /* ignore */
      }
    }
    try {
      localStorage.setItem(DESPESAS_CEO_KEY, JSON.stringify(despesas));
      localStorage.setItem(SITUACAO_PAG_CEO_KEY, JSON.stringify(situacao));
    } catch {
      /* ignore */
    }
  }

  function fecharModalResultadoNuvem() {
    const modal = document.getElementById("finCeoDespNuvemResultModal");
    if (!modal) return;
    if (modal.dataset.finCeoNuvemKind === "wait" && finCeoGravacaoEmCurso) return;
    modal.classList.add("hidden");
    modal.setAttribute("aria-hidden", "true");
    delete modal.dataset.finCeoNuvemKind;
  }

  function abrirModalResultadoNuvem(kind, texto) {
    const modal = document.getElementById("finCeoDespNuvemResultModal");
    const card = document.getElementById("finCeoDespNuvemResultCard");
    const titulo = document.getElementById("finCeoDespNuvemResultTitulo");
    const p = document.getElementById("finCeoDespNuvemResultTexto");
    const btn = document.getElementById("finCeoDespNuvemResultOkBtn");
    if (!modal) return;
    if (p) p.textContent = texto;
    if (titulo) {
      titulo.textContent =
        kind === "ok" ? "Dados gravados com segurança" : kind === "erro" ? "Gravação não concluída" : "A gravar";
    }
    card?.classList.toggle("portal-modal__card--fin-ceo-nuvem-ok", kind === "ok");
    card?.classList.toggle("portal-modal__card--fin-ceo-nuvem-erro", kind === "erro");
    if (btn) {
      btn.hidden = kind === "wait";
      btn.disabled = kind === "wait";
    }
    modal.dataset.finCeoNuvemKind = kind;
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
    if (finCeoNuvemWaitWatchdog) {
      window.clearTimeout(finCeoNuvemWaitWatchdog);
      finCeoNuvemWaitWatchdog = 0;
    }
    if (kind === "wait") {
      const opIdWatch = finCeoOpAtual && finCeoOpAtual.id;
      finCeoNuvemWaitWatchdog = window.setTimeout(() => {
        finCeoNuvemWaitWatchdog = 0;
        if (modal.dataset.finCeoNuvemKind !== "wait") return;
        if (finCeoGravacaoEmCurso) return;
        if (finCeoOpAtual && finCeoOpAtual.id === opIdWatch && finCeoOpAtual.status === "pending") {
          return;
        }
        concluirResultadoCeo(opIdWatch, "erro", MSG_NUVEM_ERRO);
      }, 50000);
    }
    if (kind !== "wait") btn?.focus();
  }

  function headersFinanceiroCeoApi() {
    return typeof window.__DK_portalApiHeaders === "function" ? window.__DK_portalApiHeaders() : {};
  }

  function bundleFinanceiroCeoLocal() {
    return {
      dk_financeiro_ceo_despesas_v1: lerCadastroArrayCru(DESPESAS_CEO_KEY),
      dk_financeiro_ceo_situacao_pag_v1: lerCadastroArrayCru(SITUACAO_PAG_CEO_KEY),
      dk_financeiro_ceo_fontes_v1: lerCadastroArrayCru(FONTES_CEO_KEY),
      dk_financeiro_ceo_cartoes_v1: lerCadastroArrayCru(CARTOES_CEO_KEY),
    };
  }

  function persistBundleFinanceiroCeo(data) {
    if (!data || typeof data !== "object") return;
    const gravar = () => {
      const local = bundleFinanceiroCeoLocal();
      const mergeDesp =
        typeof window.__DK_mergeFinanceiroCeoDespesas === "function"
          ? window.__DK_mergeFinanceiroCeoDespesas
          : (a, b) => [...(a || []), ...(b || [])];
      const mergeSit =
        typeof window.__DK_mergeFinanceiroCeoSituacaoPag === "function"
          ? window.__DK_mergeFinanceiroCeoSituacaoPag
          : (a, b) => [...(a || []), ...(b || [])];
      const mergeCard =
        typeof window.__DK_mergeFinanceiroCeoCartoes === "function"
          ? window.__DK_mergeFinanceiroCeoCartoes
          : (a, b) => [...(a || []), ...(b || [])];
      const unido = {
        dk_financeiro_ceo_despesas_v1: Array.isArray(data.dk_financeiro_ceo_despesas_v1)
          ? mergeDesp(local.dk_financeiro_ceo_despesas_v1, data.dk_financeiro_ceo_despesas_v1)
          : local.dk_financeiro_ceo_despesas_v1,
        dk_financeiro_ceo_situacao_pag_v1: Array.isArray(data.dk_financeiro_ceo_situacao_pag_v1)
          ? mergeSit(local.dk_financeiro_ceo_situacao_pag_v1, data.dk_financeiro_ceo_situacao_pag_v1)
          : local.dk_financeiro_ceo_situacao_pag_v1,
        dk_financeiro_ceo_fontes_v1: Array.isArray(data.dk_financeiro_ceo_fontes_v1)
          ? mergeCard(local.dk_financeiro_ceo_fontes_v1, data.dk_financeiro_ceo_fontes_v1)
          : local.dk_financeiro_ceo_fontes_v1,
        dk_financeiro_ceo_cartoes_v1: Array.isArray(data.dk_financeiro_ceo_cartoes_v1)
          ? mergeCard(local.dk_financeiro_ceo_cartoes_v1, data.dk_financeiro_ceo_cartoes_v1)
          : local.dk_financeiro_ceo_cartoes_v1,
      };
      const pairs = [
        [DESPESAS_CEO_KEY, unido.dk_financeiro_ceo_despesas_v1],
        [SITUACAO_PAG_CEO_KEY, unido.dk_financeiro_ceo_situacao_pag_v1],
        [FONTES_CEO_KEY, unido.dk_financeiro_ceo_fontes_v1],
        [CARTOES_CEO_KEY, unido.dk_financeiro_ceo_cartoes_v1],
      ];
      for (const [key, arr] of pairs) {
        if (!Array.isArray(arr)) continue;
        if (typeof window.saveCadastro === "function") {
          try {
            window.saveCadastro(key, arr);
            continue;
          } catch {
            /* ignore */
          }
        }
        try {
          localStorage.setItem(key, JSON.stringify(arr));
        } catch {
          /* ignore */
        }
      }
      if (typeof window.__DK_invalidateCadastroParseCache === "function") {
        try {
          window.__DK_invalidateCadastroParseCache(DESPESAS_CEO_KEY);
          window.__DK_invalidateCadastroParseCache(SITUACAO_PAG_CEO_KEY);
        } catch {
          /* ignore */
        }
      }
    };
    if (typeof window.__DK_runWithoutCloudPush === "function") window.__DK_runWithoutCloudPush(gravar);
    else gravar();
  }

  async function fetchFinanceiroCeoComTimeout(url, init, ms) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = window.setTimeout(() => {
      try {
        ctrl?.abort();
      } catch {
        /* ignore */
      }
    }, ms || 8000);
    try {
      return await fetch(url, ctrl ? { ...init, signal: ctrl.signal } : init);
    } finally {
      window.clearTimeout(timer);
    }
  }

  async function pullFinanceiroCeoDaNuvem() {
    try {
      const r = await fetchFinanceiroCeoComTimeout(`/api/cadastro-financeiro-ceo?nocache=${Date.now()}`, {
        headers: headersFinanceiroCeoApi(),
        cache: "no-store",
      }, 8000);
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok || !j.data || typeof j.data !== "object" || j.vazio) return false;
      persistBundleFinanceiroCeo(j.data);
      return true;
    } catch {
      return false;
    }
  }

  function montarPayloadBlocoCeo(bloco) {
    if (!bloco || typeof bloco !== "object") return null;
    const data = {};
    if (Array.isArray(bloco.despesas) && bloco.despesas.length) data.dk_financeiro_ceo_despesas_v1 = bloco.despesas;
    if (Array.isArray(bloco.situacao) && bloco.situacao.length) data.dk_financeiro_ceo_situacao_pag_v1 = bloco.situacao;
    if (Array.isArray(bloco.fontes) && bloco.fontes.length) data.dk_financeiro_ceo_fontes_v1 = bloco.fontes;
    if (Array.isArray(bloco.cartoes) && bloco.cartoes.length) data.dk_financeiro_ceo_cartoes_v1 = bloco.cartoes;
    return Object.keys(data).length ? data : null;
  }

  function carimbarRevisoesLinhaCeo(json) {
    const regs = json && Array.isArray(json.registros) ? json.registros : [];
    if (!regs.length) return;
    const desp = new Map(regs.filter((r) => r && r.tipo === "despesa" && r.id != null).map((r) => [String(r.id), r]));
    const sit = new Map(
      regs.filter((r) => r && r.tipo === "situacao" && (r.chave || r.id)).map((r) => [String(r.chave || r.id), r])
    );
    const aplicar = () => {
      if (desp.size) {
        const list = loadDespesasCeo();
        let mudou = false;
        for (let i = 0; i < list.length; i += 1) {
          const hit = desp.get(String(list[i] && list[i].id));
          if (!hit) continue;
          list[i] = {
            ...list[i],
            revision: hit.revision,
            created_at: hit.created_at || list[i].created_at,
            updated_at: hit.updated_at,
            deleted: hit.deleted === true ? true : list[i].deleted,
            deleted_at: hit.deleted_at || list[i].deleted_at || null,
          };
          mudou = true;
        }
        if (mudou) saveDespesasCeo(list);
      }
      if (sit.size && typeof window.saveCadastro === "function") {
        const lista = lerCadastroArrayCru(SITUACAO_PAG_CEO_KEY);
        let mudouSit = false;
        for (let i = 0; i < lista.length; i += 1) {
          const chave = String((lista[i] && (lista[i].chave || lista[i].id)) || "");
          const hit = sit.get(chave);
          if (!hit) continue;
          lista[i] = {
            ...lista[i],
            revision: hit.revision,
            created_at: hit.created_at || lista[i].created_at,
            updated_at: hit.updated_at,
          };
          mudouSit = true;
        }
        if (mudouSit) {
          try {
            window.saveCadastro(SITUACAO_PAG_CEO_KEY, lista, { allowShrink: true });
          } catch {
            /* ignore */
          }
        }
      }
    };
    if (typeof window.__DK_runWithoutCloudPush === "function") window.__DK_runWithoutCloudPush(aplicar);
    else aplicar();
  }

  function idsDespesaDoBloco(bloco) {
    const despesas = bloco && Array.isArray(bloco.despesas) ? bloco.despesas : [];
    return despesas.map((d) => String(d && d.id != null ? d.id : "").trim()).filter(Boolean);
  }

  async function confirmarLinhaGravadaCeo(bloco, operationId) {
    const ids = idsDespesaDoBloco(bloco);
    if (!ids.length) return { ok: false, found: null, reason: "sem_id" };
    const registros = [];
    for (const id of ids) {
      let r;
      try {
        r = await fetchFinanceiroCeoComTimeout(
          `/api/cadastro-financeiro-ceo?id=${encodeURIComponent(id)}`,
          { headers: headersFinanceiroCeoApi(), cache: "no-store" },
          15000
        );
      } catch {
        return { ok: false, found: null, reason: "confirmacao_indisponivel" };
      }
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok !== true) return { ok: false, found: null, reason: j.reason || "confirmacao_indisponivel" };
      if (j.found !== true) return { ok: false, found: false, id };
      if (String(j.operation_id || "") !== String(operationId || "")) {
        return { ok: false, found: true, reason: "operation_divergente" };
      }
      registros.push({
        tipo: "despesa",
        id: j.id,
        revision: j.revision,
        updated_at: j.updated_at,
      });
    }
    return {
      ok: true,
      found: true,
      operation_id: operationId || "",
      revision: registros[0] ? registros[0].revision : null,
      r: { success: true, fonte: "supabase", registros, confirmacao: "linha" },
    };
  }

  async function pushFinanceiroCeoParaNuvem(bloco, operationId) {
    const patch = montarPayloadBlocoCeo(bloco);
    if (!patch) return { ok: false, reason: "bloco_vazio" };
    /* ESPELHO SUPABASE INDISPONÍVEL do snapshot default não cancela este lançamento. */
    try {
      const r = await fetchFinanceiroCeoComTimeout("/api/cadastro-financeiro-ceo", {
        method: "POST",
        headers: { ...headersFinanceiroCeoApi(), "Content-Type": "application/json" },
        body: JSON.stringify({
          patch: true,
          bloco: true,
          data: patch,
          operationId: operationId || "",
        }),
        cache: "no-store",
      }, 45000);
      const j = await r.json().catch(() => ({}));
      if (r.status === 429) {
        const ra = Number(r.headers.get("Retry-After") || j.retryAfter) || 8;
        return { ok: false, reason: "rate_limited", status: 429, retryAfter: ra, r: j };
      }
      if (!r.ok || j.success !== true) return { ok: false, reason: j.reason || "erro", status: r.status, r: j };
      return { ok: true, r: j };
    } catch (err) {
      const nome = err && err.name;
      if (nome === "AbortError" || nome === "TimeoutError") return { ok: false, reason: "timeout" };
      return { ok: false, reason: "timeout" };
    }
  }

  async function enviarFinanceiroCeoNuvem(feedbackEl, mensagemOk, opts) {
    const exigirNuvem = Boolean(opts && opts.exigirNuvem);
    const operationId = opts && opts.operationId;
    if (typeof window.__DK_markLocalDataAuthority === "function") {
      try {
        window.__DK_markLocalDataAuthority();
      } catch {
        /* ignore */
      }
    }
    if (feedbackEl) feedbackEl.textContent = "A enviar para a nuvem…";
    try {
      const r = await enviarFinanceiroCeoNuvemIdempotente(opts && opts.bloco, operationId);
      if (nuvemPushResultOk(r)) {
        if (feedbackEl) feedbackEl.textContent = mensagemOk || MSG_NUVEM_OK;
        return { ok: true, r: r.r };
      }
      if (feedbackEl && !exigirNuvem) {
        feedbackEl.textContent =
          "FALHOU o envio à nuvem. Os dados estão neste PC. Não feche o browser — clique de novo em Cadastrar despesa ou A PAGAR.";
      }
      return { ok: false, r };
    } catch (err) {
      if (feedbackEl && !exigirNuvem) {
        feedbackEl.textContent =
          "FALHOU o envio à nuvem. Os dados estão neste PC. Não feche o browser — tente de novo.";
      }
      return { ok: false, error: err };
    }
  }

  async function enviarFinanceiroCeoNuvemIdempotente(bloco, operationId) {
    if (finCeoPostAtivo && finCeoPostAtivo.operationId === operationId) {
      return finCeoPostAtivo.promise;
    }
    const promise = (async () => {
      let ativo = 0;
      async function umPost() {
        if (ativo) return { ok: false, reason: "post_sobreposto" };
        ativo += 1;
        try {
          return await pushFinanceiroCeoParaNuvem(bloco, operationId);
        } finally {
          ativo -= 1;
        }
      }
      const primeira = await umPost();
      if (nuvemPushResultOk(primeira)) return primeira;
      if (primeira && (primeira.reason === "cloud_budget" || primeira.status === 503)) return primeira;
      if (!primeira || primeira.reason !== "timeout") return primeira || { ok: false, reason: "erro" };
      const conf = await confirmarLinhaGravadaCeo(bloco, operationId);
      if (conf.found === true && String(conf.operation_id || "") === String(operationId || "")) return conf;
      if (conf.found === false) {
        const segunda = await umPost();
        if (nuvemPushResultOk(segunda)) return segunda;
        if (segunda && segunda.reason === "timeout") {
          const conf2 = await confirmarLinhaGravadaCeo(bloco, operationId);
          if (conf2.found === true && String(conf2.operation_id || "") === String(operationId || "")) return conf2;
        }
        return segunda || { ok: false, reason: "nao_gravado" };
      }
      return { ok: false, reason: conf.reason || "nao_gravado" };
    })();
    finCeoPostAtivo = { operationId, promise };
    try {
      return await promise;
    } finally {
      if (finCeoPostAtivo && finCeoPostAtivo.promise === promise) finCeoPostAtivo = null;
    }
  }

  function atualizarTelasAposDespesaGravada() {
    renderListaDespesas();
    renderResumoCadastroDespesas();
    if (paneAberto === "dashboard") renderDashboard();
    if (paneAberto === "relatorio") aplicarRelatorio();
    if (paneAberto === "grafico-despesas") renderGraficoDespesas();
    if (paneAberto === "rotatividade-financeira") renderRotatividadeFinanceira();
    if (paneAberto === "periodo") renderResumoPeriodoCeo();
    if (paneAberto === "simulacao") renderResumoSimulacaoCeo();
  }

  function pintarTotaisBlocoCeo() {
    const totEl = document.getElementById("finCeoDespEndivTotalValor");
    const abertoEl = document.getElementById("finCeoDespEndivAbertoValor");
    const totHint = document.getElementById("finCeoDespEndivTotalHint");
    const abertoHint = document.getElementById("finCeoDespEndivAbertoHint");
    if (!totEl || !abertoEl || !ceoTotaisBloco) return;
    totEl.textContent = brl(ceoTotaisBloco.total);
    abertoEl.textContent = brl(ceoTotaisBloco.aberto);
    if (totHint) totHint.textContent = `${ceoTotaisBloco.qtd} lançamento(s) na tabela`;
    if (abertoHint) {
      abertoHint.textContent =
        ceoTotaisBloco.qtdAberto === 1 ? "1 parcela a pagar" : `${ceoTotaisBloco.qtdAberto} parcelas a pagar`;
    }
  }

  function ajustarTotaisBlocoCeo(delta) {
    if (!ceoTotaisBloco) {
      ceoTotaisBloco = { total: 0, aberto: 0, qtd: 0, qtdAberto: 0 };
    }
    ceoTotaisBloco.total += Number(delta.total) || 0;
    ceoTotaisBloco.aberto += Number(delta.aberto) || 0;
    ceoTotaisBloco.qtd += Number(delta.qtd) || 0;
    ceoTotaisBloco.qtdAberto += Number(delta.qtdAberto) || 0;
    if (ceoTotaisBloco.qtd < 0) ceoTotaisBloco.qtd = 0;
    if (ceoTotaisBloco.qtdAberto < 0) ceoTotaisBloco.qtdAberto = 0;
    pintarTotaisBlocoCeo();
    recalcularSubtotaisUnidadeDaLista();
  }

  function aplicarBlocoNaTela(blocoUi) {
    if (!blocoUi || !blocoUi.tipo) {
      atualizarTelasAposDespesaGravada();
      return;
    }
    const body = document.getElementById("finCeoDespesasBody");
    const wrap = document.getElementById("finCeoDespesasTableWrap");
    const valor = Number(blocoUi.valor) || 0;
    if (blocoUi.tipo === "pagar") {
      const tr = body?.querySelector(
        `tr[data-ceo-desp-id="${String(blocoUi.despesaId).replace(/"/g, "")}"][data-ceo-pag="${Number(blocoUi.pagNum) || 1}"]`
      );
      if (tr) {
        const cel = tr.querySelector(".fin-ceo-desp-lista__cel-situacao");
        if (cel) cel.innerHTML = `<span class="fin-ceo-desp-situacao-btn fin-ceo-desp-situacao-btn--pago" aria-label="Pago">PAGO</span>`;
        const celLancamento = tr.querySelector(".fin-ceo-desp-lista__cel-lancamento");
        const dtPagamento = new Date(blocoUi.pagoEm || "");
        if (celLancamento && !Number.isNaN(dtPagamento.getTime())) {
          celLancamento.querySelector(".fin-ceo-desp-pagamento-data")?.remove();
          celLancamento.insertAdjacentHTML(
            "beforeend",
            `<small class="fin-ceo-desp-pagamento-data">PAGO EM ${esc(fmtBrDate(dtPagamento))}</small>`
          );
        }
        tr.classList.remove("fin-ceo-desp-row--vencida");
        body.appendChild(tr);
      }
      ajustarTotaisBlocoCeo({ aberto: -valor, qtdAberto: -1 });
      return;
    }
    if (blocoUi.tipo === "apagar") {
      const tr = body?.querySelector(
        `tr[data-ceo-desp-id="${String(blocoUi.despesaId).replace(/"/g, "")}"][data-ceo-pag="${Number(blocoUi.pagNum) || 1}"]`
      );
      const eraAberto = tr && !tr.querySelector(".fin-ceo-desp-situacao-btn--pago");
      tr?.remove();
      ajustarTotaisBlocoCeo({
        total: -valor,
        aberto: eraAberto ? -valor : 0,
        qtd: -1,
        qtdAberto: eraAberto ? -1 : 0,
      });
      return;
    }
    if (blocoUi.tipo === "apagar-serie") {
      const id = String(blocoUi.despesaId || "").replace(/"/g, "");
      body?.querySelectorAll(`tr[data-ceo-desp-id="${id}"]`).forEach((tr) => tr.remove());
      ajustarTotaisBlocoCeo({
        total: -(Number(blocoUi.total) || 0),
        aberto: -(Number(blocoUi.aberto) || 0),
        qtd: -(Number(blocoUi.qtd) || 0),
        qtdAberto: -(Number(blocoUi.qtdAberto) || 0),
      });
      return;
    }
    if (blocoUi.tipo === "lancar" && blocoUi.despesa) {
      const d = normalizeDespesa(blocoUi.despesa);
      const { tipo, desc } = detalheDespesaLista(d);
      const pagos = expandirPagamentosDespesa(d, d.repeticoes);
      const linhas = pagos.map((p, idx) => ceoListaLinhaFromPagamento(d, p, tipo, desc, idx === 0));
      if (body && linhas.length) {
        wrap?.classList.add("fin-ceo-desp-lista--com-dados");
        const vazia = body.querySelector(".fin-ceo-desp-lista__vazia");
        if (vazia) body.innerHTML = "";
        const html = linhas.map(renderListaDespesaRowHtml).join("");
        body.insertAdjacentHTML("afterbegin", html);
      }
      const soma = linhas.reduce((s, r) => s + (Number(r.valor) || 0), 0);
      ajustarTotaisBlocoCeo({ total: soma, aberto: soma, qtd: linhas.length, qtdAberto: linhas.length });
      return;
    }
    atualizarTelasAposDespesaGravada();
  }

  async function gravarFinanceiroCeoComSeguranca(aplicarMutacao, aposSucesso, bloco, operationId) {
    if (finCeoGravacaoEmCurso) return { ok: false, reason: "em_curso" };
    const opId = operationId || novoOperationIdCeo("gravacao", Date.now());
    finCeoOpAtual = { id: opId, status: "pending" };
    finCeoGravacaoEmCurso = true;
    setBotoesGravacaoCeoDisabled(true);
    const snap = snapshotFinanceiroCeoLocal();
    const fb = document.getElementById("finCeoDespFeedback");
    try {
      if (typeof window.__DK_runWithoutCloudPush === "function") {
        window.__DK_runWithoutCloudPush(aplicarMutacao);
      } else {
        aplicarMutacao();
      }
      abrirModalResultadoNuvem("wait", "A gravar os dados com segurança…");
      if (fb) fb.textContent = "A gravar os dados com segurança…";
      const r = await enviarFinanceiroCeoNuvem(null, MSG_NUVEM_OK, {
        exigirNuvem: true,
        bloco,
        operationId: opId,
      });
      if (!nuvemPushResultOk(r)) {
        if (finCeoOpAtual && finCeoOpAtual.id === opId && finCeoOpAtual.status !== "ok") {
          if (typeof window.__DK_runWithoutCloudPush === "function") {
            window.__DK_runWithoutCloudPush(() => restaurarFinanceiroCeoLocal(snap));
          } else {
            restaurarFinanceiroCeoLocal(snap);
          }
        }
        concluirResultadoCeo(opId, "erro", MSG_NUVEM_ERRO);
        if (fb && finCeoOpAtual && finCeoOpAtual.status === "erro") fb.textContent = MSG_NUVEM_ERRO;
        setBotoesGravacaoCeoDisabled(false);
        return { ok: false, r, operationId: opId };
      }
      concluirResultadoCeo(opId, "ok", MSG_NUVEM_OK);
      carimbarRevisoesLinhaCeo(r && r.r);
      if (fb) fb.textContent = MSG_NUVEM_OK;
      if (typeof aposSucesso === "function") {
        window.setTimeout(() => {
          try {
            aposSucesso();
          } catch {
            /* ignore */
          }
        }, 0);
      }
      return { ok: true, r, operationId: opId };
    } catch (err) {
      if (finCeoOpAtual && finCeoOpAtual.id === opId && finCeoOpAtual.status !== "ok") {
        if (typeof window.__DK_runWithoutCloudPush === "function") {
          window.__DK_runWithoutCloudPush(() => restaurarFinanceiroCeoLocal(snap));
        } else {
          restaurarFinanceiroCeoLocal(snap);
        }
      }
      concluirResultadoCeo(opId, "erro", MSG_NUVEM_ERRO);
      if (fb && finCeoOpAtual && finCeoOpAtual.status === "erro") fb.textContent = MSG_NUVEM_ERRO;
      return { ok: false, error: err, operationId: opId };
    } finally {
      finCeoGravacaoEmCurso = false;
      setBotoesGravacaoCeoDisabled(false);
    }
  }

  function isAtalhoLocadora() {
    return Boolean(modoAtalhoLocadora);
  }

  function aplicarChromeAtalhoLocadora(on) {
    modoAtalhoLocadora = Boolean(on);
    window.__DK_finCeoAtalhoLocadora = modoAtalhoLocadora;
    document.getElementById("view-financeiro-ceo")?.classList.toggle("fin-ceo-atalho-locadora", modoAtalhoLocadora);
    const titulo = document.getElementById("financeiro-ceo-page-title");
    if (titulo) titulo.textContent = modoAtalhoLocadora ? "FINANCEIRO" : "FINANCEIRO CEO";
    const brand = document.getElementById("finCeoBrand");
    if (brand) brand.textContent = modoAtalhoLocadora ? "FINANCEIRO" : "FINANCEIRO CEO";
    const lead = document.getElementById("finCeoDespLead");
    if (lead) lead.innerHTML = modoAtalhoLocadora ? LEAD_DESPESA_ATALHO : LEAD_DESPESA_CEO;
  }
  if (!panel) return;

  let bound = false;
  let paneAberto = "";
  let ultimaDespesaSalvaId = "";
  let finCeoDespConfirmPending = null;
  /** @type {{ entry: object, edit: object|null } | null} */
  let finCeoDespDupPending = null;
  /** @type {{ despesaId: string, pagNum: number, data: Date, row: object } | null} */
  let finCeoDespPagoPending = null;
  /** @type {object[] | null} */
  let finCeoDespPagarAtrasoPending = null;
  /** @type {{ mode: 'single'|'future', despesaId: string, pagamentoNumero: number } | null} */
  let finCeoDespEditState = null;
  let ceoDashProjCache = null;
  const ceoDashAnosAtivos = new Set(CEO_ANOS_PAINEL);

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function brl(n) {
    const v = Number(n) || 0;
    if (typeof window.currencyBRL === "function") return window.currencyBRL(v);
    return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }

  function parseValor(raw) {
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
    if (typeof window.parseCurrencyBR === "function") {
      const n = Number(window.parseCurrencyBR(raw));
      return Number.isFinite(n) ? n : 0;
    }
    const s = String(raw || "").replace(/[R$\s]/g, "");
    if (!s) return 0;
    const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
    return Number.isFinite(n) ? n : 0;
  }

  function parseBrDate(raw) {
    const s = String(raw || "").trim();
    if (!s) return null;
    const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?$/);
    if (m) {
      const d = Number(m[1]);
      const mo = Number(m[2]) - 1;
      let y = m[3] ? Number(m[3]) : new Date().getFullYear();
      if (y < 100) y += 2000;
      const dt = new Date(y, mo, d);
      return Number.isNaN(dt.getTime()) ? null : dt;
    }
    const iso = new Date(s);
    return Number.isNaN(iso.getTime()) ? null : iso;
  }

  function fmtBrDate(d) {
    if (!(d instanceof Date) || Number.isNaN(d.getTime())) return "";
    return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  }

  function ymd(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function monthKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }

  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function ultimoDiaDoMesCeo(ano, mes0) {
    return new Date(ano, mes0 + 1, 0).getDate();
  }

  /**
   * Vencimento no mês: se o dia âncora não existe, acumula no último dia.
   * Meses de 30: dia 31 → dia 30. Fevereiro: 29/30/31 → 28 (ou 29 no bissexto).
   */
  function dataVencimentoDespesaNoMesCeo(ano, mes0, diaAncora) {
    const dia = Math.max(1, Number(diaAncora) || 1);
    const ultimo = ultimoDiaDoMesCeo(ano, mes0);
    return new Date(ano, mes0, Math.min(dia, ultimo));
  }

  function addMonths(d, n) {
    const alvo = new Date(d.getFullYear(), d.getMonth() + n, 1);
    return dataVencimentoDespesaNoMesCeo(alvo.getFullYear(), alvo.getMonth(), d.getDate());
  }

  function addDaysCeo(d, n) {
    const x = startOfDay(d);
    x.setDate(x.getDate() + Number(n) || 0);
    return x;
  }

  function slugId(label, prefix) {
    const base = String(label || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48);
    return base || `${prefix}_${Date.now()}`;
  }

  function isParticulares(catId) {
    return String(catId || "") === "PARTICULARES";
  }

  function isCategoriaDk(catId) {
    return !isParticulares(catId) && CATEGORIAS_CEO.some((c) => c.id === catId && c.id !== "PARTICULARES");
  }

  function labelCategoria(id) {
    return CATEGORIAS_CEO.find((c) => c.id === id)?.label || LEGADO_CATEGORIA_LABEL[id] || String(id || "—");
  }

  function categoriaValida(id) {
    return CATEGORIAS_CEO.some((c) => c.id === id) || Boolean(LEGADO_CATEGORIA_LABEL[id]);
  }

  function labelRubrica(id) {
    return RUBRICAS_DK.find((r) => r.id === id)?.label || String(id || "—");
  }

  function rubricaValida(id) {
    return RUBRICAS_DK.some((r) => r.id === id);
  }

  function labelTipoParticular(id) {
    return TIPOS_PARTICULARES.find((t) => t.id === id)?.label || String(id || "—");
  }

  function tipoParticularValido(id) {
    return TIPOS_PARTICULARES.some((t) => t.id === id);
  }

  function tipoParticularExigeCartao(id) {
    return Boolean(TIPOS_PARTICULARES.find((t) => t.id === id)?.exigeCartao);
  }

  function inferirTipoParticularLegado(d) {
    if (d?.tipoParticular && tipoParticularValido(d.tipoParticular)) return d.tipoParticular;
    if (d?.cartaoCredito) return "CARTAO_CREDITO";
    return TIPOS_PARTICULARES[0].id;
  }

  function onlyDigitsCeo(s) {
    return String(s ?? "").replace(/\D/g, "");
  }

  function formatCpfCnpjCeo(digits) {
    const d = onlyDigitsCeo(digits);
    if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
    if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
    return String(digits || "").trim();
  }

  function normalizeBancoCartaoCeo(raw) {
    const t = String(raw || "")
      .trim()
      .toUpperCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ");
    if (!t) return "";
    const alias = {
      SICRED: "SICREDI",
      ITAU: "ITAÚ",
      "ITAU": "ITAÚ",
      NUBANK: "NU",
      CARREFUL: "CARREFOUR",
      CARREFOUR: "CARREFOUR",
      RENER: "RENNER",
      RENNER: "RENNER",
      "BANCO DO BRASIL": "BANCO DO BRASIL",
      BB: "BANCO DO BRASIL",
    };
    if (alias[t]) return alias[t];
    const found = BANCOS_CARTAO_CEO.find((b) => {
      const nb = b
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase();
      return nb === t || b.toUpperCase() === String(raw || "").trim().toUpperCase();
    });
    return found || String(raw || "").trim().toUpperCase();
  }

  function montarLabelCartaoCeo(finais, banco, titularDoc, titularLabel) {
    const f = onlyDigitsCeo(finais).slice(0, 4);
    const b = normalizeBancoCartaoCeo(banco);
    const docFmt = formatCpfCnpjCeo(titularDoc);
    const extra = docFmt || String(titularLabel || "").trim();
    if (!f && !b && !extra) return "";
    const parts = [];
    if (f) parts.push(`****${f}`);
    if (b) parts.push(b);
    if (extra) parts.push(extra);
    return parts.join(" · ");
  }

  function normalizeCartao(raw) {
    const finais = onlyDigitsCeo(raw?.finais || "").slice(0, 4);
    const banco = normalizeBancoCartaoCeo(raw?.banco || "");
    const titularDoc = onlyDigitsCeo(raw?.titularDoc || raw?.doc || "").slice(0, 14);
    const titularLabel = String(raw?.titularLabel || "").trim();
    let label = String(raw?.label || "").trim();
    const composed = montarLabelCartaoCeo(finais, banco, titularDoc, titularLabel);
    if (composed) label = composed;
    if (!label && finais) label = `****${finais}`;
    const idBase =
      finais || banco || titularDoc
        ? `CARTAO_${finais || "XXXX"}_${slugId(banco || "BANCO", "B")}_${titularDoc || "DOC"}`
        : slugId(label, "CARTAO");
    const id = String(raw?.id || idBase).trim() || idBase;
    return {
      id,
      label: label || id,
      finais,
      banco,
      titularDoc,
      titularLabel,
    };
  }

  function loadJsonArrayCeo(key) {
    try {
      const raw = localStorage.getItem(key);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function saveJsonArrayCeo(key, list) {
    const payload = Array.isArray(list) ? list : [];
    try {
      localStorage.setItem(key, JSON.stringify(payload));
    } catch {
      /* ignore */
    }
    if (typeof window.saveCadastro === "function") {
      try {
        window.saveCadastro(key, payload, { bypassImmutabilidadeCadastro: true });
      } catch {
        /* ignore */
      }
    }
  }

  function loadCartoesCeoRaw() {
    return loadJsonArrayCeo(CARTOES_CEO_KEY);
  }

  function saveCartoesCeo(list) {
    const payload = Array.isArray(list) ? list.map(normalizeCartao).filter((c) => c.label) : [];
    saveJsonArrayCeo(CARTOES_CEO_KEY, payload);
    if (typeof window.__DK_pushCloudSnapshotNow === "function") {
      window.__DK_pushCloudSnapshotNow({ force: true }).catch(() => {});
    }
  }

  function migrarFontesLegadoParaCartoes() {
    if (loadCartoesCeoRaw().length) return;
    try {
      const raw = localStorage.getItem(FONTES_CEO_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr) || !arr.length) return;
      saveCartoesCeo(arr.map(normalizeCartao));
    } catch {
      /* ignore */
    }
  }

  function getCartoesLista() {
    return loadCartoesCeoRaw()
      .map(normalizeCartao)
      .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
  }

  function labelCartao(id) {
    return getCartoesLista().find((c) => c.id === id)?.label || String(id || "—");
  }

  function cartaoValido(id) {
    return getCartoesLista().some((c) => c.id === id);
  }

  function getFinaisMemoria() {
    const fromMem = loadJsonArrayCeo(CARTAO_FINAIS_MEM_KEY)
      .map((x) => onlyDigitsCeo(x).slice(0, 4))
      .filter((d) => d.length === 4);
    const fromCards = getCartoesLista()
      .map((c) => onlyDigitsCeo(c.finais).slice(0, 4))
      .filter((d) => d.length === 4);
    return Array.from(new Set([...fromMem, ...fromCards])).sort();
  }

  function memorizarFinaisCartao(finais) {
    const d = onlyDigitsCeo(finais).slice(0, 4);
    if (d.length !== 4) return false;
    const list = getFinaisMemoria();
    if (list.includes(d)) {
      refreshCartaoDatalists();
      return false;
    }
    saveJsonArrayCeo(CARTAO_FINAIS_MEM_KEY, [...list, d]);
    refreshCartaoDatalists();
    return true;
  }

  function getBancosMemoria() {
    const fromMem = loadJsonArrayCeo(CARTAO_BANCOS_MEM_KEY)
      .map(normalizeBancoCartaoCeo)
      .filter(Boolean);
    const fromCards = getCartoesLista()
      .map((c) => normalizeBancoCartaoCeo(c.banco))
      .filter(Boolean);
    return Array.from(new Set([...BANCOS_CARTAO_CEO, ...fromMem, ...fromCards])).sort((a, b) =>
      a.localeCompare(b, "pt-BR")
    );
  }

  function memorizarBancoCartao(banco) {
    const b = normalizeBancoCartaoCeo(banco);
    if (!b) return false;
    const custom = loadJsonArrayCeo(CARTAO_BANCOS_MEM_KEY).map(normalizeBancoCartaoCeo).filter(Boolean);
    if (BANCOS_CARTAO_CEO.includes(b) || custom.includes(b)) {
      refreshCartaoDatalists();
      return false;
    }
    saveJsonArrayCeo(CARTAO_BANCOS_MEM_KEY, [...custom, b]);
    refreshCartaoDatalists();
    return true;
  }

  function normalizeDocMemoria(raw) {
    if (raw && typeof raw === "object") {
      const digits = onlyDigitsCeo(raw.digits || raw.doc || "").slice(0, 14);
      const label = String(raw.label || "").trim() || formatCpfCnpjCeo(digits);
      return { label, digits };
    }
    const s = String(raw || "").trim();
    const digits = onlyDigitsCeo(s).slice(0, 14);
    if (digits.length === 11 || digits.length === 14) {
      return { label: formatCpfCnpjCeo(digits), digits };
    }
    return { label: s, digits: "" };
  }

  function getDocsMemoria() {
    const map = new Map();
    const put = (raw) => {
      const n = normalizeDocMemoria(raw);
      if (!n.label && !n.digits) return;
      const key = n.digits || n.label.toLowerCase();
      if (!map.has(key)) map.set(key, n);
    };
    DOCS_CARTAO_CEO_SEED.forEach(put);
    loadJsonArrayCeo(CARTAO_DOCS_MEM_KEY).forEach(put);
    getCartoesLista().forEach((c) => {
      if (c.titularDoc || c.titularLabel) {
        put({ digits: c.titularDoc, label: c.titularLabel || formatCpfCnpjCeo(c.titularDoc) });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
  }

  function memorizarDocCartao(raw) {
    const n = normalizeDocMemoria(raw);
    if (!n.label && !n.digits) return false;
    if (!n.digits && DOCS_CARTAO_CEO_SEED.some((s) => s.label === n.label)) {
      refreshCartaoDatalists();
      return false;
    }
    const list = getDocsMemoria();
    const exists = list.some(
      (d) => (n.digits && d.digits === n.digits) || (!n.digits && d.label === n.label)
    );
    if (exists) {
      refreshCartaoDatalists();
      return false;
    }
    const custom = loadJsonArrayCeo(CARTAO_DOCS_MEM_KEY).map(normalizeDocMemoria);
    custom.push(n);
    saveJsonArrayCeo(CARTAO_DOCS_MEM_KEY, custom);
    refreshCartaoDatalists();
    return true;
  }

  function refreshCartaoDatalists() {
    const dlFin = document.getElementById("finCeoDespCartaoFinaisList");
    if (dlFin) {
      dlFin.innerHTML = getFinaisMemoria()
        .map((d) => `<option value="${esc(d)}"></option>`)
        .join("");
    }
    const dlBan = document.getElementById("finCeoDespCartaoBancoList");
    if (dlBan) {
      dlBan.innerHTML = getBancosMemoria()
        .map((b) => `<option value="${esc(b)}"></option>`)
        .join("");
    }
    const dlDoc = document.getElementById("finCeoDespCartaoDocList");
    if (dlDoc) {
      dlDoc.innerHTML = getDocsMemoria()
        .map((d) => {
          const val = d.digits ? formatCpfCnpjCeo(d.digits) : d.label;
          const lab = d.digits && d.label && d.label !== val ? d.label : "";
          return lab
            ? `<option value="${esc(val)}" label="${esc(lab)}"></option>`
            : `<option value="${esc(val)}"></option>`;
        })
        .join("");
    }
  }

  function lerCamposCartaoForm() {
    const finais = onlyDigitsCeo(document.getElementById("finCeoDespCartaoFinais")?.value).slice(0, 4);
    const banco = normalizeBancoCartaoCeo(document.getElementById("finCeoDespCartaoBanco")?.value);
    const docRaw = String(document.getElementById("finCeoDespCartaoDoc")?.value || "").trim();
    const digits = onlyDigitsCeo(docRaw).slice(0, 14);
    let titularDoc = "";
    let titularLabel = "";
    if (digits.length === 11 || digits.length === 14) {
      titularDoc = digits;
      const known = getDocsMemoria().find((d) => d.digits === digits);
      titularLabel = known?.label || formatCpfCnpjCeo(digits);
    } else if (docRaw) {
      const known = getDocsMemoria().find((d) => d.label === docRaw);
      if (known?.digits) {
        titularDoc = known.digits;
        titularLabel = known.label;
      } else {
        titularLabel = docRaw;
      }
    }
    return { finais, banco, titularDoc, titularLabel };
  }

  function preencherCamposCartaoForm(cartaoId) {
    const c = getCartoesLista().find((x) => x.id === cartaoId);
    const fin = document.getElementById("finCeoDespCartaoFinais");
    const ban = document.getElementById("finCeoDespCartaoBanco");
    const doc = document.getElementById("finCeoDespCartaoDoc");
    const hid = document.getElementById("finCeoDespCartao");
    if (!c) {
      if (fin) fin.value = "";
      if (ban) ban.value = "";
      if (doc) doc.value = "";
      if (hid) hid.value = "";
      return;
    }
    if (fin) fin.value = c.finais || "";
    if (ban) ban.value = c.banco || "";
    if (doc) {
      doc.value = c.titularDoc
        ? formatCpfCnpjCeo(c.titularDoc)
        : c.titularLabel || "";
    }
    if (hid) hid.value = c.id;
  }

  function limparCamposCartaoForm() {
    const fin = document.getElementById("finCeoDespCartaoFinais");
    const ban = document.getElementById("finCeoDespCartaoBanco");
    const doc = document.getElementById("finCeoDespCartaoDoc");
    const hid = document.getElementById("finCeoDespCartao");
    if (fin) fin.value = "";
    if (ban) ban.value = "";
    if (doc) doc.value = "";
    if (hid) hid.value = "";
  }

  function cartaoBateFinais(c, finais) {
    const f = onlyDigitsCeo(finais).slice(0, 4);
    if (f.length !== 4 || !c) return false;
    if (onlyDigitsCeo(c.finais).slice(0, 4) === f) return true;
    const m = String(c.label || "").match(/\*{4}(\d{4})/);
    return Boolean(m && m[1] === f);
  }

  /** Último cartão do histórico com os mesmos 4 finais (preferência: uso recente em despesas). */
  function buscarCartaoHistoricoPorFinais(finais) {
    const f = onlyDigitsCeo(finais).slice(0, 4);
    if (f.length !== 4) return null;
    const raw = loadCartoesCeoRaw().map(normalizeCartao);
    const matches = raw.filter((c) => cartaoBateFinais(c, f));
    if (!matches.length) return null;

    const byId = new Map(matches.map((c) => [c.id, c]));
    let best = null;
    let bestTs = -1;
    loadDespesasCeo()
      .map(normalizeDespesa)
      .forEach((d) => {
        const id = String(d.cartaoCredito || "").trim();
        if (!id || !byId.has(id)) return;
        const ts = Date.parse(String(d.cadastradoEm || "")) || 0;
        if (ts >= bestTs) {
          bestTs = ts;
          best = byId.get(id);
        }
      });
    if (best) return best;

    for (let i = raw.length - 1; i >= 0; i -= 1) {
      if (cartaoBateFinais(raw[i], f)) return raw[i];
    }
    return matches[matches.length - 1];
  }

  /** Se os 4 finais já existem, preenche banco e CPF/CNPJ do histórico. */
  function aplicarHistoricoCartaoPorFinais() {
    const fin = document.getElementById("finCeoDespCartaoFinais");
    const ban = document.getElementById("finCeoDespCartaoBanco");
    const doc = document.getElementById("finCeoDespCartaoDoc");
    const hid = document.getElementById("finCeoDespCartao");
    const f = onlyDigitsCeo(fin?.value).slice(0, 4);
    if (f.length !== 4) return null;
    const hist = buscarCartaoHistoricoPorFinais(f);
    if (!hist) {
      if (hid) hid.value = "";
      return null;
    }
    if (ban && hist.banco) ban.value = hist.banco;
    if (doc) {
      if (hist.titularDoc) doc.value = formatCpfCnpjCeo(hist.titularDoc);
      else if (hist.titularLabel) doc.value = hist.titularLabel;
    }
    if (hid) hid.value = hist.id;
    return hist;
  }

  function upsertCartaoFromForm(opts = {}) {
    const { silent = false } = opts;
    const { finais, banco, titularDoc, titularLabel } = lerCamposCartaoForm();
    if (finais.length === 4) memorizarFinaisCartao(finais);
    if (banco) memorizarBancoCartao(banco);
    if (titularDoc || titularLabel) memorizarDocCartao({ digits: titularDoc, label: titularLabel });

    if (finais.length !== 4 || !banco || (!titularDoc && !titularLabel)) {
      if (!silent) return null;
      return null;
    }
    const card = normalizeCartao({
      finais,
      banco,
      titularDoc,
      titularLabel,
      usadoEm: new Date().toISOString(),
    });
    const list = getCartoesLista().filter((c) => c.id !== card.id);
    list.push(card);
    saveCartoesCeo(list);
    const hid = document.getElementById("finCeoDespCartao");
    if (hid) hid.value = card.id;
    refreshCartaoDatalists();
    return card;
  }

  function formatarInputCartaoDocMask() {
    const inp = document.getElementById("finCeoDespCartaoDoc");
    if (!inp) return;
    const d = onlyDigitsCeo(inp.value).slice(0, 14);
    if (d.length <= 11) {
      let out = d;
      if (d.length > 9) out = d.replace(/(\d{3})(\d{3})(\d{3})(\d{0,2})/, "$1.$2.$3-$4");
      else if (d.length > 6) out = d.replace(/(\d{3})(\d{3})(\d{0,3})/, "$1.$2.$3");
      else if (d.length > 3) out = d.replace(/(\d{3})(\d{0,3})/, "$1.$2");
      inp.value = out;
    } else {
      let out = d;
      if (d.length > 12) out = d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{0,2})/, "$1.$2.$3/$4-$5");
      else if (d.length > 8) out = d.replace(/(\d{2})(\d{3})(\d{3})(\d{0,4})/, "$1.$2.$3/$4");
      else if (d.length > 5) out = d.replace(/(\d{2})(\d{3})(\d{0,3})/, "$1.$2.$3");
      else if (d.length > 2) out = d.replace(/(\d{2})(\d{0,3})/, "$1.$2");
      inp.value = out;
    }
  }

  function renderCartaoSelect() {
    refreshCartaoDatalists();
    const hid = document.getElementById("finCeoDespCartao");
    if (hid && hid.value && cartaoValido(hid.value)) {
      preencherCamposCartaoForm(hid.value);
    }
  }

  function renderCategoriaSelect() {
    const sel = document.getElementById("finCeoDespCategoria");
    if (!sel) return;
    if (isAtalhoLocadora()) {
      sel.innerHTML = `<option value="${esc(CAT_DK_LOCADORA)}">DK Locadora</option>`;
      sel.value = CAT_DK_LOCADORA;
      sel.disabled = true;
      return;
    }
    sel.disabled = false;
    const atual = sel.value;
    sel.innerHTML = CATEGORIAS_CEO.map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join("");
    if (categoriaValida(atual)) sel.value = atual;
    else sel.selectedIndex = 0;
  }

  function renderRubricaSelect() {
    const sel = document.getElementById("finCeoDespRubrica");
    if (!sel) return;
    const atual = sel.value;
    sel.innerHTML = RUBRICAS_DK.map((r) => `<option value="${esc(r.id)}">${esc(r.label)}</option>`).join("");
    if (rubricaValida(atual)) sel.value = atual;
    else sel.selectedIndex = 0;
  }

  function renderTipoParticularSelect() {
    const sel = document.getElementById("finCeoDespTipoParticular");
    if (!sel) return;
    const atual = sel.value;
    sel.innerHTML = TIPOS_PARTICULARES.map((t) => `<option value="${esc(t.id)}">${esc(t.label)}</option>`).join("");
    if (tipoParticularValido(atual)) sel.value = atual;
    else sel.selectedIndex = 0;
  }

  function toggleTipoParticularUi() {
    const tipo = document.getElementById("finCeoDespTipoParticular")?.value || TIPOS_PARTICULARES[0].id;
    const exigeCartao = tipoParticularExigeCartao(tipo);
    document.getElementById("finCeoWrapCartao")?.classList.toggle("hidden", !exigeCartao);
    const cart = document.getElementById("finCeoDespCartao");
    if (cart) cart.required = false;
    const fin = document.getElementById("finCeoDespCartaoFinais");
    const ban = document.getElementById("finCeoDespCartaoBanco");
    const doc = document.getElementById("finCeoDespCartaoDoc");
    if (fin) fin.required = exigeCartao;
    if (ban) ban.required = exigeCartao;
    if (doc) doc.required = exigeCartao;
    if (exigeCartao) refreshCartaoDatalists();
    const desc = document.getElementById("finCeoDespDescricao");
    const descLab = document.querySelector("#finCeoWrapDescricao span");
    const hint = document.getElementById("finCeoDespDetalheHint");
    if (descLab) descLab.textContent = exigeCartao ? "Descrição" : "Detalhe da despesa";
    if (desc) {
      desc.placeholder = exigeCartao
        ? "Ex.: Supermercado, farmácia…"
        : "Ex.: Parcela moto, conta de luz, complemento…";
      desc.required = exigeCartao || tipo === "OUTROS";
    }
    if (hint) {
      hint.textContent = exigeCartao
        ? "Obrigatório para lançamento no cartão."
        : "Opcional — identifica quem ou o quê da despesa (coluna Detalhe na tabela).";
    }
  }

  function toggleCategoriaDespesaUi() {
    const cat = document.getElementById("finCeoDespCategoria")?.value || CATEGORIAS_CEO[0].id;
    const particulares = isParticulares(cat);
    document.getElementById("finCeoWrapRubrica")?.classList.toggle("hidden", particulares);
    document.getElementById("finCeoWrapTipoParticular")?.classList.toggle("hidden", !particulares);
    document.getElementById("finCeoWrapDescricao")?.classList.remove("hidden");
    const rub = document.getElementById("finCeoDespRubrica");
    const tipo = document.getElementById("finCeoDespTipoParticular");
    const desc = document.getElementById("finCeoDespDescricao");
    const descLab = document.querySelector("#finCeoWrapDescricao span");
    const hint = document.getElementById("finCeoDespDetalheHint");
    if (rub) rub.required = !particulares;
    if (tipo) tipo.required = particulares;
    if (particulares) {
      toggleTipoParticularUi();
    } else {
      document.getElementById("finCeoWrapCartao")?.classList.add("hidden");
      if (descLab) descLab.textContent = "Detalhe da despesa";
      if (desc) {
        desc.placeholder = "Ex.: Nome do funcionário (salários), imóvel ou contrato (aluguel)…";
        desc.required = false;
      }
      if (hint) {
        hint.textContent = "Opcional — ex.: nome do funcionário em salários (coluna Detalhe na tabela).";
      }
    }
  }

  function detalheDespesaLista(d) {
    let tipo;
    let desc;
    if (isParticulares(d.categoria)) {
      const tp = inferirTipoParticularLegado(d);
      tipo = labelTipoParticular(tp);
      const partes = [];
      if (tipoParticularExigeCartao(tp) && d.cartaoCredito) partes.push(labelCartao(d.cartaoCredito));
      if (d.descricao) partes.push(d.descricao);
      desc = partes.length ? partes.join(" · ") : "—";
    } else {
      tipo = labelRubrica(d.rubrica);
      desc = d.descricao ? String(d.descricao).trim() : "—";
    }
    const fin = d.periodic
      ? `${brl(d.valor)} · ${d.repeticoes}× · 1ª ${fmtBrDate(d.dataEvento)}`
      : `${d.parcelas?.length || 0} parcela(s) avulsa(s)`;
    return { tipo, desc, fin };
  }

  function loadDespesasCeo() {
    const map = new Map();
    const ingest = (arr) => {
      if (!Array.isArray(arr)) return;
      arr.forEach((raw) => {
        const d = normalizeDespesa(raw);
        map.set(d.id, {
          ...raw,
          id: d.id,
          categoria: d.categoria,
          rubrica: d.rubrica,
          tipoParticular: d.tipoParticular,
          cartaoCredito: d.cartaoCredito,
          descricao: d.descricao,
          periodic: d.periodic,
          valor: d.valor,
          repeticoes: d.repeticoes,
          dataEvento: d.dataEvento instanceof Date ? fmtBrDate(d.dataEvento) : raw?.dataEvento || fmtBrDate(d.dataEvento),
          cadastradoEm: d.cadastradoEm || raw?.cadastradoEm || "",
          pagamentosExcluidos: d.pagamentosExcluidos,
          deleted: d.deleted,
          updatedAt: d.updatedAt,
          updatedByCpf: d.updatedByCpf,
          ceoAutoridade: d.ceoAutoridade,
        });
      });
    };
    if (typeof window.loadCadastro === "function") {
      try {
        ingest(window.loadCadastro(DESPESAS_CEO_KEY));
      } catch {
        /* ignore */
      }
    }
    try {
      const raw = localStorage.getItem(DESPESAS_CEO_KEY);
      ingest(raw ? JSON.parse(raw) : []);
    } catch {
      /* ignore */
    }
    return Array.from(map.values());
  }

  function saveDespesasCeo(list) {
    if (bloquearEscritaFinanceiroCeo()) return;
    const payload = Array.isArray(list) ? list : [];
    if (typeof window.saveCadastro === "function") {
      try {
        window.saveCadastro(DESPESAS_CEO_KEY, payload);
        return;
      } catch {
        /* ignore */
      }
    }
    try {
      localStorage.setItem(DESPESAS_CEO_KEY, JSON.stringify(payload));
    } catch {
      /* ignore */
    }
  }

  function normalizeDespesa(raw) {
    const id = String(raw?.id || `ceo-desp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    const categoria = categoriaValida(raw?.categoria) ? raw.categoria : CATEGORIAS_CEO[0].id;
    const rubrica = rubricaValida(raw?.rubrica) ? raw.rubrica : rubricaValida(raw?.subcategoria) ? raw.subcategoria : "";
    const tipoParticular = isParticulares(categoria) ? inferirTipoParticularLegado(raw) : "";
    const cartaoCredito =
      isParticulares(categoria) && tipoParticularExigeCartao(tipoParticular) ? String(raw?.cartaoCredito || "").trim() : "";
    const descricao = String(raw?.descricao || raw?.subcategoria || "").trim();
    const subcategoria = isParticulares(categoria)
      ? [labelTipoParticular(tipoParticular), descricao].filter(Boolean).join(" — ")
      : [labelRubrica(rubrica), descricao].filter(Boolean).join(" — ");
    const periodic = raw?.periodic !== false;
    const valor = parseValor(raw?.valor);
    const repeticoes = Math.max(1, Math.min(360, Number(raw?.repeticoes) || 1));
    const dataEvento = parseBrDate(raw?.dataEvento) || new Date();
    const parcelas = Array.isArray(raw?.parcelas)
      ? raw.parcelas
          .map((p) => ({
            valor: parseValor(p?.valor),
            dia: Math.max(1, Math.min(31, Number(p?.dia) || 1)),
            mes: Math.max(1, Math.min(12, Number(p?.mes) || 1)),
          }))
          .filter((p) => p.valor > 0)
      : [];
    const pagamentosExcluidos = Array.isArray(raw?.pagamentosExcluidos)
      ? [...new Set(raw.pagamentosExcluidos.map((n) => Number(n) || 0).filter((n) => n > 0))]
      : [];
    return {
      id,
      categoria,
      rubrica,
      tipoParticular,
      cartaoCredito,
      descricao,
      subcategoria,
      periodic,
      valor,
      repeticoes,
      dataEvento,
      parcelas,
      cadastradoEm: cadastradoEmDespesa(raw, id),
      pagamentosExcluidos,
      deleted: raw?.deleted === true,
      deleted_at: raw?.deleted_at || null,
      revision: raw?.revision == null || raw?.revision === "" ? undefined : Number(raw.revision),
      created_at: raw?.created_at || undefined,
      updated_at: raw?.updated_at || undefined,
      updatedAt: Number(raw?.updatedAt || 0) || 0,
      updatedByCpf: String(raw?.updatedByCpf || "").replace(/\D/g, "").slice(0, 11),
      ceoAutoridade: raw?.ceoAutoridade === true,
    };
  }

  function extrairTsDoId(id) {
    const m = String(id).match(/ceo-desp-(\d+)/);
    return m ? Number(m[1]) : 0;
  }

  function cadastradoEmDespesa(raw, id) {
    const explicit = String(raw?.cadastradoEm || "").trim();
    if (explicit) return explicit;
    const ts = extrairTsDoId(id);
    return ts ? new Date(ts).toISOString() : "";
  }

  function dataLancamentoDespesa(d) {
    const iso = String(d?.cadastradoEm || "").trim();
    if (iso) {
      const dt = new Date(iso);
      if (!Number.isNaN(dt.getTime())) return dt;
    }
    const ts = extrairTsDoId(d?.id);
    return ts ? new Date(ts) : null;
  }

  function ordenarDespesasRecentes(list) {
    return [...list].sort((a, b) => {
      const ta = Date.parse(a.cadastradoEm) || extrairTsDoId(a.id) || 0;
      const tb = Date.parse(b.cadastradoEm) || extrairTsDoId(b.id) || 0;
      return tb - ta;
    });
  }

  function chaveSituacaoPagamento(despesaId, pagNum, data) {
    const dt = data instanceof Date ? data : parseBrDate(data);
    return `${String(despesaId)}#${Number(pagNum) || 1}#${fmtBrDate(dt)}`;
  }

  function labelSituacaoPagamento(situacao) {
    return situacao === "PAGO" ? "PAGO" : "A PAGAR";
  }

  function loadSituacaoPagamentosMap() {
    const map = new Map();
    const ingest = (arr) => {
      if (!Array.isArray(arr)) return;
      arr.forEach((raw) => {
        const chave = String(raw?.chave || "").trim();
        if (!chave) return;
        map.set(chave, {
          chave,
          situacao: raw?.situacao === "PAGO" ? "PAGO" : "A_PAGAR",
          pagoEm: String(raw?.pagoEm || "").trim(),
          updatedAt: Number(raw?.updatedAt || 0) || 0,
          updatedByCpf: raw?.updatedByCpf || "",
          ceoAutoridade: Boolean(raw?.ceoAutoridade),
        });
      });
    };
    if (typeof window.loadCadastro === "function") {
      try {
        ingest(window.loadCadastro(SITUACAO_PAG_CEO_KEY));
      } catch {
        /* ignore */
      }
    }
    try {
      const raw = localStorage.getItem(SITUACAO_PAG_CEO_KEY);
      ingest(raw ? JSON.parse(raw) : []);
    } catch {
      /* ignore */
    }
    return map;
  }

  function saveSituacaoPagamentosMap(map) {
    if (bloquearEscritaFinanceiroCeo()) return;
    const payload = Array.from(map.values());
    if (typeof window.saveCadastro === "function") {
      try {
        window.saveCadastro(SITUACAO_PAG_CEO_KEY, payload);
        return;
      } catch {
        /* ignore */
      }
    }
    try {
      localStorage.setItem(SITUACAO_PAG_CEO_KEY, JSON.stringify(payload));
    } catch {
      /* ignore */
    }
  }

  function getSituacaoPagamentoLinha(despesaId, pagNum, data) {
    const map = loadSituacaoPagamentosMap();
    const item = map.get(chaveSituacaoPagamento(despesaId, pagNum, data));
    return item?.situacao === "PAGO" ? "PAGO" : "A_PAGAR";
  }

  function getRegistroPagamentoLinha(despesaId, pagNum, data) {
    const map = loadSituacaoPagamentosMap();
    return map.get(chaveSituacaoPagamento(despesaId, pagNum, data)) || null;
  }

  function dataPagamentoLinhaLabel(despesaId, pagNum, data) {
    const item = getRegistroPagamentoLinha(despesaId, pagNum, data);
    if (item?.situacao !== "PAGO" || !String(item.pagoEm || "").trim()) return "";
    const dt = new Date(item.pagoEm);
    return Number.isNaN(dt.getTime()) ? "" : fmtBrDate(dt);
  }

  function marcarPagamentoLinhaComoPago(despesaId, pagNum, data, pagoEmRaw) {
    if (typeof window.__DK_portalAndroidSomenteLeitura === "function" && window.__DK_portalAndroidSomenteLeitura()) {
      return;
    }
    if (bloquearEscritaFinanceiroCeo()) return;
    const map = loadSituacaoPagamentosMap();
    const chave = chaveSituacaoPagamento(despesaId, pagNum, data);
    map.set(
      chave,
      carimboCeoEscrita({
        chave,
        situacao: "PAGO",
        pagoEm: String(pagoEmRaw || "").trim() || new Date().toISOString(),
      })
    );
    saveSituacaoPagamentosMap(map);
  }

  function abrirModalConfirmPagoDespesa(row) {
    if (finCeoGravacaoEmCurso) return;
    setBotoesGravacaoCeoDisabled(false);
    const modal = document.getElementById("finCeoDespPagoModal");
    if (!modal || !row?._d || !row?._p) return;
    finCeoDespPagoPending = {
      despesaId: row._d.id,
      pagNum: row._p.numero,
      data: row._p.data,
      row,
    };
    const resumo = document.getElementById("finCeoDespPagoResumo");
    if (resumo) {
      resumo.innerHTML = `<dl class="fin-ceo-desp-confirm-dl">
        <div><dt>Vencimento</dt><dd>${esc(row.dataLabel)}</dd></div>
        <div><dt>Valor</dt><dd>${esc(row.valorLabel)}</dd></div>
        <div><dt>Categoria</dt><dd>${esc(row.categoria)}</dd></div>
        <div><dt>Rubrica / tipo</dt><dd>${esc(row.rubrica)}</dd></div>
        <div><dt>Detalhe</dt><dd>${esc(row.detalhe)}</dd></div>
      </dl>`;
    }
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
    document.getElementById("finCeoDespPagoSimBtn")?.focus();
  }

  function fecharModalConfirmPagoDespesa() {
    finCeoDespPagoPending = null;
    const modal = document.getElementById("finCeoDespPagoModal");
    modal?.classList.add("hidden");
    modal?.setAttribute("aria-hidden", "true");
  }

  async function confirmarPagoDespesaModal() {
    if (bloquearEscritaFinanceiroCeo()) return;
    if (typeof window.__DK_portalAndroidSomenteLeitura === "function" && window.__DK_portalAndroidSomenteLeitura()) {
      return;
    }
    if (finCeoGravacaoEmCurso) return;
    const pending = finCeoDespPagoPending;
    if (!pending) return;
    setBotoesGravacaoCeoDisabled(true);
    fecharModalConfirmPagoDespesa();
    const pagoEm = new Date().toISOString();
    const sit = carimboCeoEscrita({
      chave: chaveSituacaoPagamento(pending.despesaId, pending.pagNum, pending.data),
      situacao: "PAGO",
      pagoEm,
    });
    const operationId = `financeiro-ceo-pagamento:${pending.despesaId}:${pending.pagNum}:${Date.now()}`;
    await gravarFinanceiroCeoComSeguranca(
      () => marcarPagamentoLinhaComoPago(pending.despesaId, pending.pagNum, pending.data, pagoEm),
      () =>
        aplicarBlocoNaTela({
          tipo: "pagar",
          despesaId: pending.despesaId,
          pagNum: pending.pagNum,
          valor: Number(pending.row?.valor) || 0,
          pagoEm,
        }),
      { situacao: [sit] },
      operationId
    );
  }

  function coletarLinhasVencidasAPagar() {
    return coletarLinhasExcelListaDespesas().filter((row) => linhaDespesaVencidaNaoPaga(row));
  }

  function marcarPagamentosLoteComoPago(rows, pagoEmRaw) {
    if (typeof window.__DK_portalAndroidSomenteLeitura === "function" && window.__DK_portalAndroidSomenteLeitura()) {
      return;
    }
    if (bloquearEscritaFinanceiroCeo()) return;
    const map = loadSituacaoPagamentosMap();
    const pagoEm = String(pagoEmRaw || "").trim() || new Date().toISOString();
    (rows || []).forEach((row) => {
      if (!row?._d || !row?._p) return;
      const chave = chaveSituacaoPagamento(row._d.id, row._p.numero, row._p.data);
      map.set(
        chave,
        carimboCeoEscrita({
          chave,
          situacao: "PAGO",
          pagoEm,
        })
      );
    });
    saveSituacaoPagamentosMap(map);
  }

  function abrirModalPagarTudoEmAtraso() {
    if (finCeoGravacaoEmCurso) return;
    if (bloquearEscritaFinanceiroCeo()) return;
    if (typeof window.__DK_portalAndroidSomenteLeitura === "function" && window.__DK_portalAndroidSomenteLeitura()) {
      return;
    }
    setBotoesGravacaoCeoDisabled(false);
    const rows = coletarLinhasVencidasAPagar();
    const fb = document.getElementById("finCeoDespFeedback");
    if (!rows.length) {
      if (fb) fb.textContent = "PAGAR TUDO EM ATRAZO: não há contas vencidas com status A PAGAR.";
      return;
    }
    finCeoDespPagarAtrasoPending = rows;
    const modal = document.getElementById("finCeoDespPagarAtrasoModal");
    const resumo = document.getElementById("finCeoDespPagarAtrasoResumo");
    const total = rows.reduce((s, r) => s + (Number(r.valor) || 0), 0);
    if (resumo) {
      resumo.innerHTML = `<dl class="fin-ceo-desp-confirm-dl">
        <div><dt>Contas vencidas</dt><dd>${esc(String(rows.length))}</dd></div>
        <div><dt>Valor total</dt><dd>${esc(brl(total))}</dd></div>
        <div><dt>Nova situação</dt><dd>PAGO</dd></div>
      </dl>`;
    }
    modal?.classList.remove("hidden");
    modal?.setAttribute("aria-hidden", "false");
    document.getElementById("finCeoDespPagarAtrasoSimBtn")?.focus();
  }

  function fecharModalPagarTudoEmAtraso() {
    finCeoDespPagarAtrasoPending = null;
    const modal = document.getElementById("finCeoDespPagarAtrasoModal");
    modal?.classList.add("hidden");
    modal?.setAttribute("aria-hidden", "true");
  }

  async function confirmarPagarTudoEmAtrasoModal() {
    if (bloquearEscritaFinanceiroCeo()) return;
    if (typeof window.__DK_portalAndroidSomenteLeitura === "function" && window.__DK_portalAndroidSomenteLeitura()) {
      return;
    }
    if (finCeoGravacaoEmCurso) return;
    const rows = Array.isArray(finCeoDespPagarAtrasoPending) ? finCeoDespPagarAtrasoPending.slice() : [];
    if (!rows.length) {
      fecharModalPagarTudoEmAtraso();
      return;
    }
    setBotoesGravacaoCeoDisabled(true);
    fecharModalPagarTudoEmAtraso();
    const pagoEm = new Date().toISOString();
    const sits = rows
      .filter((row) => row?._d && row?._p)
      .map((row) =>
        carimboCeoEscrita({
          chave: chaveSituacaoPagamento(row._d.id, row._p.numero, row._p.data),
          situacao: "PAGO",
          pagoEm,
        })
      );
    if (!sits.length) return;
    const operationId = novoOperationIdCeo("pagar-atraso", `${sits.length}:${Date.now()}`);
    await gravarFinanceiroCeoComSeguranca(
      () => marcarPagamentosLoteComoPago(rows, pagoEm),
      () => atualizarTelasAposDespesaGravada(),
      { situacao: sits },
      operationId
    );
  }

  function bindCalendariosCeo(root) {
    const el = root || panel;
    if (!el) return;
    if (typeof window.bindDkIntervaloCalendarios === "function") {
      window.bindDkIntervaloCalendarios(el);
    }
    if (typeof window.bindDateMasksInContainer === "function") {
      window.bindDateMasksInContainer(el);
    }
  }

  function bindMascarasCeo(root) {
    const el = root || panel;
    bindCalendariosCeo(el);
    if (!el || typeof window.bindCurrencyMaskInput !== "function") return;
    el.querySelectorAll('[data-dk-mask="currency"]').forEach((inp) => window.bindCurrencyMaskInput(inp));
  }

  function gerarDebitosDespesa(desp, inicioHorizonte, fimHorizonte) {
    const d = normalizeDespesa(desp);
    if (d.deleted) return [];
    const excluidos = new Set(Array.isArray(d.pagamentosExcluidos) ? d.pagamentosExcluidos.map(Number) : []);
    const out = [];
    expandirPagamentosDespesa(d, d.repeticoes).forEach((p) => {
      if (excluidos.has(Number(p.numero))) return;
      const bruto = p.data instanceof Date ? p.data : parseBrDate(p.data);
      if (!bruto || Number.isNaN(bruto.getTime())) return;
      const dt = startOfDay(bruto);
      if (dt >= inicioHorizonte && dt <= fimHorizonte) {
        out.push({
          data: new Date(dt),
          valor: Number(p.valor) || 0,
          categoria: d.categoria,
          subcategoria: d.subcategoria,
        });
      }
    });
    return out;
  }

  /** Mesma soma do KPI «Compromissos do mês» e do total do mês no gráfico (despesas visíveis). */
  function montarDebitosPorMesCeo() {
    const hoje = startOfDay(new Date());
    const inicio = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
    const fim = calcFimProjecaoPainel(inicio);
    const debitos = gerarTodosDebitos(loadDespesasCeo().map(normalizeDespesa), inicio, addMonths(fim, 1));
    const debPorMes = new Map();
    debitos.forEach((db) => {
      const k = monthKey(db.data);
      debPorMes.set(k, (debPorMes.get(k) || 0) + (Number(db.valor) || 0));
    });
    return { inicio, debPorMes, debitos };
  }

  function gerarTodosDebitos(despesas, inicioHorizonte, fimHorizonte) {
    return despesas.flatMap((d) => gerarDebitosDespesa(d, inicioHorizonte, fimHorizonte));
  }

  function locacaoEstaAtiva(loc) {
    if (typeof window.__DK_isPortalLocacaoAtiva === "function") {
      return Boolean(window.__DK_isPortalLocacaoAtiva(loc));
    }
    return !String(loc?.fim || loc?.dataFim || "").trim();
  }

  function valorSemanalContrato(loc) {
    const locacao = parseValor(loc?.valorLocacao);
    const inv = parseValor(loc?.valorInvestimento);
    const sem = parseValor(loc?.valorSemanal || loc?.valorParcela);
    if (locacao + inv > 0) return locacao + inv;
    return sem > 0 ? sem : locacao;
  }

  function valoresContratoSplitCeo(loc) {
    const inv = Math.max(0, parseValor(loc?.valorInvestimento));
    let locacao = Math.max(0, parseValor(loc?.valorLocacao));
    const sem = Math.max(0, parseValor(loc?.valorSemanal || loc?.valorParcela));
    if (locacao <= 0 && sem > 0) locacao = Math.max(0, sem - inv);
    const total = locacao + inv > 0 ? locacao + inv : sem;
    return { locacao, investimento: inv, total };
  }

  function classificarPlanoAtivoCeo(loc) {
    const nk = (v) =>
      String(v || "")
        .trim()
        .toUpperCase()
        .normalize("NFD")
        .replace(/\p{M}/gu, "");
    const planoKey = nk(String(loc?.plano || loc?.opcaoContrato || ""));
    const mod = nk(String(loc?.modalidade || ""));
    let tipo = "";
    if (typeof window.portalInferTipoVeiculoLocacao === "function") {
      tipo = String(window.portalInferTipoVeiculoLocacao(loc) || "");
    } else if (mod.includes("CARRO")) tipo = "CARRO";
    else if (mod.includes("MOTO")) tipo = "MOTO";
    else if (typeof window.getVehicleMapByPlate === "function") {
      const plate =
        typeof window.normalizePlate === "function"
          ? window.normalizePlate(String(loc?.placa || ""))
          : nk(String(loc?.placa || "")).replace(/[^A-Z0-9]/g, "");
      const v = plate ? window.getVehicleMapByPlate().get(plate) : null;
      if (v) {
        const t = nk(String(v.tipo || ""));
        const tag = nk(String(v.tag || v.codigo || ""));
        if (t.includes("CARRO") || tag.includes("DKCR")) tipo = "CARRO";
        else if (t.includes("MOTO") || tag.includes("DKMT")) tipo = "MOTO";
      }
    }
    const isCarro = tipo === "CARRO" || mod.includes("CARRO");
    if (isCarro) return "DK MEU TRANSPORTE-CARRO";
    const inv = parseValor(loc?.valorInvestimento);
    if (
      (planoKey.includes("MINHA") && planoKey.includes("MOTO")) ||
      planoKey.includes("DK MINHA") ||
      inv > 0
    ) {
      return "DK MINHA MOTO";
    }
    return "DK MEU TRANSPORTE-MOTO";
  }

  function resumoPlanosAtivosCeo(locs) {
    const vazio = () => ({ qtd: 0, semanal: 0 });
    const out = {
      qtd: 0,
      locacao: 0,
      investimento: 0,
      total: 0,
      "DK MEU TRANSPORTE-MOTO": vazio(),
      "DK MEU TRANSPORTE-CARRO": vazio(),
      "DK MINHA MOTO": vazio(),
    };
    (locs || []).forEach((loc) => {
      if (locacaoExcluidaReceitaCeo(loc)) return;
      if (!locacaoEstaAtiva(loc)) return;
      const split = valoresContratoSplitCeo(loc);
      const plano = classificarPlanoAtivoCeo(loc);
      out.qtd += 1;
      out.locacao += split.locacao;
      out.investimento += split.investimento;
      out.total += split.total;
      if (out[plano]) {
        out[plano].qtd += 1;
        out[plano].semanal += split.total;
      }
    });
    return out;
  }

  const LOCACOES_CEO_KEY = "dk_locacoes_cadastro";
  const PROTOCOLO_TESTE_CEO = "2099010199";

  function protocoloLocacaoDigits(loc) {
    return String(loc?.numeroContrato || loc?.protocolo || "").replace(/\D/g, "");
  }

  function locacaoExcluidaReceitaCeo(loc) {
    if (!loc || typeof loc !== "object") return true;
    const isGhost =
      typeof window.__DK_isLocacaoFantasmaCadastro === "function"
        ? window.__DK_isLocacaoFantasmaCadastro
        : () => false;
    if (isGhost(loc)) return true;
    if (protocoloLocacaoDigits(loc) === PROTOCOLO_TESTE_CEO) return true;
    return false;
  }

  function carregarLocacoes() {
    const key =
      typeof window.CAD_LOCACOES_KEY === "string" ? window.CAD_LOCACOES_KEY : LOCACOES_CEO_KEY;
    let arr = [];
    if (typeof window.loadCadastro === "function") {
      try {
        arr = window.loadCadastro(key) || [];
      } catch {
        arr = [];
      }
    } else {
      try {
        const raw = localStorage.getItem(key);
        arr = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(arr)) arr = [];
        if (typeof window.__DK_filterOficialCadastroArray === "function") {
          arr = window.__DK_filterOficialCadastroArray(key, arr);
        }
      } catch {
        arr = [];
      }
    }
    return arr.filter((loc) => !locacaoExcluidaReceitaCeo(loc));
  }

  function diasNoMes(ano, mes) {
    const y = Number.isFinite(ano) ? ano : new Date().getFullYear();
    const m = Number.isFinite(mes) ? mes : new Date().getMonth();
    return new Date(y, m + 1, 0).getDate();
  }

  /** Soma semanal (valorLocacao + valorInvestimento) das locações ativas — mesma regra do portal. */
  function receitaSemanalLocadora(locs) {
    let total = 0;
    (locs || []).forEach((loc) => {
      if (locacaoExcluidaReceitaCeo(loc)) return;
      if (!locacaoEstaAtiva(loc)) return;
      const sem = valorSemanalContrato(loc);
      if (sem > 0) total += sem;
    });
    return total;
  }

  /** Receita mensal da Locadora: total semanal ÷ 7 × dias do mês (30, 31, 28 ou 29). */
  function receitaSemanalParaMensal(semanal, ano, mes) {
    const sem = Number(semanal) || 0;
    if (sem <= 0) return 0;
    return (sem / 7) * diasNoMes(ano, mes);
  }

  /** Janela em que o contrato gera previsão: do início ao fim, ou em aberto se ainda está ativo. */
  function intervaloContratoReceitaCeo(loc) {
    if (!loc || locacaoExcluidaReceitaCeo(loc)) return null;
    const st = String(loc.statusLocacao || loc.status || "")
      .trim()
      .toUpperCase();
    if (loc.contratoCancelado === true || st.includes("CANCEL")) return null;
    const semanal = valorSemanalContrato(loc);
    if (semanal <= 0) return null;
    const fimRaw = String(loc.fim || loc.dataFim || "").trim();
    const fim =
      fimRaw && fimRaw !== "..." && fimRaw !== "—" && fimRaw !== "-" ? parseBrDate(fimRaw) : null;
    if ((st.includes("FINALIZ") || st.includes("INATIV")) && !fim) return null;
    const ini = parseBrDate(loc.inicio || loc.dataInicio);
    return {
      ini: ini ? startOfDay(ini) : null,
      fim: fim ? startOfDay(fim) : null,
      semanal,
    };
  }

  function contratoGeraReceitaNoDiaCeo(iv, dia) {
    if (!iv) return false;
    const d = startOfDay(dia);
    if (!d) return false;
    if (iv.ini && d < iv.ini) return false;
    if (iv.fim && d > iv.fim) return false;
    return true;
  }

  function receitaPrevistaLocadoraNoDia(locs, dia, intervalos) {
    const d = startOfDay(dia);
    if (!d) return 0;
    const lista = intervalos || (locs || []).map(intervaloContratoReceitaCeo).filter(Boolean);
    let total = 0;
    lista.forEach((iv) => {
      if (!contratoGeraReceitaNoDiaCeo(iv, d)) return;
      total += iv.semanal / 7;
    });
    return total;
  }

  function receitaPrevistaLocadoraEntre(locs, d0, d1, intervalos) {
    const a0 = startOfDay(d0);
    const b0 = startOfDay(d1);
    if (!a0 || !b0 || a0 > b0) return 0;
    const lista = intervalos || (locs || []).map(intervaloContratoReceitaCeo).filter(Boolean);
    let total = 0;
    lista.forEach((iv) => {
      const a = iv.ini && iv.ini > a0 ? iv.ini : a0;
      const b = iv.fim && iv.fim < b0 ? iv.fim : b0;
      if (!a || !b || a > b) return;
      const dias = Math.round((b.getTime() - a.getTime()) / 86400000) + 1;
      total += (iv.semanal / 7) * dias;
    });
    return total;
  }

  function receitaPrevistaLocadoraNoMes(locs, ano, mes, intervalos) {
    const y = Number.isFinite(ano) ? ano : new Date().getFullYear();
    const m = Number.isFinite(mes) ? mes : new Date().getMonth();
    return receitaPrevistaLocadoraEntre(locs, new Date(y, m, 1), new Date(y, m + 1, 0), intervalos);
  }

  function receitaPrevistaLocadora(locs, ano, mes) {
    const y = Number.isFinite(ano) ? ano : new Date().getFullYear();
    const m = Number.isFinite(mes) ? mes : new Date().getMonth();
    return receitaPrevistaLocadoraNoMes(locs, y, m);
  }

  const CAD_MANUTENCOES_RAPIDAS_KEY = "dk_manutencoes_rapidas_v1";

  function carregarManutencoesRapidas() {
    let arr = [];
    if (typeof window.loadCadastro === "function") {
      try {
        arr = window.loadCadastro(CAD_MANUTENCOES_RAPIDAS_KEY) || [];
      } catch {
        arr = [];
      }
    } else {
      try {
        const raw = localStorage.getItem(CAD_MANUTENCOES_RAPIDAS_KEY);
        arr = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(arr)) arr = [];
      } catch {
        arr = [];
      }
    }
    return arr;
  }

  function dataManutencaoRapida(r) {
    const ymdLanc = String(r?.dataLancamento || "").trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(ymdLanc)) {
      const [yy, mm, dd] = ymdLanc.split("-").map(Number);
      if (yy && mm) return new Date(yy, mm - 1, dd);
    }
    const ms = Date.parse(r?.criadoEm || r?.createdAt || "");
    if (!Number.isFinite(ms)) return null;
    const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(ms));
    const [yy, mm, dd] = ymd.split("-").map(Number);
    if (!yy || !mm) return null;
    return new Date(yy, mm - 1, dd);
  }

  function valorPagoManutencao(r) {
    const n = Number(r?.valorPago);
    if (Number.isFinite(n) && n > 0) return n;
    return Math.abs(parseValor(r?.valorPago)) || 0;
  }

  function registroManutencaoPagaCliente(r) {
    if (!r) return false;
    if (valorPagoManutencao(r) > 0) return true;
    if (r.formas?.naoSeAplica) return false;
    return false;
  }

  /** Pagamentos do cliente na manutenção rápida do mês (NÃO SE APLICA não entra). */
  function receitaManutencaoMes(ano, mes, rows) {
    const y = Number.isFinite(ano) ? ano : new Date().getFullYear();
    const m = Number.isFinite(mes) ? mes : new Date().getMonth();
    let total = 0;
    (rows || carregarManutencoesRapidas()).forEach((r) => {
      if (!registroManutencaoPagaCliente(r)) return;
      const dt = dataManutencaoRapida(r);
      if (!dt || dt.getFullYear() !== y || dt.getMonth() !== m) return;
      total += valorPagoManutencao(r);
    });
    return total;
  }

  const UNIDADE_FIN_KEY = "dk_unidade_financeiro_v1";

  function carregarUnidadeFinanceiro() {
    const key =
      typeof window.__DK_unidadeFinanceiroKey === "string" ? window.__DK_unidadeFinanceiroKey : UNIDADE_FIN_KEY;
    let arr = [];
    if (typeof window.loadCadastro === "function") {
      try {
        arr = window.loadCadastro(key) || [];
      } catch {
        arr = [];
      }
    } else {
      try {
        const raw = localStorage.getItem(key);
        arr = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(arr)) arr = [];
      } catch {
        arr = [];
      }
    }
    return arr;
  }

  /** Soma receitas cadastradas no mês (dk_unidade_financeiro_v1) para a unidade. */
  function receitaPrevistaUnidadeMes(unit, ano, mes, rows) {
    let total = 0;
    (rows || []).forEach((r) => {
      if (r?.unit !== unit || r?.tipo !== "receita") return;
      const dt = parseBrDate(r.data);
      if (!dt || dt.getFullYear() !== ano || dt.getMonth() !== mes) return;
      total += Math.abs(parseValor(r.valor));
    });
    return total;
  }

  function receitaPrevistaCentroAutomotivo(ano, mes, uniRows) {
    const y = Number.isFinite(ano) ? ano : new Date().getFullYear();
    const m = Number.isFinite(mes) ? mes : new Date().getMonth();
    return receitaPrevistaUnidadeMes("centro", y, m, uniRows ?? carregarUnidadeFinanceiro());
  }

  function receitaPrevistaConstrutora(ano, mes, uniRows) {
    const y = Number.isFinite(ano) ? ano : new Date().getFullYear();
    const m = Number.isFinite(mes) ? mes : new Date().getMonth();
    return receitaPrevistaUnidadeMes("construtora", y, m, uniRows ?? carregarUnidadeFinanceiro());
  }

  function calcReceitasPorUnidade(locs, ano, mes, uniRows) {
    const y = Number.isFinite(ano) ? ano : new Date().getFullYear();
    const m = Number.isFinite(mes) ? mes : new Date().getMonth();
    const rows = uniRows ?? carregarUnidadeFinanceiro();
    const locadora = receitaPrevistaLocadora(locs, y, m);
    const manutencao = receitaManutencaoMes(y, m);
    const centro = receitaPrevistaCentroAutomotivo(y, m, rows);
    const construtora = receitaPrevistaConstrutora(y, m, rows);
    return { locadora, manutencao, centro, construtora, total: locadora + manutencao + centro + construtora };
  }

  function receitaPrevistaMes(ano, mes, locs, uniRows) {
    return calcReceitasPorUnidade(locs, ano, mes, uniRows).total;
  }

  function diasInclusiveEntre(d0, d1) {
    const a = startOfDay(d0);
    const b = startOfDay(d1);
    if (!a || !b) return 0;
    return Math.max(0, Math.round((b.getTime() - a.getTime()) / 86400000) + 1);
  }

  function dataNoIntervaloMs(dt, startMs, endMs) {
    if (!(dt instanceof Date) || Number.isNaN(dt.getTime())) return false;
    const ms = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
    return ms >= startMs && ms <= endMs;
  }

  function receitaUnidadesNoPeriodo(uniRows, startMs, endMs, filtro) {
    let total = 0;
    (uniRows || []).forEach((r) => {
      if (r?.tipo !== "receita") return;
      if (filtro && !unidadePermitidaCeo(filtro, chaveUnidadeReceitaCeo(r))) return;
      const dt = parseBrDate(r.data);
      if (!dataNoIntervaloMs(dt, startMs, endMs)) return;
      total += Math.abs(parseValor(r.valor));
    });
    return total;
  }

  function lancamentoCeoEhDevolucao(lan) {
    if (!lan || typeof lan !== "object") return true;
    const tipo = String(lan.tipoMovimento || lan.tipo || lan.movimento || "")
      .toUpperCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    if (tipo.includes("DEVOL")) return true;
    if (tipo.includes("CREDITO_MANUT") || tipo.includes("CREDITO DE MANUT")) return true;
    const v = Number(lan.valor);
    if (Number.isFinite(v) && v < 0) return true;
    return false;
  }

  function receitaRealLocadoraNoPeriodo(locs, startMs, endMs) {
    let total = 0;
    const getLancs =
      typeof window.__DK_getPortalLancamentosAluguelDoContrato === "function"
        ? window.__DK_getPortalLancamentosAluguelDoContrato
        : (loc) => (Array.isArray(loc?.portalLancamentosAluguel) ? loc.portalLancamentosAluguel : []);
    (locs || []).forEach((loc) => {
      if (locacaoExcluidaReceitaCeo(loc)) return;
      const lancs = getLancs(loc) || [];
      lancs.forEach((lan) => {
        if (lancamentoCeoEhDevolucao(lan)) return;
        const v = parseValor(lan.valor);
        if (v <= 0) return;
        const dt = parseBrDate(lan.data);
        if (!dataNoIntervaloMs(dt, startMs, endMs)) return;
        total += v;
      });
    });
    return total;
  }

  function mapaReceitaRealLocadoraPorDia(locs) {
    const map = new Map();
    const hoje = startOfDay(new Date());
    const getLancs =
      typeof window.__DK_getPortalLancamentosAluguelDoContrato === "function"
        ? window.__DK_getPortalLancamentosAluguelDoContrato
        : (loc) => (Array.isArray(loc?.portalLancamentosAluguel) ? loc.portalLancamentosAluguel : []);
    (locs || []).forEach((loc) => {
      if (locacaoExcluidaReceitaCeo(loc)) return;
      (getLancs(loc) || []).forEach((lan) => {
        if (lancamentoCeoEhDevolucao(lan)) return;
        const v = parseValor(lan.valor);
        if (v <= 0) return;
        const dt = parseBrDate(lan.data);
        const dia = dt ? startOfDay(dt) : null;
        if (!dia || dia > hoje) return;
        const k = chaveDiaCeo(dia);
        if (!k) return;
        map.set(k, (map.get(k) || 0) + v);
      });
    });
    return map;
  }

  function mapaDespesaPagaPorDiaCeo(despesas, filtro) {
    const map = new Map();
    const hoje = startOfDay(new Date());
    const sit = loadSituacaoPagamentosMap();
    (despesas || []).forEach((d) => {
      if (!d || d.deleted) return;
      if (filtro && !unidadePermitidaCeo(filtro, chaveUnidadeDespesaCeo(d.categoria))) return;
      expandirPagamentosDespesa(d, d.repeticoes).forEach((p) => {
        const item = sit.get(chaveSituacaoPagamento(d.id, p.numero, p.data));
        if (item?.situacao !== "PAGO") return;
        const v = Number(p.valor) || 0;
        if (v <= 0) return;
        let dia = null;
        if (item.pagoEm) {
          const pago = new Date(item.pagoEm);
          if (!Number.isNaN(pago.getTime())) dia = startOfDay(pago);
        }
        if (!dia) dia = p.data instanceof Date ? startOfDay(p.data) : parseBrDate(p.data);
        if (!dia || dia > hoje) return;
        const k = chaveDiaCeo(dia);
        if (!k) return;
        map.set(k, (map.get(k) || 0) + v);
      });
    });
    return map;
  }

  function somaMapaDiasCeo(map, d0, d1) {
    const a = startOfDay(d0);
    const b = startOfDay(d1);
    if (!map || !a || !b || a > b) return 0;
    let total = 0;
    for (let t = a.getTime(); t <= b.getTime(); t += 86400000) {
      total += map.get(chaveDiaCeo(new Date(t))) || 0;
    }
    return total;
  }

  function valorFatoAteHojeCeo(map, date, modo) {
    const hoje = startOfDay(new Date());
    const dt = startOfDay(date);
    if (!dt) return null;
    if (modo === "dia") {
      if (dt > hoje) return null;
      return map?.get(chaveDiaCeo(dt)) || 0;
    }
    const ini = new Date(dt.getFullYear(), dt.getMonth(), 1);
    if (startOfDay(ini) > hoje) return null;
    const fimMes = new Date(dt.getFullYear(), dt.getMonth() + 1, 0);
    const fim = startOfDay(fimMes) > hoje ? hoje : startOfDay(fimMes);
    return somaMapaDiasCeo(map, ini, fim);
  }

  function obterPeriodoCeoDash(iniId, fimId) {
    const hoje = startOfDay(new Date());
    const inpIni = document.getElementById(iniId || "finCeoPeriodoInicio");
    const inpFim = document.getElementById(fimId || "finCeoPeriodoFim");
    let d0 = parseBrDate(inpIni?.value);
    let d1 = parseBrDate(inpFim?.value);
    if (!d0 && !d1) {
      d0 = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
      d1 = hoje;
      if (inpIni && !String(inpIni.value || "").trim()) inpIni.value = fmtBrDate(d0);
      if (inpFim && !String(inpFim.value || "").trim()) inpFim.value = fmtBrDate(d1);
    }
    if (!d0 || !d1 || Number.isNaN(d0.getTime()) || Number.isNaN(d1.getTime())) {
      return { ok: false, d0: null, d1: null, startMs: 0, endMs: 0, dias: 0 };
    }
    d0 = startOfDay(d0);
    d1 = startOfDay(d1);
    if (d0.getTime() > d1.getTime()) {
      const t = d0;
      d0 = d1;
      d1 = t;
    }
    const startMs = d0.getTime();
    const endMs = new Date(d1.getFullYear(), d1.getMonth(), d1.getDate(), 23, 59, 59, 999).getTime();
    return { ok: true, d0, d1, startMs, endMs, dias: diasInclusiveEntre(d0, d1) };
  }

  function blocoResumoUnidadeCeo() {
    return {
      receitaPrevista: 0,
      receitaReal: 0,
      despesaPrevista: 0,
      despesaPaga: 0,
      saldoPrevisto: 0,
      saldoReal: 0,
    };
  }

  function fecharBlocoResumoUnidadeCeo(bloco) {
    const b = bloco || blocoResumoUnidadeCeo();
    b.saldoPrevisto = (Number(b.receitaPrevista) || 0) - (Number(b.despesaPrevista) || 0);
    b.saldoReal = (Number(b.receitaReal) || 0) - (Number(b.despesaPaga) || 0);
    return b;
  }

  function chaveUnidadeDespesaCeo(catId) {
    const c = String(catId || "");
    if (c === "DK_CONSTRUTORA") return "construtora";
    if (c === "DK_CENTRO_AUTOMOTIVO" || c === "DK_OFICINA") return "centro";
    if (c === "PARTICULARES" || c === "PESSOAIS") return "particular";
    return "locadora";
  }

  function chaveUnidadeReceitaCeo(row) {
    const u = String(row?.unit || "").toLowerCase();
    if (u === "construtora") return "construtora";
    if (u === "particular" || u === "particulares") return "particular";
    return "centro";
  }

  function filtroUnidadesPeriodoCeoPadrao() {
    return { locadora: true, centro: true, construtora: true, particular: true };
  }

  function unidadePermitidaCeo(filtro, key) {
    if (!filtro) return true;
    return Boolean(filtro[key]);
  }

  function obterFiltroUnidadesPeriodoCeo() {
    const box = document.getElementById("finCeoPeriodoUnidFiltro");
    const out = filtroUnidadesPeriodoCeoPadrao();
    if (!box) return out;
    box.querySelectorAll("[data-ceo-unid]").forEach((inp) => {
      const k = inp.getAttribute("data-ceo-unid");
      if (k && Object.prototype.hasOwnProperty.call(out, k)) out[k] = Boolean(inp.checked);
    });
    return out;
  }

  function filtroUnidadesPeriodoTemAlgumaCeo(filtro) {
    const f = filtro || filtroUnidadesPeriodoCeoPadrao();
    return Boolean(f.locadora || f.centro || f.construtora || f.particular);
  }

  function receitaUnidadesPorUnitNoPeriodo(uniRows, startMs, endMs) {
    const out = { centro: 0, construtora: 0, particular: 0 };
    (uniRows || []).forEach((r) => {
      if (r?.tipo !== "receita") return;
      const dt = parseBrDate(r.data);
      if (!dataNoIntervaloMs(dt, startMs, endMs)) return;
      const v = Math.abs(parseValor(r.valor));
      const key = chaveUnidadeReceitaCeo(r);
      if (key === "construtora") out.construtora += v;
      else if (key === "particular") out.particular += v;
      else out.centro += v;
    });
    return out;
  }

  function calcResumoPeriodoCeo(periodo) {
    const locadora = blocoResumoUnidadeCeo();
    const construtora = blocoResumoUnidadeCeo();
    const centro = blocoResumoUnidadeCeo();
    const particular = blocoResumoUnidadeCeo();
    const porUnidadeVazio = { locadora, construtora, centro, particular, total: blocoResumoUnidadeCeo() };
    const vazio = {
      receitaPrevista: 0,
      receitaReal: 0,
      despesaPrevista: 0,
      despesaPaga: 0,
      saldoPrevisto: 0,
      saldoReal: 0,
      dias: 0,
      porUnidade: porUnidadeVazio,
    };
    if (!periodo?.ok) return vazio;
    const { startMs, endMs, dias } = periodo;
    const locs = carregarLocacoes();
    const uniRows = carregarUnidadeFinanceiro();
    const despesas = loadDespesasCeo().map(normalizeDespesa);

    locadora.receitaPrevista = (receitaSemanalLocadora(locs) / 7) * dias;
    locadora.receitaReal = receitaRealLocadoraNoPeriodo(locs, startMs, endMs);

    const recPorUnit = receitaUnidadesPorUnitNoPeriodo(uniRows, startMs, endMs);
    construtora.receitaPrevista = recPorUnit.construtora;
    construtora.receitaReal = recPorUnit.construtora;
    centro.receitaPrevista = recPorUnit.centro;
    centro.receitaReal = recPorUnit.centro;
    particular.receitaPrevista = recPorUnit.particular;
    particular.receitaReal = recPorUnit.particular;

    const blocos = { locadora, construtora, centro, particular };
    despesas.forEach((d) => {
      const key = chaveUnidadeDespesaCeo(d.categoria);
      const bloco = blocos[key] || locadora;
      const pagos = expandirPagamentosDespesa(d, d.repeticoes);
      pagos.forEach((p) => {
        if (!dataNoIntervaloMs(p.data, startMs, endMs)) return;
        const v = Number(p.valor) || 0;
        if (v <= 0) return;
        bloco.despesaPrevista += v;
        if (getSituacaoPagamentoLinha(d.id, p.numero, p.data) === "PAGO") bloco.despesaPaga += v;
      });
    });

    fecharBlocoResumoUnidadeCeo(locadora);
    fecharBlocoResumoUnidadeCeo(construtora);
    fecharBlocoResumoUnidadeCeo(centro);
    fecharBlocoResumoUnidadeCeo(particular);

    const total = fecharBlocoResumoUnidadeCeo({
      receitaPrevista: locadora.receitaPrevista + construtora.receitaPrevista + centro.receitaPrevista + particular.receitaPrevista,
      receitaReal: locadora.receitaReal + construtora.receitaReal + centro.receitaReal + particular.receitaReal,
      despesaPrevista: locadora.despesaPrevista + construtora.despesaPrevista + centro.despesaPrevista + particular.despesaPrevista,
      despesaPaga: locadora.despesaPaga + construtora.despesaPaga + centro.despesaPaga + particular.despesaPaga,
    });

    return {
      receitaPrevista: total.receitaPrevista,
      receitaReal: total.receitaReal,
      despesaPrevista: total.despesaPrevista,
      despesaPaga: total.despesaPaga,
      saldoPrevisto: total.saldoPrevisto,
      saldoReal: total.saldoReal,
      dias,
      porUnidade: { locadora, construtora, centro, particular, total },
    };
  }

  function aplicarClasseSaldoPeriodo(el, valor) {
    if (!el) return;
    el.classList.remove("fin-kpi--ok", "fin-kpi--warn", "fin-kpi--crit");
    if (valor > 0) el.classList.add("fin-kpi--ok");
    else if (valor < 0) el.classList.add("fin-kpi--crit");
    else el.classList.add("fin-kpi--warn");
  }

  function chaveDiaCeo(dt) {
    if (!(dt instanceof Date) || Number.isNaN(dt.getTime())) return "";
    return `${dt.getFullYear()}-${dt.getMonth()}-${dt.getDate()}`;
  }

  /** Soma acumulada: dia N = soma dos dias 1…N (receita, despesa e saldo). */
  function acumularSeriesPeriodoCeo(receitaDia, despesaDia) {
    const receita = [];
    const despesaNeg = [];
    const saldo = [];
    let accRec = 0;
    let accDeb = 0;
    for (let i = 0; i < receitaDia.length; i += 1) {
      accRec += Number(receitaDia[i]) || 0;
      accDeb += Number(despesaDia[i]) || 0;
      receita.push(accRec);
      despesaNeg.push(-accDeb);
      saldo.push(accRec - accDeb);
    }
    return { receita, despesaNeg, saldo };
  }

  /** Séries brutas (não acumuladas) do período: receita e despesa por dia ou mês. */
  function seriesPeriodoBrutasCeo(periodo, filtroUnidades) {
    const vazio = { labels: [], receita: [], despesa: [], datas: [], modo: "mes" };
    if (!periodo?.ok) return vazio;
    const filtro = filtroUnidades || filtroUnidadesPeriodoCeoPadrao();
    const locs = carregarLocacoes();
    const uniRows = carregarUnidadeFinanceiro();
    const despesas = loadDespesasCeo().map(normalizeDespesa);
    const intervalosLoc = unidadePermitidaCeo(filtro, "locadora")
      ? locs.map(intervaloContratoReceitaCeo).filter(Boolean)
      : [];

    const debPorDia = new Map();
    despesas.forEach((d) => {
      if (!unidadePermitidaCeo(filtro, chaveUnidadeDespesaCeo(d.categoria))) return;
      expandirPagamentosDespesa(d, d.repeticoes).forEach((p) => {
        if (!dataNoIntervaloMs(p.data, periodo.startMs, periodo.endMs)) return;
        const v = Number(p.valor) || 0;
        if (v <= 0) return;
        const k = chaveDiaCeo(p.data);
        if (!k) return;
        debPorDia.set(k, (debPorDia.get(k) || 0) + v);
      });
    });

    const recUniPorDia = new Map();
    (uniRows || []).forEach((r) => {
      if (r?.tipo !== "receita") return;
      if (!unidadePermitidaCeo(filtro, chaveUnidadeReceitaCeo(r))) return;
      const dt = parseBrDate(r.data);
      if (!dataNoIntervaloMs(dt, periodo.startMs, periodo.endMs)) return;
      const k = chaveDiaCeo(dt);
      if (!k) return;
      recUniPorDia.set(k, (recUniPorDia.get(k) || 0) + Math.abs(parseValor(r.valor)));
    });

    const useDaily = periodo.dias <= 62;
    if (useDaily) {
      const labels = [];
      const receita = [];
      const despesa = [];
      const datas = [];
      for (let t = periodo.d0.getTime(); t <= periodo.d1.getTime(); t += 86400000) {
        const dt = startOfDay(new Date(t));
        const k = chaveDiaCeo(dt);
        labels.push(
          `${String(dt.getDate()).padStart(2, "0")}/${String(dt.getMonth() + 1).padStart(2, "0")}`
        );
        datas.push(new Date(dt));
        receita.push(receitaPrevistaLocadoraNoDia(null, dt, intervalosLoc) + (recUniPorDia.get(k) || 0));
        despesa.push(debPorDia.get(k) || 0);
      }
      return { labels, receita, despesa, datas, modo: "dia" };
    }

    const labels = [];
    const receita = [];
    const despesa = [];
    const datas = [];
    let cur = new Date(periodo.d0.getFullYear(), periodo.d0.getMonth(), 1);
    const last = new Date(periodo.d1.getFullYear(), periodo.d1.getMonth(), 1);
    while (cur.getTime() <= last.getTime()) {
      const mesIni = new Date(cur.getFullYear(), cur.getMonth(), 1);
      const mesFim = new Date(cur.getFullYear(), cur.getMonth() + 1, 0);
      const slice0 = startOfDay(new Date(Math.max(mesIni.getTime(), periodo.d0.getTime())));
      const slice1 = startOfDay(new Date(Math.min(mesFim.getTime(), periodo.d1.getTime())));
      const startMs = slice0.getTime();
      const endMs = new Date(slice1.getFullYear(), slice1.getMonth(), slice1.getDate(), 23, 59, 59, 999).getTime();
      let deb = 0;
      for (let t = slice0.getTime(); t <= slice1.getTime(); t += 86400000) {
        deb += debPorDia.get(chaveDiaCeo(startOfDay(new Date(t)))) || 0;
      }
      const rec =
        receitaPrevistaLocadoraEntre(null, slice0, slice1, intervalosLoc) +
        receitaUnidadesNoPeriodo(uniRows, startMs, endMs, filtro);
      labels.push(`${String(cur.getMonth() + 1).padStart(2, "0")}/${cur.getFullYear()}`);
      datas.push(new Date(slice0));
      receita.push(rec);
      despesa.push(deb);
      cur = addMonths(cur, 1);
    }
    return { labels, receita, despesa, datas, modo: "mes" };
  }

  const SIM_ALUGUEL_SEMANA = 330;
  const SIM_DESPESA_SEMANA = 80;
  const SIM_DIAS_ATE_ALUGUEL = 0;
  const SIM_DIAS_ATE_PRESTACAO = 30;
  const COR_SALDO_ACC_NEG = "#ef4444";
  const COR_SALDO_ACC_POS = "#22c55e";

  function ehSextaCeo(d) {
    return startOfDay(d).getDay() === 5;
  }

  function fluxoSimulacaoNoDia(lotes, dia) {
    const d = startOfDay(dia);
    const t = d.getTime();
    let rec = 0;
    let desp = 0;
    (lotes || []).forEach((lote) => {
      if (startOfDay(lote.compra).getTime() === t) desp += lote.qty * lote.aporte;
      (lote.prestacoes || []).forEach((pd) => {
        if (startOfDay(pd).getTime() === t) desp += lote.qty * lote.prestacao;
      });
      if (t >= startOfDay(lote.iniAluguel).getTime()) {
        if (ehSextaCeo(d)) rec += lote.alugadas * SIM_ALUGUEL_SEMANA;
        desp += lote.alugadas * (SIM_DESPESA_SEMANA / 7);
      }
    });
    return { rec, desp };
  }

  function somarSimNasSeriesBrutasCeo(periodo, raw, lotes) {
    if (!periodo?.ok || !raw?.labels?.length || !lotes?.length) return raw;
    const receita = raw.receita.slice();
    const despesa = raw.despesa.slice();
    if (raw.modo === "dia") {
      raw.datas.forEach((dt, i) => {
        const f = fluxoSimulacaoNoDia(lotes, dt);
        receita[i] += f.rec;
        despesa[i] += f.desp;
      });
      return { ...raw, receita, despesa };
    }
    let cur = new Date(periodo.d0.getFullYear(), periodo.d0.getMonth(), 1);
    const last = new Date(periodo.d1.getFullYear(), periodo.d1.getMonth(), 1);
    let i = 0;
    while (cur.getTime() <= last.getTime() && i < receita.length) {
      const mesIni = new Date(cur.getFullYear(), cur.getMonth(), 1);
      const mesFim = new Date(cur.getFullYear(), cur.getMonth() + 1, 0);
      const slice0 = startOfDay(new Date(Math.max(mesIni.getTime(), periodo.d0.getTime())));
      const slice1 = startOfDay(new Date(Math.min(mesFim.getTime(), periodo.d1.getTime())));
      for (let t = slice0.getTime(); t <= slice1.getTime(); t += 86400000) {
        const f = fluxoSimulacaoNoDia(lotes, new Date(t));
        receita[i] += f.rec;
        despesa[i] += f.desp;
      }
      i += 1;
      cur = addMonths(cur, 1);
    }
    return { ...raw, receita, despesa };
  }

  /** Série do gráfico do período: mesmos formatos do Painel executivo (mês a mês + acumulado). */
  function buildProjecaoPeriodoCeo(periodo, lotesSim, filtroUnidades) {
    const vazio = {
      labels: [],
      saldo: [],
      receita: [],
      despesaNeg: [],
      datas: [],
      modo: "mes",
      n: 0,
      meses: [],
      recPorMes: new Map(),
      debPorMes: new Map(),
      saldoMes: [],
      saldoAcc: [],
    };
    const raw = seriesPeriodoBrutasCeo(periodo, filtroUnidades);
    if (!raw.labels.length) return { ...vazio, modo: raw.modo };
    const merged = somarSimNasSeriesBrutasCeo(periodo, raw, lotesSim);
    const acum = acumularSeriesPeriodoCeo(merged.receita, merged.despesa);
    const recPorMes = new Map();
    const debPorMes = new Map();
    const meses = (merged.datas || []).map((dt, i) => {
      const key = merged.modo === "dia" ? chaveDiaCeo(dt) : monthKey(dt);
      recPorMes.set(key, merged.receita[i] || 0);
      debPorMes.set(key, merged.despesa[i] || 0);
      return { key, label: merged.labels[i], date: dt };
    });
    const saldoMes = meses.map((m) => (recPorMes.get(m.key) || 0) - (debPorMes.get(m.key) || 0));
    return {
      labels: merged.labels,
      datas: merged.datas,
      saldo: acum.saldo,
      receita: acum.receita,
      despesaNeg: acum.despesaNeg,
      modo: merged.modo,
      n: merged.labels.length,
      meses,
      recPorMes,
      debPorMes,
      saldoMes,
      saldoAcc: acum.saldo,
      modoFatos: merged.modo,
      recRealPorDia: unidadePermitidaCeo(filtroUnidades || filtroUnidadesPeriodoCeoPadrao(), "locadora")
        ? mapaReceitaRealLocadoraPorDia(carregarLocacoes())
        : new Map(),
      despPagaPorDia: mapaDespesaPagaPorDiaCeo(
        loadDespesasCeo().map(normalizeDespesa),
        filtroUnidades || filtroUnidadesPeriodoCeoPadrao()
      ),
    };
  }

  function renderGraficoPeriodoCeo() {
    const chart = document.getElementById("finCeoPeriodoChartSaldo");
    const chartAcc = document.getElementById("finCeoPeriodoChartSaldoAcc");
    const leg = document.getElementById("finCeoPeriodoLegendaSaldo");
    const legAcc = document.getElementById("finCeoPeriodoLegendaAcc");
    const tit = document.getElementById("finCeoPeriodoChartTitulo");
    const hint = document.getElementById("finCeoPeriodoChartHint");
    if (!chart) return;
    const periodo = obterPeriodoCeoDash();
    const limpar = (msg) => {
      chart.innerHTML = `<p class="subtext">${msg}</p>`;
      if (chartAcc) chartAcc.innerHTML = `<p class="subtext">—</p>`;
      if (leg) leg.innerHTML = "";
      if (legAcc) {
        legAcc.innerHTML = `<span class="fin-legenda__item"><i style="background:${COR_SALDO_ACC_NEG}"></i>Negativo</span>
           <span class="fin-legenda__item"><i style="background:${COR_SALDO_ACC_POS}"></i>Positivo</span>`;
      }
    };
    if (tit) tit.textContent = "Saldo mês a mês";
    if (hint) {
      hint.textContent =
        "Despesa na mesma escala da receita (positiva): a linha vermelha acima da verde mostra despesa maior que a receita. O saldo é barra: verde para cima quando positivo, vermelho para baixo quando negativo. O tom muda em cada ano. A linha verde acompanha as locações de cada mês. A azul é a receita real do lançamento de aluguel e a amarela são os valores já pagos; as duas só existem até hoje. O gráfico acompanha o início e o fim do período seleccionados acima.";
    }
    if (!periodo.ok) {
      limpar("Informe início e fim do período para ver o gráfico.");
      return;
    }
    const filtro = obterFiltroUnidadesPeriodoCeo();
    if (!filtroUnidadesPeriodoTemAlgumaCeo(filtro)) {
      limpar("Marque pelo menos uma unidade para ver o gráfico.");
      return;
    }
    const view = buildProjecaoPeriodoCeo(periodo, null, filtro);
    if (tit) tit.textContent = view.modo === "dia" ? "Saldo dia a dia" : "Saldo mês a mês";
    if (!view.meses.length) {
      limpar("Sem dados no período.");
      return;
    }
    const fatosPeriodo = seriesFatosCeo(view.meses, view.modoFatos || view.modo, view.recRealPorDia, view.despPagaPorDia);
    chart.innerHTML = svgSaldoMesChart(view.meses, view.recPorMes, view.debPorMes, view.saldoMes, fatosPeriodo);
    if (chartAcc) chartAcc.innerHTML = svgSaldoAccChart(view.meses, view.saldoAcc);

    const anos = [...new Set(view.meses.map((m) => m.date.getFullYear()))].sort();
    if (leg) {
      const itens = [
        { c: "#6ee7a0", t: "Receita prevista" },
        { c: "#ff6b6b", t: "Despesas (escala positiva)" },
        { c: "#3b82f6", t: "Receita real (lançamento de aluguel)" },
        { c: "#facc15", t: "Valores pagos" },
      ];
      anos.forEach((y) => {
        const t = CEO_ANO_SALDO_TONS[y] || CEO_ANO_SALDO_TONS[2026];
        itens.push({ c: t.pos, t: `Saldo + ${y}` });
        itens.push({ c: t.neg, t: `Saldo − ${y}` });
      });
      leg.innerHTML = itens
        .map((x) => `<span class="fin-legenda__item"><i style="background:${x.c}"></i>${esc(x.t)}</span>`)
        .join("");
      leg.innerHTML += `<span class="fin-legenda__item fin-legenda__item--anos">${esc(fmtBrDate(periodo.d0))} a ${esc(
        fmtBrDate(periodo.d1)
      )} · ${view.n} ${view.modo === "dia" ? "dia(s)" : "mês(es)"}</span>`;
    }
    if (legAcc) {
      const ult = view.saldoAcc[view.saldoAcc.length - 1] || 0;
      legAcc.innerHTML = `<span class="fin-legenda__item"><i style="background:${COR_SALDO_ACC_NEG}"></i>Negativo</span>
           <span class="fin-legenda__item"><i style="background:${COR_SALDO_ACC_POS}"></i>Positivo</span>
           <span class="fin-legenda__item">Ponto branco: data da virada</span>
           <span class="fin-legenda__item fin-legenda__item--anos">Saldo acumulado no período · ${esc(brl(ult))}</span>`;
    }
  }

  const PERIODO_UNIDADE_KPI_IDS = [
    {
      key: "locadora",
      recPrev: "finCeoPeriodoLocRecPrev",
      recReal: "finCeoPeriodoLocRecReal",
      despPrev: "finCeoPeriodoLocDespPrev",
      despPaga: "finCeoPeriodoLocDespPaga",
      salPrev: "finCeoPeriodoLocSaldoPrev",
      salReal: "finCeoPeriodoLocSaldoReal",
    },
    {
      key: "construtora",
      recPrev: "finCeoPeriodoConRecPrev",
      recReal: "finCeoPeriodoConRecReal",
      despPrev: "finCeoPeriodoConDespPrev",
      despPaga: "finCeoPeriodoConDespPaga",
      salPrev: "finCeoPeriodoConSaldoPrev",
      salReal: "finCeoPeriodoConSaldoReal",
    },
    {
      key: "centro",
      recPrev: "finCeoPeriodoCenRecPrev",
      recReal: "finCeoPeriodoCenRecReal",
      despPrev: "finCeoPeriodoCenDespPrev",
      despPaga: "finCeoPeriodoCenDespPaga",
      salPrev: "finCeoPeriodoCenSaldoPrev",
      salReal: "finCeoPeriodoCenSaldoReal",
    },
    {
      key: "particular",
      recPrev: "finCeoPeriodoParRecPrev",
      recReal: "finCeoPeriodoParRecReal",
      despPrev: "finCeoPeriodoParDespPrev",
      despPaga: "finCeoPeriodoParDespPaga",
      salPrev: "finCeoPeriodoParSaldoPrev",
      salReal: "finCeoPeriodoParSaldoReal",
    },
    {
      key: "total",
      recPrev: "finCeoPeriodoRecPrevista",
      recReal: "finCeoPeriodoRecReal",
      despPrev: "finCeoPeriodoDespPrevista",
      despPaga: "finCeoPeriodoDespPaga",
      salPrev: "finCeoPeriodoSaldoPrevisto",
      salReal: "finCeoPeriodoSaldoReal",
    },
  ];

  function renderResumoPeriodoCeo() {
    const hint = document.getElementById("finCeoPeriodoHint");
    const setVal = (id, n) => {
      const el = document.getElementById(id);
      if (el) el.textContent = brl(n);
    };
    const limparUnidades = () => {
      PERIODO_UNIDADE_KPI_IDS.forEach((ids) => {
        [ids.recPrev, ids.recReal, ids.despPrev, ids.despPaga, ids.salPrev, ids.salReal].forEach((id) => {
          const el = document.getElementById(id);
          if (el) el.textContent = "—";
        });
        aplicarClasseSaldoPeriodo(document.getElementById(ids.salPrev)?.closest(".fin-kpi"), 0);
      });
    };
    const periodo = obterPeriodoCeoDash();
    if (!periodo.ok) {
      limparUnidades();
      if (hint) hint.textContent = "Informe data de início e fim válidas (DD/MM/AAAA).";
      renderGraficoPeriodoCeo();
      return;
    }
    const r = calcResumoPeriodoCeo(periodo);
    const por = r.porUnidade || {};
    PERIODO_UNIDADE_KPI_IDS.forEach((ids) => {
      const b = por[ids.key] || blocoResumoUnidadeCeo();
      setVal(ids.recPrev, b.receitaPrevista);
      setVal(ids.recReal, b.receitaReal);
      setVal(ids.despPrev, b.despesaPrevista);
      setVal(ids.despPaga, b.despesaPaga);
      setVal(ids.salPrev, b.saldoPrevisto);
      setVal(ids.salReal, b.saldoReal);
      aplicarClasseSaldoPeriodo(document.getElementById(ids.salPrev)?.closest(".fin-kpi"), b.saldoPrevisto);
    });
    if (hint) {
      hint.textContent = `Período ${fmtBrDate(periodo.d0)} a ${fmtBrDate(periodo.d1)} · ${r.dias} dia(s) · saldo previsto ${brl(
        r.saldoPrevisto
      )} · saldo real ${brl(r.saldoReal)}.`;
    }
    renderGraficoPeriodoCeo();
  }

  function obterRegrasSimulacaoCeo() {
    let d0 = parseBrDate(document.getElementById("finCeoSimCompraInicio")?.value);
    let d1 = parseBrDate(document.getElementById("finCeoSimCompraFim")?.value);
    if (d0 && d1 && d0.getTime() > d1.getTime()) {
      const t = d0;
      d0 = d1;
      d1 = t;
    }
    const qty = Math.max(0, Math.floor(Number(String(document.getElementById("finCeoSimQtdMotos")?.value || "").replace(/\D/g, "")) || 0));
    const crescQtd = Math.max(0, Math.floor(Number(String(document.getElementById("finCeoSimCrescQtd")?.value || "").replace(/\D/g, "")) || 0));
    const crescMeses = Math.max(0, Math.floor(Number(String(document.getElementById("finCeoSimCrescMeses")?.value || "").replace(/\D/g, "")) || 0));
    const aporte = parseValor(document.getElementById("finCeoSimAporte")?.value);
    const prestacao = parseValor(document.getElementById("finCeoSimPrestacao")?.value);
    const nPrest = Math.max(0, Math.floor(Number(String(document.getElementById("finCeoSimQtdPrest")?.value || "").replace(/\D/g, "")) || 0));
    const ociosa = Math.min(
      100,
      Math.max(0, Number(String(document.getElementById("finCeoSimOciosidade")?.value || "0").replace("%", "").replace(",", ".")) || 0)
    );
    return { d0, d1, qty, crescQtd, crescMeses, aporte, prestacao, nPrest, ociosa };
  }

  function qtyCompraMesSimulacaoCeo(qtyBase, acrescimo, aCadaMeses, mesIndex0) {
    const base = Math.max(0, Number(qtyBase) || 0);
    const extra = Math.max(0, Number(acrescimo) || 0);
    const passo = Math.max(0, Number(aCadaMeses) || 0);
    if (!extra || !passo) return base;
    return base + extra * Math.floor(Math.max(0, mesIndex0) / passo);
  }

  function datasCompraSimulacaoCeo(dIni, dFim) {
    if (!(dIni instanceof Date) || !(dFim instanceof Date)) return [];
    const ini = startOfDay(dIni);
    const fim = startOfDay(dFim);
    if (ini.getTime() > fim.getTime()) return datasCompraSimulacaoCeo(fim, ini);
    const out = [];
    let d = new Date(ini);
    while (d.getTime() <= fim.getTime()) {
      out.push(new Date(d));
      d = addMonths(d, 1);
    }
    return out;
  }

  function lotesSimulacaoCeo(regras) {
    if (!regras?.qty || !regras.d0 || !regras.d1) return [];
    return datasCompraSimulacaoCeo(regras.d0, regras.d1).map((compra, mesIndex0) => {
      const qty = qtyCompraMesSimulacaoCeo(regras.qty, regras.crescQtd, regras.crescMeses, mesIndex0);
      const idle = Math.round((qty * regras.ociosa) / 100);
      const alugadas = Math.max(0, qty - idle);
      return {
        compra,
        qty,
        idle,
        alugadas,
        aporte: regras.aporte,
        prestacao: regras.prestacao,
        nPrest: regras.nPrest,
        iniAluguel: addDaysCeo(compra, SIM_DIAS_ATE_ALUGUEL),
        prestacoes: Array.from({ length: regras.nPrest }, (_, i) => addMonths(addDaysCeo(compra, SIM_DIAS_ATE_PRESTACAO), i)),
      };
    });
  }

  function totaisSimulacaoNoPeriodo(lotes, periodo) {
    let rec = 0;
    let desp = 0;
    if (!periodo?.ok || !lotes?.length) return { rec: 0, desp: 0 };
    for (let t = periodo.d0.getTime(); t <= periodo.d1.getTime(); t += 86400000) {
      const f = fluxoSimulacaoNoDia(lotes, new Date(t));
      rec += f.rec;
      desp += f.desp;
    }
    return { rec, desp };
  }

  function garantirDatasSimulacaoCeo() {
    const per = obterPeriodoCeoDash("finCeoSimPeriodoInicio", "finCeoSimPeriodoFim");
    const ini = document.getElementById("finCeoSimCompraInicio");
    const fim = document.getElementById("finCeoSimCompraFim");
    if (ini && !String(ini.value || "").trim() && per.ok) ini.value = fmtBrDate(per.d0);
    if (fim && !String(fim.value || "").trim() && per.ok) fim.value = fmtBrDate(per.d1);
  }

  function aplicarSimulacaoNaProjecao(proj, lotes) {
    const recPorMes = new Map(proj.recPorMes);
    const debPorMes = new Map(proj.debPorMes);
    if (lotes?.length && proj.meses?.length) {
      const inicio = startOfDay(proj.meses[0].date);
      const last = proj.meses[proj.meses.length - 1].date;
      const fim = new Date(last.getFullYear(), last.getMonth() + 1, 0);
      for (let t = inicio.getTime(); t <= fim.getTime(); t += 86400000) {
        const dt = new Date(t);
        const f = fluxoSimulacaoNoDia(lotes, dt);
        if (!f.rec && !f.desp) continue;
        const k = monthKey(dt);
        recPorMes.set(k, (recPorMes.get(k) || 0) + f.rec);
        debPorMes.set(k, (debPorMes.get(k) || 0) + f.desp);
      }
    }
    const saldoMes = (proj.meses || []).map((m) => (recPorMes.get(m.key) || 0) - (debPorMes.get(m.key) || 0));
    return { ...proj, recPorMes, debPorMes, saldoMes };
  }

  function renderGraficoSimulacaoCeo(lotes) {
    const chartMes = document.getElementById("finCeoSimChartSaldoMes");
    const chartAcc = document.getElementById("finCeoSimChartSaldoAcc");
    if (!chartMes && !chartAcc) return;
    const base = ceoDashProjCache || buildProjecao24Meses();
    ceoDashProjCache = base;
    const proj = aplicarSimulacaoNaProjecao(base, lotes);
    const view = filtrarProjecaoPorAnos(proj);
    const { meses, saldoMes, saldoAcc, debPorMes, recPorMes } = view;
    syncCeoDashAnosBotoes();

    if (chartMes) {
      chartMes.innerHTML = meses.length
        ? svgSaldoMesChart(meses, recPorMes, debPorMes, saldoMes)
        : `<p class="subtext">Selecione pelo menos um ano nos botões acima.</p>`;
    }
    if (chartAcc) {
      chartAcc.innerHTML = meses.length ? svgSaldoAccChart(meses, saldoAcc) : `<p class="subtext">—</p>`;
    }

    const anosTxt = CEO_ANOS_PAINEL.filter((y) => ceoDashAnosAtivos.has(y)).join(", ");
    const legSaldo = document.getElementById("finCeoSimLegendaSaldo");
    if (legSaldo) {
      const itens = [
        { c: "#6ee7a0", t: "Receita prevista" },
        { c: "#ff6b6b", t: "Despesas (escala positiva)" },
      ];
      CEO_ANOS_PAINEL.filter((y) => ceoDashAnosAtivos.has(y)).forEach((y) => {
        const t = CEO_ANO_SALDO_TONS[y];
        itens.push({ c: t.pos, t: `Saldo + ${y}` });
        itens.push({ c: t.neg, t: `Saldo − ${y}` });
      });
      legSaldo.innerHTML = itens
        .map((x) => `<span class="fin-legenda__item"><i style="background:${x.c}"></i>${esc(x.t)}</span>`)
        .join("");
      if (anosTxt) {
        legSaldo.innerHTML += `<span class="fin-legenda__item fin-legenda__item--anos">Anos: ${esc(anosTxt)} · ${meses.length} mês(es)${lotes?.length ? " · com simulação" : ""}</span>`;
      }
    }

    const legAcc = document.getElementById("finCeoSimLegendaAcc");
    if (legAcc) {
      const ult = saldoAcc[saldoAcc.length - 1] || 0;
      legAcc.innerHTML = meses.length
        ? `<span class="fin-legenda__item"><i style="background:${COR_SALDO_ACC_NEG}"></i>Negativo</span>
           <span class="fin-legenda__item"><i style="background:${COR_SALDO_ACC_POS}"></i>Positivo</span>
           <span class="fin-legenda__item">Ponto branco: data da virada</span>
           <span class="fin-legenda__item fin-legenda__item--anos">Saldo acumulado no período · ${esc(brl(ult))}${anosTxt ? ` (${esc(anosTxt)})` : ""}</span>`
        : `<span class="fin-legenda__item"><i style="background:${COR_SALDO_ACC_NEG}"></i>Negativo</span>
           <span class="fin-legenda__item"><i style="background:${COR_SALDO_ACC_POS}"></i>Positivo</span>
           <span class="fin-legenda__item">Saldo acumulado — selecione um ano</span>`;
    }

    const tab = document.getElementById("finCeoSimTabelaProjecao");
    if (tab) {
      const head = `<tr><th>Mês</th><th>Despesas</th><th>Receita prevista</th><th>Taxa endiv.</th><th>Saldo mês</th><th>Saldo acumulado</th></tr>`;
      if (!meses.length) {
        tab.innerHTML = `<p class="subtext">Nenhum mês nos anos seleccionados.</p>`;
      } else {
        const body = meses
          .map((m, i) => {
            const deb = debPorMes.get(m.key) || 0;
            const rec = recPorMes.get(m.key) || 0;
            const taxa = calcTaxaEndividamento(deb, rec);
            const taxaTxt = rec <= 0 && deb > 0 ? "—" : fmtPct(taxa);
            return `<tr><td>${esc(m.label)}</td><td>${esc(brl(deb))}</td><td>${esc(brl(rec))}</td><td>${esc(taxaTxt)}</td><td>${esc(brl(saldoMes[i] || 0))}</td><td>${esc(brl(saldoAcc[i] || 0))}</td></tr>`;
          })
          .join("");
        tab.innerHTML = `<table class="fin-table"><thead>${head}</thead><tbody>${body}</tbody></table>`;
      }
    }
  }

  function renderResumoSimulacaoCeo() {
    garantirDatasSimulacaoCeo();
    const hint = document.getElementById("finCeoSimPeriodoHint");
    const regrasHint = document.getElementById("finCeoSimRegrasHint");
    const setVal = (id, n) => {
      const el = document.getElementById(id);
      if (el) el.textContent = brl(n);
    };
    const periodo = obterPeriodoCeoDash("finCeoSimPeriodoInicio", "finCeoSimPeriodoFim");
    const ids = [
      "finCeoSimRecPrevista",
      "finCeoSimRecPrevistaSim",
      "finCeoSimRecReal",
      "finCeoSimRecRealSim",
      "finCeoSimDespPrevista",
      "finCeoSimDespPrevistaSim",
      "finCeoSimDespPaga",
      "finCeoSimDespPagaSim",
      "finCeoSimSaldoPrevisto",
      "finCeoSimSaldoPrevistoSim",
      "finCeoSimSaldoReal",
      "finCeoSimSaldoRealSim",
    ];
    if (!periodo.ok) {
      ids.forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.textContent = "—";
      });
      if (hint) hint.textContent = "Informe data de início e fim válidas (DD/MM/AAAA).";
      renderGraficoSimulacaoCeo([]);
      return;
    }
    const real = calcResumoPeriodoCeo(periodo);
    const regras = obterRegrasSimulacaoCeo();
    const lotes = lotesSimulacaoCeo(regras);
    const extra = totaisSimulacaoNoPeriodo(lotes, periodo);
    const recPrevSim = real.receitaPrevista + extra.rec;
    const recRealSim = real.receitaReal + extra.rec;
    const despPrevSim = real.despesaPrevista + extra.desp;
    const despPagaSim = real.despesaPaga + extra.desp;
    const saldoPrevSim = recPrevSim - despPrevSim;
    const saldoRealSim = recRealSim - despPagaSim;
    setVal("finCeoSimRecPrevista", real.receitaPrevista);
    setVal("finCeoSimRecPrevistaSim", recPrevSim);
    setVal("finCeoSimRecReal", real.receitaReal);
    setVal("finCeoSimRecRealSim", recRealSim);
    setVal("finCeoSimDespPrevista", real.despesaPrevista);
    setVal("finCeoSimDespPrevistaSim", despPrevSim);
    setVal("finCeoSimDespPaga", real.despesaPaga);
    setVal("finCeoSimDespPagaSim", despPagaSim);
    setVal("finCeoSimSaldoPrevisto", real.saldoPrevisto);
    setVal("finCeoSimSaldoPrevistoSim", saldoPrevSim);
    setVal("finCeoSimSaldoReal", real.saldoReal);
    setVal("finCeoSimSaldoRealSim", saldoRealSim);
    aplicarClasseSaldoPeriodo(document.getElementById("finCeoSimSaldoPrevistoSim")?.closest(".fin-kpi"), saldoPrevSim);
    aplicarClasseSaldoPeriodo(document.getElementById("finCeoSimSaldoRealSim")?.closest(".fin-kpi"), saldoRealSim);
    if (hint) {
      hint.textContent = `Período ${fmtBrDate(periodo.d0)} a ${fmtBrDate(periodo.d1)} · ${real.dias} dia(s) · saldo previsto real ${brl(
        real.saldoPrevisto
      )} · simulado ${brl(saldoPrevSim)}.`;
    }
    if (regrasHint) {
      if (!lotes.length) {
        regrasHint.textContent = "Preencha a quantidade de motos e o intervalo de compra para simular.";
      } else {
        const meses = lotes.length;
        const totalMotos = lotes.reduce((s, l) => s + (l.qty || 0), 0);
        const crescTxt =
          regras.crescQtd && regras.crescMeses
            ? ` · crescimento +${regras.crescQtd} a cada ${regras.crescMeses} mês(es)`
            : "";
        regrasHint.textContent = `${meses} mês(es) de compra · ${totalMotos} moto(s) no total${crescTxt} · +${brl(extra.rec)} de receita e +${brl(extra.desp)} de despesa no período.`;
      }
    }
    renderGraficoSimulacaoCeo(lotes);
  }

  function fmtPct(n) {
    if (!Number.isFinite(n)) return "—";
    return `${n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
  }

  function calcTaxaEndividamento(despesas, receita) {
    const d = Number(despesas) || 0;
    const r = Number(receita) || 0;
    if (r <= 0) return d > 0 ? null : 0;
    return (d / r) * 100;
  }

  function classificarTaxaEndividamento(taxa) {
    if (!Number.isFinite(taxa)) return "crit";
    if (taxa <= 60) return "ok";
    if (taxa <= 85) return "warn";
    return "crit";
  }

  function aplicarClasseKpi(box, nivel) {
    if (!box) return;
    box.classList.remove("fin-kpi--ok", "fin-kpi--warn", "fin-kpi--crit");
    if (nivel) box.classList.add(`fin-kpi--${nivel}`);
  }

  function compromissoMesRef(proj, refDate) {
    const k = monthKey(refDate);
    return proj.debPorMes.get(k) || 0;
  }

  function receitaMesRef(proj, refDate) {
    const k = monthKey(refDate);
    return proj.recPorMes.get(k) || 0;
  }

  function calcFimProjecaoPainel(inicio) {
    const minFim = addMonths(inicio, HORIZONTE_MESES - 1);
    const fim2030 = new Date(CEO_ANO_FIM_PAINEL, 11, 1);
    return minFim.getTime() > fim2030.getTime() ? minFim : fim2030;
  }

  function buildProjecao24Meses() {
    const hoje = startOfDay(new Date());
    const inicio = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
    const fim = calcFimProjecaoPainel(inicio);
    const despesas = loadDespesasCeo().map(normalizeDespesa);
    const { debitos, debPorMes } = montarDebitosPorMesCeo();
    const locs = carregarLocacoes();
    const uniRows = carregarUnidadeFinanceiro();

    const meses = [];
    for (let d = new Date(inicio); d <= fim; d = addMonths(d, 1)) {
      meses.push({
        date: new Date(d),
        key: monthKey(d),
        label: `${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`,
      });
    }

    const recPorMes = new Map();
    meses.forEach((m) => {
      recPorMes.set(m.key, receitaPrevistaMes(m.date.getFullYear(), m.date.getMonth(), locs, uniRows));
    });

    const saldoMes = meses.map((m) => (recPorMes.get(m.key) || 0) - (debPorMes.get(m.key) || 0));
    let acc = 0;
    const saldoAcc = saldoMes.map((s) => {
      acc += s;
      return acc;
    });

    const endivMesAtual = debPorMes.get(monthKey(hoje)) || debPorMes.get(monthKey(inicio)) || 0;
    const receitasUnidade = calcReceitasPorUnidade(locs, hoje.getFullYear(), hoje.getMonth(), uniRows);
    const receitaMesAtual = receitasUnidade.total;
    const taxaMesAtual = calcTaxaEndividamento(endivMesAtual, receitaMesAtual);
    const capacidadeLivre = receitaMesAtual - endivMesAtual;

    return {
      meses,
      debPorMes,
      recPorMes,
      saldoMes,
      saldoAcc,
      endivMesAtual,
      receitaMesAtual,
      receitasUnidade,
      taxaMesAtual,
      capacidadeLivre,
      debitos,
      totalDespesasCadastradas: despesas.filter((d) => !d.deleted).length,
      modoFatos: "mes",
      recRealPorDia: mapaReceitaRealLocadoraPorDia(locs),
      despPagaPorDia: mapaDespesaPagaPorDiaCeo(despesas),
    };
  }

  function seriesFatosCeo(meses, modo, recRealPorDia, despPagaPorDia) {
    const lista = meses || [];
    return {
      receitaReal: lista.map((m) => valorFatoAteHojeCeo(recRealPorDia, m.date, modo || "mes")),
      despesaPaga: lista.map((m) => valorFatoAteHojeCeo(despPagaPorDia, m.date, modo || "mes")),
    };
  }

  function svgLineChart(labels, series) {
    const w = 1100;
    const h = 380;
    const padL = 58;
    const padR = 12;
    const padT = 16;
    const padB = 40;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;
    const allVals = series.flatMap((s) => s.values || []);
    const rawMax = Math.max(0, ...allVals);
    const rawMin = Math.min(0, ...allVals);
    const span = Math.max(1, rawMax - rawMin);
    const n = Math.max(1, labels.length - 1);
    const xAt = (i) => padL + (labels.length <= 1 ? innerW / 2 : (i / n) * innerW);
    const yAt = (v) => padT + innerH - ((v - rawMin) / span) * innerH;
    const grid = [0, 0.25, 0.5, 0.75, 1]
      .map((p) => {
        const val = rawMin + span * p;
        const y = yAt(val);
        return `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="rgba(255,255,255,0.12)"/>
          <text x="${padL - 6}" y="${y + 4}" text-anchor="end" fill="#bdbdbd" font-size="10">${esc(brl(val))}</text>`;
      })
      .join("");
    const zero =
      rawMin < 0
        ? `<line x1="${padL}" y1="${yAt(0)}" x2="${w - padR}" y2="${yAt(0)}" stroke="rgba(255,255,255,0.35)" stroke-dasharray="4 4"/>`
        : "";
    const step = labels.length > 14 ? Math.ceil(labels.length / 8) : 1;
    const axis = labels
      .map((lb, i) => {
        if (i % step !== 0 && i !== labels.length - 1) return "";
        return `<text x="${xAt(i)}" y="${h - 12}" text-anchor="middle" fill="#bdbdbd" font-size="10">${esc(lb)}</text>`;
      })
      .join("");
    const lines = series
      .map((s) => {
        if (!s.values.length) return "";
        const pts = s.values.map((v, i) => `${xAt(i)},${yAt(v || 0)}`).join(" ");
        return `<polyline fill="none" stroke="${s.color}" stroke-width="2.2" points="${pts}"/>`;
      })
      .join("");
    return `<svg class="fin-chart-svg fin-ceo-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Gráfico">${grid}${zero}${lines}${axis}</svg>`;
  }

  /** Saldo acumulado: vermelho no negativo, verde no positivo; ponto com a data na virada. */
  function svgSaldoAccChart(meses, saldoAcc) {
    const w = 1100;
    const h = 400;
    const padL = 72;
    const padR = 28;
    const padT = 28;
    const padB = 44;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;
    const labels = (meses || []).map((m) => m.label);
    const values = (saldoAcc || []).map((v) => Number(v) || 0);
    const rawMax = Math.max(0, ...values);
    const rawMin = Math.min(0, ...values);
    const span = Math.max(1, rawMax - rawMin);
    const n = Math.max(1, labels.length - 1);
    const xAt = (i) => padL + (labels.length <= 1 ? innerW / 2 : (i / n) * innerW);
    const yAt = (v) => padT + innerH - ((v - rawMin) / span) * innerH;
    const corDe = (v) => (v < 0 ? COR_SALDO_ACC_NEG : COR_SALDO_ACC_POS);
    const grid = [0, 0.25, 0.5, 0.75, 1]
      .map((p) => {
        const val = rawMin + span * p;
        const y = yAt(val);
        return `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="rgba(255,255,255,0.12)"/>
          <text x="${padL - 6}" y="${y + 4}" text-anchor="end" fill="#bdbdbd" font-size="10">${esc(brl(val))}</text>`;
      })
      .join("");
    const y0 = yAt(0);
    const zero = `<line x1="${padL}" y1="${y0}" x2="${w - padR}" y2="${y0}" stroke="rgba(255,255,255,0.4)" stroke-dasharray="4 4"/>`;
    const segs = [];
    const viradas = [];
    for (let i = 1; i < values.length; i += 1) {
      const a = values[i - 1];
      const b = values[i];
      const x0 = xAt(i - 1);
      const x1 = xAt(i);
      const cruzou = (a < 0 && b >= 0) || (a > 0 && b < 0);
      if (!cruzou) {
        segs.push({ color: corDe(a === 0 ? b : a), pts: `${x0},${yAt(a)} ${x1},${yAt(b)}` });
        continue;
      }
      const t = Math.abs(b - a) < 1e-9 ? 0.5 : Math.abs(a) / Math.abs(b - a);
      const xc = x0 + t * (x1 - x0);
      segs.push({ color: corDe(a), pts: `${x0},${yAt(a)} ${xc},${y0}` });
      segs.push({ color: corDe(b), pts: `${xc},${y0} ${x1},${yAt(b)}` });
      const d0 = meses[i - 1]?.date;
      const d1 = meses[i]?.date;
      const dataVirada =
        d0 instanceof Date && d1 instanceof Date
          ? new Date(d0.getTime() + t * (d1.getTime() - d0.getTime()))
          : d1 || d0;
      viradas.push({ xc, data: dataVirada, paraPos: b >= 0 });
    }
    if (values.length === 1) {
      segs.push({
        color: corDe(values[0]),
        pts: `${xAt(0)},${yAt(values[0])} ${xAt(0)},${yAt(values[0])}`,
      });
    }
    const lines = segs
      .map((s) => `<polyline fill="none" stroke="${s.color}" stroke-width="2.6" points="${s.pts}"/>`)
      .join("");
    const marks = viradas
      .map((v) => {
        const dataTxt = fmtBrDate(v.data);
        const labelY = y0 > padT + 22 ? y0 - 14 : y0 + 18;
        const stroke = v.paraPos ? COR_SALDO_ACC_POS : COR_SALDO_ACC_NEG;
        const cx = Math.max(padL + 36, Math.min(w - padR - 36, v.xc));
        return `<circle class="fin-ceo-saldo-acc-virada" cx="${v.xc.toFixed(2)}" cy="${y0.toFixed(2)}" r="5.5" fill="#fff" stroke="${stroke}" stroke-width="2.4">
          <title>Mudança de saldo em ${esc(dataTxt)}</title>
        </circle>
        <text x="${cx.toFixed(2)}" y="${labelY.toFixed(2)}" text-anchor="middle" fill="#ffffff" stroke="#111111" stroke-width="3" paint-order="stroke" font-size="11" font-weight="700">${esc(dataTxt)}</text>`;
      })
      .join("");
    const step = labels.length > 14 ? Math.ceil(labels.length / 8) : 1;
    const axis = labels
      .map((lb, i) => {
        if (i % step !== 0 && i !== labels.length - 1) return "";
        return `<text x="${xAt(i)}" y="${h - 12}" text-anchor="middle" fill="#bdbdbd" font-size="10">${esc(lb)}</text>`;
      })
      .join("");
    return `<svg class="fin-chart-svg fin-ceo-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Saldo acumulado">${grid}${zero}${lines}${marks}${axis}</svg>`;
  }

  function tomSaldoAnoCeo(ano, positivo) {
    const t = CEO_ANO_SALDO_TONS[ano] || CEO_ANO_SALDO_TONS[2026];
    return positivo ? t.pos : t.neg;
  }

  /** Despesa na mesma escala da receita (positiva); saldo em barras por ano. */
  function svgSaldoMesChart(meses, recPorMes, debPorMes, saldoMes, fatos) {
    const w = 1100;
    const h = 400;
    const padL = 72;
    const padR = 16;
    const padT = 22;
    const padB = 44;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;
    const labels = meses.map((m) => m.label);
    const receita = meses.map((m) => recPorMes.get(m.key) || 0);
    const despesa = meses.map((m) => debPorMes.get(m.key) || 0);
    const saldo = saldoMes || meses.map((_, i) => receita[i] - despesa[i]);
    const receitaReal = Array.isArray(fatos?.receitaReal) ? fatos.receitaReal : null;
    const despesaPaga = Array.isArray(fatos?.despesaPaga) ? fatos.despesaPaga : null;
    const fatosVals = [];
    (receitaReal || []).forEach((v) => {
      if (Number.isFinite(v)) fatosVals.push(v);
    });
    (despesaPaga || []).forEach((v) => {
      if (Number.isFinite(v)) fatosVals.push(v);
    });
    const allVals = [...receita, ...despesa, ...saldo, ...fatosVals, 0];
    const rawMax = Math.max(1, ...allVals);
    const rawMin = Math.min(0, ...allVals);
    const span = Math.max(1, rawMax - rawMin);
    const n = Math.max(1, labels.length - 1);
    const xAt = (i) => padL + (labels.length <= 1 ? innerW / 2 : (i / n) * innerW);
    const yAt = (v) => padT + innerH - ((v - rawMin) / span) * innerH;
    const grid = [0, 0.25, 0.5, 0.75, 1]
      .map((p) => {
        const val = rawMin + span * p;
        const y = yAt(val);
        return `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="rgba(255,255,255,0.12)"/>
          <text x="${padL - 6}" y="${y + 4}" text-anchor="end" fill="#bdbdbd" font-size="10">${esc(brl(val))}</text>`;
      })
      .join("");
    const y0 = yAt(0);
    const zero = `<line x1="${padL}" y1="${y0}" x2="${w - padR}" y2="${y0}" stroke="rgba(255,255,255,0.45)" stroke-dasharray="4 4"/>`;
    const yearMarks = [];
    meses.forEach((m, i) => {
      const ano = m.date.getFullYear();
      const prev = i > 0 ? meses[i - 1].date.getFullYear() : null;
      if (i === 0 || ano !== prev) {
        const x = i === 0 ? padL : (xAt(i - 1) + xAt(i)) / 2;
        if (i > 0) {
          yearMarks.push(
            `<line x1="${x}" y1="${padT}" x2="${x}" y2="${h - padB}" stroke="rgba(255,255,255,0.28)" stroke-dasharray="3 4"/>`
          );
        }
        yearMarks.push(
          `<text x="${x + 4}" y="${padT - 6}" fill="#e5e7eb" font-size="11" font-weight="700">${ano}</text>`
        );
      }
    });
    const slot = labels.length ? innerW / Math.max(labels.length, 1) : innerW;
    const barW = Math.max(4, Math.min(22, slot * 0.58));
    const bars = saldo
      .map((v, i) => {
        const ano = meses[i].date.getFullYear();
        const x = xAt(i) - barW / 2;
        const yVal = yAt(v || 0);
        const top = Math.min(y0, yVal);
        const hBar = Math.max(1.6, Math.abs(y0 - yVal));
        const fill = tomSaldoAnoCeo(ano, (v || 0) >= 0);
        return `<rect x="${x.toFixed(2)}" y="${top.toFixed(2)}" width="${barW.toFixed(2)}" height="${hBar.toFixed(2)}" fill="${fill}" rx="2" opacity="0.92"><title>${esc(labels[i])} saldo ${esc(brl(v || 0))}</title></rect>`;
      })
      .join("");
    const linePts = (vals) => vals.map((v, i) => `${xAt(i)},${yAt(v || 0)}`).join(" ");
    const lineRec = receita.length
      ? `<polyline fill="none" stroke="#6ee7a0" stroke-width="2.4" points="${linePts(receita)}"/>`
      : "";
    const lineDesp = despesa.length
      ? `<polyline fill="none" stroke="#ff6b6b" stroke-width="2.4" points="${linePts(despesa)}"/>`
      : "";
    const linhaFato = (vals, color, nome) => {
      if (!vals) return "";
      let html = "";
      let pts = [];
      const flush = () => {
        if (pts.length >= 2) {
          html += `<polyline fill="none" stroke="${color}" stroke-width="2.4" points="${pts
            .map((p) => `${p.x},${p.y}`)
            .join(" ")}"/>`;
        }
        pts.forEach((p) => {
          html += `<circle cx="${p.x}" cy="${p.y}" r="3.4" fill="${color}"><title>${esc(p.title)}</title></circle>`;
        });
        pts = [];
      };
      vals.forEach((v, i) => {
        if (!Number.isFinite(v)) {
          flush();
          return;
        }
        pts.push({
          x: xAt(i).toFixed(2),
          y: yAt(v).toFixed(2),
          title: `${nome} ${labels[i]} ${brl(v)}`,
        });
      });
      flush();
      return html;
    };
    const lineReal = linhaFato(receitaReal, "#3b82f6", "Receita real");
    const linePaga = linhaFato(despesaPaga, "#facc15", "Valores pagos");
    const step = labels.length > 14 ? Math.ceil(labels.length / 8) : 1;
    const axis = labels
      .map((lb, i) => {
        if (i % step !== 0 && i !== labels.length - 1) return "";
        return `<text x="${xAt(i)}" y="${h - 12}" text-anchor="middle" fill="#bdbdbd" font-size="10">${esc(lb)}</text>`;
      })
      .join("");
    return `<svg class="fin-chart-svg fin-ceo-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Saldo mês a mês">${grid}${zero}${yearMarks.join("")}${bars}${lineRec}${lineDesp}${lineReal}${linePaga}${axis}</svg>`;
  }

  function filtrarProjecaoPorAnos(proj) {
    const indices = [];
    proj.meses.forEach((m, i) => {
      if (ceoDashAnosAtivos.has(m.date.getFullYear())) indices.push(i);
    });
    const meses = indices.map((i) => proj.meses[i]);
    const saldoMes = indices.map((i) => proj.saldoMes[i]);
    let acc = 0;
    const saldoAcc = saldoMes.map((s) => {
      acc += s;
      return acc;
    });
    return {
      meses,
      saldoMes,
      saldoAcc,
      labels: meses.map((m) => m.label),
      debPorMes: proj.debPorMes,
      recPorMes: proj.recPorMes,
      recRealPorDia: proj.recRealPorDia,
      despPagaPorDia: proj.despPagaPorDia,
      modoFatos: proj.modoFatos || "mes",
    };
  }

  function syncCeoDashAnosBotoes() {
    document.querySelectorAll("#finCeoDashAnosFiltro [data-ceo-ano], #finCeoSimAnosFiltro [data-ceo-ano]").forEach((btn) => {
      const ano = Number(btn.getAttribute("data-ceo-ano"));
      const on = ceoDashAnosAtivos.has(ano);
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function renderDashboardGraficos(proj) {
    const view = filtrarProjecaoPorAnos(proj);
    const { labels, meses, saldoMes, saldoAcc, debPorMes, recPorMes } = view;
    const fatos = seriesFatosCeo(meses, view.modoFatos || "mes", view.recRealPorDia, view.despPagaPorDia);

    const chartSaldo = document.getElementById("finCeoChartSaldoMes");
    if (chartSaldo) {
      if (!meses.length) {
        chartSaldo.innerHTML = `<p class="subtext">Selecione pelo menos um ano nos botões acima.</p>`;
      } else {
        chartSaldo.innerHTML = svgSaldoMesChart(meses, recPorMes, debPorMes, saldoMes, fatos);
      }
    }

    const chartAcc = document.getElementById("finCeoChartSaldoAcc");
    if (chartAcc) {
      if (!meses.length) {
        chartAcc.innerHTML = `<p class="subtext">—</p>`;
      } else {
        chartAcc.innerHTML = svgSaldoAccChart(meses, saldoAcc);
      }
    }

    const anosTxt = CEO_ANOS_PAINEL.filter((y) => ceoDashAnosAtivos.has(y)).join(", ");
    const legSaldo = document.getElementById("finCeoLegendaSaldo");
    if (legSaldo) {
      const itens = [
        { c: "#6ee7a0", t: "Receita prevista" },
        { c: "#ff6b6b", t: "Despesas (escala positiva)" },
        { c: "#3b82f6", t: "Receita real (lançamento de aluguel)" },
        { c: "#facc15", t: "Valores pagos" },
      ];
      CEO_ANOS_PAINEL.filter((y) => ceoDashAnosAtivos.has(y)).forEach((y) => {
        const t = CEO_ANO_SALDO_TONS[y];
        itens.push({ c: t.pos, t: `Saldo + ${y}` });
        itens.push({ c: t.neg, t: `Saldo − ${y}` });
      });
      legSaldo.innerHTML = itens
        .map((x) => `<span class="fin-legenda__item"><i style="background:${x.c}"></i>${esc(x.t)}</span>`)
        .join("");
      if (anosTxt) {
        legSaldo.innerHTML += `<span class="fin-legenda__item fin-legenda__item--anos">Anos: ${esc(anosTxt)} · ${meses.length} mês(es)</span>`;
      }
    }

    const legAcc = document.getElementById("finCeoLegendaAcc");
    if (legAcc) {
      const ult = saldoAcc[saldoAcc.length - 1] || 0;
      legAcc.innerHTML = meses.length
        ? `<span class="fin-legenda__item"><i style="background:${COR_SALDO_ACC_NEG}"></i>Negativo</span>
           <span class="fin-legenda__item"><i style="background:${COR_SALDO_ACC_POS}"></i>Positivo</span>
           <span class="fin-legenda__item">Ponto branco: data da virada</span>
           <span class="fin-legenda__item fin-legenda__item--anos">Saldo acumulado no período · ${esc(brl(ult))}${anosTxt ? ` (${esc(anosTxt)})` : ""}</span>`
        : `<span class="fin-legenda__item"><i style="background:${COR_SALDO_ACC_NEG}"></i>Negativo</span>
           <span class="fin-legenda__item"><i style="background:${COR_SALDO_ACC_POS}"></i>Positivo</span>
           <span class="fin-legenda__item">Saldo acumulado — selecione um ano</span>`;
    }

    const tab = document.getElementById("finCeoTabelaProjecao");
    if (tab) {
      const head = `<tr><th>Mês</th><th>Despesas</th><th>Receita prevista</th><th>Receita real</th><th>Valores pagos</th><th>Taxa endiv.</th><th>Saldo mês</th><th>Saldo acumulado</th></tr>`;
      if (!meses.length) {
        tab.innerHTML = `<p class="subtext">Nenhum mês nos anos seleccionados.</p>`;
      } else {
        const body = meses
          .map((m, i) => {
            const deb = debPorMes.get(m.key) || 0;
            const rec = recPorMes.get(m.key) || 0;
            const real = fatos.receitaReal[i];
            const pago = fatos.despesaPaga[i];
            const taxa = calcTaxaEndividamento(deb, rec);
            const taxaTxt = rec <= 0 && deb > 0 ? "—" : fmtPct(taxa);
            const fatoTxt = (v) => (Number.isFinite(v) ? esc(brl(v)) : "—");
            return `<tr><td>${esc(m.label)}</td><td>${esc(brl(deb))}</td><td>${esc(brl(rec))}</td><td>${fatoTxt(real)}</td><td>${fatoTxt(pago)}</td><td>${esc(taxaTxt)}</td><td>${esc(brl(saldoMes[i] || 0))}</td><td>${esc(brl(saldoAcc[i] || 0))}</td></tr>`;
          })
          .join("");
        tab.innerHTML = `<table class="fin-table"><thead>${head}</thead><tbody>${body}</tbody></table>`;
      }
    }
  }

  function toggleCeoDashAno(ano) {
    if (!CEO_ANOS_PAINEL.includes(ano)) return;
    if (ceoDashAnosAtivos.has(ano)) {
      if (ceoDashAnosAtivos.size <= 1) return;
      ceoDashAnosAtivos.delete(ano);
    } else {
      ceoDashAnosAtivos.add(ano);
    }
    syncCeoDashAnosBotoes();
    renderDashboardGraficos(ceoDashProjCache || buildProjecao24Meses());
    if (paneAberto === "simulacao") renderGraficoSimulacaoCeo(lotesSimulacaoCeo(obterRegrasSimulacaoCeo()));
  }

  function renderDashboard() {
    const proj = buildProjecao24Meses();
    ceoDashProjCache = proj;
    syncCeoDashAnosBotoes();

    const kpiDesp = document.getElementById("finCeoKpiDespesas");
    const kpiReceita = document.getElementById("finCeoKpiReceita");
    const kpiEndiv = document.getElementById("finCeoKpiEndividamento");
    const kpiMargem = document.getElementById("finCeoKpiCapacidadeLivre");
    const kpiEndivHint = document.getElementById("finCeoKpiEndividamentoHint");
    const dashAlert = document.getElementById("finCeoDashAlert");

    const kpiRecLoc = document.getElementById("finCeoKpiReceitaLocadora");
    const kpiRecCentro = document.getElementById("finCeoKpiReceitaCentro");
    const kpiRecConstr = document.getElementById("finCeoKpiReceitaConstrutora");
    const recUn = proj.receitasUnidade || { locadora: 0, manutencao: 0, centro: 0, construtora: 0, total: 0 };
    const kpiRecManut = document.getElementById("finCeoKpiReceitaManutencao");
    const kpiRecLocTot = document.getElementById("finCeoKpiReceitaLocadoraTotal");

    if (kpiDesp) kpiDesp.textContent = brl(proj.endivMesAtual);
    if (kpiReceita) kpiReceita.textContent = brl(proj.receitaMesAtual);
    if (kpiRecLoc) kpiRecLoc.textContent = brl(recUn.locadora);
    if (kpiRecManut) kpiRecManut.textContent = brl(recUn.manutencao || 0);
    if (kpiRecLocTot) kpiRecLocTot.textContent = brl((recUn.locadora || 0) + (recUn.manutencao || 0));
    if (kpiRecCentro) kpiRecCentro.textContent = brl(recUn.centro);
    if (kpiRecConstr) kpiRecConstr.textContent = brl(recUn.construtora);
    const planosAtivos = resumoPlanosAtivosCeo(carregarLocacoes());
    const setTxt = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };
    const linhaPlano = (bloco) => `${bloco.qtd} · ${brl(bloco.semanal)}`;
    setTxt("finCeoKpiPlanosLocacao", brl(planosAtivos.locacao));
    setTxt("finCeoKpiPlanosInvestimento", brl(planosAtivos.investimento));
    setTxt("finCeoKpiPlanosTotal", brl(planosAtivos.total));
    setTxt("finCeoKpiPlanosMtMoto", linhaPlano(planosAtivos["DK MEU TRANSPORTE-MOTO"]));
    setTxt("finCeoKpiPlanosMtCarro", linhaPlano(planosAtivos["DK MEU TRANSPORTE-CARRO"]));
    setTxt("finCeoKpiPlanosMinhaMoto", linhaPlano(planosAtivos["DK MINHA MOTO"]));
    if (kpiMargem) kpiMargem.textContent = brl(proj.capacidadeLivre);

    if (kpiEndiv) {
      if (proj.receitaMesAtual <= 0 && proj.endivMesAtual > 0) {
        kpiEndiv.textContent = "—";
        if (kpiEndivHint) kpiEndivHint.textContent = "sem receita prevista no mês";
      } else if (proj.endivMesAtual <= 0 && proj.totalDespesasCadastradas === 0) {
        kpiEndiv.textContent = "0%";
        if (kpiEndivHint) kpiEndivHint.textContent = "cadastre as despesas";
      } else {
        kpiEndiv.textContent = fmtPct(proj.taxaMesAtual);
        if (kpiEndivHint) kpiEndivHint.textContent = "despesas ÷ receita";
      }
    }

    const nivelTaxa = classificarTaxaEndividamento(proj.taxaMesAtual);
    aplicarClasseKpi(document.getElementById("finCeoKpiBoxTaxa"), nivelTaxa);
    aplicarClasseKpi(
      document.getElementById("finCeoKpiBoxMargem"),
      proj.capacidadeLivre < 0 ? "crit" : proj.capacidadeLivre > 0 ? "ok" : "warn"
    );

    if (dashAlert) {
      if (proj.totalDespesasCadastradas === 0) {
        dashAlert.classList.remove("hidden", "fin-ceo-dash-alert--warn", "fin-ceo-dash-alert--ok");
        dashAlert.classList.add("fin-ceo-dash-alert--info");
        dashAlert.textContent =
          "Objetivo 01: cadastre despesas por categoria (DK Locadora, Construtora, Centro Automotivo ou Particulares) para calcular o endividamento face à receita prevista.";
      } else if (proj.taxaMesAtual === null) {
        dashAlert.classList.remove("hidden", "fin-ceo-dash-alert--info", "fin-ceo-dash-alert--ok");
        dashAlert.classList.add("fin-ceo-dash-alert--warn");
        dashAlert.textContent = `Há ${proj.totalDespesasCadastradas} despesa(s) cadastrada(s), mas a receita prevista do mês está zerada — verifique as locações ativas.`;
      } else if (proj.taxaMesAtual > 85) {
        dashAlert.classList.remove("hidden", "fin-ceo-dash-alert--info", "fin-ceo-dash-alert--ok");
        dashAlert.classList.add("fin-ceo-dash-alert--warn");
        dashAlert.textContent = `Endividamento elevado (${fmtPct(proj.taxaMesAtual)}): compromissos consomem quase toda a receita prevista.`;
      } else if (proj.capacidadeLivre < 0) {
        dashAlert.classList.remove("hidden", "fin-ceo-dash-alert--info", "fin-ceo-dash-alert--ok");
        dashAlert.classList.add("fin-ceo-dash-alert--warn");
        dashAlert.textContent = `Déficit de ${brl(Math.abs(proj.capacidadeLivre))} neste mês — despesas superam a receita prevista.`;
      } else {
        dashAlert.classList.remove("hidden", "fin-ceo-dash-alert--warn", "fin-ceo-dash-alert--info");
        dashAlert.classList.add("fin-ceo-dash-alert--ok");
        dashAlert.textContent = `${proj.totalDespesasCadastradas} despesa(s) cadastrada(s) · taxa ${fmtPct(proj.taxaMesAtual)} · capacidade livre ${brl(proj.capacidadeLivre)}.`;
      }
    }

    renderDashboardGraficos(proj);
    renderResumoPeriodoCeo();
  }

  function renderResumoCadastroDespesas() {
    const el = document.getElementById("finCeoDespResumo");
    if (!el) return;
    const list = isAtalhoLocadora()
      ? loadDespesasCeo().filter((d) => d.categoria === CAT_DK_LOCADORA)
      : loadDespesasCeo();
    if (!list.length) {
      el.textContent = isAtalhoLocadora()
        ? "Nenhuma despesa da DK Locadora — lance os compromissos abaixo."
        : "Nenhuma despesa cadastrada — escolha a categoria e lance os compromissos abaixo.";
      return;
    }
    const proj = buildProjecao24Meses();
    const hoje = startOfDay(new Date());
    const debMes = compromissoMesRef(proj, hoje);
    const recMes = receitaMesRef(proj, hoje);
    const taxa = calcTaxaEndividamento(debMes, recMes);
    const taxaTxt = recMes <= 0 && debMes > 0 ? "sem receita no mês" : `taxa ${fmtPct(taxa)}`;
    el.textContent = `${list.length} despesa(s) cadastrada(s) · compromissos deste mês: ${brl(debMes)} · receita prevista: ${brl(recMes)} · ${taxaTxt}.`;
  }

  function novoIdDespesa() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
    return `ceo-desp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function serializarDespesa(d) {
    const n = normalizeDespesa(d);
    return carimboCeoEscrita({
      id: n.id,
      categoria: n.categoria,
      rubrica: n.rubrica,
      tipoParticular: n.tipoParticular,
      cartaoCredito: n.cartaoCredito,
      descricao: n.descricao,
      periodic: n.periodic,
      valor: n.valor,
      repeticoes: n.repeticoes,
      dataEvento: fmtBrDate(n.dataEvento),
      cadastradoEm: n.cadastradoEm || new Date().toISOString(),
      parcelas: n.parcelas,
      pagamentosExcluidos: n.pagamentosExcluidos,
      deleted: n.deleted,
      deleted_at: n.deleted_at || null,
      revision: n.revision,
      created_at: n.created_at,
      updated_at: n.updated_at,
    });
  }

  function getPagamentoDespesa(d, numero) {
    const pagos = expandirPagamentosDespesa(normalizeDespesa(d), normalizeDespesa(d).repeticoes);
    return pagos.find((p) => p.numero === numero) || null;
  }

  function updateFormEditUi() {
    const submitBtn = document.querySelector("#finCeoDespForm button[type='submit']");
    const fb = document.getElementById("finCeoDespFeedback");
    if (finCeoDespEditState) {
      const pag = String(finCeoDespEditState.pagamentoNumero).padStart(2, "0");
      if (submitBtn) {
        submitBtn.textContent =
          finCeoDespEditState.mode === "single" ? "Salvar evento editado" : "Salvar série futura";
      }
      if (fb) {
        fb.textContent =
          finCeoDespEditState.mode === "single"
            ? `Editando pagamento ${pag} — altere os campos e confirme.`
            : `Editando pagamentos ${pag} em diante — altere os campos e confirme.`;
      }
    } else {
      if (submitBtn) submitBtn.textContent = "Cadastrar despesa";
    }
  }

  function lancamentoEhCartaoCredito(entry) {
    return Boolean(
      entry &&
        isParticulares(entry.categoria) &&
        tipoParticularExigeCartao(entry.tipoParticular)
    );
  }

  /** Cartão: os últimos dados ficam na tela até o operador alterar (vários lançamentos no mesmo cartão/data). */
  function manterFormAposLancamentoCartao(entry) {
    finCeoDespEditState = null;
    renderCategoriaSelect();
    renderRubricaSelect();
    renderTipoParticularSelect();
    renderCartaoSelect();
    const cat = document.getElementById("finCeoDespCategoria");
    if (cat) cat.value = entry.categoria || "PARTICULARES";
    toggleCategoriaDespesaUi();
    const tipo = document.getElementById("finCeoDespTipoParticular");
    if (tipo && tipoParticularValido(entry.tipoParticular)) tipo.value = entry.tipoParticular;
    toggleTipoParticularUi();
    if (entry.cartaoCredito) preencherCamposCartaoForm(entry.cartaoCredito);
    const desc = document.getElementById("finCeoDespDescricao");
    if (desc) desc.value = entry.descricao || "";
    const val = document.getElementById("finCeoDespValor");
    if (val) val.value = brl(entry.valor);
    const rep = document.getElementById("finCeoDespRepeticoes");
    if (rep) rep.value = String(entry.repeticoes || 12);
    const dt = document.getElementById("finCeoDespDataEvento");
    if (dt) dt.value = fmtBrDate(entry.dataEvento);
    bindMascarasCeo(document.getElementById("finCeoPaneDespesas"));
    updateFormEditUi();
    desc?.focus();
    desc?.select();
  }

  function limparFormDespesa() {
    finCeoDespEditState = null;
    renderCategoriaSelect();
    renderRubricaSelect();
    renderTipoParticularSelect();
    limparCamposCartaoForm();
    renderCartaoSelect();
    toggleCategoriaDespesaUi();
    const desc = document.getElementById("finCeoDespDescricao");
    if (desc) desc.value = "";
    const val = document.getElementById("finCeoDespValor");
    if (val) val.value = "";
    const rep = document.getElementById("finCeoDespRepeticoes");
    if (rep) rep.value = "12";
    const dt = document.getElementById("finCeoDespDataEvento");
    if (dt) dt.value = fmtBrDate(new Date());
    const fb = document.getElementById("finCeoDespFeedback");
    if (fb) fb.textContent = "";
    updateFormEditUi();
  }

  function preencherFormDespesaEdicao(d, pagNum, mode) {
    const desp = normalizeDespesa(d);
    const pag = getPagamentoDespesa(desp, pagNum);
    if (!pag) return;

    finCeoDespEditState = {
      mode,
      despesaId: desp.id,
      pagamentoNumero: pagNum,
      dataOriginal: fmtBrDate(pag.data),
    };

    renderCategoriaSelect();
    renderRubricaSelect();
    renderTipoParticularSelect();
    renderCartaoSelect();

    const cat = document.getElementById("finCeoDespCategoria");
    if (cat) cat.value = desp.categoria;
    toggleCategoriaDespesaUi();

    if (isParticulares(desp.categoria)) {
      const tipo = document.getElementById("finCeoDespTipoParticular");
      if (tipo && tipoParticularValido(desp.tipoParticular)) tipo.value = desp.tipoParticular;
      toggleTipoParticularUi();
      if (desp.cartaoCredito) preencherCamposCartaoForm(desp.cartaoCredito);
      else limparCamposCartaoForm();
    } else {
      const rub = document.getElementById("finCeoDespRubrica");
      if (rub && rubricaValida(desp.rubrica)) rub.value = desp.rubrica;
    }

    const desc = document.getElementById("finCeoDespDescricao");
    if (desc) desc.value = desp.descricao || "";
    const val = document.getElementById("finCeoDespValor");
    if (val) val.value = brl(pag.valor);
    const rep = document.getElementById("finCeoDespRepeticoes");
    if (rep) {
      rep.value =
        mode === "single" ? "1" : String(Math.max(1, desp.repeticoes - pagNum + 1));
    }
    const dt = document.getElementById("finCeoDespDataEvento");
    if (dt) dt.value = fmtBrDate(pag.data);

    bindMascarasCeo(document.getElementById("finCeoPaneDespesas"));
    updateFormEditUi();
    document.getElementById("finCeoDespForm")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function iniciarEdicaoDespesa(id, pagNum, mode) {
    if (bloquearEscritaFinanceiroCeo()) return;
    const raw = loadDespesasCeo().find((d) => String(d.id) === String(id));
    if (!raw) return;
    if (isAtalhoLocadora() && raw.categoria !== CAT_DK_LOCADORA) return;
    preencherFormDespesaEdicao(raw, pagNum, mode);
  }

  function aplicarEditarEvento(list, despesaId, pagNum, newEntry) {
    const idx = list.findIndex((d) => String(d.id) === String(despesaId));
    if (idx < 0) return { list, ok: false };
    const original = normalizeDespesa(list[idx]);
    const R = original.repeticoes;
    const pag = Math.max(1, Math.min(R, Number(pagNum) || 1));
    const edited = normalizeDespesa({ ...newEntry, repeticoes: 1, periodic: true });

    if (R === 1) {
      const next = [...list];
      next[idx] = serializarDespesa({ ...edited, id: original.id, cadastradoEm: original.cadastradoEm });
      return { list: next, ok: true, savedId: original.id };
    }

    const replacement = [];
    let savedId = original.id;
    for (let i = 0; i < list.length; i++) {
      if (i !== idx) {
        replacement.push(list[i]);
        continue;
      }
      if (pag > 1) {
        replacement.push(
          serializarDespesa({
            ...original,
            id: original.id,
            repeticoes: pag - 1,
            cadastradoEm: original.cadastradoEm,
          })
        );
      }
      const editedId = pag === 1 ? original.id : novoIdDespesa();
      savedId = editedId;
      replacement.push(
        serializarDespesa({
          ...edited,
          id: editedId,
          repeticoes: 1,
          /* Edição não cria uma nova data de lançamento: conserva o primeiro cadastro. */
          cadastradoEm: original.cadastradoEm,
        })
      );
      if (pag < R) {
        const futuro = getPagamentoDespesa(original, pag + 1);
        replacement.push(
          serializarDespesa({
            ...original,
            id: novoIdDespesa(),
            repeticoes: R - pag,
            dataEvento: futuro?.data || original.dataEvento,
            cadastradoEm: original.cadastradoEm,
          })
        );
      }
    }
    return { list: replacement, ok: true, savedId };
  }

  function migrarSituacaoAposEdicaoParcela(editMeta, entry) {
    if (!editMeta?.despesaId) return;
    const oldDate = editMeta.dataOriginal || entry.dataEvento;
    const newId = ultimaDespesaSalvaId || editMeta.despesaId;
    const newPag = editMeta.mode === "single" ? 1 : editMeta.pagamentoNumero;
    const oldChave = chaveSituacaoPagamento(editMeta.despesaId, editMeta.pagamentoNumero, oldDate);
    const newChave = chaveSituacaoPagamento(newId, newPag, entry.dataEvento);
    if (!oldChave || oldChave === newChave) return;
    const map = loadSituacaoPagamentosMap();
    const old = map.get(oldChave);
    if (!old || map.has(newChave)) return;
    map.set(newChave, carimboCeoEscrita({ ...old, chave: newChave }));
    saveSituacaoPagamentosMap(map);
  }

  function aplicarEditarFuturo(list, despesaId, pagNum, newEntry) {
    const idx = list.findIndex((d) => String(d.id) === String(despesaId));
    if (idx < 0) return { list, ok: false };
    const original = normalizeDespesa(list[idx]);
    const R = original.repeticoes;
    const pag = Math.max(1, Math.min(R, Number(pagNum) || 1));
    const updated = normalizeDespesa(newEntry);

    if (pag === 1) {
      const next = [...list];
      next[idx] = serializarDespesa({ ...updated, id: original.id, cadastradoEm: original.cadastradoEm });
      return { list: next, ok: true, savedId: original.id };
    }

    const replacement = [];
    let savedId = original.id;
    for (let i = 0; i < list.length; i++) {
      if (i !== idx) {
        replacement.push(list[i]);
        continue;
      }
      replacement.push(
        serializarDespesa({
          ...original,
          id: original.id,
          repeticoes: pag - 1,
          cadastradoEm: original.cadastradoEm,
        })
      );
      savedId = novoIdDespesa();
      replacement.push(
        serializarDespesa({
          ...updated,
          id: savedId,
          /* Editar esta parcela em diante também preserva o lançamento original. */
          cadastradoEm: original.cadastradoEm,
        })
      );
    }
    return { list: replacement, ok: true, savedId };
  }

  function ceoListaLinhaFromPagamento(d, p, tipo, desc, primeiro) {
    const situacao = getSituacaoPagamentoLinha(d.id, p.numero, p.data);
    const lancamento = dataLancamentoDespesa(d);
    const totalPagamentos = Math.max(1, Number(d.repeticoes) || 1);
    return {
      pagamento: p.numero,
      pagamentoLabel: `PAGAMENTO ${String(p.numero).padStart(2, "0")}/${String(totalPagamentos).padStart(2, "0")}`,
      data: p.data,
      dataLabel: fmtBrDate(p.data),
      lancamento,
      lancamentoLabel: fmtBrDate(lancamento) || "—",
      pagamentoDataLabel: dataPagamentoLinhaLabel(d.id, p.numero, p.data),
      valor: p.valor,
      valorLabel: brl(p.valor),
      categoria: labelCategoria(d.categoria),
      rubrica: tipo,
      detalhe: desc,
      situacao,
      situacaoLabel: labelSituacaoPagamento(situacao),
      _d: d,
      _p: p,
      _primeiro: primeiro,
    };
  }

  function coletarLinhasExcelListaDespesas() {
    let list = ordenarDespesasRecentes(loadDespesasCeo().map(normalizeDespesa));
    if (isAtalhoLocadora()) list = list.filter((d) => d.categoria === CAT_DK_LOCADORA);
    const rows = [];
    list.forEach((d) => {
      if (d.deleted) return;
      const excluidos = new Set(Array.isArray(d.pagamentosExcluidos) ? d.pagamentosExcluidos.map(Number) : []);
      const pagos = expandirPagamentosDespesa(d, d.repeticoes);
      const { tipo, desc } = detalheDespesaLista(d);
      pagos.forEach((p, idx) => {
        if (excluidos.has(Number(p.numero))) return;
        rows.push(ceoListaLinhaFromPagamento(d, p, tipo, desc, idx === 0));
      });
    });
    return rows;
  }

  function unidadeSubtotalChave(categoria) {
    const s = String(categoria || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase();
    if (s.includes("CONSTRUTORA")) return "construtora";
    if (s.includes("CENTRO") || s.includes("OFICINA")) return "centro";
    if (s.includes("LOCADORA")) return "locadora";
    if (s.includes("PARTICULAR") || s.includes("PESSOAIS") || s.includes("PESSOAL")) return "particular";
    return "";
  }

  function calcularTotaisEndividamentoLista(linhas) {
    let total = 0;
    let aberto = 0;
    let qtdAberto = 0;
    let construtora = 0;
    let centro = 0;
    let locadora = 0;
    let particular = 0;
    let vencidos = 0;
    let qtdConstrutora = 0;
    let qtdCentro = 0;
    let qtdLocadora = 0;
    let qtdParticular = 0;
    let qtdVencidos = 0;
    (linhas || []).forEach((r) => {
      const v = Number(r.valor) || 0;
      total += v;
      if (r.situacao !== "PAGO") {
        aberto += v;
        qtdAberto += 1;
      }
      const chave = unidadeSubtotalChave(r.categoria);
      if (chave === "construtora") {
        construtora += v;
        qtdConstrutora += 1;
      } else if (chave === "centro") {
        centro += v;
        qtdCentro += 1;
      } else if (chave === "locadora") {
        locadora += v;
        qtdLocadora += 1;
      } else if (chave === "particular") {
        particular += v;
        qtdParticular += 1;
      }
      if (linhaDespesaVencidaNaoPaga(r)) {
        vencidos += v;
        qtdVencidos += 1;
      }
    });
    return {
      total,
      aberto,
      qtd: (linhas || []).length,
      qtdAberto,
      construtora,
      centro,
      locadora,
      particular,
      vencidos,
      qtdConstrutora,
      qtdCentro,
      qtdLocadora,
      qtdParticular,
      qtdVencidos,
    };
  }

  function textoSubtotalFiltro(qtd) {
    return qtd === 1 ? "1 lançamento no filtro" : `${qtd} lançamentos no filtro`;
  }

  function pintarSubtotaisUnidade(totais) {
    const itens = [
      ["finCeoDespSubConstrutoraValor", "finCeoDespSubConstrutoraHint", totais?.construtora || 0, totais?.qtdConstrutora || 0],
      ["finCeoDespSubCentroValor", "finCeoDespSubCentroHint", totais?.centro || 0, totais?.qtdCentro || 0],
      ["finCeoDespSubLocadoraValor", "finCeoDespSubLocadoraHint", totais?.locadora || 0, totais?.qtdLocadora || 0],
      ["finCeoDespSubVencidosValor", "finCeoDespSubVencidosHint", totais?.vencidos || 0, totais?.qtdVencidos || 0],
      ["finCeoDespSubParticularValor", "finCeoDespSubParticularHint", totais?.particular || 0, totais?.qtdParticular || 0],
    ];
    itens.forEach(([valId, hintId, valor, qtd]) => {
      const el = document.getElementById(valId);
      const hint = document.getElementById(hintId);
      if (el) el.textContent = brl(valor);
      if (hint) hint.textContent = textoSubtotalFiltro(qtd);
    });
  }

  function recalcularSubtotaisUnidadeDaLista() {
    const base = coletarLinhasExcelListaDespesas();
    const linhas = base.length ? aplicarCeoListaExcelFiltroSort(base) : [];
    const totais = calcularTotaisEndividamentoLista(linhas);
    if (ceoTotaisBloco) {
      ceoTotaisBloco.construtora = totais.construtora;
      ceoTotaisBloco.centro = totais.centro;
      ceoTotaisBloco.locadora = totais.locadora;
      ceoTotaisBloco.particular = totais.particular;
      ceoTotaisBloco.vencidos = totais.vencidos;
      ceoTotaisBloco.qtdConstrutora = totais.qtdConstrutora;
      ceoTotaisBloco.qtdCentro = totais.qtdCentro;
      ceoTotaisBloco.qtdLocadora = totais.qtdLocadora;
      ceoTotaisBloco.qtdParticular = totais.qtdParticular;
      ceoTotaisBloco.qtdVencidos = totais.qtdVencidos;
    }
    pintarSubtotaisUnidade(totais);
  }

  function listaDespesaTemFiltroColunaAtivo() {
    return CEO_LISTA_COLS.some((c) => ceoListaColFilterActive(c.key));
  }

  function renderTotaisEndividamentoLista(linhas, linhasBase) {
    const totEl = document.getElementById("finCeoDespEndivTotalValor");
    const abertoEl = document.getElementById("finCeoDespEndivAbertoValor");
    const totHint = document.getElementById("finCeoDespEndivTotalHint");
    const abertoHint = document.getElementById("finCeoDespEndivAbertoHint");
    if (!totEl || !abertoEl) return;

    const base = linhasBase || [];
    const filtradas = linhas || [];
    const totais = calcularTotaisEndividamentoLista(filtradas);
    ceoTotaisBloco = { ...totais };
    pintarSubtotaisUnidade(totais);

    if (!base.length) {
      totEl.textContent = "—";
      abertoEl.textContent = "—";
      if (totHint) totHint.textContent = "Cadastre despesas na tabela abaixo";
      if (abertoHint) abertoHint.textContent = "—";
      return;
    }

    totEl.textContent = brl(totais.total);
    abertoEl.textContent = brl(totais.aberto);

    const filtroCol = listaDespesaTemFiltroColunaAtivo();
    const parcial = filtradas.length !== base.length || filtroCol;
    if (!filtradas.length) {
      if (totHint) {
        totHint.textContent = parcial
          ? "Nenhum lançamento no filtro ▾ — ajuste as colunas"
          : "Nenhum lançamento";
      }
      if (abertoHint) abertoHint.textContent = "0 a pagar";
      return;
    }

    if (totHint) {
      totHint.textContent = parcial
        ? `${filtradas.length} de ${base.length} lançamento(s) na tabela`
        : `${filtradas.length} lançamento(s) na tabela`;
    }
    if (abertoHint) {
      abertoHint.textContent =
        totais.qtdAberto === 1 ? "1 parcela a pagar" : `${totais.qtdAberto} parcelas a pagar`;
    }
  }

  function linhaDespesaVencidaNaoPaga(row) {
    if (!row || row.situacao === "PAGO") return false;
    const venc = row.data instanceof Date ? row.data : parseBrDate(row.dataLabel || row.data);
    if (!venc) return false;
    return startOfDay(venc) < startOfDay(new Date());
  }

  function renderListaDespesaRowHtml(row) {
    const d = row._d;
    const p = row._p;
    const podeCeo = isSessaoTitularCeoCpf();
    const excluir = podeCeo
      ? `<button type="button" class="btn-primary btn-secondary-outline fin-ceo-desp-excluir" data-id="${esc(d.id)}" data-pag="${p.numero}">Excluir</button>`
      : "";
    const acoes = podeCeo
      ? `<div class="fin-ceo-desp-row-acoes">
          <button type="button" class="btn-primary btn-secondary-outline fin-ceo-desp-editar-evento" data-id="${esc(d.id)}" data-pag="${p.numero}">EDITAR EVENTO</button>
          <button type="button" class="btn-primary btn-secondary-outline fin-ceo-desp-editar-futuro" data-id="${esc(d.id)}" data-pag="${p.numero}">EDITAR FUTURO</button>
          ${excluir}
        </div>`
      : `<div class="fin-ceo-desp-row-acoes"></div>`;
    const situacaoHtml =
      row.situacao === "PAGO"
        ? `<span class="fin-ceo-desp-situacao-btn fin-ceo-desp-situacao-btn--pago" aria-label="Pago">PAGO</span>`
        : podeCeo
          ? `<button type="button" class="fin-ceo-desp-situacao-btn fin-ceo-desp-situacao-btn--aberto" data-ceo-desp-marcar-pago="1" aria-label="Marcar como pago">A PAGAR</button>`
          : `<span class="fin-ceo-desp-situacao-btn fin-ceo-desp-situacao-btn--aberto" aria-label="A pagar">A PAGAR</span>`;
    const vencidaCls = linhaDespesaVencidaNaoPaga(row) ? " fin-ceo-desp-row--vencida" : "";
    return `<tr class="${vencidaCls.trim()}" data-ceo-desp-id="${esc(d.id)}" data-ceo-pag="${p.numero}">
          <td><strong>${esc(row.pagamentoLabel)}</strong></td>
          <td>${esc(row.categoria)}</td>
          <td>${esc(row.rubrica)}</td>
          <td>${esc(row.detalhe)}</td>
          <td class="fin-ceo-desp-lista__cel-lancamento">
            <span>${esc(row.lancamentoLabel)}</span>
            ${
              row.pagamentoDataLabel
                ? `<small class="fin-ceo-desp-pagamento-data">PAGO EM ${esc(row.pagamentoDataLabel)}</small>`
                : ""
            }
          </td>
          <td>${esc(row.dataLabel)}</td>
          <td>${esc(row.valorLabel)}</td>
          <td class="fin-ceo-desp-lista__cel-situacao">${situacaoHtml}</td>
          <td>${acoes}</td>
        </tr>`;
  }

  function renderListaDespesas() {
    fecharCeoPagExcelFiltroPopup();
    ensureCeoPagExcelBound();
    const body = document.getElementById("finCeoDespesasBody");
    const head = document.getElementById("finCeoDespesasHead");
    const wrap = document.getElementById("finCeoDespesasTableWrap");
    if (!body) return;

    if (head) head.innerHTML = `<tr>${buildCeoListaHeadHtml()}</tr>`;

    const linhasBase = coletarLinhasExcelListaDespesas();
    if (!linhasBase.length) {
      body.innerHTML =
        '<tr><td colspan="9" class="fin-ceo-desp-lista__vazia">Nenhuma despesa cadastrada — preencha o formulário acima e clique em <strong>Cadastrar despesa</strong>.</td></tr>';
      wrap?.classList.remove("fin-ceo-desp-lista--com-dados");
      renderTotaisEndividamentoLista([], []);
      return;
    }
    wrap?.classList.add("fin-ceo-desp-lista--com-dados");
    const linhas = aplicarCeoListaExcelFiltroSort(linhasBase);
    if (!linhas.length) {
      body.innerHTML =
        '<tr><td colspan="9" class="fin-ceo-desp-lista__vazia subtext">Nenhum lançamento corresponde ao filtro das colunas — ajuste os filtros ▾ no cabeçalho.</td></tr>';
      renderTotaisEndividamentoLista([], linhasBase);
      return;
    }
    const visiveis = linhas.slice(0, ceoListaLimiteVisivel);
    body.innerHTML = visiveis.map(renderListaDespesaRowHtml).join("");
    renderTotaisEndividamentoLista(linhas, linhasBase);
    const mais = document.getElementById("finCeoDespesasMostrarMais");
    if (mais) {
      const resto = Math.max(0, linhas.length - visiveis.length);
      mais.hidden = resto <= 0;
      mais.textContent =
        resto > 0
          ? `Mostrar mais ${Math.min(CEO_LISTA_PAGINA, resto)} de ${linhas.length} lançamentos`
          : "Todos os lançamentos visíveis";
    }
  }

  function renderCadastroDespesas() {
    renderCategoriaSelect();
    renderRubricaSelect();
    renderTipoParticularSelect();
    renderCartaoSelect();
    toggleCategoriaDespesaUi();
    renderResumoCadastroDespesas();
    renderListaDespesas();
    const dt = document.getElementById("finCeoDespDataEvento");
    if (dt && !String(dt.value || "").trim()) dt.value = fmtBrDate(new Date());
    bindMascarasCeo(document.getElementById("finCeoPaneDespesas"));
  }

  function coletarEntryDespesaForm(fb) {
    const categoria = isAtalhoLocadora()
      ? CAT_DK_LOCADORA
      : document.getElementById("finCeoDespCategoria")?.value || CATEGORIAS_CEO[0].id;
    const rubrica = document.getElementById("finCeoDespRubrica")?.value || "";
    const tipoParticular = document.getElementById("finCeoDespTipoParticular")?.value || "";
    let cartaoCredito = document.getElementById("finCeoDespCartao")?.value || "";
    const descricao = String(document.getElementById("finCeoDespDescricao")?.value || "").trim();

    if (isParticulares(categoria)) {
      if (!tipoParticularValido(tipoParticular)) {
        if (fb) fb.textContent = "Selecione o tipo de despesa.";
        return null;
      }
      if (tipoParticularExigeCartao(tipoParticular)) {
        const card = upsertCartaoFromForm({ silent: true });
        cartaoCredito = card?.id || "";
        if (!card || !cartaoCredito) {
          if (fb) {
            fb.textContent =
              "Informe os 4 números finais, o banco e o CPF/CNPJ do cartão.";
          }
          return null;
        }
        if (!descricao) {
          if (fb) fb.textContent = "Informe a descrição da despesa no cartão.";
          return null;
        }
      } else if (tipoParticular === "OUTROS" && !descricao) {
        if (fb) fb.textContent = "Informe a descrição para o tipo «Outros».";
        return null;
      }
    } else if (!rubricaValida(rubrica)) {
      if (fb) fb.textContent = "Selecione a rubrica da despesa.";
      return null;
    }

    const valor = parseValor(document.getElementById("finCeoDespValor")?.value);
    const repeticoes = Number(document.getElementById("finCeoDespRepeticoes")?.value) || 0;
    const dataEvento = parseBrDate(document.getElementById("finCeoDespDataEvento")?.value);
    if (valor <= 0) {
      if (fb) fb.textContent = "Informe um valor maior que zero.";
      return null;
    }
    if (repeticoes < 1) {
      if (fb) fb.textContent = "Informe o número de repetições.";
      return null;
    }
    if (!dataEvento) {
      if (fb) fb.textContent = "Informe a data da primeira repetição (DD/MM/AAAA).";
      return null;
    }

    return normalizeDespesa({
      categoria,
      rubrica: isParticulares(categoria) ? "" : rubrica,
      tipoParticular: isParticulares(categoria) ? tipoParticular : "",
      cartaoCredito: isParticulares(categoria) && tipoParticularExigeCartao(tipoParticular) ? cartaoCredito : "",
      descricao,
      periodic: true,
      valor,
      repeticoes,
      dataEvento,
      cadastradoEm: new Date().toISOString(),
    });
  }

  function montarHtmlResumoDespesaConfirm(entry, editMeta) {
    const { tipo, desc } = detalheDespesaLista(entry);
    const pagos = expandirPagamentosDespesa(entry, entry.repeticoes);
    const total = pagos.reduce((s, p) => s + (Number(p.valor) || 0), 0);
    let escopoHtml = "";
    if (editMeta?.mode === "single") {
      escopoHtml = `<p class="fin-ceo-desp-confirm-escopo"><strong>Escopo:</strong> apenas o pagamento ${String(editMeta.pagamentoNumero).padStart(2, "0")} — parcelas anteriores e posteriores permanecem inalteradas.</p>`;
    } else if (editMeta?.mode === "future") {
      escopoHtml = `<p class="fin-ceo-desp-confirm-escopo"><strong>Escopo:</strong> pagamento ${String(editMeta.pagamentoNumero).padStart(2, "0")} e todos os seguintes da mesma série — parcelas anteriores permanecem inalteradas.</p>`;
    }
    const linhasDetalhe = [
      ["Categoria", labelCategoria(entry.categoria)],
      ["Rubrica / tipo", tipo],
    ];
    if (desc && desc !== "—") {
      linhasDetalhe.push(["Detalhe", desc]);
    }
    linhasDetalhe.push(
      ["Valor por mês", brl(entry.valor)],
      ["Repetições", String(entry.repeticoes)],
      ["1ª data", fmtBrDate(entry.dataEvento)],
      ["Total do compromisso", brl(total)]
    );
    const dl = linhasDetalhe
      .map(
        ([k, v]) =>
          `<div class="fin-ceo-desp-confirm-kv"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`
      )
      .join("");
    const rows = pagos
      .map(
        (p) =>
          `<tr><td>PAGAMENTO ${String(p.numero).padStart(2, "0")}</td><td>${esc(fmtBrDate(p.data))}</td><td>${esc(brl(p.valor))}</td></tr>`
      )
      .join("");
    return `${escopoHtml}<dl class="fin-ceo-desp-confirm-dl">${dl}</dl>
      <h4 class="fin-ceo-desp-confirm-subh">Parcelas mensais</h4>
      <div class="fin-table-wrap fin-ceo-desp-confirm-table-wrap">
        <table class="fin-table fin-ceo-desp-confirm-table">
          <thead><tr><th>Pagamento</th><th>Data</th><th>Valor</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }

  function fecharModalConfirmDespesa() {
    finCeoDespConfirmPending = null;
    const modal = document.getElementById("finCeoDespConfirmModal");
    if (modal) {
      modal.classList.add("hidden");
      modal.setAttribute("aria-hidden", "true");
    }
    const titulo = document.getElementById("finCeoDespConfirmTitulo");
    const lead = document.querySelector("#finCeoDespConfirmModal .fin-ceo-desp-confirm-lead");
    if (titulo) titulo.textContent = "Confirmar cadastro de despesa";
    if (lead) lead.textContent = "Revise os dados abaixo antes de gravar na nuvem.";
  }

  function abrirModalConfirmDespesa(entry, editMeta = null) {
    if (finCeoGravacaoEmCurso) return;
    finCeoDespConfirmPending = { entry, edit: editMeta };
    const resumo = document.getElementById("finCeoDespConfirmResumo");
    if (resumo) resumo.innerHTML = montarHtmlResumoDespesaConfirm(entry, editMeta);
    const titulo = document.getElementById("finCeoDespConfirmTitulo");
    const lead = document.querySelector("#finCeoDespConfirmModal .fin-ceo-desp-confirm-lead");
    if (editMeta?.mode === "single") {
      if (titulo) {
        titulo.textContent = `Confirmar edição — pagamento ${String(editMeta.pagamentoNumero).padStart(2, "0")}`;
      }
      if (lead) lead.textContent = "Revise os dados abaixo antes de gravar esta parcela alterada.";
    } else if (editMeta?.mode === "future") {
      if (titulo) titulo.textContent = "Confirmar edição — deste pagamento em diante";
      if (lead) lead.textContent = "Revise os dados abaixo antes de gravar a série futura alterada.";
    } else {
      if (titulo) titulo.textContent = "Confirmar cadastro de despesa";
      if (lead) lead.textContent = "Revise os dados abaixo antes de gravar na nuvem.";
    }
    const modal = document.getElementById("finCeoDespConfirmModal");
    if (!modal) {
      if (editMeta) persistirDespesaEdicao(entry, editMeta);
      else persistirDespesaEntry(entry);
      return;
    }
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
    document.getElementById("finCeoDespConfirmSimBtn")?.focus();
  }

  async function persistirDespesaEdicao(entry, editMeta) {
    if (bloquearEscritaFinanceiroCeo()) return;
    if (typeof window.__DK_portalAndroidSomenteLeitura === "function" && window.__DK_portalAndroidSomenteLeitura()) {
      const fbBlock = document.getElementById("finCeoDespFeedback");
      if (fbBlock) fbBlock.textContent = "Versão Android: somente visualização. Nada é lançado pelo celular.";
      return;
    }
    const fb = document.getElementById("finCeoDespFeedback");
    const list = loadDespesasCeo();
    const result =
      editMeta.mode === "single"
        ? aplicarEditarEvento(list, editMeta.despesaId, editMeta.pagamentoNumero, entry)
        : aplicarEditarFuturo(list, editMeta.despesaId, editMeta.pagamentoNumero, entry);
    if (!result.ok) {
      if (fb) fb.textContent = "Não foi possível aplicar a edição — despesa não encontrada.";
      return;
    }
    const idsBloco = new Set([String(editMeta.despesaId || ""), String(result.savedId || "")].filter(Boolean));
    let despesasBloco = result.list.filter((d) => idsBloco.has(String(d.id)));
    if (!despesasBloco.length) {
      const um = result.list.find((d) => String(d.id) === String(result.savedId || editMeta.despesaId));
      if (um) despesasBloco = [um];
    }
    await gravarFinanceiroCeoComSeguranca(
      () => {
        saveDespesasCeo(result.list);
        migrarSituacaoAposEdicaoParcela(editMeta, entry);
      },
      () => {
        ultimaDespesaSalvaId = result.savedId || entry.id;
        finCeoDespEditState = null;
        if (lancamentoEhCartaoCredito(entry)) manterFormAposLancamentoCartao(entry);
        else limparFormDespesa();
        atualizarTelasAposDespesaGravada();
        if (!lancamentoEhCartaoCredito(entry)) {
          document.getElementById("finCeoDespesasTableWrap")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      },
      { despesas: despesasBloco }
    );
  }

  async function persistirDespesaEntry(entry) {
    if (bloquearEscritaFinanceiroCeo()) return;
    if (typeof window.__DK_portalAndroidSomenteLeitura === "function" && window.__DK_portalAndroidSomenteLeitura()) {
      const fbBlock = document.getElementById("finCeoDespFeedback");
      if (fbBlock) fbBlock.textContent = "Versão Android: somente visualização. Nada é lançado pelo celular.";
      return;
    }
    const rec = carimboCeoEscrita({
      ...entry,
      cadastradoEm: entry.cadastradoEm,
      dataEvento: entry.dataEvento instanceof Date ? fmtBrDate(entry.dataEvento) : entry.dataEvento,
    });
    await gravarFinanceiroCeoComSeguranca(
      () => {
        const list = loadDespesasCeo();
        list.push(rec);
        saveDespesasCeo(list);
      },
      () => {
        ultimaDespesaSalvaId = entry.id;
        const ehCartao = lancamentoEhCartaoCredito(entry);
        /* Cartão e data mantidos para o próximo lançamento */
        if (ehCartao) manterFormAposLancamentoCartao(entry);
        else limparFormDespesa();
        aplicarBlocoNaTela({ tipo: "lancar", despesa: rec });
        if (!ehCartao) {
          document.getElementById("finCeoDespesasTableWrap")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      },
      { despesas: [rec] }
    );
  }

  async function confirmarDespesaModal() {
    if (finCeoGravacaoEmCurso) return;
    const pending = finCeoDespConfirmPending;
    if (!pending) return;
    const entry = pending.entry || pending;
    const editMeta = pending.edit || null;
    fecharModalConfirmDespesa();
    if (editMeta) await persistirDespesaEdicao(entry, editMeta);
    else await persistirDespesaEntry(entry);
  }

  function nkInstituicaoDespesaCeo(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function chaveInstituicaoDespesaCeo(d) {
    const n = normalizeDespesa(d);
    const tipo = isParticulares(n.categoria)
      ? n.tipoParticular || inferirTipoParticularLegado(n)
      : n.rubrica;
    return [String(n.categoria || ""), String(tipo || ""), nkInstituicaoDespesaCeo(n.descricao)].join("|");
  }

  function chaveVencimentoValorCeo(data, valor) {
    const dt = data instanceof Date ? data : parseBrDate(data);
    return `${fmtBrDate(dt)}|${Math.round((Number(valor) || 0) * 100)}`;
  }

  function listarPagamentosVisiveisDuplicataCeo(ignorar) {
    const out = [];
    loadDespesasCeo()
      .map(normalizeDespesa)
      .forEach((d) => {
        if (d.deleted) return;
        const excluidos = new Set(Array.isArray(d.pagamentosExcluidos) ? d.pagamentosExcluidos.map(Number) : []);
        const inst = chaveInstituicaoDespesaCeo(d);
        expandirPagamentosDespesa(d, d.repeticoes).forEach((p) => {
          if (excluidos.has(Number(p.numero))) return;
          if (ignorar && String(d.id) === String(ignorar.despesaId)) {
            if (ignorar.todaSerie) return;
            if (ignorar.pagNum && Number(p.numero) === Number(ignorar.pagNum)) return;
            if (ignorar.fromPag && Number(p.numero) >= Number(ignorar.fromPag)) return;
          }
          out.push({
            chave: `${chaveVencimentoValorCeo(p.data, p.valor)}|${inst}`,
            dataLabel: fmtBrDate(p.data),
            valor: Number(p.valor) || 0,
            inst,
            categoria: labelCategoria(d.categoria),
            detalhe: String(d.descricao || "").trim(),
          });
        });
      });
    return out;
  }

  function encontrarLancamentoIgualDespesa(entry, editMeta) {
    const n = normalizeDespesa(entry);
    const inst = chaveInstituicaoDespesaCeo(n);
    const novos = expandirPagamentosDespesa(n, n.repeticoes);
    const ignorar = editMeta
      ? editMeta.mode === "future"
        ? { despesaId: editMeta.despesaId, fromPag: editMeta.pagamentoNumero }
        : { despesaId: editMeta.despesaId, pagNum: editMeta.pagamentoNumero }
      : null;
    const existentes = listarPagamentosVisiveisDuplicataCeo(ignorar);
    const vistos = new Set();
    for (const p of novos) {
      const chave = `${chaveVencimentoValorCeo(p.data, p.valor)}|${inst}`;
      if (vistos.has(chave)) {
        return { dataLabel: fmtBrDate(p.data), valor: Number(p.valor) || 0, categoria: labelCategoria(n.categoria) };
      }
      vistos.add(chave);
      const hit = existentes.find((e) => e.chave === chave);
      if (hit) return hit;
    }
    return null;
  }

  function fecharModalDupDespesa() {
    finCeoDespDupPending = null;
    const modal = document.getElementById("finCeoDespDupModal");
    modal?.classList.add("hidden");
    modal?.setAttribute("aria-hidden", "true");
  }

  function abrirModalDupDespesa(entry, editMeta, hit) {
    if (finCeoGravacaoEmCurso) return;
    setBotoesGravacaoCeoDisabled(false);
    finCeoDespDupPending = { entry, edit: editMeta || null };
    const resumo = document.getElementById("finCeoDespDupResumo");
    if (resumo) {
      resumo.innerHTML = `<dl class="fin-ceo-desp-confirm-dl">
        <div><dt>Vencimento</dt><dd>${esc(hit?.dataLabel || fmtBrDate(entry.dataEvento))}</dd></div>
        <div><dt>Instituição</dt><dd>${esc(hit?.categoria || labelCategoria(entry.categoria))}</dd></div>
        <div><dt>Valor</dt><dd>${esc(brl(hit?.valor != null ? hit.valor : entry.valor))}</dd></div>
      </dl>`;
    }
    const modal = document.getElementById("finCeoDespDupModal");
    if (!modal) {
      if (window.confirm("JÁ EXISTE UM LANÇAMENTO IGUAL, DESEJA GRAVAR ASSIM MESMO?")) {
        abrirModalConfirmDespesa(entry, editMeta);
      }
      return;
    }
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
    document.getElementById("finCeoDespDupSimBtn")?.focus();
  }

  function confirmarDupDespesaModal() {
    if (finCeoGravacaoEmCurso) return;
    const pending = finCeoDespDupPending;
    if (!pending) return;
    const entry = pending.entry;
    const editMeta = pending.edit || null;
    fecharModalDupDespesa();
    abrirModalConfirmDespesa(entry, editMeta);
  }

  function salvarDespesaForm(ev) {
    ev?.preventDefault();
    const fb = document.getElementById("finCeoDespFeedback");
    if (finCeoGravacaoEmCurso) {
      if (fb) fb.textContent = "Aguarde a gravação em segurança terminar.";
      return;
    }
    if (bloquearEscritaFinanceiroCeo(fb)) return;
    if (fb && !finCeoDespEditState) fb.textContent = "";
    const entry = coletarEntryDespesaForm(fb);
    if (!entry) return;
    const editMeta = finCeoDespEditState ? { ...finCeoDespEditState } : null;
    const dup = encontrarLancamentoIgualDespesa(entry, editMeta);
    if (dup) {
      abrirModalDupDespesa(entry, editMeta, dup);
      return;
    }
    abrirModalConfirmDespesa(entry, editMeta);
  }

  function filtroValorMonetarioAtivo(str) {
    const s = String(str || "").trim();
    if (!s) return false;
    return parseValor(s) > 0;
  }

  function despesaMatchesTipoFiltro(d, tipoFiltro) {
    if (!tipoFiltro) return true;
    if (tipoFiltro.startsWith("dk:")) {
      const rub = tipoFiltro.slice(3);
      if (isCategoriaDk(d.categoria) && d.rubrica === rub) return true;
      if (rub === "ALUGUEL" && isParticulares(d.categoria) && inferirTipoParticularLegado(d) === "ALUGUEL") return true;
      return false;
    }
    if (tipoFiltro.startsWith("part:")) {
      const tp = tipoFiltro.slice(5);
      if (isParticulares(d.categoria) && inferirTipoParticularLegado(d) === tp) return true;
      if (tp === "ALUGUEL" && isCategoriaDk(d.categoria) && d.rubrica === "ALUGUEL") return true;
      return false;
    }
    return true;
  }

  function expandirPagamentosDespesa(d, limiteRepeticoes) {
    const out = [];
    const max = limiteRepeticoes > 0 ? Math.min(limiteRepeticoes, d.repeticoes) : d.repeticoes;
    if (d.periodic) {
      const inicio = startOfDay(d.dataEvento instanceof Date ? d.dataEvento : parseBrDate(d.dataEvento));
      if (!inicio) return out;
      for (let i = 0; i < max; i += 1) {
        const dt = addMonths(inicio, i);
        out.push({ numero: i + 1, data: new Date(dt), valor: d.valor, despesa: d });
      }
      return out;
    }
    (d.parcelas || []).slice(0, max).forEach((p, i) => {
      const y = new Date().getFullYear();
      const dt = dataVencimentoDespesaNoMesCeo(y, p.mes - 1, p.dia);
      out.push({ numero: i + 1, data: dt, valor: p.valor, despesa: d });
    });
    return out;
  }

  function filtrarDespesasRelatorio() {
    const cat = document.getElementById("finCeoRelCat")?.value || "";
    const tipo = document.getElementById("finCeoRelTipo")?.value || "";
    const vminStr = String(document.getElementById("finCeoRelValorMin")?.value || "").trim();
    const vmaxStr = String(document.getElementById("finCeoRelValorMax")?.value || "").trim();
    const vmin = parseValor(vminStr);
    const vmax = parseValor(vmaxStr);
    const busca = String(document.getElementById("finCeoRelBusca")?.value || "").trim().toLowerCase();

    return ordenarDespesasRecentes(loadDespesasCeo().map(normalizeDespesa)).filter((d) => {
      if (d.deleted) return false;
      if (cat && d.categoria !== cat) return false;
      if (!despesaMatchesTipoFiltro(d, tipo)) return false;
      if (filtroValorMonetarioAtivo(vminStr) && d.valor < vmin) return false;
      if (filtroValorMonetarioAtivo(vmaxStr) && d.valor > vmax) return false;
      if (busca) {
        const { tipo: t, desc } = detalheDespesaLista(d);
        const blob = [labelCategoria(d.categoria), t, desc, d.descricao, d.subcategoria].join(" ").toLowerCase();
        if (!blob.includes(busca)) return false;
      }
      return true;
    });
  }

  function modoRelatorioDespesas() {
    const v = document.querySelector('#finCeoPaneRelatorio input[name="finCeoRelModo"]:checked')?.value;
    if (v === "lancamento" || v === "vencimento" || v === "pago") return v;
    return "vencimento";
  }

  function limitesPeriodoRelatorio() {
    let ini = parseBrDate(document.getElementById("finCeoRelDe")?.value);
    let fim = parseBrDate(document.getElementById("finCeoRelAte")?.value);
    ini = ini ? startOfDay(ini) : null;
    fim = fim ? startOfDay(fim) : null;
    if (ini && fim && fim < ini) {
      const troca = ini;
      ini = fim;
      fim = troca;
    }
    return { ini, fim };
  }

  function dataDentroPeriodoRelatorio(dt, ini, fim) {
    if (!ini && !fim) return true;
    const bruto = dt instanceof Date ? dt : parseBrDate(dt);
    if (!bruto || Number.isNaN(bruto.getTime())) return false;
    const d = startOfDay(bruto);
    if (ini && d < ini) return false;
    if (fim && d > fim) return false;
    return true;
  }

  function textoPeriodoRelatorio(ini, fim) {
    if (ini && fim) return `${fmtBrDate(ini)} a ${fmtBrDate(fim)}`;
    if (ini) return `a partir de ${fmtBrDate(ini)}`;
    if (fim) return `até ${fmtBrDate(fim)}`;
    return "sem limite de datas";
  }

  function atualizarHintModoRelatorio() {
    const el = document.getElementById("finCeoRelModoHint");
    if (!el) return;
    const modo = modoRelatorioDespesas();
    if (modo === "vencimento") {
      el.textContent =
        "Por vencimento: entram todas as parcelas cuja data de vencimento está no período, em ordem de vencimento. Se o pagamento já foi registrado, a linha mostra o valor pago e o saldo a pagar igual a zero. Preencha data início e data fim para fechar o mês.";
    } else if (modo === "pago") {
      el.textContent =
        "Pago: só parcelas com pagamento já registrado. As datas filtram o dia em que o pagamento foi lançado. O saldo a pagar fica zero.";
    } else {
      el.textContent =
        "Por lançamento: as datas filtram o dia em que a despesa foi cadastrada. O Nº de repetições limita quantas parcelas de cada lançamento aparecem.";
    }
  }

  function aplicarOrdemPadraoModoRelatorio() {
    const modo = modoRelatorioDespesas();
    if (modo === "pago") {
      ceoRelExcelState.sortKey = "pagoEm";
      ceoRelExcelState.sortDir = "asc";
      return;
    }
    if (modo === "lancamento") {
      ceoRelExcelState.sortKey = "lancamento";
      ceoRelExcelState.sortDir = "desc";
      return;
    }
    ceoRelExcelState.sortKey = "data";
    ceoRelExcelState.sortDir = "asc";
  }

  function situacaoRelatorioLinha(map, despesaId, pagNum, data) {
    const item = map.get(chaveSituacaoPagamento(despesaId, pagNum, data));
    const pago = item?.situacao === "PAGO";
    let pagoEm = null;
    if (pago && String(item?.pagoEm || "").trim()) {
      const dt = new Date(item.pagoEm);
      if (!Number.isNaN(dt.getTime())) pagoEm = dt;
    }
    return { situacao: pago ? "PAGO" : "A_PAGAR", pagoEm };
  }

  function labelSituacaoRelatorio(situacao, data) {
    if (situacao === "PAGO") return "PAGO";
    const venc = data instanceof Date ? data : parseBrDate(data);
    if (venc && startOfDay(venc) < startOfDay(new Date())) return "VENCIDO";
    return "A PAGAR";
  }

  function classeCorRelatorio(situacao, data) {
    if (situacao === "PAGO") return "fin-ceo-rel-row--pago";
    const venc = data instanceof Date ? data : parseBrDate(data);
    if (venc && startOfDay(venc) < startOfDay(new Date())) return "fin-ceo-rel-row--vencida";
    return "fin-ceo-rel-row--aberto";
  }

  function coletarLinhasRelatorio() {
    const modo = modoRelatorioDespesas();
    const { ini, fim } = limitesPeriodoRelatorio();
    const repFiltro = Math.max(0, Number(document.getElementById("finCeoRelRepeticoes")?.value) || 0);
    const mapSit = loadSituacaoPagamentosMap();
    const linhas = [];
    filtrarDespesasRelatorio().forEach((d) => {
      const lancamento = dataLancamentoDespesa(d) || (d.dataEvento instanceof Date ? d.dataEvento : parseBrDate(d.dataEvento));
      if (modo === "lancamento" && !dataDentroPeriodoRelatorio(lancamento, ini, fim)) return;
      const excluidos = new Set(Array.isArray(d.pagamentosExcluidos) ? d.pagamentosExcluidos.map(Number) : []);
      const limite = modo === "lancamento" && repFiltro > 0 ? Math.min(repFiltro, d.repeticoes) : d.repeticoes;
      expandirPagamentosDespesa(d, limite).forEach((p) => {
        if (excluidos.has(Number(p.numero))) return;
        const sit = situacaoRelatorioLinha(mapSit, d.id, p.numero, p.data);
        if (modo === "vencimento" && !dataDentroPeriodoRelatorio(p.data, ini, fim)) return;
        if (modo === "pago") {
          if (sit.situacao !== "PAGO") return;
          if (!dataDentroPeriodoRelatorio(sit.pagoEm || p.data, ini, fim)) return;
        }
        linhas.push(ceoRelLinhaFromPagamento(p, { lancamento, situacao: sit.situacao, pagoEm: sit.pagoEm }));
      });
    });
    return linhas;
  }

  function nkRel(s) {
    return String(s ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  }

  const CEO_PAG_COLS = [
    { key: "pagamento", label: "Pagamento", type: "num" },
    { key: "data", label: "Data", type: "date" },
    { key: "valor", label: "Valor", type: "num" },
    { key: "categoria", label: "Categoria", type: "text" },
    { key: "rubrica", label: "Rubrica / Tipo", type: "text" },
    { key: "detalhe", label: "Detalhe", type: "text" },
  ];
  const CEO_REL_COLS = [
    { key: "pagamento", label: "Pagamento", type: "num" },
    { key: "lancamento", label: "Lançamento", type: "date" },
    { key: "data", label: "Vencimento", type: "date" },
    { key: "valor", label: "Valor", type: "num" },
    { key: "valorPago", label: "Valor pago", type: "num" },
    { key: "saldo", label: "Saldo a pagar", type: "num" },
    { key: "situacao", label: "Situação", type: "text" },
    { key: "pagoEm", label: "Pago em", type: "date" },
    { key: "categoria", label: "Categoria", type: "text" },
    { key: "rubrica", label: "Rubrica / Tipo", type: "text" },
    { key: "detalhe", label: "Detalhe", type: "text" },
  ];

  const CEO_LISTA_COLS = [
    { key: "pagamento", label: "Pagamento", type: "num" },
    { key: "categoria", label: "Categoria", type: "text" },
    { key: "rubrica", label: "Rubrica / Tipo", type: "text" },
    { key: "detalhe", label: "Detalhe", type: "text" },
    { key: "lancamento", label: "LANÇAMENTO", type: "date" },
    { key: "data", label: "VENCIMENTO", type: "date" },
    { key: "valor", label: "Valor", type: "num" },
    { key: "situacao", label: "Situação", type: "text" },
  ];

  let ceoRelExcelState = {
    sortKey: "data",
    sortDir: "asc",
    cols: {},
  };
  let ceoListaExcelState = {
    sortKey: CEO_LISTA_SORT_VENCIMENTO,
    sortDir: "asc",
    cols: {},
  };
  const CEO_GRAF_COLS = [
    { key: "despesa", label: "Despesa", type: "text" },
    { key: "categoria", label: "Categoria", type: "text" },
    { key: "repeticoes", label: "Repetições", type: "num" },
    { key: "restante", label: "Restante", type: "num" },
    { key: "inicio", label: "Início", type: "date" },
    { key: "fim", label: "Fim", type: "date" },
    { key: "valorMensal", label: "Valor mensal", type: "num" },
    { key: "totalSerie", label: "Total da série", type: "num" },
  ];
  let ceoGrafExcelState = {
    sortKey: CEO_GRAF_SORT_NATURAL,
    sortDir: "desc",
    cols: {},
  };
  const ceoPagExcelOpen = { rel: "", lista: "", graf: "" };
  let ceoPagExcelBoundDoc = false;

  function resetCeoRelExcelFiltros() {
    ceoRelExcelState.cols = {};
  }

  function ceoRelLinhaFromPagamento(p, extra) {
    const { tipo, desc } = detalheDespesaLista(p.despesa);
    const totalPagamentos = Math.max(1, Number(p.despesa?.repeticoes) || 1);
    const situacao = extra?.situacao === "PAGO" ? "PAGO" : "A_PAGAR";
    const valor = Number(p.valor) || 0;
    const valorPago = situacao === "PAGO" ? valor : 0;
    const saldo = situacao === "PAGO" ? 0 : valor;
    const lancamento = extra?.lancamento || dataLancamentoDespesa(p.despesa);
    const pagoEm = extra?.pagoEm instanceof Date ? extra.pagoEm : null;
    return {
      pagamento: p.numero,
      pagamentoLabel: `PAGAMENTO ${String(p.numero).padStart(2, "0")}/${String(totalPagamentos).padStart(2, "0")}`,
      lancamento,
      lancamentoLabel: fmtBrDate(lancamento) || "—",
      data: p.data,
      dataLabel: fmtBrDate(p.data),
      valor,
      valorLabel: brl(valor),
      valorPago,
      valorPagoLabel: brl(valorPago),
      saldo,
      saldoLabel: brl(saldo),
      situacao,
      situacaoLabel: labelSituacaoRelatorio(situacao, p.data),
      pagoEm,
      pagoEmLabel: pagoEm ? fmtBrDate(pagoEm) : "—",
      categoria: labelCategoria(p.despesa.categoria),
      rubrica: tipo,
      detalhe: desc,
      corCls: classeCorRelatorio(situacao, p.data),
      _pag: p,
    };
  }

  function ceoRelCellDisplay(row, key, cols = CEO_PAG_COLS) {
    const col = cols.find((c) => c.key === key);
    if (!col) return "";
    if (key === "pagamento") return row.pagamentoLabel;
    if (key === "data") return row.dataLabel;
    if (key === "lancamento") return row.lancamentoLabel || "—";
    if (key === "valor") return row.valorLabel;
    if (key === "situacao") return row.situacaoLabel || labelSituacaoPagamento(row.situacao);
    if (key === "valorPago") return row.valorPagoLabel || brl(row.valorPago);
    if (key === "saldo") return row.saldoLabel || brl(row.saldo);
    if (key === "pagoEm") return row.pagoEmLabel || "—";
    if (key === "despesa") return String(row.despesa ?? row.label ?? "—");
    if (key === "inicio") return row.inicioLabel || fmtBrDate(row.inicio);
    if (key === "fim") return row.fimLabel || fmtBrDate(row.fim);
    if (key === "valorMensal") return row.valorMensalLabel || brl(row.valorMensal);
    if (key === "totalSerie") return row.totalSerieLabel || brl(row.totalSerie);
    if (key === "repeticoes") return String(row.repeticoes ?? "—");
    if (key === "restante") return String(row.restante ?? "—");
    return String(row[key] ?? "—");
  }

  function ceoRelCellSortValue(row, key, cols = CEO_PAG_COLS) {
    const col = cols.find((c) => c.key === key);
    if (key === "situacao") return row.situacao === "PAGO" ? 2 : row.situacaoLabel === "VENCIDO" ? 0 : 1;
    if (key === "valorPago") return Number(row.valorPago) || 0;
    if (key === "saldo") return Number(row.saldo) || 0;
    if (key === "pagoEm") return row.pagoEm?.getTime?.() || 0;
    if (key === "inicio") return row.inicio?.getTime?.() || 0;
    if (key === "fim") return row.fim?.getTime?.() || 0;
    if (key === "lancamento") return row.lancamento?.getTime?.() || 0;
    if (key === "valorMensal") return Number(row.valorMensal) || 0;
    if (key === "totalSerie") return Number(row.totalSerie) || 0;
    if (col?.type === "num") return Number(row[key]) || 0;
    if (col?.type === "date") return row.data?.getTime() || 0;
    return nkRel(String(row[key] ?? ""));
  }

  function ceoPagColFilterActive(state, key) {
    return state.cols[key] instanceof Set;
  }

  function ceoRelColFilterActive(key) {
    return ceoPagColFilterActive(ceoRelExcelState, key);
  }

  function ceoListaColFilterActive(key) {
    return ceoPagColFilterActive(ceoListaExcelState, key);
  }

  function ceoRelSortLabels(col) {
    if (col.type === "num") return { asc: "↑ Do menor para o maior", desc: "↓ Do maior para o menor" };
    if (col.type === "date") return { asc: "↑ Mais antigo primeiro", desc: "↓ Mais recente primeiro" };
    return { asc: "↑ Ordenar A a Z", desc: "↓ Ordenar Z a A" };
  }

  function ordenarLinhasListaPorVencimento(rows) {
    return (rows || []).slice().sort((a, b) => {
      const sa = a.situacao === "PAGO" ? 1 : 0;
      const sb = b.situacao === "PAGO" ? 1 : 0;
      if (sa !== sb) return sa - sb;
      const ta = a.data?.getTime() || 0;
      const tb = b.data?.getTime() || 0;
      if (ta !== tb) return ta - tb;
      return (a.pagamento || 0) - (b.pagamento || 0);
    });
  }

  function aplicarCeoPagExcelFiltroSort(rows, state, cols = CEO_PAG_COLS) {
    let out = (rows || []).slice();
    cols.forEach((col) => {
      const set = state.cols[col.key];
      if (!(set instanceof Set)) return;
      out = out.filter((r) => set.has(ceoRelCellDisplay(r, col.key, cols)));
    });
    const sk = state.sortKey || "data";
    if (sk === CEO_LISTA_SORT_VENCIMENTO) {
      return ordenarLinhasListaPorVencimento(out);
    }
    const dir = state.sortDir === "desc" ? -1 : 1;
    out.sort((a, b) => {
      const va = ceoRelCellSortValue(a, sk, cols);
      const vb = ceoRelCellSortValue(b, sk, cols);
      if (typeof va === "number" && typeof vb === "number") {
        if (va !== vb) return (va - vb) * dir;
      } else {
        const cmp = String(va).localeCompare(String(vb), "pt-BR");
        if (cmp) return cmp * dir;
      }
      const pa = a.pagamento || 0;
      const pb = b.pagamento || 0;
      if (pa !== pb) return (pa - pb) * dir;
      return (a.data?.getTime() || 0) - (b.data?.getTime() || 0);
    });
    return out;
  }

  function aplicarCeoListaExcelFiltroSort(rows) {
    return aplicarCeoPagExcelFiltroSort(rows, ceoListaExcelState, CEO_LISTA_COLS);
  }

  function aplicarCeoRelExcelFiltroSort(rows) {
    return aplicarCeoPagExcelFiltroSort(rows, ceoRelExcelState, CEO_REL_COLS);
  }

  function ceoGrafLinhaFromRow(r) {
    return {
      despesa: r.label,
      categoria: r.categoriaLabel,
      repeticoes: r.repeticoes,
      restante: r.restante,
      inicio: r.inicio,
      inicioLabel: fmtBrDate(r.inicio),
      fim: r.fim,
      fimLabel: fmtBrDate(r.fim),
      valorMensal: r.valor,
      valorMensalLabel: brl(r.valor),
      totalSerie: r.totalSerie,
      totalSerieLabel: brl(r.totalSerie),
      _row: r,
    };
  }

  function indiceCategoriaCeo(catId) {
    const i = CATEGORIAS_CEO.findIndex((c) => c.id === catId);
    return i < 0 ? 99 : i;
  }

  function ordenarGraficoBlocosValorDesc(rows) {
    return (rows || []).slice().sort((a, b) => {
      const ra = a._row || a;
      const rb = b._row || b;
      const ia = indiceCategoriaCeo(ra.categoria);
      const ib = indiceCategoriaCeo(rb.categoria);
      if (ia !== ib) return ia - ib;
      const va = Number(ra.valor ?? a.valorMensal) || 0;
      const vb = Number(rb.valor ?? b.valorMensal) || 0;
      if (va !== vb) return vb - va;
      return String(ra.label || a.despesa || "").localeCompare(String(rb.label || b.despesa || ""), "pt-BR");
    });
  }

  function aplicarCeoGrafExcelFiltroSort(rows) {
    let out = (rows || []).slice();
    CEO_GRAF_COLS.forEach((col) => {
      const set = ceoGrafExcelState.cols[col.key];
      if (!(set instanceof Set)) return;
      out = out.filter((r) => set.has(ceoRelCellDisplay(r, col.key, CEO_GRAF_COLS)));
    });
    if (ceoGrafExcelState.sortKey === CEO_GRAF_SORT_NATURAL) {
      return ordenarGraficoBlocosValorDesc(out);
    }
    return aplicarCeoPagExcelFiltroSort(out, ceoGrafExcelState, CEO_GRAF_COLS);
  }

  function ceoGrafColFilterActive(key) {
    return ceoPagColFilterActive(ceoGrafExcelState, key);
  }

  function ceoGrafTemFiltroColunaAtivo() {
    return CEO_GRAF_COLS.some((c) => ceoGrafColFilterActive(c.key));
  }

  function somarSubtotaisGraficoFiltrado(rows) {
    let mensal = 0;
    let serie = 0;
    (rows || []).forEach((r) => {
      mensal += Number(r.valor) || 0;
      serie += Number(r.totalSerie) || 0;
    });
    return { mensal, serie, qtd: (rows || []).length };
  }

  function htmlSubtotaisGraficoDespesas(rows, rowsBase) {
    const tot = somarSubtotaisGraficoFiltrado(rows);
    const baseN = (rowsBase || []).length;
    const hint =
      tot.qtd === baseN
        ? `${tot.qtd} despesa(s)`
        : `${tot.qtd} de ${baseN} despesa(s) no filtro`;
    return `<div class="fin-ceo-graf-subtotais" id="finCeoGrafSubtotais" aria-live="polite">
      <div class="fin-ceo-graf-subtotal fin-ceo-graf-subtotal--mensal">
        <span class="fin-ceo-graf-subtotal__lab">SUBTOTAL</span>
        <span class="fin-ceo-graf-subtotal__sub">Valor mensal (filtrado)</span>
        <strong id="finCeoGrafSubtotalMensal">${esc(brl(tot.mensal))}</strong>
        <span class="fin-ceo-graf-subtotal__hint">${esc(hint)}</span>
      </div>
      <div class="fin-ceo-graf-subtotal fin-ceo-graf-subtotal--serie">
        <span class="fin-ceo-graf-subtotal__lab">SUBTOTAL</span>
        <span class="fin-ceo-graf-subtotal__sub">Total da série (filtrado)</span>
        <strong id="finCeoGrafSubtotalSerie">${esc(brl(tot.serie))}</strong>
        <span class="fin-ceo-graf-subtotal__hint">${esc(hint)}</span>
      </div>
    </div>`;
  }

  function somarTotaisMesLinhasGrafico(rows) {
    const totaisPorMes = new Map();
    (rows || []).forEach((r) => {
      (r.pagos || []).forEach((p) => {
        const key = monthKey(p.data);
        totaisPorMes.set(key, (totaisPorMes.get(key) || 0) + (Number(p.valor) || 0));
      });
    });
    return totaisPorMes;
  }

  function ceoPagValoresUnicosColuna(rows, key, cols = CEO_PAG_COLS) {
    const map = new Map();
    (rows || []).forEach((r) => {
      const label = ceoRelCellDisplay(r, key, cols);
      if (!map.has(label)) map.set(label, ceoRelCellSortValue(r, key, cols));
    });
    return Array.from(map.entries())
      .sort((a, b) => {
        const col = cols.find((c) => c.key === key);
        if (col?.type === "num" || col?.type === "date") return (Number(a[1]) || 0) - (Number(b[1]) || 0);
        if (key === "situacao") return (Number(a[1]) || 0) - (Number(b[1]) || 0);
        return String(a[0]).localeCompare(String(b[0]), "pt-BR");
      })
      .map(([label]) => label);
  }

  function ceoRelValoresUnicosColuna(rows, key) {
    return ceoPagValoresUnicosColuna(rows, key, CEO_REL_COLS);
  }

  function fecharCeoPagExcelFiltroPopup() {
    ceoPagExcelOpen.rel = "";
    ceoPagExcelOpen.lista = "";
    ceoPagExcelOpen.graf = "";
    document.querySelectorAll(".fin-excel-filter-pop").forEach((el) => el.remove());
    document.querySelectorAll(".fin-excel-filter-btn.is-open").forEach((b) => b.classList.remove("is-open"));
  }

  function fecharCeoRelExcelFiltroPopup() {
    fecharCeoPagExcelFiltroPopup();
  }

  function ceoPagLinhasBaseAntesDaColuna(openKey, rows, state, cols = CEO_PAG_COLS) {
    let out = (rows || []).slice();
    cols.forEach((col) => {
      if (col.key === openKey) return;
      const set = state.cols[col.key];
      if (!(set instanceof Set)) return;
      out = out.filter((r) => set.has(ceoRelCellDisplay(r, col.key, cols)));
    });
    return out;
  }

  function ceoRelLinhasBaseAntesDaColuna(openKey, rows) {
    return ceoPagLinhasBaseAntesDaColuna(openKey, rows, ceoRelExcelState, CEO_REL_COLS);
  }

  const MESES_FILTRO_PT = [
    "janeiro",
    "fevereiro",
    "março",
    "abril",
    "maio",
    "junho",
    "julho",
    "agosto",
    "setembro",
    "outubro",
    "novembro",
    "dezembro",
  ];

  function parseExcelDateLabel(label) {
    const s = String(label || "").trim();
    const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!m) return null;
    const d = Number(m[1]);
    const mo = Number(m[2]);
    const y = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return { y, m: mo, d, label: s };
  }

  function excelDateLooksLikeDates(uniques) {
    const arr = (Array.isArray(uniques) ? uniques : []).filter((v) => {
      const s = String(v || "").trim();
      return s && s !== "—" && s !== "-" && s !== "(Vazias)";
    });
    if (!arr.length) return false;
    const n = arr.filter((v) => parseExcelDateLabel(v)).length;
    return n >= 1 && n >= arr.length * 0.5;
  }

  function renderExcelDateTreeHtml(uniques, isAll, selected, escFn) {
    const years = new Map();
    const other = [];
    uniques.forEach((v, i) => {
      const p = parseExcelDateLabel(v);
      if (!p) {
        other.push({ label: v, idx: i });
        return;
      }
      if (!years.has(p.y)) years.set(p.y, new Map());
      const months = years.get(p.y);
      if (!months.has(p.m)) months.set(p.m, []);
      months.get(p.m).push({ label: v, idx: i, d: p.d });
    });
    const yearKeys = Array.from(years.keys()).sort((a, b) => b - a);
    const checkedOf = (idx) => (isAll || (selected instanceof Set && selected.has(uniques[idx])) ? "checked" : "");
    let html = "";
    yearKeys.forEach((y, yi) => {
      const months = years.get(y);
      const monthKeys = Array.from(months.keys()).sort((a, b) => a - b);
      const yearOpen = yi === 0;
      html += `<div class="fin-excel-date-year" data-excel-year="${y}">
        <div class="fin-excel-date-row">
          <button type="button" class="fin-excel-date-toggle" data-excel-toggle aria-expanded="${yearOpen ? "true" : "false"}">${yearOpen ? "▾" : "▸"}</button>
          <label class="fin-excel-filter-pop__item fin-excel-date-node"><input type="checkbox" data-excel-year-cb="${y}"> <span>${y}</span></label>
        </div>
        <div class="fin-excel-date-kids"${yearOpen ? "" : " hidden"}>`;
      monthKeys.forEach((mo) => {
        const days = months.get(mo).slice().sort((a, b) => a.d - b.d);
        const mesNome = MESES_FILTRO_PT[mo - 1] || String(mo);
        html += `<div class="fin-excel-date-month" data-excel-month="${y}-${mo}">
          <div class="fin-excel-date-row">
            <button type="button" class="fin-excel-date-toggle" data-excel-toggle aria-expanded="false">▸</button>
            <label class="fin-excel-filter-pop__item fin-excel-date-node"><input type="checkbox" data-excel-month-cb="${y}-${mo}"> <span>${escFn(mesNome)}</span></label>
          </div>
          <div class="fin-excel-date-kids" hidden>
            ${days
              .map(
                (it) =>
                  `<label class="fin-excel-filter-pop__item fin-excel-date-day"><input type="checkbox" data-excel-idx="${it.idx}" ${checkedOf(it.idx)}> <span>${escFn(it.label)}</span></label>`
              )
              .join("")}
          </div>
        </div>`;
      });
      html += `</div></div>`;
    });
    other.forEach((it) => {
      html += `<label class="fin-excel-filter-pop__item fin-excel-date-other"><input type="checkbox" data-excel-idx="${it.idx}" ${checkedOf(it.idx)}> <span>${escFn(it.label || "(Vazias)")}</span></label>`;
    });
    return html || `<p class="subtext">Sem valores.</p>`;
  }

  function excelLeafVisibleInPop(pop, el) {
    let n = el instanceof Element ? el : null;
    while (n && n !== pop) {
      if (n.style && n.style.display === "none") return false;
      n = n.parentElement;
    }
    return true;
  }

  function applyExcelDateTreeToPop(pop, uniques, isAll, selected, escFn, opts) {
    if (!(opts && opts.force) && !excelDateLooksLikeDates(uniques)) return false;
    const list = pop.querySelector("[data-excel-list]");
    if (!list) return false;
    list.innerHTML = renderExcelDateTreeHtml(uniques, isAll, selected, escFn);
    bindExcelDateTree(pop);
    return true;
  }

  function bindExcelDateTree(pop) {
    const list = pop.querySelector("[data-excel-list]");
    const search = pop.querySelector("[data-excel-search]");
    const allCb = pop.querySelector("[data-excel-all]");
    const dayBoxes = (root) => Array.from((root || pop).querySelectorAll("[data-excel-idx]"));
    const itemVisible = (el) => excelLeafVisibleInPop(pop, el);

    const syncParents = () => {
      pop.querySelectorAll("[data-excel-month]").forEach((monthEl) => {
        const vis = dayBoxes(monthEl).filter(itemVisible);
        const cb = monthEl.querySelector("[data-excel-month-cb]");
        if (!cb) return;
        if (!vis.length) {
          cb.checked = false;
          cb.indeterminate = false;
          return;
        }
        const n = vis.filter((el) => el.checked).length;
        cb.checked = n === vis.length;
        cb.indeterminate = n > 0 && n < vis.length;
      });
      pop.querySelectorAll("[data-excel-year]").forEach((yearEl) => {
        const vis = dayBoxes(yearEl).filter(itemVisible);
        const cb = yearEl.querySelector("[data-excel-year-cb]");
        if (!cb) return;
        if (!vis.length) {
          cb.checked = false;
          cb.indeterminate = false;
          return;
        }
        const n = vis.filter((el) => el.checked).length;
        cb.checked = n === vis.length;
        cb.indeterminate = n > 0 && n < vis.length;
      });
      const visible = dayBoxes().filter(itemVisible);
      if (allCb) allCb.checked = visible.length > 0 && visible.every((el) => el.checked);
    };

    list?.addEventListener("click", (ev) => {
      const tog = ev.target instanceof Element ? ev.target.closest("[data-excel-toggle]") : null;
      if (!tog) return;
      ev.preventDefault();
      const wrap = tog.closest("[data-excel-year], [data-excel-month]");
      const kids = wrap?.querySelector(":scope > .fin-excel-date-kids");
      if (!kids) return;
      const open = kids.hasAttribute("hidden");
      kids.toggleAttribute("hidden", !open);
      tog.setAttribute("aria-expanded", open ? "true" : "false");
      tog.textContent = open ? "▾" : "▸";
    });

    list?.addEventListener("change", (ev) => {
      const t = ev.target;
      if (!(t instanceof HTMLInputElement)) return;
      if (t.hasAttribute("data-excel-year-cb")) {
        dayBoxes(t.closest("[data-excel-year]")).forEach((el) => {
          if (itemVisible(el)) el.checked = t.checked;
        });
      } else if (t.hasAttribute("data-excel-month-cb")) {
        dayBoxes(t.closest("[data-excel-month]")).forEach((el) => {
          if (itemVisible(el)) el.checked = t.checked;
        });
      }
      syncParents();
    });

    search?.addEventListener("input", () => {
      const q = nkRel(search.value);
      pop.querySelectorAll("[data-excel-year]").forEach((yearEl) => {
        let yearShow = false;
        yearEl.querySelectorAll("[data-excel-month]").forEach((monthEl) => {
          let monthShow = false;
          monthEl.querySelectorAll(".fin-excel-date-day").forEach((dayEl) => {
            const blob = nkRel(`${dayEl.textContent || ""} ${monthEl.textContent || ""} ${yearEl.getAttribute("data-excel-year") || ""}`);
            const on = !q || blob.includes(q);
            dayEl.style.display = on ? "" : "none";
            if (on) monthShow = true;
          });
          monthEl.style.display = !q || monthShow ? "" : "none";
          if (monthShow) yearShow = true;
          if (q && monthShow) {
            const kids = monthEl.querySelector(":scope > .fin-excel-date-kids");
            const tog = monthEl.querySelector(":scope > .fin-excel-date-row [data-excel-toggle]");
            if (kids) kids.removeAttribute("hidden");
            if (tog) {
              tog.setAttribute("aria-expanded", "true");
              tog.textContent = "▾";
            }
          }
        });
        yearEl.style.display = !q || yearShow ? "" : "none";
        if (q && yearShow) {
          const kids = yearEl.querySelector(":scope > .fin-excel-date-kids");
          const tog = yearEl.querySelector(":scope > .fin-excel-date-row [data-excel-toggle]");
          if (kids) kids.removeAttribute("hidden");
          if (tog) {
            tog.setAttribute("aria-expanded", "true");
            tog.textContent = "▾";
          }
        }
      });
      pop.querySelectorAll(".fin-excel-date-other").forEach((lab) => {
        lab.style.display = !q || nkRel(lab.textContent || "").includes(q) ? "" : "none";
      });
      syncParents();
    });

    allCb?.addEventListener("change", () => {
      dayBoxes().forEach((el) => {
        if (itemVisible(el)) el.checked = allCb.checked;
      });
      syncParents();
    });

    syncParents();
  }

  window.__DK_excelDateLooksLikeDates = excelDateLooksLikeDates;
  window.__DK_excelDateTreeHtml = renderExcelDateTreeHtml;
  window.__DK_excelDateTreeBind = bindExcelDateTree;
  window.__DK_excelDateTreeApply = applyExcelDateTreeToPop;
  window.__DK_excelDateLeafVisible = excelLeafVisibleInPop;

  function abrirCeoPagExcelFiltroPopup(scope, btn, key, rows, state, onRerender, cols = CEO_PAG_COLS) {
    fecharCeoPagExcelFiltroPopup();
    const col = cols.find((c) => c.key === key);
    if (!col || !btn) return;
    ceoPagExcelOpen[scope] = key;
    btn.classList.add("is-open");
    const baseRows = ceoPagLinhasBaseAntesDaColuna(key, rows, state, cols);
    const uniques = ceoPagValoresUnicosColuna(baseRows, key, cols);
    const selected = state.cols[key];
    const isAll = !(selected instanceof Set);
    const sortLbl = ceoRelSortLabels(col);
    const useDateTree = col.type === "date" || excelDateLooksLikeDates(uniques);
    const listHtml = useDateTree
      ? renderExcelDateTreeHtml(uniques, isAll, selected, esc)
      : uniques
          .map((v, i) => {
            const checked = isAll || selected.has(v) ? "checked" : "";
            return `<label class="fin-excel-filter-pop__item"><input type="checkbox" data-excel-idx="${i}" ${checked}> <span>${esc(v)}</span></label>`;
          })
          .join("") || `<p class="subtext">Sem valores.</p>`;
    const pop = document.createElement("div");
    pop.className = "fin-excel-filter-pop";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", `Filtro ${col.label}`);
    pop.innerHTML = `
      <div class="fin-excel-filter-pop__sort">
        <button type="button" class="fin-excel-filter-pop__sort-btn" data-excel-sort="asc">${esc(sortLbl.asc)}</button>
        <button type="button" class="fin-excel-filter-pop__sort-btn" data-excel-sort="desc">${esc(sortLbl.desc)}</button>
      </div>
      <label class="fin-excel-filter-pop__search">
        <input type="search" placeholder="Pesquisar…" autocomplete="off" aria-label="Pesquisar valores" data-excel-search>
      </label>
      <label class="fin-excel-filter-pop__all"><input type="checkbox" data-excel-all ${isAll ? "checked" : ""}> (Selecionar tudo)</label>
      <div class="fin-excel-filter-pop__list" data-excel-list>
        ${listHtml}
      </div>
      <div class="fin-excel-filter-pop__actions">
        <button type="button" class="btn-primary" data-excel-ok>OK</button>
        <button type="button" class="btn-primary btn-secondary-outline" data-excel-cancel>Cancelar</button>
        <button type="button" class="btn-primary btn-secondary-outline" data-excel-clear>Limpar</button>
      </div>`;
    document.body.appendChild(pop);
    const rect = btn.getBoundingClientRect();
    const popW = Math.max(260, Math.min(340, window.innerWidth - 16));
    let left = rect.left;
    if (left + popW > window.innerWidth - 8) left = Math.max(8, window.innerWidth - popW - 8);
    const top = rect.bottom + 4;
    pop.style.width = `${popW}px`;
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    requestAnimationFrame(() => {
      const h = pop.offsetHeight;
      if (top + h > window.innerHeight - 8) {
        pop.style.top = `${Math.max(8, rect.top - h - 4)}px`;
      }
    });

    const rerender = () => {
      fecharCeoPagExcelFiltroPopup();
      onRerender();
    };

    const search = pop.querySelector("[data-excel-search]");
    const allCb = pop.querySelector("[data-excel-all]");
    const syncAll = () => {
      const boxes = Array.from(pop.querySelectorAll("[data-excel-idx]"));
      const visible = boxes.filter((el) => el.closest(".fin-excel-filter-pop__item")?.style.display !== "none");
      allCb.checked = visible.length > 0 && visible.every((el) => el.checked);
    };
    if (useDateTree) {
      bindExcelDateTree(pop);
    } else {
      search?.addEventListener("input", () => {
        const q = nkRel(search.value);
        pop.querySelectorAll(".fin-excel-filter-pop__item").forEach((lab) => {
          const t = nkRel(lab.textContent || "");
          lab.style.display = !q || t.includes(q) ? "" : "none";
        });
        syncAll();
      });
      allCb?.addEventListener("change", () => {
        pop.querySelectorAll(".fin-excel-filter-pop__item").forEach((lab) => {
          if (lab.style.display === "none") return;
          const cb = lab.querySelector("[data-excel-idx]");
          if (cb) cb.checked = allCb.checked;
        });
      });
      pop.querySelector("[data-excel-list]")?.addEventListener("change", syncAll);
    }
    pop.querySelector("[data-excel-sort='asc']")?.addEventListener("click", () => {
      state.sortKey = key;
      state.sortDir = "asc";
      rerender();
    });
    pop.querySelector("[data-excel-sort='desc']")?.addEventListener("click", () => {
      state.sortKey = key;
      state.sortDir = "desc";
      rerender();
    });
    pop.querySelector("[data-excel-ok]")?.addEventListener("click", () => {
      const boxes = Array.from(pop.querySelectorAll("[data-excel-idx]"));
      const visible = boxes.filter((el) => excelLeafVisibleInPop(pop, el));
      const pool = visible.length ? visible : boxes;
      const checked = pool
        .filter((el) => el.checked)
        .map((el) => uniques[Number(el.getAttribute("data-excel-idx"))])
        .filter((v) => v != null);
      if (!checked.length || checked.length === pool.length) {
        delete state.cols[key];
      } else {
        state.cols[key] = new Set(checked);
      }
      rerender();
    });
    pop.querySelector("[data-excel-cancel]")?.addEventListener("click", () => fecharCeoPagExcelFiltroPopup());
    pop.querySelector("[data-excel-clear]")?.addEventListener("click", () => {
      delete state.cols[key];
      if (state.sortKey === key) {
        if (scope === "lista") {
          state.sortKey = CEO_LISTA_SORT_VENCIMENTO;
          state.sortDir = "asc";
        } else if (scope === "graf") {
          state.sortKey = CEO_GRAF_SORT_NATURAL;
          state.sortDir = "desc";
        } else {
          state.sortKey = "data";
          state.sortDir = "desc";
        }
      }
      rerender();
    });
    search?.focus();
  }

  function abrirCeoRelExcelFiltroPopup(btn, key, rows) {
    abrirCeoPagExcelFiltroPopup("rel", btn, key, rows, ceoRelExcelState, aplicarRelatorio, CEO_REL_COLS);
  }

  function buildCeoPagHeadHtml(state, colAttr, colFilterFn, cols = CEO_PAG_COLS) {
    return cols
      .map((col) => {
        const active = colFilterFn(col.key) || state.sortKey === col.key;
        const situCls = col.key === "situacao" ? " fin-ceo-desp-lista__col-situacao" : "";
        return `<th class="fin-excel-th${situCls}${active ? " fin-excel-th--active" : ""}" scope="col">
        <span class="fin-excel-th__label">${esc(col.label)}</span>
        <button type="button" class="fin-excel-filter-btn${colFilterFn(col.key) ? " is-filtered" : ""}" ${colAttr}="${esc(col.key)}" title="Filtro estilo Excel" aria-label="Filtro de ${esc(col.label)}">▾</button>
      </th>`;
      })
      .join("");
  }

  function buildCeoRelHeadHtml() {
    return buildCeoPagHeadHtml(ceoRelExcelState, "data-ceo-rel-excel-col", ceoRelColFilterActive, CEO_REL_COLS);
  }

  function buildCeoListaHeadHtml() {
    return (
      buildCeoPagHeadHtml(ceoListaExcelState, "data-ceo-lista-excel-col", ceoListaColFilterActive, CEO_LISTA_COLS) +
      '<th class="fin-ceo-desp-lista__col-acoes" scope="col"><span class="fin-excel-th__label">Ações</span></th>'
    );
  }

  function buildCeoGrafHeadHtml() {
    return buildCeoPagHeadHtml(ceoGrafExcelState, "data-ceo-graf-excel-col", ceoGrafColFilterActive, CEO_GRAF_COLS);
  }

  function bindCeoPagExcelFiltros() {
    const paneRel = document.getElementById("finCeoPaneRelatorio");
    paneRel?.addEventListener("click", (e) => {
      const btn = e.target?.closest?.("[data-ceo-rel-excel-col]");
      if (!btn || !paneRel.contains(btn)) return;
      e.preventDefault();
      e.stopPropagation();
      const key = btn.getAttribute("data-ceo-rel-excel-col") || "";
      if (ceoPagExcelOpen.rel === key) {
        fecharCeoPagExcelFiltroPopup();
        return;
      }
      abrirCeoRelExcelFiltroPopup(btn, key, coletarLinhasRelatorio());
    });

    const paneLista = document.getElementById("finCeoPaneDespesas");
    paneLista?.addEventListener("click", (e) => {
      const btn = e.target?.closest?.("[data-ceo-lista-excel-col]");
      if (!btn || !paneLista.contains(btn)) return;
      e.preventDefault();
      e.stopPropagation();
      const key = btn.getAttribute("data-ceo-lista-excel-col") || "";
      if (ceoPagExcelOpen.lista === key) {
        fecharCeoPagExcelFiltroPopup();
        return;
      }
      abrirCeoPagExcelFiltroPopup("lista", btn, key, coletarLinhasExcelListaDespesas(), ceoListaExcelState, renderListaDespesas, CEO_LISTA_COLS);
    });

    const paneGraf = document.getElementById("finCeoPaneGraficoDespesas");
    paneGraf?.addEventListener("click", (e) => {
      const btn = e.target?.closest?.("[data-ceo-graf-excel-col]");
      if (!btn || !paneGraf.contains(btn)) return;
      e.preventDefault();
      e.stopPropagation();
      const key = btn.getAttribute("data-ceo-graf-excel-col") || "";
      if (ceoPagExcelOpen.graf === key) {
        fecharCeoPagExcelFiltroPopup();
        return;
      }
      const { rows } = coletarLinhasGraficoDespesas();
      abrirCeoPagExcelFiltroPopup(
        "graf",
        btn,
        key,
        rows.map(ceoGrafLinhaFromRow),
        ceoGrafExcelState,
        renderGraficoDespesas,
        CEO_GRAF_COLS
      );
    });

    if (!ceoPagExcelBoundDoc) {
      ceoPagExcelBoundDoc = true;
      document.addEventListener("mousedown", (e) => {
        if (!ceoPagExcelOpen.rel && !ceoPagExcelOpen.lista && !ceoPagExcelOpen.graf) return;
        const pop = document.querySelector(".fin-excel-filter-pop");
        const t = e.target;
        if (pop?.contains(t)) return;
        if (t?.closest?.("[data-ceo-rel-excel-col]")) return;
        if (t?.closest?.("[data-ceo-lista-excel-col]")) return;
        if (t?.closest?.("[data-ceo-graf-excel-col]")) return;
        fecharCeoPagExcelFiltroPopup();
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && (ceoPagExcelOpen.rel || ceoPagExcelOpen.lista || ceoPagExcelOpen.graf)) {
          fecharCeoPagExcelFiltroPopup();
        }
      });
    }
  }

  let ceoPagExcelBound = false;
  function ensureCeoPagExcelBound() {
    if (ceoPagExcelBound) return;
    ceoPagExcelBound = true;
    bindCeoPagExcelFiltros();
  }

  let ceoRelExcelPaneBound = false;
  function ensureCeoRelExcelPaneBound() {
    ensureCeoPagExcelBound();
    ceoRelExcelPaneBound = true;
  }

  function renderRelatorioTipoSelect() {
    const catSel = document.getElementById("finCeoRelCat");
    const tipoSel = document.getElementById("finCeoRelTipo");
    if (!tipoSel) return;
    const cat = catSel?.value || "";
    const cur = tipoSel.value;
    let opts = '<option value="">Todas</option>';
    const mostrarDk = !cat || isCategoriaDk(cat);
    const mostrarPart = !cat || isParticulares(cat);
    if (mostrarDk) {
      RUBRICAS_DK.forEach((r) => {
        opts += `<option value="dk:${esc(r.id)}">${esc(r.label)}</option>`;
      });
    }
    if (mostrarPart) {
      TIPOS_PARTICULARES.forEach((t) => {
        opts += `<option value="part:${esc(t.id)}">${esc(t.label)}</option>`;
      });
    }
    tipoSel.innerHTML = opts;
    if (cur && [...tipoSel.options].some((o) => o.value === cur)) tipoSel.value = cur;
  }

  function renderRelatorioCategoriaSelect() {
    const sel = document.getElementById("finCeoRelCat");
    if (!sel) return;
    const cur = sel.value;
    sel.innerHTML =
      '<option value="">Todas</option>' +
      CATEGORIAS_CEO.map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join("");
    if (cur) sel.value = cur;
    renderRelatorioTipoSelect();
  }

  function htmlResumoRelatorio(linhas, linhasBase) {
    let contas = 0;
    let pagos = 0;
    let restante = 0;
    const base = linhas && linhas.length ? linhas : [];
    base.forEach((r) => {
      contas += Number(r.valor) || 0;
      pagos += Number(r.valorPago) || 0;
      restante += Number(r.saldo) || 0;
    });
    const { ini, fim } = limitesPeriodoRelatorio();
    const periodo = textoPeriodoRelatorio(ini, fim);
    const colFiltroAtivo = CEO_REL_COLS.some((c) => ceoRelColFilterActive(c.key));
    const lancamentos = new Set(base.map((r) => r._pag?.despesa?.id).filter(Boolean));
    let contagem = base.length
      ? `${base.length} parcela(s) · ${lancamentos.size} lançamento(s) · período ${periodo}`
      : linhasBase.length
        ? "Nenhum valor corresponde ao filtro das colunas — ajuste os filtros ▾ no cabeçalho."
        : loadDespesasCeo().some((d) => d && d.deleted !== true)
          ? "Nenhuma parcela corresponde aos filtros — ajuste as datas, o tipo do relatório ou clique em «Ver todos»."
          : "Nenhuma despesa cadastrada ainda — use Cadastro de despesas.";
    if (colFiltroAtivo && linhasBase.length !== base.length && base.length) {
      contagem += ` · ${base.length} de ${linhasBase.length} após filtro das colunas`;
    }
    const restaCls = restante === 0 ? " fin-ceo-rel-kpi--resta is-zero" : " fin-ceo-rel-kpi--resta";
    return `<div class="fin-ceo-rel-kpis" aria-label="Resumo do período">
      <div class="fin-ceo-rel-kpi"><span>Contas a pagar referentes ao período selecionado</span><strong>${esc(brl(contas))}</strong></div>
      <div class="fin-ceo-rel-kpi fin-ceo-rel-kpi--pago"><span>Valores pagos referentes ao período selecionado</span><strong>${esc(brl(pagos))}</strong></div>
      <div class="fin-ceo-rel-kpi${restaCls}"><span>Valores restantes a serem pagos</span><strong>${esc(brl(restante))}</strong></div>
    </div>
    <p class="fin-ceo-rel-resumo__contagem">${esc(contagem)}</p>
    <p class="fin-ceo-rel-legenda">
      <span class="fin-ceo-rel-legenda__item fin-ceo-rel-legenda__item--aberto">Verde = a pagar no prazo</span>
      <span class="fin-ceo-rel-legenda__item fin-ceo-rel-legenda__item--pago">Azul = pago</span>
      <span class="fin-ceo-rel-legenda__item fin-ceo-rel-legenda__item--vencida">Vermelho = vencido</span>
    </p>`;
  }

  function aplicarRelatorio(ev) {
    ev?.preventDefault();
    if (ev) resetCeoRelExcelFiltros();
    fecharCeoRelExcelFiltroPopup();
    ensureCeoRelExcelPaneBound();
    atualizarHintModoRelatorio();
    const linhasBase = coletarLinhasRelatorio();
    const linhas = aplicarCeoRelExcelFiltroSort(linhasBase);
    const body = document.getElementById("finCeoRelBody");
    const head = document.getElementById("finCeoRelHead");
    const vazia = document.getElementById("finCeoRelVazia");
    const resumo = document.getElementById("finCeoRelResumo");
    if (!body) return;

    if (head) head.innerHTML = `<tr>${buildCeoRelHeadHtml()}</tr>`;
    if (resumo) resumo.innerHTML = htmlResumoRelatorio(linhas, linhasBase);

    if (!linhasBase.length) {
      body.innerHTML = "";
      vazia?.classList.remove("hidden");
      return;
    }
    if (!linhas.length) {
      body.innerHTML = `<tr><td colspan="${CEO_REL_COLS.length}" class="subtext">Nenhum valor corresponde ao filtro das colunas.</td></tr>`;
      vazia?.classList.add("hidden");
      return;
    }
    vazia?.classList.add("hidden");
    body.innerHTML = linhas
      .map((r) => {
        return `<tr class="${esc(r.corCls)}">
          <td><strong>${esc(r.pagamentoLabel)}</strong></td>
          <td>${esc(r.lancamentoLabel)}</td>
          <td>${esc(r.dataLabel)}</td>
          <td>${esc(r.valorLabel)}</td>
          <td>${esc(r.valorPagoLabel)}</td>
          <td>${esc(r.saldoLabel)}</td>
          <td>${esc(r.situacaoLabel)}</td>
          <td>${esc(r.pagoEmLabel)}</td>
          <td>${esc(r.categoria)}</td>
          <td>${esc(r.rubrica)}</td>
          <td>${esc(r.detalhe)}</td>
        </tr>`;
      })
      .join("");
  }

  function limparCamposFiltroRelatorio() {
    const cat = document.getElementById("finCeoRelCat");
    if (cat) cat.value = "";
    ["finCeoRelDe", "finCeoRelAte", "finCeoRelRepeticoes", "finCeoRelValorMin", "finCeoRelValorMax", "finCeoRelBusca"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    const modo = document.querySelector('#finCeoPaneRelatorio input[name="finCeoRelModo"][value="vencimento"]');
    if (modo) modo.checked = true;
    renderRelatorioTipoSelect();
    atualizarHintModoRelatorio();
  }

  function preencherRelatorioComDespesa(d) {
    if (!d) return;
    const cat = document.getElementById("finCeoRelCat");
    if (cat) cat.value = d.categoria;
    renderRelatorioTipoSelect();
    const tipoSel = document.getElementById("finCeoRelTipo");
    if (tipoSel) {
      tipoSel.value = isParticulares(d.categoria)
        ? `part:${inferirTipoParticularLegado(d)}`
        : `dk:${d.rubrica}`;
    }
    const modoLanc = document.querySelector('#finCeoPaneRelatorio input[name="finCeoRelModo"][value="lancamento"]');
    if (modoLanc) modoLanc.checked = true;
    const lanc = dataLancamentoDespesa(d) || d.dataEvento;
    const lancLabel = fmtBrDate(lanc instanceof Date ? lanc : parseBrDate(lanc));
    const de = document.getElementById("finCeoRelDe");
    const ate = document.getElementById("finCeoRelAte");
    if (de) de.value = lancLabel;
    if (ate) ate.value = lancLabel;
    const rep = document.getElementById("finCeoRelRepeticoes");
    if (rep) rep.value = String(d.repeticoes);
    const vmin = document.getElementById("finCeoRelValorMin");
    const vmax = document.getElementById("finCeoRelValorMax");
    if (vmin) vmin.value = "";
    if (vmax) vmax.value = "";
    atualizarHintModoRelatorio();
    aplicarOrdemPadraoModoRelatorio();
  }

  function abrirRelatorioComDespesa(d) {
    paneAberto = "relatorio";
    document.getElementById("finCeoFormPlaceholder")?.classList.add("hidden");
    document.querySelectorAll(".fin-ceo-pane").forEach((p) => {
      p.classList.toggle("hidden", p.getAttribute("data-ceo-pane") !== "relatorio");
    });
    document.querySelectorAll("#finCeoModulosNav [data-ceo-mod]").forEach((b) => {
      const on = b.getAttribute("data-ceo-mod") === "relatorio";
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-expanded", on ? "true" : "false");
    });
    renderRelatorioCategoriaSelect();
    preencherRelatorioComDespesa(d);
    bindMascarasCeo(document.getElementById("finCeoPaneRelatorio"));
    aplicarRelatorio();
  }

  function abrirRelatorioUltimoCadastro() {
    if (isAtalhoLocadora()) return;
    const list = ordenarDespesasRecentes(loadDespesasCeo().map(normalizeDespesa));
    const alvo =
      list.find((d) => d.id === ultimaDespesaSalvaId) ||
      list[0] ||
      null;
    if (alvo) abrirRelatorioComDespesa(alvo);
    else abrirPane("relatorio");
  }

  function limparFiltrosRelatorio() {
    limparCamposFiltroRelatorio();
    resetCeoRelExcelFiltros();
    aplicarOrdemPadraoModoRelatorio();
    aplicarRelatorio();
  }

  function renderRelatorio(opcoes = {}) {
    const { limparFiltros = true } = opcoes;
    if (limparFiltros) {
      limparCamposFiltroRelatorio();
      resetCeoRelExcelFiltros();
      aplicarOrdemPadraoModoRelatorio();
    }
    renderRelatorioCategoriaSelect();
    bindMascarasCeo(document.getElementById("finCeoPaneRelatorio"));
    aplicarRelatorio();
  }

  function aplicarExcluirPagamentoDespesa(list, despesaId, pagNum) {
    const idx = list.findIndex((d) => String(d.id) === String(despesaId));
    if (idx < 0) return { list, ok: false };
    const original = normalizeDespesa(list[idx]);
    const R = original.repeticoes;
    const pag = Math.max(1, Math.min(R, Number(pagNum) || 1));
    if (R <= 1) {
      return { list: list.filter((_, i) => i !== idx), ok: true };
    }
    if (pag === 1) {
      const segundo = getPagamentoDespesa(original, 2);
      const next = [...list];
      next[idx] = serializarDespesa({
        ...original,
        id: original.id,
        repeticoes: R - 1,
        dataEvento: segundo?.data || addMonths(original.dataEvento, 1),
        cadastradoEm: original.cadastradoEm,
      });
      return { list: next, ok: true };
    }
    if (pag === R) {
      const next = [...list];
      next[idx] = serializarDespesa({
        ...original,
        repeticoes: R - 1,
        cadastradoEm: original.cadastradoEm,
      });
      return { list: next, ok: true };
    }
    const next = [];
    for (let i = 0; i < list.length; i++) {
      if (i !== idx) {
        next.push(list[i]);
        continue;
      }
      next.push(
        serializarDespesa({
          ...original,
          id: original.id,
          repeticoes: pag - 1,
          cadastradoEm: original.cadastradoEm,
        })
      );
      const futuro = getPagamentoDespesa(original, pag + 1);
      next.push(
        serializarDespesa({
          ...original,
          id: novoIdDespesa(),
          repeticoes: R - pag,
          dataEvento: futuro?.data || original.dataEvento,
          cadastradoEm: original.cadastradoEm,
        })
      );
    }
    return { list: next, ok: true };
  }

  function parcelasVisiveisDaSerie(despesa) {
    const d = normalizeDespesa(despesa);
    const excluidos = new Set(Array.isArray(d.pagamentosExcluidos) ? d.pagamentosExcluidos.map(Number) : []);
    return expandirPagamentosDespesa(d, d.repeticoes).filter((p) => !excluidos.has(Number(p.numero)));
  }

  let finCeoDespExcluirPending = null;

  function fecharModalExcluirDespesa() {
    finCeoDespExcluirPending = null;
    const modal = document.getElementById("finCeoDespExcluirModal");
    modal?.classList.add("hidden");
    modal?.setAttribute("aria-hidden", "true");
  }

  function abrirModalExcluirDespesa(id, pagNum) {
    if (typeof window.__DK_portalAndroidSomenteLeitura === "function" && window.__DK_portalAndroidSomenteLeitura()) {
      return;
    }
    if (finCeoGravacaoEmCurso) return;
    setBotoesGravacaoCeoDisabled(false);
    if (!isSessaoTitularCeoCpf()) {
      const fb = document.getElementById("finCeoDespFeedback");
      if (fb) fb.textContent = "Só o administrador CEO pode excluir um lançamento já gravado.";
      return;
    }
    const list = loadDespesasCeo();
    const atual = list.find((d) => String(d.id) === String(id));
    if (!atual) return;
    const pag = Math.max(1, Number(pagNum) || 1);
    const visiveis = parcelasVisiveisDaSerie(atual);
    const parcela = visiveis.find((p) => Number(p.numero) === pag) || visiveis[0];
    const qtdSerie = visiveis.length;
    finCeoDespExcluirPending = { id, pag, qtdSerie, despesa: atual };
    const lead = document.getElementById("finCeoDespExcluirLead");
    const resumo = document.getElementById("finCeoDespExcluirResumo");
    const btnSerie = document.getElementById("finCeoDespExcluirSerieBtn");
    if (lead) {
      lead.textContent =
        qtdSerie > 1
          ? `Esta despesa tem ${qtdSerie} lançamentos na série. Excluir apenas este lançamento ou todos os ${qtdSerie} que compõem a série?`
          : "Excluir este pagamento? A linha some da lista.";
    }
    if (resumo) {
      const det = detalheDespesaLista(normalizeDespesa(atual));
      const venc = parcela?.data instanceof Date ? fmtBrDate(parcela.data) : "—";
      resumo.innerHTML = `<dl class="fin-ceo-desp-confirm-dl">
        <div><dt>Este lançamento</dt><dd>PAGAMENTO ${String(pag).padStart(2, "0")} · ${esc(venc)} · ${esc(brl(parcela?.valor))}</dd></div>
        <div><dt>Categoria</dt><dd>${esc(labelCategoria(atual.categoria))}</dd></div>
        <div><dt>Detalhe</dt><dd>${esc(det.desc || det.tipo)}</dd></div>
        <div><dt>Série</dt><dd>${qtdSerie > 1 ? `${qtdSerie} lançamentos com datas de pagamento` : "Lançamento único"}</dd></div>
      </dl>`;
    }
    if (btnSerie) {
      btnSerie.hidden = qtdSerie <= 1;
      btnSerie.textContent =
        qtdSerie > 1 ? `Excluir todos os ${qtdSerie} que compõem a série` : "Excluir toda a série";
    }
    const modal = document.getElementById("finCeoDespExcluirModal");
    if (!modal) {
      if (window.confirm("Excluir este pagamento? A linha some da lista.")) excluirDespesa(id, pag);
      return;
    }
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
    document.getElementById("finCeoDespExcluirSoEsteBtn")?.focus();
  }

  /** Excluir some da lista: cada linha (PAGAMENTO 01, 02…) tem o próprio Excluir. Só o CEO. */
  function excluirDespesa(id, pagNum) {
    if (typeof window.__DK_portalAndroidSomenteLeitura === "function" && window.__DK_portalAndroidSomenteLeitura()) {
      return;
    }
    if (finCeoGravacaoEmCurso) return;
    if (!isSessaoTitularCeoCpf()) {
      const fb = document.getElementById("finCeoDespFeedback");
      if (fb) fb.textContent = "Só o administrador CEO pode excluir um lançamento já gravado.";
      return;
    }
    const list = loadDespesasCeo();
    const idx = list.findIndex((d) => String(d.id) === String(id));
    if (idx < 0) return;
    const pag = Math.max(1, Number(pagNum) || 1);
    const atual = list[idx];
    const excluidos = new Set(Array.isArray(atual.pagamentosExcluidos) ? atual.pagamentosExcluidos.map(Number) : []);
    excluidos.add(pag);
    const next = [...list];
    const restam = parcelasVisiveisDaSerie(atual).filter((p) => Number(p.numero) !== pag);
    const nextRec = carimboCeoEscrita({
      ...atual,
      pagamentosExcluidos: [...excluidos],
      deleted: restam.length === 0 ? true : atual.deleted,
    });
    next[idx] = nextRec;
    const pagos = expandirPagamentosDespesa(normalizeDespesa(atual), normalizeDespesa(atual).repeticoes);
    const parcela = pagos.find((p) => Number(p.numero) === pag);
    void gravarFinanceiroCeoComSeguranca(
      () => saveDespesasCeo(next),
      () => {
        aplicarBlocoNaTela({ tipo: "apagar", despesaId: id, pagNum: pag, valor: Number(parcela?.valor) || 0 });
        atualizarTelasAposDespesaGravada();
      },
      { despesas: [nextRec] },
      `financeiro-ceo-exclusao:${id}:${pag}:${Date.now()}`
    );
  }

  function excluirDespesaSerie(id) {
    if (typeof window.__DK_portalAndroidSomenteLeitura === "function" && window.__DK_portalAndroidSomenteLeitura()) {
      return;
    }
    if (finCeoGravacaoEmCurso) return;
    if (!isSessaoTitularCeoCpf()) {
      const fb = document.getElementById("finCeoDespFeedback");
      if (fb) fb.textContent = "Só o administrador CEO pode excluir um lançamento já gravado.";
      return;
    }
    const list = loadDespesasCeo();
    const idx = list.findIndex((d) => String(d.id) === String(id));
    if (idx < 0) return;
    const atual = list[idx];
    const visiveis = parcelasVisiveisDaSerie(atual);
    if (!visiveis.length) return;
    const excluidos = new Set(Array.isArray(atual.pagamentosExcluidos) ? atual.pagamentosExcluidos.map(Number) : []);
    visiveis.forEach((p) => excluidos.add(Number(p.numero)));
    const nextRec = carimboCeoEscrita({
      ...atual,
      pagamentosExcluidos: [...excluidos],
      deleted: true,
    });
    const next = [...list];
    next[idx] = nextRec;
    const totais = visiveis.reduce(
      (acc, p) => {
        const v = Number(p.valor) || 0;
        acc.total += v;
        acc.qtd += 1;
        const sit = getSituacaoPagamentoLinha(id, p.numero, p.data);
        if (sit !== "PAGO") {
          acc.aberto += v;
          acc.qtdAberto += 1;
        }
        return acc;
      },
      { total: 0, aberto: 0, qtd: 0, qtdAberto: 0 }
    );
    void gravarFinanceiroCeoComSeguranca(
      () => saveDespesasCeo(next),
      () =>
        aplicarBlocoNaTela({
          tipo: "apagar-serie",
          despesaId: id,
          total: totais.total,
          aberto: totais.aberto,
          qtd: totais.qtd,
          qtdAberto: totais.qtdAberto,
        }),
      { despesas: [nextRec] },
      `financeiro-ceo-exclusao-serie:${id}:${Date.now()}`
    );
  }

  function confirmarExcluirDespesaModal(escopo) {
    if (bloquearEscritaFinanceiroCeo()) return;
    if (finCeoGravacaoEmCurso) return;
    const pending = finCeoDespExcluirPending;
    if (!pending) return;
    const id = pending.id;
    const pag = pending.pag;
    fecharModalExcluirDespesa();
    if (escopo === "serie") excluirDespesaSerie(id);
    else excluirDespesa(id, pag);
  }

  function mesLabelCurtoCeo(d) {
    if (!(d instanceof Date) || Number.isNaN(d.getTime())) return "—";
    return `${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  }

  function monthIndexFromBaseCeo(base, d) {
    return (d.getFullYear() - base.getFullYear()) * 12 + (d.getMonth() - base.getMonth());
  }

  function horizonteGraficoDespesasAteAbril2035(base) {
    return Math.max(12, monthIndexFromBaseCeo(base, GRAFICO_DESPESAS_FIM) + 1);
  }

  function fillClassGraficoDespesa(catId) {
    if (catId === "DK_CONSTRUTORA") return "fin-ceo-desp-graf__fill--construtora";
    if (catId === "DK_CENTRO_AUTOMOTIVO") return "fin-ceo-desp-graf__fill--centro";
    if (catId === "PARTICULARES") return "fin-ceo-desp-graf__fill--part";
    return "fin-ceo-desp-graf__fill--locadora";
  }

  /** Trechos PAGO ficam verdes; o restante mantém a cor da categoria. */
  function htmlFaixasGraficoDespesa(r, horizonte, base) {
    const cells = [];
    (r.pagos || []).forEach((p) => {
      const idx = monthIndexFromBaseCeo(base, p.data);
      if (idx < 0 || idx >= horizonte) return;
      cells.push({ idx, pago: p.situacao === "PAGO" });
    });
    cells.sort((a, b) => a.idx - b.idx);
    const runs = [];
    cells.forEach((c) => {
      const last = runs[runs.length - 1];
      if (last && last.pago === c.pago && last.endIdx + 1 === c.idx) {
        last.endIdx = c.idx;
        return;
      }
      runs.push({ startIdx: c.idx, endIdx: c.idx, pago: c.pago });
    });
    if (!runs.length) return "";
    return runs
      .map((run) => {
        const left = (run.startIdx / horizonte) * 100;
        const width = ((run.endIdx - run.startIdx + 1) / horizonte) * 100;
        const cls = run.pago ? "fin-ceo-desp-graf__fill--pago" : fillClassGraficoDespesa(r.categoria);
        return `<span class="fin-ceo-desp-graf__fill ${cls}" style="left:${left.toFixed(3)}%;width:${Math.max(width, 0.8).toFixed(3)}%"></span>`;
      })
      .join("");
  }

  function labelLinhaGraficoDespesa(d) {
    const detalhe = String(d.descricao || "").trim();
    const base = isParticulares(d.categoria)
      ? labelTipoParticular(d.tipoParticular || inferirTipoParticularLegado(d))
      : labelRubrica(d.rubrica);
    const nome = detalhe ? `${base} · ${detalhe}` : base;
    return `${brl(d.valor)} ${nome}`;
  }

  function contarRestanteGraficoDespesa(repeticoes, pagos) {
    const orig = Math.max(0, Number(repeticoes) || 0);
    const pagas = (pagos || []).filter((p) => p.situacao === "PAGO").length;
    return Math.max(0, orig - pagas);
  }

  function coletarLinhasGraficoDespesas() {
    const agora = new Date();
    const base = new Date(agora.getFullYear(), agora.getMonth(), 1);
    const list = loadDespesasCeo().map(normalizeDespesa);
    const totaisPorMes = new Map();
    const rows = [];

    const sitMap = loadSituacaoPagamentosMap();
    list.forEach((d) => {
      if (d.deleted) return;
      const excluidos = new Set(Array.isArray(d.pagamentosExcluidos) ? d.pagamentosExcluidos.map(Number) : []);
      const pagos = expandirPagamentosDespesa(d, d.repeticoes)
        .filter((p) => !excluidos.has(Number(p.numero)))
        .map((p) => {
          const item = sitMap.get(chaveSituacaoPagamento(d.id, p.numero, p.data));
          return { ...p, situacao: item?.situacao === "PAGO" ? "PAGO" : "A_PAGAR" };
        });
      if (!pagos.length) return;
      let startIdx = Infinity;
      let endIdx = -Infinity;
      pagos.forEach((p) => {
        const idx = monthIndexFromBaseCeo(base, p.data);
        startIdx = Math.min(startIdx, idx);
        endIdx = Math.max(endIdx, idx);
        const key = monthKey(p.data);
        totaisPorMes.set(key, (totaisPorMes.get(key) || 0) + (Number(p.valor) || 0));
      });
      if (!Number.isFinite(startIdx)) return;
      rows.push({
        id: d.id,
        label: labelLinhaGraficoDespesa(d),
        categoria: d.categoria,
        categoriaLabel: labelCategoria(d.categoria),
        repeticoes: d.repeticoes,
        restante: contarRestanteGraficoDespesa(d.repeticoes, pagos),
        valor: d.valor,
        startIdx,
        endIdx,
        inicio: pagos[0].data,
        fim: pagos[pagos.length - 1].data,
        totalSerie: pagos.reduce((s, p) => s + (Number(p.valor) || 0), 0),
        pagos,
      });
    });

    const horizonte = horizonteGraficoDespesasAteAbril2035(base);
    return { base, horizonte, rows: ordenarGraficoBlocosValorDesc(rows), totaisPorMes };
  }

  /** Totais de 3 em 3 meses: soma só do mês determinado (09/2026, 12/2026, 03/2027), não do trimestre. */
  function renderGraficoDespesas() {
    const chart = document.getElementById("finCeoGraficoDespesasChart");
    const tabela = document.getElementById("finCeoGraficoDespesasTabela");
    if (!chart) return;
    ensureCeoPagExcelBound();
    const { base, horizonte, rows: rowsBase } = coletarLinhasGraficoDespesas();
    if (!rowsBase.length) {
      chart.innerHTML = `<p class="subtext">Nenhuma despesa cadastrada ainda — use Cadastro de despesas.</p>`;
      if (tabela) tabela.innerHTML = "";
      return;
    }

    const excelBase = rowsBase.map(ceoGrafLinhaFromRow);
    const excelFiltradas = aplicarCeoGrafExcelFiltroSort(excelBase);
    const rows = excelFiltradas.map((r) => r._row);
    const filtroAtivo = ceoGrafTemFiltroColunaAtivo() || rows.length !== rowsBase.length;
    const totaisSerie = somarTotaisMesLinhasGrafico(rows);
    const totaisPorMes = filtroAtivo ? somarTotaisMesLinhasGrafico(rows) : montarDebitosPorMesCeo().debPorMes;
    if (!filtroAtivo) {
      const kAtual = monthKey(base);
      totaisSerie.forEach((v, k) => {
        if (k !== kAtual) totaisPorMes.set(k, v);
      });
    }

    const ticks = [];
    for (let i = 0; i < horizonte; i += 1) {
      const ultimoMes = i === horizonte - 1;
      if (i % 3 !== 0 && !ultimoMes) continue;
      const mes = new Date(base.getFullYear(), base.getMonth() + i, 1);
      const tot = totaisPorMes.get(monthKey(mes)) || 0;
      const left = ((i + 0.5) / horizonte) * 100;
      const rotuloMes = mesLabelCurtoCeo(mes);
      ticks.push(
        `<span class="fin-ceo-desp-graf__tick" style="left:${left.toFixed(3)}%" title="Soma só do mês ${rotuloMes} (não do trimestre)">
          <span class="fin-ceo-desp-graf__total">${esc(brl(tot))}</span>
          <span class="fin-ceo-desp-graf__mes">${esc(rotuloMes)}</span>
        </span>`
      );
    }

    const blocks = [];
    if (!rows.length) {
      blocks.push(
        `<p class="subtext fin-ceo-desp-graf__filtro-vazio">Nenhuma despesa no filtro ▾ — ajuste as colunas da tabela. O gráfico e os totais do mês usam só o que estiver filtrado.</p>`
      );
    } else {
      const agruparCategoria =
        ceoGrafExcelState.sortKey === CEO_GRAF_SORT_NATURAL || ceoGrafExcelState.sortKey === "categoria";
      let lastCat = "";
      rows.forEach((r) => {
        if (agruparCategoria && r.categoria !== lastCat) {
          lastCat = r.categoria;
          blocks.push(`<div class="fin-ceo-desp-graf__group">${esc(r.categoriaLabel)}</div>`);
        }
        const mesesTxt = r.repeticoes === 1 ? "1 mês" : `${r.repeticoes} meses`;
        blocks.push(`<div class="fin-ceo-desp-graf__row">
        <span class="fin-ceo-desp-graf__lab" title="${esc(r.label)}">${esc(r.label)}</span>
        <span class="fin-ceo-desp-graf__track">
          ${htmlFaixasGraficoDespesa(r, horizonte, base)}
        </span>
        <span class="fin-ceo-desp-graf__val">${esc(mesesTxt)}</span>
      </div>`);
      });
    }

    const hintFiltro = filtroAtivo
      ? `<p class="subtext fin-ceo-desp-graf__filtro-hint">Gráfico e totais do mês com o filtro ▾ da tabela: ${rows.length} de ${rowsBase.length} despesa(s).</p>`
      : "";
    const corpoTabela = rows.length
      ? rows
          .map(
            (r) => `<tr>
            <td>${esc(r.label)}</td>
            <td>${esc(r.categoriaLabel)}</td>
            <td>${esc(String(r.repeticoes))}</td>
            <td class="fin-ceo-graf-restante"><span class="fin-ceo-graf-restante__box">${esc(String(r.restante))}</span></td>
            <td>${esc(fmtBrDate(r.inicio))}</td>
            <td>${esc(fmtBrDate(r.fim))}</td>
            <td>${esc(brl(r.valor))}</td>
            <td>${esc(brl(r.totalSerie))}</td>
          </tr>`
          )
          .join("")
      : `<tr><td colspan="8" class="subtext">Nenhuma despesa corresponde ao filtro ▾ — ajuste as colunas.</td></tr>`;
    const tableHtml = `<table class="fin-table fin-table--excel-cols fin-ceo-desp-graf__table" id="finCeoGraficoDespesasTable">
        <thead><tr>${buildCeoGrafHeadHtml()}</tr></thead>
        <tbody>${corpoTabela}</tbody>
      </table>`;
    const subtotaisHtml = htmlSubtotaisGraficoDespesas(rows, rowsBase);
    chart.innerHTML = `<div class="fin-ceo-desp-graf">
      <div class="fin-ceo-desp-graf__head">
        <span class="fin-ceo-desp-graf__lab-spacer"></span>
        <div class="fin-ceo-desp-graf__axis">${ticks.join("")}</div>
        <span class="fin-ceo-desp-graf__val-spacer"></span>
      </div>
      <div class="fin-ceo-desp-graf__body" id="finCeoGraficoDespesasBody">${blocks.join("")}${hintFiltro}${subtotaisHtml}${tableHtml}</div>
    </div>`;
    if (tabela) tabela.innerHTML = "";
    bindGraficoDespesasScroll();
  }

  function parseMesRotatividadeFinanceira(raw) {
    const m = String(raw || "").trim().match(/^(\d{4})-(0[1-9]|1[0-2])$/);
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, 1) : null;
  }

  function prepararFiltrosRotatividadeFinanceira() {
    const inicioEl = document.getElementById("finCeoRotFinMesInicio");
    const fimEl = document.getElementById("finCeoRotFinMesFim");
    const atual = new Date();
    const inicio = new Date(atual.getFullYear(), atual.getMonth(), 1);
    if (inicioEl && !inicioEl.value) inicioEl.value = monthKey(inicio);
    if (fimEl && !fimEl.value) fimEl.value = monthKey(addMonths(inicio, 12));
  }

  function coletarRotatividadeFinanceira() {
    const compromissos = [];
    const totaisMes = new Map();
    loadDespesasCeo()
      .map(normalizeDespesa)
      .forEach((d) => {
        if (d.deleted) return;
        const excluidos = new Set(
          Array.isArray(d.pagamentosExcluidos) ? d.pagamentosExcluidos.map(Number) : []
        );
        const pagamentos = expandirPagamentosDespesa(d, d.repeticoes)
          .filter((p) => !excluidos.has(Number(p.numero)))
          .sort((a, b) => a.data - b.data);
        if (!pagamentos.length) return;
        pagamentos.forEach((p) => {
          const key = monthKey(p.data);
          totaisMes.set(key, (totaisMes.get(key) || 0) + (Number(p.valor) || 0));
        });
        const primeiro = pagamentos[0];
        const ultimo = pagamentos[pagamentos.length - 1];
        const detalhe = detalheDespesaLista(d);
        compromissos.push({
          id: d.id,
          categoria: labelCategoria(d.categoria),
          rubrica: detalhe.tipo,
          detalhe: detalhe.desc || d.descricao || "—",
          primeiraData: primeiro.data,
          primeiraChave: monthKey(primeiro.data),
          primeiroNumero: primeiro.numero,
          primeiraValor: Number(primeiro.valor) || 0,
          ultimaData: ultimo.data,
          saidaChave: monthKey(addMonths(ultimo.data, 1)),
          ultimoNumero: ultimo.numero,
          totalParcelas: pagamentos.length,
          ultimaValor: Number(ultimo.valor) || 0,
        });
      });
    return { compromissos, totaisMes };
  }

  function htmlLinhaRotatividadeFinanceira(row, tipo) {
    const entrada = tipo === "entrada";
    const numero = entrada ? row.primeiroNumero : row.ultimoNumero;
    const valor = entrada ? row.primeiraValor : row.ultimaValor;
    const data = entrada ? row.primeiraData : row.ultimaData;
    const parcela = `${String(numero).padStart(2, "0")}/${String(row.totalParcelas).padStart(2, "0")}`;
    return `<div class="fin-ceo-rot-fin-row">
      <span class="fin-ceo-rot-fin-row__nome" title="${esc(row.detalhe)}">${esc(row.detalhe)}</span>
      <span class="fin-ceo-rot-fin-row__tipo">${esc(row.categoria)} · ${esc(row.rubrica || "—")}</span>
      <span class="fin-ceo-rot-fin-row__parcela">${entrada ? "Primeira" : "Última"} ${esc(parcela)} · ${esc(fmtBrDate(data))}</span>
      <strong>${esc(brl(valor))}</strong>
    </div>`;
  }

  function renderRotatividadeFinanceira() {
    prepararFiltrosRotatividadeFinanceira();
    const inicioEl = document.getElementById("finCeoRotFinMesInicio");
    const fimEl = document.getElementById("finCeoRotFinMesFim");
    const lista = document.getElementById("finCeoRotFinLista");
    const hint = document.getElementById("finCeoRotFinHint");
    let inicio = parseMesRotatividadeFinanceira(inicioEl?.value);
    let fim = parseMesRotatividadeFinanceira(fimEl?.value);
    if (!inicio || !fim || !lista) return;
    if (fim < inicio) {
      const tmp = inicio;
      inicio = fim;
      fim = tmp;
      if (inicioEl) inicioEl.value = monthKey(inicio);
      if (fimEl) fimEl.value = monthKey(fim);
    }
    const { compromissos, totaisMes } = coletarRotatividadeFinanceira();
    const meses = [];
    let totalNovos = 0;
    let totalFinalizados = 0;
    for (let mes = new Date(inicio); mes <= fim; mes = addMonths(mes, 1)) {
      const chave = monthKey(mes);
      const chaveAnterior = monthKey(addMonths(mes, -1));
      const entradas = compromissos
        .filter((c) => c.primeiraChave === chave)
        .sort((a, b) => b.primeiraValor - a.primeiraValor);
      const saidas = compromissos
        .filter((c) => c.saidaChave === chave)
        .sort((a, b) => b.ultimaValor - a.ultimaValor);
      const novos = entradas.reduce((s, r) => s + r.primeiraValor, 0);
      const finalizados = saidas.reduce((s, r) => s + r.ultimaValor, 0);
      const saldo = novos - finalizados;
      const totalAtual = totaisMes.get(chave) || 0;
      const totalAnterior = totaisMes.get(chaveAnterior) || 0;
      totalNovos += novos;
      totalFinalizados += finalizados;
      const entHtml = entradas.length
        ? entradas.map((r) => htmlLinhaRotatividadeFinanceira(r, "entrada")).join("")
        : `<p class="fin-ceo-rot-fin-empty">Sem novos compromissos</p>`;
      const saiHtml = saidas.length
        ? saidas.map((r) => htmlLinhaRotatividadeFinanceira(r, "saida")).join("")
        : `<p class="fin-ceo-rot-fin-empty">Sem compromissos finalizados</p>`;
      meses.push(`<article class="fin-ceo-rot-fin-mes">
        <h4>${esc(mesLabelCurtoCeo(mes))}</h4>
        <div class="fin-ceo-rot-fin-mes__totais">
          <span>Mês anterior <strong>${esc(brl(totalAnterior))}</strong></span>
          <span>Contas no mês <strong>${esc(brl(totalAtual))}</strong></span>
          <span>Novos <strong class="is-up">${esc(brl(novos))}</strong></span>
          <span>Finalizados <strong class="is-down">${esc(brl(finalizados))}</strong></span>
          <span>Saldo <strong class="${saldo > 0 ? "is-up" : saldo < 0 ? "is-down" : "is-flat"}">${esc(brl(saldo))}</strong></span>
        </div>
        <div class="fin-ceo-rot-fin-mes__cols">
          <section class="fin-ceo-rot-fin-mes__col fin-ceo-rot-fin-mes__col--entrada">
            <h5>Novos compromissos</h5>${entHtml}
          </section>
          <section class="fin-ceo-rot-fin-mes__col fin-ceo-rot-fin-mes__col--saida">
            <h5>Compromissos finalizados no mês anterior</h5>${saiHtml}
          </section>
        </div>
      </article>`);
    }
    const saldoGeral = totalNovos - totalFinalizados;
    const setTxt = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.textContent = value;
    };
    setTxt("finCeoRotFinNovos", brl(totalNovos));
    setTxt("finCeoRotFinFinalizados", brl(totalFinalizados));
    setTxt("finCeoRotFinSaldo", brl(Math.abs(saldoGeral)));
    setTxt(
      "finCeoRotFinSaldoLab",
      saldoGeral > 0 ? "Acréscimo de compromissos" : saldoGeral < 0 ? "Redução de compromissos" : "Compromissos estáveis"
    );
    const saldoBox = document.getElementById("finCeoRotFinSaldoBox");
    saldoBox?.classList.remove("is-up", "is-down", "is-flat");
    saldoBox?.classList.add(saldoGeral > 0 ? "is-up" : saldoGeral < 0 ? "is-down" : "is-flat");
    if (hint) {
      hint.textContent = `${mesLabelCurtoCeo(inicio)} a ${mesLabelCurtoCeo(fim)} · novos ${brl(totalNovos)} · finalizados ${brl(totalFinalizados)} · saldo ${brl(saldoGeral)}.`;
    }
    lista.innerHTML = meses.join("");
  }

  function bindGraficoDespesasScroll() {
    const pane = document.getElementById("finCeoPaneGraficoDespesas");
    if (!pane || pane.__dkGrafScrollBound) return;
    pane.__dkGrafScrollBound = true;
    pane.addEventListener(
      "wheel",
      (ev) => {
        if (typeof window.__DK_portalAndroidSomenteLeitura === "function" && window.__DK_portalAndroidSomenteLeitura()) {
          return;
        }
        const body = document.getElementById("finCeoGraficoDespesasBody");
        if (!body) return;
        ev.preventDefault();
        body.scrollTop += ev.deltaY;
      },
      { passive: false }
    );
  }

  const ceoOpCpfs = new Set();

  function digCeoOp(v) {
    return String(v ?? "").replace(/\D/g, "");
  }

  function msAcaoCeo(raw) {
    if (raw == null || raw === "") return 0;
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 1e11) return raw;
    const n = Number(raw);
    if (Number.isFinite(n) && n > 1e11) return n;
    const p = Date.parse(String(raw));
    return Number.isFinite(p) ? p : 0;
  }

  function ymdSaoPauloCeo(ms) {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(ms));
    } catch {
      return "";
    }
  }

  function horaSaoPauloCeo(ms) {
    try {
      return new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(new Date(ms));
    } catch {
      return "";
    }
  }

  function hojeBrCeoOp() {
    const iso = ymdSaoPauloCeo(Date.now());
    const [y, m, d] = String(iso || "").split("-");
    if (!y || !m || !d) return "";
    return `${d}/${m}/${y}`;
  }

  function fmtCpfCeoOp(raw) {
    const x = digCeoOp(raw).slice(0, 11);
    if (x.length !== 11) return x;
    return x.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  }

  function lerListaLeveCeo(key) {
    try {
      if (typeof window.loadCadastro === "function") {
        const arr = window.loadCadastro(key);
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

  function pessoasPainelOperacionalCeo() {
    const map = new Map();
    const add = (cpf, nome, blocked) => {
      const d = digCeoOp(cpf).slice(0, 11);
      const n = String(nome || "").trim();
      if (d.length !== 11) return;
      const prev = map.get(d);
      if (!prev) {
        map.set(d, { cpf: d, nome: n || "Sem nome", blocked: Boolean(blocked) });
        return;
      }
      if (n && (prev.nome === "Sem nome" || n.length > prev.nome.length)) prev.nome = n;
      if (blocked) prev.blocked = true;
    };
    const funcs =
      typeof funcionariosAccess !== "undefined" && Array.isArray(funcionariosAccess) ? funcionariosAccess : [];
    funcs.forEach((f) => add(f?.cpf, f?.nome, f?.blocked));
    add(TITULAR_CEO_CPF, "Márcio Santos", false);
    return [...map.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }

  function ymdCampoPainelOpCeo() {
    const dt = parseBrDate(document.getElementById("finCeoOpData")?.value || "");
    if (!dt || Number.isNaN(dt.getTime())) return "";
    return ymd(dt);
  }

  function verboAcaoLancamentoCeo(p) {
    const t = String(p?.tipoMovimento || "").toUpperCase();
    if (t.includes("DEVOLU")) return "lançou uma devolução";
    if (t.includes("CAUC")) return "lançou uma caução";
    if (t.includes("CREDIT")) return "lançou um crédito de manutenção";
    return "lançou um pagamento";
  }

  function detalheAcaoCeo(partes) {
    return partes.filter((p) => p && String(p).trim()).join(" · ");
  }

  function pushAcaoCeo(out, seen, row) {
    const id = [row.cpf, row.ms, row.verbo, row.chave].join("|");
    if (seen.has(id)) return;
    seen.add(id);
    out.push(row);
  }

  function coletarAcoesPainelOperacionalCeo(dia, cpfs, nomePorCpf) {
    const out = [];
    const seen = new Set();
    const cabe = (cpf, ms) => {
      const d = digCeoOp(cpf).slice(0, 11);
      if (d.length !== 11 || !cpfs.has(d) || !ms) return "";
      if (ymdSaoPauloCeo(ms) !== dia) return "";
      return d;
    };
    const nomeDe = (cpf, fallback) => nomePorCpf.get(cpf) || String(fallback || "").trim() || "Operador";

    lerListaLeveCeo("dk_clientes_cadastro").forEach((c) => {
      const ms = msAcaoCeo(c?.createdAt);
      const cpf = cabe(c?.cadastradoPorCpf, ms);
      if (!cpf) return;
      pushAcaoCeo(out, seen, {
        cpf,
        ms,
        verbo: "cadastrou um cliente",
        chave: `cli:${c?.id || c?.cpf || ""}`,
        nome: nomeDe(cpf, c?.cadastradoPorNome),
        detalhe: detalheAcaoCeo([
          `Hora ${horaSaoPauloCeo(ms)}`,
          c?.nome ? `Cliente ${c.nome}` : "",
          c?.cpf ? `CPF ${fmtCpfCeoOp(c.cpf)}` : "",
          c?.codigo ? `Código ${c.codigo}` : "",
        ]),
      });
    });

    lerListaLeveCeo("dk_veiculos_cadastro").forEach((v) => {
      const ms = msAcaoCeo(v?.createdAt);
      const cpf = cabe(v?.cadastradoPorCpf, ms);
      if (!cpf) return;
      const modelo = [v?.marca, v?.modelo].filter(Boolean).join(" ");
      pushAcaoCeo(out, seen, {
        cpf,
        ms,
        verbo: "cadastrou um veículo",
        chave: `vei:${v?.id || v?.placa || ""}`,
        nome: nomeDe(cpf, v?.cadastradoPorNome),
        detalhe: detalheAcaoCeo([
          `Hora ${horaSaoPauloCeo(ms)}`,
          v?.placa ? `Placa ${v.placa}` : "",
          v?.tipo ? `Tipo ${v.tipo}` : "",
          modelo ? `Modelo ${modelo}` : "",
        ]),
      });
    });

    lerListaLeveCeo("dk_locacoes_cadastro").forEach((loc) => {
      const cliente = String(loc?.nome || "").trim();
      const placa = String(loc?.placa || "").trim();
      const protocolo = String(loc?.numeroContrato || "").trim();
      const cpfCli = loc?.cpf ? `CPF ${fmtCpfCeoOp(loc.cpf)}` : "";
      const base = [
        cliente ? `Cliente ${cliente}` : "",
        cpfCli,
        placa ? `Placa ${placa}` : "",
        protocolo ? `Protocolo ${protocolo}` : "",
      ];

      const msCad = msAcaoCeo(loc?.createdAt);
      const cpfCad = cabe(loc?.cadastradoPorCpf, msCad);
      if (cpfCad) {
        pushAcaoCeo(out, seen, {
          cpf: cpfCad,
          ms: msCad,
          verbo: "cadastrou uma locação",
          chave: `loc:${protocolo}`,
          nome: nomeDe(cpfCad, loc?.cadastradoPorNome),
          detalhe: detalheAcaoCeo([
            `Hora ${horaSaoPauloCeo(msCad)}`,
            ...base,
            loc?.plano ? `Plano ${loc.plano}` : "",
            loc?.inicio ? `Início ${loc.inicio}` : "",
          ]),
        });
      }

      const msFim = msAcaoCeo(loc?.portalLocacaoFinalizadoEmMs);
      const cpfFim = cabe(loc?.portalLocacaoFinalizadoPorCpf, msFim);
      if (cpfFim) {
        pushAcaoCeo(out, seen, {
          cpf: cpfFim,
          ms: msFim,
          verbo: "finalizou uma locação",
          chave: `fim:${protocolo}`,
          nome: nomeDe(cpfFim, loc?.portalLocacaoFinalizadoPorNome),
          detalhe: detalheAcaoCeo([
            `Hora ${horaSaoPauloCeo(msFim)}`,
            ...base,
            loc?.fim ? `Fim ${loc.fim}` : "",
          ]),
        });
      }

      const msCan = msAcaoCeo(loc?.portalLocacaoCanceladoEmMs);
      const cpfCan = cabe(loc?.portalLocacaoCanceladoPorCpf, msCan);
      if (cpfCan) {
        pushAcaoCeo(out, seen, {
          cpf: cpfCan,
          ms: msCan,
          verbo: "cancelou uma locação",
          chave: `can:${protocolo}`,
          nome: nomeDe(cpfCan, loc?.portalLocacaoCanceladoPorNome),
          detalhe: detalheAcaoCeo([`Hora ${horaSaoPauloCeo(msCan)}`, ...base]),
        });
      }

      const listas = [
        ["portalLancamentosAluguel", ""],
        ["portalLancamentosCaucao", "lançou uma caução"],
        ["portalMultasTransito", "lançou uma multa"],
        ["portalManutencoesRegistro", "lançou uma manutenção"],
      ];
      listas.forEach(([campo, verboFixo]) => {
        const arr = Array.isArray(loc?.[campo]) ? loc[campo] : [];
        arr.forEach((p, idx) => {
          const ms = msAcaoCeo(p?.createdAt);
          const cpf = cabe(p?.registradoPorCpf, ms);
          if (!cpf) return;
          const verbo = verboFixo || verboAcaoLancamentoCeo(p);
          const valor = Number(p?.valor ?? p?.valorMulta ?? p?.valorManutencao);
          const dataMov = String(p?.data || p?.dataPagamento || p?.dataMulta || p?.dataManutencao || "").trim();
          const protLanc = String(p?.protocoloLancamento || p?.protocolo || "").trim();
          const cod = String(p?.cod || p?.codMulta || p?.codManutencao || "").trim();
          pushAcaoCeo(out, seen, {
            cpf,
            ms,
            verbo,
            chave: `${campo}:${protLanc || idx}:${protocolo}`,
            nome: nomeDe(cpf, p?.registradoPorNome),
            detalhe: detalheAcaoCeo([
              `Hora ${horaSaoPauloCeo(ms)}`,
              ...base,
              Number.isFinite(valor) && valor !== 0 ? `Valor ${brl(valor)}` : "",
              dataMov ? `Data ${dataMov}` : "",
              protLanc ? `Prot. lançamento ${protLanc}` : "",
              cod ? `Código ${cod}` : "",
              p?.descricao ? `Descrição ${p.descricao}` : "",
            ]),
          });
        });
      });
    });

    lerListaLeveCeo("dk_manutencoes_rapidas_v1").forEach((r) => {
      const ms = msAcaoCeo(r?.criadoEm || r?.createdAt);
      const cpf = cabe(r?.cadastradoPorCpf, ms);
      if (!cpf) return;
      const servicos = Array.isArray(r?.servicos)
        ? r.servicos
            .map((s) => (typeof s === "string" ? s : s?.nome || s?.label || ""))
            .filter(Boolean)
            .join(", ")
        : "";
      pushAcaoCeo(out, seen, {
        cpf,
        ms,
        verbo: "registrou uma manutenção rápida",
        chave: `mr:${r?.id || r?.os || ""}`,
        nome: nomeDe(cpf, r?.cadastradoPorNome),
        detalhe: detalheAcaoCeo([
          `Hora ${horaSaoPauloCeo(ms)}`,
          r?.placa ? `Placa ${r.placa}` : "",
          r?.os ? `OS ${r.os}` : "",
          Number(r?.valorPago) ? `Valor ${brl(r.valorPago)}` : "",
          servicos ? `Serviços ${servicos}` : "",
        ]),
      });
    });

    out.sort((a, b) => a.ms - b.ms || a.nome.localeCompare(b.nome, "pt-BR"));
    return out;
  }

  function renderPessoasPainelOperacionalCeo() {
    const box = document.getElementById("finCeoOpPessoas");
    if (!box) return;
    const pessoas = pessoasPainelOperacionalCeo();
    const vivos = new Set(pessoas.map((p) => p.cpf));
    [...ceoOpCpfs].forEach((cpf) => {
      if (!vivos.has(cpf)) ceoOpCpfs.delete(cpf);
    });
    if (!pessoas.length) {
      box.innerHTML = `<p class="subtext">Nenhuma pessoa cadastrada.</p>`;
      return;
    }
    box.innerHTML = pessoas
      .map((p) => {
        const on = ceoOpCpfs.has(p.cpf) ? " checked" : "";
        const extra = p.blocked ? " (bloqueada)" : "";
        return `<label class="fin-ceo-op-pessoa"><input type="checkbox" data-op-cpf="${esc(p.cpf)}"${on}><span>${esc(p.nome)}${esc(extra)}</span></label>`;
      })
      .join("");
  }

  function pintarAcoesPainelOperacionalCeo() {
    const hint = document.getElementById("finCeoOpHint");
    const lista = document.getElementById("finCeoOpLista");
    if (!lista) return;
    const dia = ymdCampoPainelOpCeo();
    const pessoas = pessoasPainelOperacionalCeo();
    const nomePorCpf = new Map(pessoas.map((p) => [p.cpf, p.nome]));
    if (!ceoOpCpfs.size || !dia) {
      if (hint) hint.textContent = "Marque pelo menos uma pessoa e escolha a data.";
      lista.innerHTML = "";
      return;
    }
    const acoes = coletarAcoesPainelOperacionalCeo(dia, ceoOpCpfs, nomePorCpf);
    const [y, m, d] = dia.split("-");
    const diaBr = d && m && y ? `${d}/${m}/${y}` : dia;
    if (hint) {
      hint.textContent = acoes.length
        ? `${acoes.length === 1 ? "1 ação" : `${acoes.length} ações`} em ${diaBr}.`
        : `Nenhuma ação com horário gravado em ${diaBr} para as pessoas marcadas.`;
    }
    lista.innerHTML = acoes
      .map((a) => {
        const hora = horaSaoPauloCeo(a.ms);
        return `<article class="fin-ceo-op-item"><p class="fin-ceo-op-item__acao"><span class="fin-ceo-op-item__hora">${esc(hora)}</span> — ${esc(a.nome)} ${esc(a.verbo)}</p><p class="fin-ceo-op-item__det">${esc(a.detalhe)}</p></article>`;
      })
      .join("");
  }

  function renderPainelOperacionalCeo() {
    const campo = document.getElementById("finCeoOpData");
    if (campo && !String(campo.value || "").trim()) campo.value = hojeBrCeoOp();
    bindCalendariosCeo(document.getElementById("finCeoPaneOperacional"));
    renderPessoasPainelOperacionalCeo();
    pintarAcoesPainelOperacionalCeo();
  }

  function marcarPessoasPainelOpCeo(ligar) {
    pessoasPainelOperacionalCeo().forEach((p) => {
      if (ligar) ceoOpCpfs.add(p.cpf);
      else ceoOpCpfs.delete(p.cpf);
    });
    renderPessoasPainelOperacionalCeo();
    pintarAcoesPainelOperacionalCeo();
  }

  function formatoVolumeCeo(n) {
    const v = Math.max(0, Number(n) || 0);
    if (v >= 1024 ** 3) return `${(v / 1024 ** 3).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} GB`;
    if (v >= 1024 ** 2) return `${(v / 1024 ** 2).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
    if (v >= 1024) return `${Math.round(v / 1024).toLocaleString("pt-BR")} KB`;
    return `${Math.round(v).toLocaleString("pt-BR")} B`;
  }

  function usdCeo(n) {
    return (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "USD" });
  }

  function textoUsoCustoCeo(item, uso) {
    const u = uso || {};
    if (item.id === "vercel") {
      return `${Number(u.vercelInvocacoes || 0).toLocaleString("pt-BR")} pedidos · ${formatoVolumeCeo(u.vercelBytes)} neste mês.`;
    }
    if (item.id === "supabase") {
      return `${Number(u.supabasePedidos || 0).toLocaleString("pt-BR")} pedidos · ${formatoVolumeCeo(u.supabaseBytes)} neste mês.`;
    }
    if (item.id === "redis") {
      const modo = item.modo === "gratis" ? "Ainda dentro da franquia grátis." : "Acima da franquia grátis: cobrança por comando e volume.";
      return `${Number(u.redisComandos || 0).toLocaleString("pt-BR")} comandos · ${formatoVolumeCeo(u.redisBytes)} em trânsito · ${formatoVolumeCeo(u.redisArmazenamento)} guardados. ${modo}`;
    }
    return "Plano do código. Cadastro, locação e manutenção passam pela Vercel, pelo Supabase e pelo Redis.";
  }

  function pintarCustosSistemaCeo(data) {
    const total = document.getElementById("finCeoCustosTotal");
    const cards = document.getElementById("finCeoCustosCards");
    const msg = document.getElementById("finCeoCustosMsg");
    if (!data || data.ok === false) {
      if (total) total.textContent = "Não foi possível ler os custos.";
      if (msg) msg.textContent = "Abra de novo com o login de administrador CEO.";
      return;
    }
    const mes = String(data.mes || "");
    const mesTxt = /^\d{4}-\d{2}$/.test(mes) ? `${mes.slice(5)}/${mes.slice(0, 4)}` : mes;
    if (total) total.textContent = `${brl(data.totalBrl)} neste mês ${mesTxt} · ${usdCeo(data.totalUsd)}`;
    if (cards) {
      const tabela = data.tabela || {};
      cards.innerHTML = (Array.isArray(data.itens) ? data.itens : [])
        .map((item) => {
          return `<article class="fin-ceo-custos-card"><span>${esc(item.nome)}</span><strong>${esc(brl(item.brl))}</strong><p>${esc(usdCeo(item.usd))} · plano ${esc(usdCeo(item.planoUsd))} · uso ${esc(usdCeo(item.usoUsd))}</p><p>${esc(textoUsoCustoCeo(item, data.uso))}</p><p>${esc(tabela[item.id] || "")}</p></article>`;
        })
        .join("");
    }
    const cambio = document.getElementById("finCeoCustosCambio");
    const pv = document.getElementById("finCeoCustosPlanoVercel");
    const ps = document.getElementById("finCeoCustosPlanoSupabase");
    const pg = document.getElementById("finCeoCustosPlanoGithub");
    const planos = data.planos || {};
    if (cambio && document.activeElement !== cambio) cambio.value = String(planos.cambioBrl ?? data.cambioBrl ?? "").replace(".", ",");
    if (pv && document.activeElement !== pv) pv.value = String(planos.planoVercelUsd ?? "");
    if (ps && document.activeElement !== ps) ps.value = String(planos.planoSupabaseUsd ?? "");
    if (pg && document.activeElement !== pg) pg.value = String(planos.planoGithubUsd ?? "");
    if (msg) {
      msg.textContent = data.atualizadoEm
        ? `Última passagem medida em ${data.atualizadoEm.slice(0, 16).replace("T", " ")}.`
        : "O contador começa na próxima gravação ou leitura da nuvem.";
    }
  }

  async function carregarCustosSistemaCeo() {
    const total = document.getElementById("finCeoCustosTotal");
    if (total) total.textContent = "A calcular…";
    const headers = typeof window.__DK_portalApiHeaders === "function" ? window.__DK_portalApiHeaders() : {};
    try {
      const res = await fetch("/api/dk-custos-sistema", { headers, cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      pintarCustosSistemaCeo(res.ok ? data : { ok: false });
    } catch {
      pintarCustosSistemaCeo({ ok: false });
    }
  }

  async function guardarPlanosCustosCeo(ev) {
    ev.preventDefault();
    const msg = document.getElementById("finCeoCustosMsg");
    if (msg) msg.textContent = "A guardar os planos…";
    const headers = typeof window.__DK_portalApiHeaders === "function" ? window.__DK_portalApiHeaders({ "Content-Type": "application/json" }) : { "Content-Type": "application/json" };
    const body = {
      cambioBrl: parseValor(document.getElementById("finCeoCustosCambio")?.value),
      planoVercelUsd: parseValor(document.getElementById("finCeoCustosPlanoVercel")?.value),
      planoSupabaseUsd: parseValor(document.getElementById("finCeoCustosPlanoSupabase")?.value),
      planoGithubUsd: parseValor(document.getElementById("finCeoCustosPlanoGithub")?.value),
    };
    try {
      const res = await fetch("/api/dk-custos-sistema", { method: "POST", headers, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      pintarCustosSistemaCeo(res.ok ? data : { ok: false });
      if (res.ok && msg) msg.textContent = "Planos guardados. O total usa estes valores mais o tráfego do mês.";
    } catch {
      pintarCustosSistemaCeo({ ok: false });
    }
  }

  function abrirPane(id) {
    if (isAtalhoLocadora() && id && id !== "despesas") id = "despesas";
    paneAberto = id || "";
    document.getElementById("finCeoFormPlaceholder")?.classList.toggle("hidden", Boolean(id));
    document.querySelectorAll(".fin-ceo-pane").forEach((p) => {
      p.classList.toggle("hidden", p.getAttribute("data-ceo-pane") !== id);
    });
    document.querySelectorAll("#finCeoModulosNav [data-ceo-mod]").forEach((b) => {
      const on = b.getAttribute("data-ceo-mod") === id;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-expanded", on ? "true" : "false");
    });
    if (id === "operacional") {
      renderPainelOperacionalCeo();
    }
    if (id === "dashboard") {
      bindMascarasCeo(document.getElementById("finCeoPaneDashboard"));
      renderDashboard();
    }
    if (id === "periodo") {
      bindMascarasCeo(document.getElementById("finCeoPanePeriodo"));
      bindCalendariosCeo(document.getElementById("finCeoPanePeriodo"));
      renderResumoPeriodoCeo();
    }
    if (id === "simulacao") {
      bindMascarasCeo(document.getElementById("finCeoPaneSimulacao"));
      bindCalendariosCeo(document.getElementById("finCeoPaneSimulacao"));
      renderResumoSimulacaoCeo();
    }
    if (id === "despesas") {
      ceoListaLimiteVisivel = CEO_LISTA_PAGINA;
      renderCadastroDespesas();
    }
    if (id === "grafico-despesas") renderGraficoDespesas();
    if (id === "rotatividade-financeira") renderRotatividadeFinanceira();
    if (id === "relatorio") renderRelatorio();
    if (id === "custos-sistema") void carregarCustosSistemaCeo();
    if (typeof window.__DK_portalAndroidSyncNavegacao === "function") window.__DK_portalAndroidSyncNavegacao();
  }

  function bindOnce() {
    if (bound) return;
    bound = true;

    document.querySelectorAll("#finCeoModulosNav [data-ceo-mod]").forEach((btn) => {
      btn.addEventListener("click", () => abrirPane(btn.getAttribute("data-ceo-mod") || ""));
    });
    document.getElementById("finCeoCustosPlanos")?.addEventListener("submit", (ev) => {
      void guardarPlanosCustosCeo(ev);
    });
    document.getElementById("finCeoCustosAtualizar")?.addEventListener("click", () => {
      void carregarCustosSistemaCeo();
    });
    document.getElementById("finCeoOpPessoas")?.addEventListener("change", (ev) => {
      const inp = ev.target?.closest?.("[data-op-cpf]");
      if (!inp) return;
      const cpf = String(inp.getAttribute("data-op-cpf") || "");
      if (inp.checked) ceoOpCpfs.add(cpf);
      else ceoOpCpfs.delete(cpf);
      pintarAcoesPainelOperacionalCeo();
    });
    document.getElementById("finCeoOpData")?.addEventListener("input", pintarAcoesPainelOperacionalCeo);
    document.getElementById("finCeoOpData")?.addEventListener("change", pintarAcoesPainelOperacionalCeo);
    document.getElementById("finCeoOpMarcarTodas")?.addEventListener("click", () => marcarPessoasPainelOpCeo(true));
    document.getElementById("finCeoOpDesmarcarTodas")?.addEventListener("click", () => marcarPessoasPainelOpCeo(false));
    document.getElementById("finCeoRotFinAtualizar")?.addEventListener("click", renderRotatividadeFinanceira);
    document.getElementById("finCeoRotFinMesInicio")?.addEventListener("change", renderRotatividadeFinanceira);
    document.getElementById("finCeoRotFinMesFim")?.addEventListener("change", renderRotatividadeFinanceira);

    document.getElementById("finCeoDashAnosFiltro")?.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-ceo-ano]");
      if (!btn) return;
      const ano = Number(btn.getAttribute("data-ceo-ano"));
      if (ano) toggleCeoDashAno(ano);
    });
    document.getElementById("finCeoSimAnosFiltro")?.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-ceo-ano]");
      if (!btn) return;
      const ano = Number(btn.getAttribute("data-ceo-ano"));
      if (ano) toggleCeoDashAno(ano);
    });

    document.getElementById("finCeoPeriodoAtualizarBtn")?.addEventListener("click", () => {
      renderResumoPeriodoCeo();
    });
    document.getElementById("finCeoPeriodoUnidFiltro")?.addEventListener("change", () => {
      renderGraficoPeriodoCeo();
    });
    ["finCeoPeriodoInicio", "finCeoPeriodoFim"].forEach((id) => {
      const inp = document.getElementById(id);
      if (!inp) return;
      inp.addEventListener("change", () => renderResumoPeriodoCeo());
      inp.addEventListener("blur", () => renderResumoPeriodoCeo());
    });

    document.getElementById("finCeoSimPeriodoAtualizarBtn")?.addEventListener("click", () => {
      renderResumoSimulacaoCeo();
    });
    document.getElementById("finCeoSimAtualizarBtn")?.addEventListener("click", () => {
      renderResumoSimulacaoCeo();
    });
    [
      "finCeoSimPeriodoInicio",
      "finCeoSimPeriodoFim",
      "finCeoSimCompraInicio",
      "finCeoSimCompraFim",
      "finCeoSimQtdMotos",
      "finCeoSimCrescQtd",
      "finCeoSimCrescMeses",
      "finCeoSimAporte",
      "finCeoSimPrestacao",
      "finCeoSimQtdPrest",
      "finCeoSimOciosidade",
    ].forEach((id) => {
      const inp = document.getElementById(id);
      if (!inp) return;
      inp.addEventListener("change", () => renderResumoSimulacaoCeo());
      inp.addEventListener("blur", () => renderResumoSimulacaoCeo());
    });

    const finaisInp = document.getElementById("finCeoDespCartaoFinais");
    if (finaisInp) {
      finaisInp.addEventListener("input", () => {
        finaisInp.value = onlyDigitsCeo(finaisInp.value).slice(0, 4);
        if (finaisInp.value.length === 4) {
          aplicarHistoricoCartaoPorFinais();
          memorizarFinaisCartao(finaisInp.value);
        }
      });
      finaisInp.addEventListener("blur", () => {
        memorizarFinaisCartao(finaisInp.value);
        aplicarHistoricoCartaoPorFinais();
        upsertCartaoFromForm({ silent: true });
      });
      finaisInp.addEventListener("change", () => {
        memorizarFinaisCartao(finaisInp.value);
        aplicarHistoricoCartaoPorFinais();
        upsertCartaoFromForm({ silent: true });
      });
    }
    const bancoInp = document.getElementById("finCeoDespCartaoBanco");
    if (bancoInp) {
      bancoInp.addEventListener("blur", () => {
        const b = normalizeBancoCartaoCeo(bancoInp.value);
        if (b) bancoInp.value = b;
        memorizarBancoCartao(b);
        upsertCartaoFromForm({ silent: true });
      });
      bancoInp.addEventListener("change", () => {
        const b = normalizeBancoCartaoCeo(bancoInp.value);
        if (b) bancoInp.value = b;
        memorizarBancoCartao(b);
        upsertCartaoFromForm({ silent: true });
      });
    }
    const docInp = document.getElementById("finCeoDespCartaoDoc");
    if (docInp) {
      docInp.addEventListener("input", () => formatarInputCartaoDocMask());
      docInp.addEventListener("blur", () => {
        formatarInputCartaoDocMask();
        const { titularDoc, titularLabel } = lerCamposCartaoForm();
        memorizarDocCartao({ digits: titularDoc, label: titularLabel });
        upsertCartaoFromForm({ silent: true });
      });
      docInp.addEventListener("change", () => {
        formatarInputCartaoDocMask();
        const { titularDoc, titularLabel } = lerCamposCartaoForm();
        memorizarDocCartao({ digits: titularDoc, label: titularLabel });
        upsertCartaoFromForm({ silent: true });
      });
    }

    document.getElementById("finCeoDespesasMostrarMais")?.addEventListener("click", () => {
      ceoListaLimiteVisivel += CEO_LISTA_PAGINA;
      renderListaDespesas();
    });
    document.getElementById("finCeoDespForm")?.addEventListener("submit", salvarDespesaForm);
    document.getElementById("finCeoDespConfirmSimBtn")?.addEventListener("click", confirmarDespesaModal);
    document.getElementById("finCeoDespConfirmNaoBtn")?.addEventListener("click", fecharModalConfirmDespesa);
    document.getElementById("finCeoDespDupSimBtn")?.addEventListener("click", confirmarDupDespesaModal);
    document.getElementById("finCeoDespDupNaoBtn")?.addEventListener("click", fecharModalDupDespesa);
    document
      .querySelectorAll("[data-fin-ceo-desp-dup-cancel]")
      .forEach((el) => el.addEventListener("click", fecharModalDupDespesa));
    document.getElementById("finCeoDespDupModal")?.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") fecharModalDupDespesa();
    });
    document.getElementById("finCeoDespExcluirModal")?.addEventListener("click", (ev) => {
      if (ev.target.closest("#finCeoDespExcluirSoEsteBtn")) {
        ev.preventDefault();
        confirmarExcluirDespesaModal("este");
        return;
      }
      if (ev.target.closest("#finCeoDespExcluirSerieBtn")) {
        ev.preventDefault();
        confirmarExcluirDespesaModal("serie");
      }
    });
    document.getElementById("finCeoDespExcluirNaoBtn")?.addEventListener("click", fecharModalExcluirDespesa);
    document
      .querySelectorAll("[data-fin-ceo-desp-excluir-cancel]")
      .forEach((el) => el.addEventListener("click", fecharModalExcluirDespesa));
    document.getElementById("finCeoDespExcluirModal")?.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") fecharModalExcluirDespesa();
    });
    document.getElementById("finCeoDespPagoSimBtn")?.addEventListener("click", confirmarPagoDespesaModal);
    document.getElementById("finCeoDespPagoNaoBtn")?.addEventListener("click", fecharModalConfirmPagoDespesa);
    document.getElementById("finCeoDespPagarTudoAtraso")?.addEventListener("click", abrirModalPagarTudoEmAtraso);
    document.getElementById("finCeoDespPagarAtrasoSimBtn")?.addEventListener("click", confirmarPagarTudoEmAtrasoModal);
    document.getElementById("finCeoDespPagarAtrasoNaoBtn")?.addEventListener("click", fecharModalPagarTudoEmAtraso);
    document
      .querySelectorAll("[data-fin-ceo-desp-pagar-atraso-cancel]")
      .forEach((el) => el.addEventListener("click", fecharModalPagarTudoEmAtraso));
    document.getElementById("finCeoDespPagarAtrasoModal")?.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") fecharModalPagarTudoEmAtraso();
    });
    document.getElementById("finCeoDespNuvemResultOkBtn")?.addEventListener("click", fecharModalResultadoNuvem);
    document
      .querySelectorAll("[data-fin-ceo-desp-nuvem-result-ok]")
      .forEach((el) => el.addEventListener("click", fecharModalResultadoNuvem));
    document.getElementById("finCeoDespNuvemResultModal")?.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") fecharModalResultadoNuvem();
    });
    document
      .querySelectorAll("[data-fin-ceo-desp-pago-cancel]")
      .forEach((el) => el.addEventListener("click", fecharModalConfirmPagoDespesa));
    document.getElementById("finCeoDespPagoModal")?.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") fecharModalConfirmPagoDespesa();
    });
    document
      .querySelectorAll("[data-fin-ceo-desp-confirm-cancel]")
      .forEach((el) => el.addEventListener("click", fecharModalConfirmDespesa));
    document.getElementById("finCeoDespConfirmModal")?.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") fecharModalConfirmDespesa();
    });
    document.getElementById("finCeoDespLimpar")?.addEventListener("click", limparFormDespesa);
    document.getElementById("finCeoDespVerRelatorio")?.addEventListener("click", abrirRelatorioUltimoCadastro);
    document.getElementById("finCeoRelVerTodos")?.addEventListener("click", () => {
      limparFiltrosRelatorio();
    });
    document.getElementById("finCeoRelForm")?.addEventListener("submit", aplicarRelatorio);
    document.getElementById("finCeoRelLimpar")?.addEventListener("click", limparFiltrosRelatorio);
    document.getElementById("finCeoRelCat")?.addEventListener("change", renderRelatorioTipoSelect);
    document.querySelectorAll('#finCeoPaneRelatorio input[name="finCeoRelModo"]').forEach((inp) => {
      inp.addEventListener("change", () => {
        if (paneAberto !== "relatorio") return;
        atualizarHintModoRelatorio();
        resetCeoRelExcelFiltros();
        aplicarOrdemPadraoModoRelatorio();
        aplicarRelatorio();
      });
    });
    document.getElementById("finCeoRelBusca")?.addEventListener("input", () => {
      if (paneAberto === "relatorio") {
        resetCeoRelExcelFiltros();
        aplicarRelatorio();
      }
    });
    document.getElementById("finCeoDespCategoria")?.addEventListener("change", () => {
      toggleCategoriaDespesaUi();
    });
    document.getElementById("finCeoDespTipoParticular")?.addEventListener("change", () => {
      toggleTipoParticularUi();
    });

    document.getElementById("finCeoDespesasBody")?.addEventListener("click", (ev) => {
      const btnPago = ev.target.closest("[data-ceo-desp-marcar-pago]");
      if (btnPago) {
        const tr = btnPago.closest("tr[data-ceo-desp-id]");
        const id = tr?.getAttribute("data-ceo-desp-id");
        const pag = Number(tr?.getAttribute("data-ceo-pag")) || 1;
        const linhasAll = coletarLinhasExcelListaDespesas();
        const row = linhasAll.find((r) => String(r._d?.id) === String(id) && r._p?.numero === pag);
        if (bloquearEscritaFinanceiroCeo()) return;
        if (row && row.situacao !== "PAGO") abrirModalConfirmPagoDespesa(row);
        return;
      }
      const btnExcluir = ev.target.closest(".fin-ceo-desp-excluir");
      if (btnExcluir) {
        if (!isSessaoTitularCeoCpf()) {
          const fb = document.getElementById("finCeoDespFeedback");
          if (fb) fb.textContent = "Só o administrador CEO pode excluir um lançamento já gravado.";
          return;
        }
        const id = btnExcluir.getAttribute("data-id");
        const pag = Number(btnExcluir.getAttribute("data-pag")) || 1;
        if (id) abrirModalExcluirDespesa(id, pag);
        return;
      }
      const btnEvento = ev.target.closest(".fin-ceo-desp-editar-evento");
      if (btnEvento) {
        const id = btnEvento.getAttribute("data-id");
        const pag = Number(btnEvento.getAttribute("data-pag")) || 1;
        if (id) iniciarEdicaoDespesa(id, pag, "single");
        return;
      }
      const btnFuturo = ev.target.closest(".fin-ceo-desp-editar-futuro");
      if (btnFuturo) {
        const id = btnFuturo.getAttribute("data-id");
        const pag = Number(btnFuturo.getAttribute("data-pag")) || 1;
        if (id) iniciarEdicaoDespesa(id, pag, "future");
      }
    });
  }

  window.__DK_financeiroCeoRefreshReceita = function __DK_financeiroCeoRefreshReceita() {
    if (paneAberto === "dashboard") renderDashboard();
  };

  window.__DK_financeiroCeoRefreshDespesas = function __DK_financeiroCeoRefreshDespesas() {
    if (paneAberto === "despesas") renderCadastroDespesas();
  };

  function invalidarCacheFinanceiroCeo() {
    if (typeof window.__DK_invalidateCadastroParseCache !== "function") return;
    try {
      window.__DK_invalidateCadastroParseCache("dk_manutencoes_rapidas_v1");
      window.__DK_invalidateCadastroParseCache("dk_financeiro_ceo_despesas_v1");
      window.__DK_invalidateCadastroParseCache("dk_financeiro_ceo_situacao_pag_v1");
    } catch {
      /* ignore */
    }
  }

  async function sincronizarFinanceiroCeoAbrir() {
    if (typeof window.__DK_portalPullFinanceiroCeo === "function") {
      await window.__DK_portalPullFinanceiroCeo().catch(() => {});
    }
    if (typeof window.__DK_portalPullManutencoesRapidas === "function") {
      await window.__DK_portalPullManutencoesRapidas().catch(() => {});
    }
    if (typeof window.__DK_markLocalDataAuthority === "function") {
      try {
        window.__DK_markLocalDataAuthority();
      } catch {
        /* ignore */
      }
    }
    if (typeof window.__DK_pullCloudSnapshotSilentMerge === "function") {
      void window.__DK_pullCloudSnapshotSilentMerge({ force: true, bypassLocalAuthority: true }).catch(() => {});
    }
    invalidarCacheFinanceiroCeo();
  }

  window.__DK_financeiroCeoOnShow = function __DK_financeiroCeoOnShow() {
    bindOnce();
    migrarFontesLegadoParaCartoes();
    aplicarChromeAtalhoLocadora(false);
    panel.classList.remove("hidden");
    if (typeof window.__DK_portalAndroidSomenteLeitura === "function" && window.__DK_portalAndroidSomenteLeitura()) {
      window.__DK_financeiroCeoReset();
      if (typeof window.__DK_portalAndroidSyncNavegacao === "function") window.__DK_portalAndroidSyncNavegacao();
      return;
    }
    abrirPane("dashboard");
    void sincronizarFinanceiroCeoAbrir().then(() => {
      renderDashboard();
    });
  };

  window.__DK_financeiroCeoAbrirAtalhoLocadora = function __DK_financeiroCeoAbrirAtalhoLocadora() {
    bindOnce();
    migrarFontesLegadoParaCartoes();
    aplicarChromeAtalhoLocadora(true);
    panel.classList.remove("hidden");
    if (typeof window.__DK_portalAndroidSomenteLeitura === "function" && window.__DK_portalAndroidSomenteLeitura()) {
      if (typeof window.__DK_portalAndroidSyncNavegacao === "function") window.__DK_portalAndroidSyncNavegacao();
      return;
    }
    abrirPane("despesas");
    void sincronizarFinanceiroCeoAbrir().then(() => {
      renderCadastroDespesas();
    });
  };

  window.__DK_financeiroCeoLimparAtalhoLocadora = function __DK_financeiroCeoLimparAtalhoLocadora() {
    aplicarChromeAtalhoLocadora(false);
  };

  window.__DK_financeiroCeoFecharPainel = function __DK_financeiroCeoFecharPainel() {
    window.__DK_financeiroCeoReset();
    if (typeof window.__DK_portalAndroidSyncNavegacao === "function") window.__DK_portalAndroidSyncNavegacao();
  };

  window.__DK_financeiroCeoReset = function __DK_financeiroCeoReset() {
    aplicarChromeAtalhoLocadora(false);
    paneAberto = "";
    document.getElementById("finCeoFormPlaceholder")?.classList.remove("hidden");
    document.querySelectorAll(".fin-ceo-pane").forEach((p) => p.classList.add("hidden"));
    document.querySelectorAll("#finCeoModulosNav [data-ceo-mod]").forEach((b) => {
      b.classList.remove("is-active");
      b.setAttribute("aria-expanded", "false");
    });
  };

  window.__DK_portalPullFinanceiroCeo = pullFinanceiroCeoDaNuvem;
  window.__DK_portalPushFinanceiroCeo = pushFinanceiroCeoParaNuvem;

  window.__DK_mergeFinanceiroCeoCartoes = function mergeFinanceiroCeoCartoes(localArr, cloudArr) {
    const map = new Map();
    [...(cloudArr || []), ...(localArr || [])].forEach((raw) => {
      const c = normalizeCartao(raw);
      if (!c.label && !c.finais) return;
      const prev = map.get(c.id);
      map.set(c.id, prev ? { ...prev, ...c, label: c.label || prev.label } : c);
    });
    return Array.from(map.values());
  };

  window.__DK_mergeFinanceiroCeoFontes = window.__DK_mergeFinanceiroCeoCartoes;

  window.__DK_mergeFinanceiroCeoDespesas = function mergeFinanceiroCeoDespesas(localArr, cloudArr) {
    const score = (x) => Number(x?.updatedAt || 0) || Date.parse(x?.cadastradoEm || 0) || 0;
    const map = new Map();
    const add = (raw) => {
      const d = normalizeDespesa(raw);
      const prev = map.get(d.id);
      if (!prev) {
        map.set(d.id, d);
        return;
      }
      const se = score(prev);
      const sr = score(d);
      const newer = sr > se ? { ...prev, ...d } : se > sr ? { ...d, ...prev } : prev.ceoAutoridade ? prev : { ...prev, ...d };
      const excluidos = [...new Set([...(prev.pagamentosExcluidos || []), ...(d.pagamentosExcluidos || [])])];
      map.set(d.id, {
        ...newer,
        pagamentosExcluidos: excluidos,
        deleted: prev.deleted === true || d.deleted === true,
        ceoAutoridade: prev.ceoAutoridade === true || d.ceoAutoridade === true,
      });
    };
    (Array.isArray(cloudArr) ? cloudArr : []).forEach(add);
    (Array.isArray(localArr) ? localArr : []).forEach(add);
    return Array.from(map.values());
  };

  window.__DK_mergeFinanceiroCeoSituacaoPag = function mergeFinanceiroCeoSituacaoPag(localArr, cloudArr) {
    const score = (x) => Number(x?.updatedAt || 0) || Date.parse(x?.pagoEm || 0) || 0;
    const map = new Map();
    const add = (raw) => {
      if (!raw || typeof raw !== "object") return;
      const chave = String(raw.chave || "").trim();
      if (!chave) return;
      const prev = map.get(chave);
      if (!prev) {
        map.set(chave, { ...raw, chave });
        return;
      }
      const se = score(prev);
      const sr = score(raw);
      let winner = sr > se ? raw : prev;
      if (se === sr) {
        const pago = prev.situacao === "PAGO" || raw.situacao === "PAGO";
        winner = { ...winner, situacao: pago ? "PAGO" : "A_PAGAR" };
      }
      const pagoEm = [prev.pagoEm, raw.pagoEm].filter(Boolean).sort().slice(-1)[0] || winner.pagoEm || "";
      map.set(chave, { ...winner, chave, pagoEm });
    };
    (Array.isArray(localArr) ? localArr : []).forEach(add);
    (Array.isArray(cloudArr) ? cloudArr : []).forEach(add);
    return Array.from(map.values());
  };

  window.__DK_finCeoReceitaCalc = {
    PROTOCOLO_TESTE_CEO,
    locacaoExcluidaReceitaCeo,
    valorSemanalContrato,
    diasNoMes,
    receitaSemanalLocadora,
    receitaSemanalParaMensal,
    receitaPrevistaLocadora,
    receitaManutencaoMes,
    receitaPrevistaCentroAutomotivo,
    receitaPrevistaConstrutora,
    calcReceitasPorUnidade,
    classificarPlanoAtivoCeo,
    resumoPlanosAtivosCeo,
    valoresContratoSplitCeo,
  };

  /** Recarga F5: portal-locadora-ui pode abrir a view antes deste script — ligar botões e painel. */
  function finCeoReconciliarSeVisivelAposBoot() {
    const view = document.getElementById("view-financeiro-ceo");
    if (!view?.classList.contains("view--active")) return;
    if (panel.classList.contains("hidden")) return;
    window.__DK_financeiroCeoOnShow();
  }
  finCeoReconciliarSeVisivelAposBoot();
})();

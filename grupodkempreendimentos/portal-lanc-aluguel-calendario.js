/**
 * Calendário anual de pagamentos — Lançamento de aluguel (modelo Excel).
 * Depende de funções globais do portal (loadCadastro, parseBrDate, currencyBRL, etc.).
 */
(function () {
  "use strict";

  const MESES_ABREV = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const DOW = ["D", "S", "T", "Q", "Q", "S", "S"];

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function isoFromParts(y, m, d) {
    return `${y}-${pad2(m + 1)}-${pad2(d)}`;
  }

  function brFromIso(iso) {
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return "";
    return `${m[3]}/${m[2]}/${m[1]}`;
  }

  function parseVal(raw) {
    if (typeof parseCurrencyBR === "function") return Number(parseCurrencyBR(String(raw || ""))) || 0;
    const n = Number(
      String(raw || "")
        .replace(/[R$\s.]/g, "")
        .replace(",", ".")
    );
    return Number.isFinite(n) ? n : 0;
  }

  function fmtVal(n) {
    if (typeof currencyBRL === "function") return currencyBRL(Number(n) || 0);
    return (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }

  function anosDisponiveis() {
    const anos = [2025, 2026];
    const y = new Date().getFullYear();
    const m = new Date().getMonth();
    if (y >= 2027 || (y === 2026 && m >= 10)) anos.push(2027);
    return anos;
  }

  function agruparPagamentosPorDataIso(arr, ano) {
    const map = new Map();
    for (const x of arr || []) {
      if (String(x?.tipoMovimento || "").toUpperCase() === "DEVOLUCAO_INVESTIMENTO") continue;
      const valor = Number(x.valor || 0);
      if (!(valor > 0)) continue;
      const dt = typeof parseBrDate === "function" ? parseBrDate(String(x.data || "").trim()) : null;
      if (!dt || Number.isNaN(dt.getTime()) || dt.getFullYear() !== ano) continue;
      const iso = isoFromParts(dt.getFullYear(), dt.getMonth(), dt.getDate());
      map.set(iso, (map.get(iso) || 0) + valor);
    }
    return map;
  }

  function semanaTotalLinha(tr) {
    let s = 0;
    tr.querySelectorAll(".portal-lanc-cal-val").forEach((inp) => {
      s += parseVal(inp.value);
    });
    const out = tr.querySelector(".portal-lanc-cal-week-sum");
    if (out) out.textContent = s > 0 ? fmtVal(s) : "0";
  }

  function atualizarTotaisMes(mesEl) {
    mesEl.querySelectorAll(".portal-lanc-cal-week").forEach((tr) => semanaTotalLinha(tr));
  }

  function buildMesHtml(ano, mesIdx, mapa, diaPagCol) {
    const colPag = Number.isFinite(Number(diaPagCol)) ? Number(diaPagCol) : 3;
    const titulo = `${MESES_ABREV[mesIdx]}/${String(ano).slice(-2)}`;
    const lastDay = new Date(ano, mesIdx + 1, 0).getDate();
    const weeks = [];
    let week = new Array(7).fill(null);
    for (let d = 1; d <= lastDay; d++) {
      const dow = new Date(ano, mesIdx, d).getDay();
      week[dow] = d;
      if (dow === 6 || d === lastDay) {
        weeks.push(week);
        week = new Array(7).fill(null);
      }
    }
    if (week.some((x) => x !== null)) weeks.push(week);

    let html = `<section class="portal-lanc-cal-mes" data-mes="${mesIdx}"><h4 class="portal-lanc-cal-mes__title">${titulo}</h4>`;
    html += `<table class="portal-lanc-cal-grid" aria-label="Calendário ${titulo}"><thead><tr>`;
    for (let col = 0; col < 7; col++) {
      const cls = col === colPag ? " portal-lanc-cal-dow--pagamento" : "";
      html += `<th class="portal-lanc-cal-dow${cls}">${DOW[col]}</th>`;
    }
    html += `<th class="portal-lanc-cal-dow portal-lanc-cal-dow--total">TOTAL<br>SEMANA</th></tr></thead><tbody>`;

    for (const wk of weeks) {
      html += `<tr class="portal-lanc-cal-week">`;
      for (let col = 0; col < 7; col++) {
        const dNum = wk[col];
        if (!dNum) {
          html += `<td class="portal-lanc-cal-empty"></td>`;
          continue;
        }
        const iso = isoFromParts(ano, mesIdx, dNum);
        const isDiaPag = col === colPag;
        const val = mapa.get(iso) || 0;
        const valStr = val > 0 ? fmtVal(val) : "";
        html += `<td class="portal-lanc-cal-day" data-iso="${iso}">`;
        html += `<div class="portal-lanc-cal-day-num">${dNum}</div>`;
        html += `<input type="text" class="portal-lanc-cal-val${isDiaPag ? " portal-lanc-cal-val--dia-pagamento" : ""}" data-iso="${iso}" inputmode="decimal" autocomplete="off" value="${valStr.replace(/"/g, "&quot;")}" aria-label="Pagamento ${brFromIso(iso)}">`;
        html += `</td>`;
      }
      html += `<td class="portal-lanc-cal-week-total"><span class="portal-lanc-cal-week-sum">0</span></td></tr>`;
    }
    html += `</tbody></table></section>`;
    return html;
  }

  function buildAnoHtml(ano, mapa, diaPagCol) {
    let html = `<div class="portal-lanc-cal-ano" data-ano="${ano}">`;
    for (let m = 0; m < 12; m++) html += buildMesHtml(ano, m, mapa, diaPagCol);
    html += `</div>`;
    return html;
  }

  function listarInputsCalendario(root) {
    return Array.from(root.querySelectorAll(".portal-lanc-cal-val"));
  }

  function dowFromIso(iso) {
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return -1;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay();
  }

  function encontrarCelulaVizinha(root, inp, dir) {
    const all = listarInputsCalendario(root);
    const idx = all.indexOf(inp);
    if (idx < 0) return null;
    if (dir === "left") return all[idx - 1] || null;
    if (dir === "right") return all[idx + 1] || null;
    const iso = inp.getAttribute("data-iso") || "";
    const dow = dowFromIso(iso);
    if (dow < 0) return null;
    const mesmaCol = all.filter((el) => dowFromIso(el.getAttribute("data-iso")) === dow);
    const colIdx = mesmaCol.indexOf(inp);
    if (colIdx < 0) return null;
    if (dir === "up" || dir === "enter-up") return mesmaCol[colIdx - 1] || null;
    if (dir === "down" || dir === "enter") return mesmaCol[colIdx + 1] || null;
    return null;
  }

  function focarCelula(el) {
    if (!el) return;
    try {
      el.focus();
      el.select();
    } catch {
      try {
        el.focus();
      } catch {
        /* ignore */
      }
    }
  }

  function formatarCelula(inp) {
    const v = parseVal(inp.value);
    inp.value = v > 0 ? fmtVal(v) : "";
    const tr = inp.closest(".portal-lanc-cal-week");
    if (tr) semanaTotalLinha(tr);
    return v;
  }

  const gravandoPorIso = new Set();

  function direcaoTeclaCalendario(e) {
    const key = String(e.key || "");
    const code = Number(e.keyCode || e.which || 0);
    if (key === "Enter" || code === 13) return e.shiftKey ? "enter-up" : "enter";
    if (key === "ArrowDown" || code === 40) return "down";
    if (key === "ArrowUp" || code === 38) return "up";
    if (key === "ArrowLeft" || code === 37) return "left";
    if (key === "ArrowRight" || code === 39) return "right";
    return "";
  }

  async function gravarCelulaCalendario(inp, opts) {
    const silent = Boolean(opts && opts.silent);
    const ctx = readLancAluguelCalCtx();
    const msg = document.getElementById("portalLancAluguelCalMsg");
    if (!ctx?.cpfDigits || !ctx?.proto) {
      if (!silent && msg) msg.textContent = "Confirme CPF e protocolo antes de gravar.";
      return { ok: false };
    }
    const iso = inp.getAttribute("data-iso");
    if (!iso) return { ok: false };
    if (gravandoPorIso.has(iso)) return { ok: true, skipped: true, pending: true };
    const desired = formatarCelula(inp);
    const fn = window.__DK_persistPortalLancAluguelCalendarioCelula;
    if (typeof fn !== "function") {
      if (!silent && msg) msg.textContent = "Função de gravação indisponível. Actualize o APP.";
      return { ok: false };
    }
    if (
      window.DK_MODO_LOCAL === true &&
      typeof window.__DK_servidorLocalEstaDown === "function" &&
      window.__DK_servidorLocalEstaDown()
    ) {
      if (typeof window.__DK_avisoServidorObrigatorio === "function") {
        window.__DK_avisoServidorObrigatorio();
      } else if (!silent && msg) {
        msg.textContent = "Sem ligação ao servidor. Nada foi guardado.";
      }
      return { ok: false, servidor: false };
    }
    gravandoPorIso.add(iso);
    let res = null;
    try {
      res = await fn(ctx.cpfDigits, ctx.proto, iso, desired);
    } catch (err) {
      res = { ok: false, msg: String(err && err.message ? err.message : err || "erro") };
    } finally {
      gravandoPorIso.delete(iso);
    }
    if (res?.reduzido) {
      const cur = Number(res.current) || 0;
      inp.value = cur > 0 ? fmtVal(cur) : "";
      const tr = inp.closest(".portal-lanc-cal-week");
      if (tr) semanaTotalLinha(tr);
      if (!silent && msg) msg.textContent = res.msg || "Não é possível reduzir o valor nesta célula.";
      return res;
    }
    if (!res?.ok) {
      if (!silent && msg) {
        msg.textContent = res?.msg || "Não foi possível gravar no servidor.";
      }
      return res || { ok: false };
    }
    if (res.skipped) {
      if (!silent && msg) msg.textContent = "";
      return res;
    }
    if (typeof window.__DK_refreshOperacaoLancAluguelAposPagamento === "function") {
      window.__DK_refreshOperacaoLancAluguelAposPagamento();
    }
    let notify = null;
    if (res.entry && typeof window.__DK_notificarClientePagamentoCalendario === "function") {
      try {
        notify = await window.__DK_notificarClientePagamentoCalendario(
          ctx.cpfDigits,
          ctx.proto,
          res.loc,
          res.entry
        );
      } catch {
        notify = { ok: false };
      }
    }
    if (!silent && msg) {
      if (res.supabasePendente && res.msg) {
        msg.textContent = res.msg;
      } else if (notify && notify.ok === false) {
        msg.textContent =
          notify.msg ||
          `Pagamento de ${brFromIso(iso)} guardado, mas o aviso ao cliente não foi confirmado.`;
      } else {
        msg.textContent = `Pagamento de ${brFromIso(iso)} guardado (${fmtVal(desired)}).`;
      }
    }
    return res;
  }

  /**
   * Excel: primeiro move o cursor; a gravação segue em paralelo.
   * Assim Enter/setas nunca ficam presos à espera do servidor.
   */
  function gravarEMoverCelula(inp, dir) {
    if (!inp) return;
    const root =
      inp.closest(".portal-lanc-cal-ano") || document.getElementById("portalLancAluguelCalCorpo");
    formatarCelula(inp);
    const next = root ? encontrarCelulaVizinha(root, inp, dir) : null;
    if (next) {
      /* focus no mesmo tick do keydown — WebView/Edge respeitam melhor. */
      try {
        next.focus({ preventScroll: false });
        next.select();
      } catch {
        focarCelula(next);
      }
    }
    void gravarCelulaCalendario(inp, { silent: false });
  }

  function onCalendarioKeydownCapture(e) {
    const t = e.target;
    if (!t || !t.classList || !t.classList.contains("portal-lanc-cal-val")) return;
    const modal = document.getElementById("portalLancAluguelCalModal");
    if (!modal || modal.classList.contains("hidden")) return;
    const dir = direcaoTeclaCalendario(e);
    if (!dir) return;
    e.preventDefault();
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
    gravarEMoverCelula(t, dir);
  }

  function bindCalendarioInputs(root) {
    root.querySelectorAll(".portal-lanc-cal-val").forEach((inp) => {
      inp.addEventListener("input", () => {
        const tr = inp.closest(".portal-lanc-cal-week");
        if (tr) semanaTotalLinha(tr);
      });
      inp.addEventListener("blur", () => {
        const v = parseVal(inp.value);
        inp.value = v > 0 ? fmtVal(v) : "";
        const tr = inp.closest(".portal-lanc-cal-week");
        if (tr) semanaTotalLinha(tr);
      });
    });
    root.querySelectorAll(".portal-lanc-cal-mes").forEach((mesEl) => atualizarTotaisMes(mesEl));
  }

  function coletarCelulasAno(root) {
    const out = new Map();
    root.querySelectorAll(".portal-lanc-cal-val").forEach((inp) => {
      const iso = inp.getAttribute("data-iso");
      if (!iso) return;
      out.set(iso, parseVal(inp.value));
    });
    return out;
  }

  function readLancAluguelCalCtx() {
    if (typeof window.__DK_portalLancAluguelCalCtx === "function") {
      const ctx = window.__DK_portalLancAluguelCalCtx();
      if (String(ctx?.cpfDigits || "").length === 11 && ctx?.proto) return ctx;
    }
    if (typeof window.__DK_operacaoLancAluguelProtocoloAtual === "function") {
      const { nc, cpf } = window.__DK_operacaoLancAluguelProtocoloAtual();
      if (cpf.length === 11 && nc) {
        return { cpfDigits: cpf, proto: nc, diaPagamentoCol: 3, diaPagamentoLabel: "" };
      }
    }
    return null;
  }

  function abrirModalAnoPick() {
    const modal = document.getElementById("portalLancAluguelCalModal");
    const pick = document.getElementById("portalLancAluguelCalAnoPick");
    const corpo = document.getElementById("portalLancAluguelCalCorpo");
    const titulo = document.getElementById("portalLancAluguelCalTitulo");
    const msg = document.getElementById("operacaoLancAluguelInlineMsg");
    if (!modal || !pick || !corpo) return false;
    const ctx = readLancAluguelCalCtx();
    if (!ctx) return false;

    pick.replaceChildren();
    pick.classList.remove("hidden");
    corpo.classList.add("hidden");
    document.getElementById("portalLancAluguelCalVoltarAnosBtn")?.classList.add("hidden");
    corpo.replaceChildren();
    if (titulo) titulo.textContent = "Relatório de pagamentos — escolha o ano";

    for (const ano of anosDisponiveis()) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn-primary btn-secondary-outline portal-lanc-cal-ano-btn";
      btn.textContent = String(ano);
      btn.addEventListener("click", () => mostrarCalendarioAno(ano, ctx));
      pick.appendChild(btn);
    }

    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
    if (msg) msg.textContent = "";
    return true;
  }

  function mostrarCalendarioAno(ano, ctx) {
    const pick = document.getElementById("portalLancAluguelCalAnoPick");
    const corpo = document.getElementById("portalLancAluguelCalCorpo");
    const titulo = document.getElementById("portalLancAluguelCalTitulo");
    if (!corpo) return;
    const arr =
      typeof window.__DK_getPortalLancamentosAluguelContrato === "function"
        ? window.__DK_getPortalLancamentosAluguelContrato(ctx.cpfDigits, ctx.proto)
        : [];
    const mapa = agruparPagamentosPorDataIso(arr, ano);
    const colPag = Number.isFinite(Number(ctx.diaPagamentoCol)) ? Number(ctx.diaPagamentoCol) : 3;
    pick?.classList.add("hidden");
    corpo.classList.remove("hidden");
    document.getElementById("portalLancAluguelCalVoltarAnosBtn")?.classList.remove("hidden");
    corpo.innerHTML = buildAnoHtml(ano, mapa, colPag);
    corpo.dataset.ano = String(ano);
    corpo.dataset.diaPagCol = String(colPag);
    bindCalendarioInputs(corpo);
    const diaLbl = ctx.diaPagamentoLabel || "";
    if (titulo) {
      titulo.textContent = diaLbl
        ? `Relatório de pagamentos — ${ano} · dia ${diaLbl}`
        : `Relatório de pagamentos — ${ano}`;
    }
  }

  function fecharModal() {
    fecharConfirmAlteracoesCalendario();
    const modal = document.getElementById("portalLancAluguelCalModal");
    if (modal) {
      modal.classList.add("hidden");
      modal.setAttribute("aria-hidden", "true");
    }
  }

  function montarTextoConfirmacaoCalendario(ano, ctx, celulas) {
    const linhas = [];
    let total = 0;
    let n = 0;
    const isos = [...celulas.keys()].sort();
    for (const iso of isos) {
      const v = Number(celulas.get(iso)) || 0;
      if (v <= 0) continue;
      n += 1;
      total += v;
      linhas.push(`${brFromIso(iso)}  ${fmtVal(v)}`);
    }
    const proto = String(ctx?.proto || "").trim() || "—";
    const cab = `Confirma guardar as alterações do calendário ${ano}?\n\nProtocolo ${proto}\n${n} pagamento(s) · total ${fmtVal(total)}`;
    if (!linhas.length) {
      return `${cab}\n\nNenhum valor preenchido. Os lançamentos manuais deste ano serão removidos.`;
    }
    const extra = linhas.length > 14 ? `\n… e mais ${linhas.length - 14} dia(s)` : "";
    return `${cab}\n\n${linhas.slice(0, 14).join("\n")}${extra}`;
  }

  function fecharConfirmAlteracoesCalendario() {
    const wrap = document.getElementById("portalLancAluguelCalConfirm");
    if (!wrap) return;
    wrap.classList.add("hidden");
    wrap.setAttribute("aria-hidden", "true");
  }

  function askConfirmAlteracoesCalendario(texto) {
    const wrap = document.getElementById("portalLancAluguelCalConfirm");
    const p = document.getElementById("portalLancAluguelCalConfirmTexto");
    if (!wrap || !p) return Promise.resolve(window.confirm(texto));
    p.textContent = texto;
    wrap.classList.remove("hidden");
    wrap.setAttribute("aria-hidden", "false");
    document.getElementById("portalLancAluguelCalConfirmSimBtn")?.focus();
    return new Promise((resolve) => {
      const sim = document.getElementById("portalLancAluguelCalConfirmSimBtn");
      const nao = document.getElementById("portalLancAluguelCalConfirmNaoBtn");
      const close = (ok) => {
        fecharConfirmAlteracoesCalendario();
        sim?.removeEventListener("click", onSim);
        nao?.removeEventListener("click", onNao);
        resolve(ok);
      };
      const onSim = () => close(true);
      const onNao = () => close(false);
      sim?.addEventListener("click", onSim);
      nao?.addEventListener("click", onNao);
    });
  }

  async function executarSalvarCalendarioAno(ano, ctx, celulas) {
    const msg = document.getElementById("portalLancAluguelCalMsg");
    const btn = document.getElementById("portalLancAluguelCalSalvarBtn");
    const fn = window.__DK_persistPortalLancAluguelCalendarioAno;
    if (typeof fn !== "function") {
      if (msg) msg.textContent = "Função de gravação indisponível.";
      return;
    }
    if (btn) btn.disabled = true;
    const res = await fn(ctx.cpfDigits, ctx.proto, ano, celulas);
    if (!res?.ok) {
      if (msg) {
        msg.textContent = res?.msg
          ? res.msg
          : res?.stripped
            ? "Essas datas não ficaram gravadas (já tinham sido apagadas neste valor). Confirme de novo após actualizar a página."
            : "Não foi possível salvar no servidor. O lançamento não foi concluído. Tente de novo.";
      }
      if (btn) btn.disabled = false;
      return;
    }
    if (typeof window.__DK_refreshOperacaoLancAluguelAposPagamento === "function") {
      window.__DK_refreshOperacaoLancAluguelAposPagamento();
    }
    mostrarCalendarioAno(ano, ctx);
    const notify = res.notify;
    const added = Number(res.added) || 0;
    if (msg) {
      if (!added) {
        msg.textContent = `Nenhum valor novo em ${ano}: o calendário já estava igual aos lançamentos.`;
      } else if (notify?.ok && notify.count > 0) {
        msg.textContent =
          notify.msg || `Pagamentos de ${ano} guardados. Informação já enviada para o cliente.`;
      } else if (notify?.ok === false) {
        msg.textContent =
          notify.msg ||
          `Pagamentos de ${ano} guardados, mas o aviso ao cliente não foi confirmado na nuvem.`;
      } else {
        msg.textContent = `Pagamentos de ${ano} guardados.`;
      }
    }
    if (btn) btn.disabled = false;
  }

  async function salvarCalendarioAno() {
    const corpo = document.getElementById("portalLancAluguelCalCorpo");
    const confirmEl = document.getElementById("portalLancAluguelCalConfirm");
    if (!corpo || corpo.classList.contains("hidden")) return;
    if (confirmEl && !confirmEl.classList.contains("hidden")) return;
    const ano = Number(corpo.dataset.ano);
    if (!Number.isFinite(ano)) return;
    const ctx = readLancAluguelCalCtx();
    if (!ctx?.cpfDigits || !ctx?.proto) return;
    const celulas = coletarCelulasAno(corpo);
    const ok = await askConfirmAlteracoesCalendario(montarTextoConfirmacaoCalendario(ano, ctx, celulas));
    if (!ok) return;
    await executarSalvarCalendarioAno(ano, ctx, celulas);
  }

  function bindUi() {
    document.getElementById("operacaoLancAluguelLancBlocoBtn")?.addEventListener("click", () => {
      const msg = document.getElementById("operacaoLancAluguelInlineMsg");
      if (!abrirModalAnoPick() && msg) {
        msg.textContent = "Confirme CPF e protocolo antes de abrir o lançamento em bloco.";
      }
    });
    document.getElementById("portalLancAluguelCalFecharBtn")?.addEventListener("click", fecharModal);
    document.getElementById("portalLancAluguelCalVoltarAnosBtn")?.addEventListener("click", () => {
      fecharConfirmAlteracoesCalendario();
      document.getElementById("portalLancAluguelCalVoltarAnosBtn")?.classList.add("hidden");
      abrirModalAnoPick();
    });
    document.getElementById("portalLancAluguelCalSalvarBtn")?.addEventListener("click", salvarCalendarioAno);
    document.getElementById("portalLancAluguelCalModal")?.addEventListener("click", (e) => {
      if (e.target?.id === "portalLancAluguelCalModal" || e.target?.id === "portalLancAluguelCalModalBackdrop") {
        fecharModal();
      }
    });
    /* Captura no documento: Enter/setas funcionam mesmo com outros handlers a roubar o bubble. */
    if (!window.__DK_lancCalTecladoBound) {
      window.__DK_lancCalTecladoBound = true;
      document.addEventListener("keydown", onCalendarioKeydownCapture, true);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindUi);
  else bindUi();

  window.__DK_abrirLancAluguelCalendario = abrirModalAnoPick;
})();

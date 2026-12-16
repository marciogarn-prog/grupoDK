/**
 * Rede interna: o APP só opera com o almox (192.168.1.107).
 * Guardar = guardar no servidor. Sem ligação, nada fica só no PC.
 */
(function dkServidorObrigatorio(w) {
  if (w.DK_MODO_LOCAL !== true && w.__DK_SYNC_LOCAL_SERVER !== true) {
    try {
      if (localStorage.getItem("dk_modo_local") !== "1") return;
    } catch {
      return;
    }
  }

  var PING_MS = 8000;
  var FAIL_STREAK_DOWN = 2;
  var failStreak = 0;
  var down = false;
  var pingTimer = null;

  function setDown(next) {
    var wasDown = down;
    down = Boolean(next);
    w.__DK_SERVIDOR_LOCAL_DOWN = down;
    try {
      document.documentElement.classList.toggle("dk-servidor-local-down", down);
    } catch {
      /* ignore */
    }
    var bar = document.getElementById("dk-servidor-obrigatorio-bar");
    if (!bar) {
      try {
        bar = document.createElement("div");
        bar.id = "dk-servidor-obrigatorio-bar";
        bar.setAttribute("role", "alert");
        bar.style.cssText =
          "display:none;position:fixed;left:0;right:0;bottom:0;z-index:99999;padding:0.7rem 1rem;background:#7f1d1d;color:#fee2e2;font:600 0.95rem/1.35 system-ui,sans-serif;text-align:center;border-top:2px solid #fecaca;";
        document.body.appendChild(bar);
      } catch {
        bar = null;
      }
    }
    if (bar) {
      if (down) {
        bar.style.display = "block";
        bar.textContent =
          "Sem ligação ao servidor (192.168.1.107). Nada será guardado neste PC até a rede DK voltar.";
      } else {
        bar.style.display = "none";
        bar.textContent = "";
      }
    }
    /* Voltou a rede: alinhar o PC ao almox (fonte oficial). */
    if (wasDown && !down) {
      try {
        if (typeof w.__DK_hydrateCadastrosRedeInterna === "function") {
          void w.__DK_hydrateCadastrosRedeInterna({ silent: true, force: true });
        }
      } catch (eHyd) {
        /* ignore */
      }
    }
  }

  async function pingServidor() {
    var urls = [
      "http://192.168.1.107:3000/dk-versao.json?nocache=" + Date.now(),
      "/dk-versao.json?nocache=" + Date.now(),
      "/api/dk-cloud-snapshot?meta=1&nocache=" + Date.now(),
    ];
    for (var i = 0; i < urls.length; i += 1) {
      try {
        var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
        var t = setTimeout(function () {
          try {
            if (ctrl) ctrl.abort();
          } catch (eA) {}
        }, 4500);
        var r = await fetch(urls[i], {
          method: "GET",
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: ctrl ? ctrl.signal : undefined,
        });
        clearTimeout(t);
        if (r && r.ok) return true;
      } catch (e) {
        /* tenta próximo */
      }
    }
    return false;
  }

  async function refreshPing() {
    var ok = await pingServidor();
    if (ok) {
      failStreak = 0;
      if (down) setDown(false);
      return true;
    }
    failStreak += 1;
    if (failStreak >= FAIL_STREAK_DOWN) setDown(true);
    return false;
  }

  function avisoBloqueio(extra) {
    var txt =
      String(extra || "").trim() ||
      "Sem ligação ao servidor da rede interna. Nada foi guardado neste computador.";
    try {
      w.alert(txt);
    } catch (e) {
      console.warn("[DK servidor]", txt);
    }
  }

  /**
   * Gravação oficial: exige servidor UP, faz push e, se falhar, repõe o PC a partir do almox.
   */
  async function guardarNoServidorOuReverter(opts) {
    var silent = Boolean(opts && opts.silent);
    var okPing = await pingServidor();
    if (!okPing) {
      setDown(true);
      if (!silent) avisoBloqueio();
      try {
        if (typeof w.__DK_hydrateCadastrosRedeInterna === "function") {
          await w.__DK_hydrateCadastrosRedeInterna({ silent: true });
        }
      } catch (eH) {}
      return { ok: false, reason: "servidor_indisponivel" };
    }
    setDown(false);
    var push =
      typeof w.__DK_pushCadastrosRedeInterna === "function"
        ? w.__DK_pushCadastrosRedeInterna
        : null;
    if (!push) return { ok: false, reason: "push_indisponivel" };
    var r = null;
    try {
      r = await push({ force: true, silent: true, manual: true });
    } catch (e) {
      r = { ok: false, reason: String(e && e.message ? e.message : e) };
    }
    if (r && r.ok) return { ok: true, result: r };
    try {
      if (typeof w.__DK_hydrateCadastrosRedeInterna === "function") {
        await w.__DK_hydrateCadastrosRedeInterna({ silent: true });
      }
    } catch (e2) {}
    if (!silent) {
      avisoBloqueio(
        "O servidor não confirmou a gravação. Este PC foi alinhado de novo com o almox — nada ficou só aqui."
      );
    }
    return { ok: false, reason: (r && r.reason) || "servidor_recusou", result: r };
  }

  w.__DK_pingServidorLocal = pingServidor;
  w.__DK_servidorLocalEstaDown = function () {
    return down === true;
  };
  w.__DK_guardarNoServidorOuReverter = guardarNoServidorOuReverter;
  w.__DK_avisoServidorObrigatorio = avisoBloqueio;

  function boot() {
    void refreshPing();
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = setInterval(function () {
      void refreshPing();
    }, PING_MS);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})(window);

/**
 * Modo rede interna (servidor almoxarifado).
 * Ativado por ?dkModo=local ou localStorage dk_modo_local=1
 *
 * Regra do titular: o app roda 100% sem internet.
 * Toda comunicação (login, dados, actualização) transita SÓ pelo servidor local.
 * Máquinas NÃO falam com nuvem.
 */
(function (w) {
  try {
    var params = new URLSearchParams(String(w.location.search || ""));
    var q = String(params.get("dkModo") || "").toLowerCase();
    var stored = "";
    try {
      stored = String(w.localStorage.getItem("dk_modo_local") || "");
    } catch (e) {
      stored = "";
    }
    var ativo = q === "local" || q === "1" || stored === "1";
    if (!ativo) {
      w.DK_MODO_LOCAL = false;
      return;
    }
    w.DK_MODO_LOCAL = true;
    try {
      w.document.documentElement.classList.add("dk-modo-rede-interna");
      if (w.document.body) w.document.body.classList.add("dk-modo-rede-interna");
      else {
        w.document.addEventListener("DOMContentLoaded", function () {
          w.document.body.classList.add("dk-modo-rede-interna");
        });
      }
    } catch (eBody) {
      /* ignore */
    }
    /* Não descarregar fotos do site público (hero ~MB): o app de rede só usa a área da equipa. */
    try {
      function dkStripMarketingMedia(root) {
        var scope = root && root.querySelectorAll ? root : w.document;
        if (!scope || !scope.querySelectorAll) return;
        var nodes = [];
        if (root && root.nodeType === 1) {
          if (root.matches && (root.matches("#view-home img, #view-home source, .site-publico__hero img, .site-publico__hero source, .site-hero-lado img") || /view-home|site-publico/.test(String(root.id || "") + String(root.className || "")))) {
            if (root.tagName === "IMG" || root.tagName === "SOURCE") nodes.push(root);
          }
          if (root.querySelectorAll) {
            root.querySelectorAll("#view-home img, #view-home source, .site-publico__hero img, .site-publico__hero source, .site-hero-lado img, .site-publico img").forEach(function (el) {
              nodes.push(el);
            });
          }
        } else {
          scope.querySelectorAll("#view-home img, #view-home source, .site-publico__hero img, .site-publico__hero source, .site-hero-lado img").forEach(function (el) {
            nodes.push(el);
          });
        }
        nodes.forEach(function (el) {
          try {
            el.removeAttribute("srcset");
            el.removeAttribute("sizes");
            if (el.tagName === "IMG") {
              el.setAttribute("loading", "lazy");
              el.setAttribute("decoding", "async");
              el.setAttribute("fetchpriority", "low");
              if (el.getAttribute("src") && !/^data:/i.test(el.getAttribute("src"))) {
                el.setAttribute("data-dk-skipped-src", el.getAttribute("src"));
                el.removeAttribute("src");
              }
            } else if (el.tagName === "SOURCE") {
              if (el.getAttribute("srcset")) el.setAttribute("data-dk-skipped-srcset", el.getAttribute("srcset"));
              el.removeAttribute("srcset");
            }
          } catch (eStrip) {
            /* ignore */
          }
        });
      }
      var mo = new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          var m = muts[i];
          for (var j = 0; j < m.addedNodes.length; j++) {
            dkStripMarketingMedia(m.addedNodes[j]);
          }
        }
      });
      mo.observe(w.document.documentElement, { childList: true, subtree: true });
      w.document.addEventListener("DOMContentLoaded", function () {
        dkStripMarketingMedia(w.document);
        try {
          mo.disconnect();
        } catch (eMo) {
          /* ignore */
        }
      });
    } catch (eMedia) {
      /* ignore */
    }
    try {
      w.localStorage.setItem("dk_modo_local", "1");
    } catch (e2) {
      /* ignore */
    }
    var servidor =
      String(params.get("dkServidor") || "").trim() ||
      (function () {
        try {
          return String(w.localStorage.getItem("dk_servidor_local") || "").trim();
        } catch (e3) {
          return "";
        }
      })() ||
      "http://192.168.1.107:3000";
    w.DK_SERVIDOR_LOCAL = servidor.replace(/\/$/, "");
    try {
      w.localStorage.setItem("dk_servidor_local", w.DK_SERVIDOR_LOCAL);
    } catch (e4) {
      /* ignore */
    }

    function hostPermitido(hostname) {
      var h = String(hostname || "").toLowerCase();
      if (!h) return true;
      if (h === "192.168.1.107" || h === "localhost" || h === "127.0.0.1") return true;
      if (h.indexOf("dk-almoxarifado") >= 0) return true;
      try {
        var u = new URL(w.DK_SERVIDOR_LOCAL);
        if (h === String(u.hostname || "").toLowerCase()) return true;
      } catch (eH) {
        /* ignore */
      }
      return false;
    }

    function urlProibidaExterna(absUrl) {
      try {
        var u = new URL(absUrl, w.location.href);
        if (hostPermitido(u.hostname)) return false;
        var h = String(u.hostname || "").toLowerCase();
        if (
          h.indexOf("supabase.co") >= 0 ||
          h.indexOf("upstash.io") >= 0 ||
          h.indexOf("vercel.app") >= 0 ||
          h.indexOf("grupodkempreendimentos.com") >= 0 ||
          h.indexOf("googleapis.com") >= 0
        ) {
          return true;
        }
        /* Qualquer outro host fora da LAN = bloqueado no modo local */
        return true;
      } catch (eU) {
        return false;
      }
    }

    /* Gate de rede: fetch só para o servidor local (ou same-origin no almoxarifado). */
    try {
      var fetchNativo = w.fetch.bind(w);
      w.fetch = function dkFetchSomenteServidor(input, init) {
        var raw = "";
        if (typeof input === "string") raw = input;
        else if (input && typeof input.url === "string") raw = input.url;
        if (raw) {
          if (/^https?:\/\//i.test(raw) && urlProibidaExterna(raw)) {
            console.warn("[DK] Rede interna: bloqueado contacto externo →", raw);
            return Promise.reject(new TypeError("dk_rede_interna_sem_internet"));
          }
          /* APIs relativas continuam no servidor da página (192.168.1.107) */
        }
        return fetchNativo(input, init);
      };
    } catch (eFetch) {
      /* ignore */
    }

    /* Se abriu pelo site oficial fora do servidor, redireciona ao servidor local. */
    try {
      var host = String(w.location.hostname || "").toLowerCase();
      if (!hostPermitido(host) && /^https?:/i.test(w.DK_SERVIDOR_LOCAL)) {
        w.location.replace(w.DK_SERVIDOR_LOCAL + "/?dkModo=local#locadora/empresa");
        return;
      }
    } catch (e5) {
      /* ignore */
    }

    /* Não mostrar a home pública — ir direto à Área da equipa / login. */
    try {
      var hash = String(w.location.hash || "").toLowerCase();
      if (!hash || hash === "#" || hash === "#/" || hash.indexOf("#locadora") !== 0) {
        if (w.history && typeof w.history.replaceState === "function") {
          w.history.replaceState(null, "", w.location.pathname + w.location.search + "#locadora/empresa");
        } else {
          w.location.hash = "locadora/empresa";
        }
      }
    } catch (e6) {
      try {
        w.location.hash = "locadora/empresa";
      } catch (e7) {
        /* ignore */
      }
    }
    console.info("[DK] Modo rede interna: app ↔ servidor " + w.DK_SERVIDOR_LOCAL + " (sem internet/nuvem neste PC)");
  } catch (err) {
    w.DK_MODO_LOCAL = false;
  }
})(window);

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
    var path = String(w.location.pathname || "").toLowerCase();
    var isAppLocal = path.indexOf("app-local") >= 0;
    var ativo = q === "local" || q === "1" || stored === "1" || isAppLocal;
    if (!ativo) {
      w.DK_MODO_LOCAL = false;
      return;
    }
    w.DK_MODO_LOCAL = true;
    w.__DK_SYNC_LOCAL_SERVER = true;
    /* Sem terminal PG da nuvem: leituras só do snapshot do servidor local. */
    w.__DK_LOCACAO_PG = false;
    w.__DK_CLIENTES_PG = false;
    w.__DK_pullFromCloudOnScreenChange = function () {
      return Promise.resolve({ ok: true, skipped: true, reason: "modo_local_sem_download_nuvem" });
    };
    w.__DK_pullCloudSnapshotSilentMerge = function () {
      return Promise.resolve(null);
    };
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

    /* CSS imediato: zero imagens / home pública / marketing. */
    try {
      var st = w.document.createElement("style");
      st.id = "dk-modo-local-critical";
      st.textContent =
        "html.dk-modo-rede-interna #view-site," +
        "html.dk-modo-rede-interna #view-home," +
        "html.dk-modo-rede-interna [class*=\"site-publico\"]," +
        "html.dk-modo-rede-interna .site-publico__hero," +
        "html.dk-modo-rede-interna .site-hero-lado," +
        "html.dk-modo-rede-interna .site-publico__fundo," +
        "html.dk-modo-rede-interna .site-publico__topo," +
        "html.dk-modo-rede-interna .site-publico__instalador," +
        "html.dk-modo-rede-interna img," +
        "html.dk-modo-rede-interna picture," +
        "html.dk-modo-rede-interna video," +
        "html.dk-modo-rede-interna source{display:none!important;visibility:hidden!important;pointer-events:none!important;content-visibility:hidden!important}" +
        "html.dk-modo-rede-interna body{background:#0a0a0a!important}" +
        "html.dk-modo-rede-interna #portalNuvemOfflineModal," +
        "html.dk-modo-rede-interna #portalLocacoesIntegridadeAlerta," +
        "html.dk-modo-rede-interna #portalLocacoesIntegridadeModal{display:none!important;visibility:hidden!important}";
      (w.document.head || w.document.documentElement).appendChild(st);
    } catch (eCss) {
      /* ignore */
    }

    /* Não descarregar fotos: remove src assim que o HTML chega. */
    try {
      function dkKillMedia(el) {
        if (!el || el.nodeType !== 1) return;
        var tag = String(el.tagName || "").toUpperCase();
        if (tag === "IMG" || tag === "SOURCE" || tag === "VIDEO" || tag === "IFRAME") {
          try {
            el.removeAttribute("src");
            el.removeAttribute("srcset");
            el.removeAttribute("data-src");
            if (tag === "IMG") el.setAttribute("src", "data:,");
          } catch (eK) {
            /* ignore */
          }
        }
        if (el.querySelectorAll) {
          el.querySelectorAll("img,source,video,iframe,picture").forEach(function (n) {
            dkKillMedia(n);
          });
        }
      }
      var mo = new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          var m = muts[i];
          for (var j = 0; j < m.addedNodes.length; j++) dkKillMedia(m.addedNodes[j]);
        }
      });
      mo.observe(w.document.documentElement, { childList: true, subtree: true });
      w.document.addEventListener("DOMContentLoaded", function () {
        dkKillMedia(w.document);
        try {
          var vs = w.document.getElementById("view-site");
          var vh = w.document.getElementById("view-home");
          if (vs) {
            vs.classList.remove("view--active");
            vs.setAttribute("aria-hidden", "true");
            vs.style.display = "none";
          }
          if (vh) {
            vh.classList.remove("view--active");
            vh.setAttribute("aria-hidden", "true");
            vh.style.display = "none";
          }
          var vu = w.document.getElementById("view-unit") || w.document.getElementById("view-unidade-empresa");
          if (vu) {
            vu.classList.add("view--active");
            vu.setAttribute("aria-hidden", "false");
          }
        } catch (eView) {
          /* ignore */
        }
      });
    } catch (eMedia) {
      /* ignore */
    }

    /* Bloqueia scripts que puxam internet (Supabase CDN / esm.sh). */
    try {
      w.__DK_SUPABASE_CLIENT__ = null;
      w.__DK_SUPABASE_CONFIGURED__ = false;
      w.__DK_criarClienteRealtime = function () {
        return null;
      };
      var moScr = new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          var nodes = muts[i].addedNodes;
          for (var j = 0; j < nodes.length; j++) {
            var n = nodes[j];
            if (!n || n.tagName !== "SCRIPT") continue;
            var src = String(n.getAttribute("src") || "");
            var low = src.toLowerCase();
            if (
              low.indexOf("supabase-init") >= 0 ||
              low.indexOf("esm.sh") >= 0 ||
              low.indexOf("supabase.co") >= 0 ||
              low.indexOf("googleapis") >= 0 ||
              low.indexOf("gstatic") >= 0
            ) {
              n.type = "text/plain";
              n.removeAttribute("src");
              try {
                n.textContent = "";
              } catch (eT) {
                /* ignore */
              }
            }
          }
        }
      });
      moScr.observe(w.document.documentElement, { childList: true, subtree: true });
    } catch (eScr) {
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
        return true;
      } catch (eU) {
        return false;
      }
    }

    /* Gate de rede: só servidor local. Zero GET às APIs oficiais da nuvem/PostgreSQL. */
    try {
      var fetchNativo = w.fetch.bind(w);
      function pathEQuery(raw) {
        try {
          var u = new URL(raw, w.location.href);
          return String(u.pathname || "").toLowerCase() + String(u.search || "").toLowerCase();
        } catch (eP) {
          return String(raw || "").toLowerCase();
        }
      }
      function ehGetApiNuvemPg(raw, init) {
        var method = String((init && init.method) || "GET").toUpperCase();
        if (method !== "GET" && method !== "HEAD") return false;
        /* Absolute URL para o site oficial = sempre bloqueado (mesmo path relativo no almoxarifado é OK). */
        try {
          var abs = new URL(raw, w.location.href);
          if (!hostPermitido(abs.hostname)) return true;
        } catch (eAbs) {
          /* ignore */
        }
        var p = pathEQuery(raw);
        /* Terminal PG da nuvem: nunca no APP offline (mesmo no host local). */
        if (p.indexOf("/api/dk-locacao-lista-leve") >= 0) return true;
        if (p.indexOf("/api/dk-locacao?") >= 0 || /\/api\/dk-locacao\/?(\?|$)/.test(p)) return true;
        if (p.indexOf("/api/dk-lancamento-nuvem") >= 0) return true;
        /* /api/dk-pagamento-locacao no SERVIDOR LOCAL é espelho — permitido. Na nuvem, host já bloqueou. */
        return false;
      }
      w.fetch = function dkFetchSomenteServidor(input, init) {
        var raw = "";
        if (typeof input === "string") raw = input;
        else if (input && typeof input.url === "string") raw = input.url;
        if (raw) {
          if (/^https?:\/\//i.test(raw) && urlProibidaExterna(raw)) {
            console.warn("[DK] Rede interna: bloqueado contacto externo →", raw);
            return Promise.reject(new TypeError("dk_rede_interna_sem_internet"));
          }
          if (ehGetApiNuvemPg(raw, init)) {
            console.warn("[DK] Rede interna: bloqueado download da nuvem/PG →", raw);
            return Promise.resolve(
              new Response(JSON.stringify({ ok: false, reason: "modo_local_sem_download_nuvem" }), {
                status: 403,
                headers: { "Content-Type": "application/json" },
              })
            );
          }
        }
        return fetchNativo(input, init);
      };
    } catch (eFetch) {
      /* ignore */
    }

    /* Bloqueia WebSocket / EventSource externos. */
    try {
      if (w.WebSocket) {
        var WS = w.WebSocket;
        w.WebSocket = function (url, protocols) {
          try {
            if (urlProibidaExterna(String(url || ""))) {
              throw new TypeError("dk_rede_interna_sem_internet");
            }
          } catch (eWs) {
            if (String(eWs && eWs.message) === "dk_rede_interna_sem_internet") throw eWs;
          }
          return protocols !== undefined ? new WS(url, protocols) : new WS(url);
        };
        w.WebSocket.prototype = WS.prototype;
      }
    } catch (eWS) {
      /* ignore */
    }

    /* Se abriu pelo site oficial fora do servidor, redireciona ao login leve local. */
    try {
      var host = String(w.location.hostname || "").toLowerCase();
      if (!hostPermitido(host) && /^https?:/i.test(w.DK_SERVIDOR_LOCAL)) {
        w.location.replace(w.DK_SERVIDOR_LOCAL + "/app-local.html?dkModo=local");
        return;
      }
    } catch (e5) {
      /* ignore */
    }

    /* Index completo sem sessão → login leve (abre rápido, sem imagens). */
    try {
      if (!isAppLocal) {
        var temSessao = false;
        try {
          var rawS = w.localStorage.getItem("dk_sessao_cliente");
          if (rawS) {
            var sj = JSON.parse(rawS);
            temSessao = Boolean(sj && sj.tipo === "admin" && String(sj.cpf || "").replace(/\D/g, "").length === 11);
          }
        } catch (eS) {
          temSessao = false;
        }
        /* Só redireciona a partir da raiz; index.html com sessão partida não pode voltar em loop. */
        if (!temSessao && (path === "/" || path === "")) {
          w.location.replace(w.DK_SERVIDOR_LOCAL + "/app-local.html?dkModo=local");
          return;
        }
      }
    } catch (eLogin) {
      /* ignore */
    }

    /* Com sessão: ir à área da equipa. */
    try {
      if (!isAppLocal) {
        var hash = String(w.location.hash || "").toLowerCase();
        if (!hash || hash === "#" || hash === "#/" || hash.indexOf("#locadora") !== 0) {
          if (w.history && typeof w.history.replaceState === "function") {
            w.history.replaceState(null, "", w.location.pathname + w.location.search + "#locadora/empresa");
          } else {
            w.location.hash = "locadora/empresa";
          }
        }
      }
    } catch (e6) {
      try {
        if (!isAppLocal) w.location.hash = "locadora/empresa";
      } catch (e7) {
        /* ignore */
      }
    }
    /* Marca visível: versão SEMPRE do almoxarifado (não do disco velho do PC). */
    try {
      var nomeSis =
        String(w.__DK_SISTEMA_NOME__ || "").trim() ||
        "SISTEMA DK VERSAO " + String(w.__DK_SISTEMA_VERSAO__ || "2.6");
      var verSis = String(w.__DK_SISTEMA_VERSAO__ || "2.6");
      function dkAplicarNomeVersao() {
        try {
          w.document.title = nomeSis;
        } catch (eT) {}
        try {
          var banner = w.document.getElementById("portalAdminBannerLabel");
          if (banner) banner.textContent = nomeSis;
        } catch (eB) {}
        try {
          w.document.querySelectorAll(".brand__title").forEach(function (el) {
            el.textContent = "SISTEMA DK";
          });
          w.document.querySelectorAll(".brand__subtitle").forEach(function (el) {
            el.textContent = "VERSÃO " + verSis;
          });
        } catch (eBrand) {}
        try {
          var hLogin = w.document.querySelector("#formLogin h1");
          if (hLogin) hLogin.textContent = nomeSis;
        } catch (eH) {}
        try {
          var box = w.document.getElementById("dkVersaoBox");
          if (box) box.textContent = nomeSis;
        } catch (eBox) {}
      }
      function dkPuxarVersaoServidor() {
        var stamp = Date.now();
        var url = "http://192.168.1.107:3000/dk-versao.json?nocache=" + stamp;
        return fetch(url, { cache: "no-store", headers: { Accept: "application/json" } })
          .then(function (r) {
            return r.json().then(function (j) {
              if (!r.ok || !j) throw new Error("http");
              return j;
            });
          })
          .then(function (j) {
            if (j && j.nome) {
              nomeSis = String(j.nome);
              verSis = String(j.versao || verSis);
              w.__DK_SISTEMA_NOME__ = nomeSis;
              w.__DK_SISTEMA_VERSAO__ = verSis;
            }
            dkAplicarNomeVersao();
          })
          .catch(function () {
            dkAplicarNomeVersao();
          });
      }
      if (w.document.readyState === "loading") {
        w.document.addEventListener("DOMContentLoaded", function () {
          dkAplicarNomeVersao();
          dkPuxarVersaoServidor();
        });
      } else {
        dkAplicarNomeVersao();
        dkPuxarVersaoServidor();
      }
      w.setTimeout(dkAplicarNomeVersao, 800);
      w.setTimeout(dkAplicarNomeVersao, 2500);
    } catch (eNome) {
      /* ignore */
    }

    console.info("[DK] " + (w.__DK_SISTEMA_NOME__ || "SISTEMA DK") + " — app ↔ servidor " + w.DK_SERVIDOR_LOCAL);
  } catch (err) {
    w.DK_MODO_LOCAL = false;
  }
})(window);

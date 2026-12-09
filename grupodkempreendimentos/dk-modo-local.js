/**
 * Modo rede interna (servidor almoxarifado).
 * Ativado por ?dkModo=local ou localStorage dk_modo_local=1
 * Neste modo o browser NÃO conversa com a nuvem — só com o servidor local.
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
    /* Se abriu pelo site oficial fora do servidor, redireciona ao servidor local. */
    try {
      var host = String(w.location.hostname || "").toLowerCase();
      var localHost =
        host === "192.168.1.107" ||
        host === "localhost" ||
        host === "127.0.0.1" ||
        host.indexOf("dk-almoxarifado") >= 0;
      if (!localHost && /^https?:/i.test(w.DK_SERVIDOR_LOCAL)) {
        var dest = w.DK_SERVIDOR_LOCAL + "/?dkModo=local";
        if (String(w.location.href).indexOf(dest) !== 0) {
          w.location.replace(dest);
        }
      }
    } catch (e5) {
      /* ignore */
    }
    console.info("[DK] Modo rede interna ativo → " + w.DK_SERVIDOR_LOCAL);
  } catch (err) {
    w.DK_MODO_LOCAL = false;
  }
})(window);

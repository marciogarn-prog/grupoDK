/**
 * Login local (rede interna) — usa snapshot do almoxarifado, sem Redis/nuvem.
 */
const {
  mintToken,
  findFuncionario,
  findCliente,
  clienteTemProtocolo,
  publicFuncionario,
  onlyDigits,
  normalizeProto,
  verifySecretAgainstRecord,
  clienteAuthRecord,
  signingSecret,
  TITULAR_CEO_CPF,
  podeLoginCeoEmergencia,
  newSessaoSid,
} = require("./dk-portal-auth.cjs");
const { readStore } = require("./dk-local-snapshot-store.cjs");

function sendJson(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, X-DK-Portal-Token, X-DK-Deploy-Channel, X-DK-Client-Protocol, X-DK-User-Active",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function handleOptions(res) {
  res.writeHead(204, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, X-DK-Portal-Token, X-DK-Deploy-Channel, X-DK-Client-Protocol, X-DK-User-Active",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
  res.end();
}

function handlePost(res, body) {
  if (!signingSecret()) {
    return sendJson(res, 503, { ok: false, reason: "auth_not_configured" });
  }
  const tipo = String((body && body.tipo) || "").trim();
  const cpf = onlyDigits((body && body.cpf) || "").slice(0, 11);
  const senha = String((body && body.senha) || "").trim();
  if (cpf.length !== 11 || !senha) {
    return sendJson(res, 400, { ok: false, reason: "cpf_senha" });
  }

  const store = readStore();
  const payload = store && store.payload ? store.payload : null;
  if (!payload) {
    if (tipo === "equipa" && podeLoginCeoEmergencia(cpf, senha)) {
      const sid = newSessaoSid();
      const token = mintToken({
        typ: "equipa",
        cpf: TITULAR_CEO_CPF,
        role: "owner",
        nome: "Administrador CEO",
        sid,
      });
      return sendJson(res, 200, {
        ok: true,
        token,
        funcionario: { cpf: TITULAR_CEO_CPF, nome: "Administrador CEO", role: "owner" },
        emergencia: true,
        local: true,
      });
    }
    return sendJson(res, 503, { ok: false, reason: "snapshot_unavailable" });
  }

  if (tipo === "equipa") {
    const roleWanted = String((body && body.role) || "").trim();
    const f = findFuncionario(payload, cpf);
    if (!f || !verifySecretAgainstRecord(senha, f)) {
      return sendJson(res, 401, { ok: false, reason: "invalid_credentials", message: "Senha não confere." });
    }
    if (f.blocked) return sendJson(res, 403, { ok: false, reason: "blocked" });
    const role = String(f.role || "").trim();
    if (roleWanted === "administrador" && role !== "owner") {
      return sendJson(res, 403, { ok: false, reason: "not_admin" });
    }
    if ((roleWanted === "colaborador" || roleWanted === "operacao") && role === "owner") {
      return sendJson(res, 403, { ok: false, reason: "use_admin" });
    }
    const pub = publicFuncionario(f);
    const sid = newSessaoSid();
    const token = mintToken({ typ: "equipa", cpf, role, nome: pub.nome, sid });
    return sendJson(res, 200, { ok: true, token, funcionario: pub, local: true });
  }

  if (tipo === "cliente") {
    const proto = normalizeProto(body && body.protocolo);
    if (!proto) return sendJson(res, 400, { ok: false, reason: "protocolo" });
    const c = findCliente(payload, cpf);
    const rec = clienteAuthRecord(c);
    if (!c || !verifySecretAgainstRecord(senha, rec)) {
      return sendJson(res, 401, { ok: false, reason: "invalid_credentials", message: "Senha não confere." });
    }
    if (!clienteTemProtocolo(payload, cpf, proto)) {
      return sendJson(res, 403, { ok: false, reason: "protocolo" });
    }
    const token = mintToken({
      typ: "cliente",
      cpf,
      proto,
      nome: String(c.nome || "").trim(),
    });
    return sendJson(res, 200, {
      ok: true,
      token,
      cliente: { cpf, nome: String(c.nome || "").trim(), protocolo: proto },
      local: true,
    });
  }

  return sendJson(res, 400, { ok: false, reason: "tipo" });
}

module.exports = { handleOptions, handlePost };

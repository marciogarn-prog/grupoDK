/**
 * Pagamento com tombstone na locação não pode voltar via hidratarPagamentosNoLoc.
 * node grupodkempreendimentos/scripts/test-apagado-nao-volta-hidratacao.mjs
 */
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const reconcile = require("../lib/dk-lancamento-reconcile-pg.cjs");

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} | ${name}${detail ? ` | ${detail}` : ""}`);
}

const src = fs.readFileSync(path.join(ROOT, "lib/dk-lancamento-reconcile-pg.cjs"), "utf8");
const ui = fs.readFileSync(path.join(ROOT, "portal-locadora-ui.js"), "utf8");

record(
  "hidratar respeita remSet / filtrarPortalLancamentosPorRemovidos",
  src.includes("remSet.has(id)") && src.includes("filtrarPortalLancamentosPorRemovidos")
);
record(
  "Apagar confirma remove na API oficial",
  ui.includes("portalConfirmarApagarPagamentoNoServidor") &&
    ui.includes('operacao: "remove"') &&
    ui.includes("/api/dk-pagamento-locacao")
);

const WANT = "20260907121104-030";
const loc = {
  numeroContrato: "2025111403",
  portalLancamentosAluguel: [],
  portalLancamentosAluguelRemovidos: [
    {
      data: "31/08/2026",
      valor: 14350,
      createdAt: 1788793864929,
      removedAt: Date.now(),
      protocoloLancamento: WANT,
    },
  ],
};

const originalListar = require("../lib/dk-pagamento-locacao-store.cjs").listarPorContrato;
const store = require("../lib/dk-pagamento-locacao-store.cjs");
store.listarPorContrato = async () => ({
  ok: true,
  pagamentos: [
    {
      data: "31/08/2026",
      valor: 14350,
      createdAt: 1788793864929,
      protocoloLancamento: WANT,
    },
    {
      data: "02/12/2026",
      valor: 400,
      createdAt: Date.now(),
      protocoloLancamento: "20261206120000-030",
    },
  ],
});

try {
  const out = await reconcile.hidratarPagamentosNoLoc(loc);
  const protos = (out.portalLancamentosAluguel || []).map((p) => String(p.protocoloLancamento || ""));
  record(
    "tombstone impede ressuscitar 14350 na hidratação",
    !protos.includes(WANT) && protos.includes("20261206120000-030"),
    JSON.stringify(protos)
  );
} finally {
  store.listarPorContrato = originalListar;
}

const failed = results.filter((r) => !r.ok);
if (failed.length) {
  console.error(`\nFAIL ${failed.length}/${results.length}`);
  process.exit(1);
}
console.log(`\nOK ${results.length}/${results.length}`);

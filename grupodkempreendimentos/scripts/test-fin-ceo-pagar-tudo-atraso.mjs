/**
 * Garante o botão PAGAR TUDO EM ATRAZO e a lógica de marcar vencidas A PAGAR → PAGO.
 * node grupodkempreendimentos/scripts/test-fin-ceo-pagar-tudo-atraso.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const results = [];

function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} | ${name}${detail ? ` | ${detail}` : ""}`);
}

const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const js = fs.readFileSync(path.join(ROOT, "portal-financeiro-ceo.js"), "utf8");
const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");

record("Botão no HTML", html.includes('id="finCeoDespPagarTudoAtraso"') && html.includes("PAGAR TUDO EM ATRAZO"));
record("Modal de confirmação", html.includes("finCeoDespPagarAtrasoModal") && html.includes("finCeoDespPagarAtrasoSimBtn"));
record("Botão ao lado de Ver relatório", /finCeoDespVerRelatorio[\s\S]{0,400}finCeoDespPagarTudoAtraso/.test(html));
record("Coleta vencidas A PAGAR", js.includes("function coletarLinhasVencidasAPagar") && js.includes("linhaDespesaVencidaNaoPaga(row)"));
record("Marca lote como PAGO", js.includes("function marcarPagamentosLoteComoPago") && js.includes('situacao: "PAGO"'));
record("Confirma e grava na nuvem", js.includes("confirmarPagarTudoEmAtrasoModal") && js.includes('novoOperationIdCeo("pagar-atraso"'));
record("Listener do botão", js.includes('getElementById("finCeoDespPagarTudoAtraso")') && js.includes("abrirModalPagarTudoEmAtraso"));
record("Estilo do botão", css.includes("fin-ceo-desp-pagar-atraso"));
record("Cache-bust JS", html.includes("portal-financeiro-ceo.js?v=20260306pagaratrazo"));

const failed = results.filter((r) => !r.ok);
if (failed.length) {
  console.error(`\nFAIL ${failed.length}/${results.length}`);
  process.exit(1);
}
console.log(`\nOK ${results.length}/${results.length}`);

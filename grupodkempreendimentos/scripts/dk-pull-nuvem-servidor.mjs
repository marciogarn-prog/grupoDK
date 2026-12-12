/**
 * ORDEM EXPLÍCITA: nuvem → servidor almoxarifado.
 * Não corre no agendamento horário.
 *
 * Uso (no almoxarifado ou via Cursor):
 *   node grupodkempreendimentos/scripts/dk-pull-nuvem-servidor.mjs
 */
import { spawnSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sync = path.join(__dirname, "dk-sync-hora-nuvem.mjs");

const r = spawnSync(process.execPath, [sync, "--pull-nuvem"], {
  stdio: "inherit",
  env: process.env,
  cwd: path.resolve(__dirname, ".."),
});
process.exitCode = r.status == null ? 1 : r.status;

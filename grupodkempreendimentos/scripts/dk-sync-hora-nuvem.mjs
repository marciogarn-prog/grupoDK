/**
 * Sincronização horária: servidor local → nuvem (só o servidor fala com Supabase/Redis).
 * Agendar no Windows: schtasks a cada 1 hora.
 *
 * Uso:
 *   node scripts/dk-sync-hora-nuvem.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const logFile = path.join("C:\\DK-SERVER", "sync-hora-nuvem.log");

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  try {
    fs.appendFileSync(logFile, line + "\n", "utf8");
  } catch {
    /* ignore */
  }
}

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const text = fs.readFileSync(filePath, "utf8");
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim();
    if (k && process.env[k] == null) process.env[k] = v;
  }
}

loadEnvFile(path.join("C:\\DK-SERVER", "dk-local.env"));
loadEnvFile(path.join(root, ".env.local"));

const officialBase = String(process.env.DK_CLOUD_SYNC_URL || "https://grupodkempreendimentos.com.br").replace(/\/$/, "");
const token = String(process.env.DK_PORTAL_SYNC_TOKEN || process.env.DK_API_TOKEN || "").trim();

async function pingLocal() {
  const local = String(process.env.DK_SERVIDOR_LOCAL || "http://127.0.0.1:3000").replace(/\/$/, "");
  const r = await fetch(local + "/");
  return r.ok;
}

async function main() {
  log("INICIO sync horário servidor → nuvem");
  try {
    const localOk = await pingLocal();
    log(localOk ? "portal local OK" : "portal local indisponível");
  } catch (e) {
    log("portal local erro: " + (e && e.message ? e.message : e));
  }

  if (!token) {
    log("AVISO: sem DK_PORTAL_SYNC_TOKEN — sync autenticado com a nuvem fica pendente de credencial no servidor.");
    log("FIM (parcial)");
    return;
  }

  // Placeholder de sincronização autenticada (usa a API oficial já existente).
  // Quando a credencial estiver no dk-local.env, este POST/GET passa a espelhar o snapshot.
  try {
    const url = officialBase + "/api/dk-cloud-snapshot?channel=default";
    const r = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json",
      },
    });
    log("nuvem GET status=" + r.status);
  } catch (e) {
    log("nuvem erro: " + (e && e.message ? e.message : e));
  }
  log("FIM sync horário");
}

main().catch((e) => {
  log("FATAL " + (e && e.stack ? e.stack : e));
  process.exitCode = 1;
});

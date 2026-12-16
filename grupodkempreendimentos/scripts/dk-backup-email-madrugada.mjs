/**
 * Almox — e-mail automático às 02:00 com backup completo.
 * Assunto / texto: "dados servidor dk"
 * Destino: marciogarn@gmail.com
 *
 *   node scripts/dk-backup-email-madrugada.mjs
 */
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);
const logFile = path.join("C:\\DK-SERVER", "backup-email-madrugada.log");
const dataDir = process.env.DK_LOCAL_DATA_DIR || "C:\\DK-SERVER\\data";
const snapshotFile = path.join(dataDir, "snapshot-default.json");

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
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (k && process.env[k] == null) process.env[k] = v;
  }
}

loadEnvFile(path.join("C:\\DK-SERVER", "dk-local.env"));
loadEnvFile(path.join(root, ".env.local"));
loadEnvFile(path.join(root, ".env.vercel.pull"));

function countKeys(payload) {
  const counts = {};
  if (!payload || typeof payload !== "object") return counts;
  for (const [k, v] of Object.entries(payload)) {
    if (Array.isArray(v)) counts[k] = v.length;
    else if (v && typeof v === "object") counts[k] = Object.keys(v).length;
    else if (v != null) counts[k] = 1;
  }
  return counts;
}

function brNow() {
  try {
    return new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  } catch {
    return new Date().toISOString();
  }
}

async function main() {
  log("START backup e-mail madrugada");
  if (!fs.existsSync(snapshotFile)) {
    log("FAIL snapshot_missing " + snapshotFile);
    process.exit(2);
  }
  const raw = fs.readFileSync(snapshotFile, "utf8");
  let row;
  try {
    row = JSON.parse(raw);
  } catch (e) {
    log("FAIL snapshot_parse " + (e && e.message));
    process.exit(3);
  }
  const payload = row?.payload && typeof row.payload === "object" ? row.payload : null;
  if (!payload) {
    log("FAIL empty_payload");
    process.exit(4);
  }

  const counts = countKeys(payload);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const baseName = `dados-servidor-dk-${stamp}`;
  const backupPayload = {
    source: "dk-almox-email-madrugada",
    exportedAtIso: new Date().toISOString(),
    exportedAtBr: brNow(),
    label: row.label || "default",
    updated_at: row.updated_at || null,
    counts,
    data: payload,
  };

  process.env.DK_BACKUP_EMAIL_TO = process.env.DK_BACKUP_EMAIL_TO || "marciogarn@gmail.com";

  const { sendBackupEmail } = require("../lib/dk-send-backup-email.cjs");
  // sendBackupEmail expects payload with counts at top; adapt: it stringifies whole payload
  const sendBody = {
    ...backupPayload,
    counts,
    sources: { almox: { ok: true, file: snapshotFile } },
  };

  const result = await sendBackupEmail(sendBody, baseName, {
    subject: "dados servidor dk",
    footerNote: "Backup automático 02:00 — servidor almoxarifado DK (todos os dados do sistema).",
  });

  if (!result.ok) {
    log("FAIL email " + JSON.stringify(result));
    process.exit(5);
  }
  log(
    `OK provider=${result.provider} to=${Array.isArray(result.to) ? result.to.join(",") : result.to} attachments=${result.attachments}`
  );
  process.exit(0);
}

main().catch((e) => {
  log("FATAL " + (e && e.stack ? e.stack : e));
  process.exit(1);
});

// Monthly yakalama koruması: GitHub zamanlanmış çalıştırmaları geciktirebilir/atlayabilir; Monthly için ek cron'lar tanımlıdır, ancak
// İstanbul gününde Monthly bir kez çalışmışsa (kota defteri awqat.json kaydı) ek zamanlanmış çalıştırma HİÇ başlamaz (ek istek/Actions yok).
// Fail-open: defter okunamazsa ya da elle tetiklemede (workflow_dispatch) normal çalışma devam eder; güvenlik kapıları çalışma içindedir.
import fs from "node:fs";

export const istanbulGunu = (iso) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(iso));

/** Saf karar: olay schedule ve defterde bugüne ait bir Monthly kaydı varsa atla. */
export function atlaKarari({ olay, defter, simdi = new Date().toISOString() }) {
  if (olay !== "schedule") return { atla: false, neden: "zamanlanmış olay değil" };
  const bugun = istanbulGunu(simdi);
  const k = (defter?.calismalar ?? []).find((c) => c?.uc === "Monthly" && typeof c.zaman === "string" && !Number.isNaN(Date.parse(c.zaman)) && istanbulGunu(c.zaman) === bugun);
  return k ? { atla: true, neden: `Monthly bugün (${bugun}) zaten çalıştı: ${k.calisma}` } : { atla: false, neden: "bugün Monthly kaydı yok" };
}

function ana() {
  let defter = null;
  try { defter = JSON.parse(fs.readFileSync(process.env.AWQAT_DEFTER ?? ".defter-awqat.json", "utf8")); } catch { /* fail-open */ }
  const k = atlaKarari({ olay: process.env.GITHUB_EVENT_NAME, defter });
  console.log(`MONTHLY_BUGUN atla=${k.atla} (${k.neden})`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `atla=${k.atla}\n`);
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname)) ana();

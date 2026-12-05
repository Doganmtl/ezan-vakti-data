// config/yurtdisi-ulke-esleme.json üreticisi (çevrimdışı; Diyanet isteği yok).
// Girdi: docs/v1/yurtdisi/ulkeler-tumu.json (Diyanet Place/Countries ham listesi) + scripts/yurtdisi-faz1-ulkeler.json.
// Adlar Node'un gömülü ICU/CLDR verisinden (Intl.DisplayNames) gelir; sürümler dosyaya yazılır.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ulkeEslemeUret } from "./resmi/yurtdisi-ulke-esleme.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ESLEME_DOSYA = "config/yurtdisi-ulke-esleme.json";
export const ULKELER_TUMU = "docs/v1/yurtdisi/ulkeler-tumu.json";

export async function uret(repo = REPO) {
  const tumu = JSON.parse(await fs.readFile(path.join(repo, ULKELER_TUMU), "utf8"));
  const faz1 = JSON.parse(await fs.readFile(path.join(repo, "scripts/yurtdisi-faz1-ulkeler.json"), "utf8")).ulkeler;
  const tablo = ulkeEslemeUret(tumu.ulkeler, { faz1 });
  await fs.writeFile(path.join(repo, ESLEME_DOSYA), JSON.stringify(tablo, null, 1) + "\n");
  return tablo;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  uret().then((t) => console.log(`${t.ulkeSayisi} ülke → ${ESLEME_DOSYA}`), (e) => { console.error(e.message); process.exitCode = 1; });
}

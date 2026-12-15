// Günlük operasyon özeti CLI (salt okunur, ağsız, Türkiye kapsamı): mevcut kayıtlardan tek özet üretir; hiçbir dosyaya yazmaz (stdout).
//   node scripts/resmi/operasyon-ozeti.mjs [monthly-tutulan.json] [uyusmazlik.json]
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as O from "./olay-yonetimi.mjs";

const oku = async (f) => { if (!f) return null; try { return JSON.parse(await fs.readFile(f, "utf8")); } catch { return null; } };

export async function ozetUret({ tutulanYolu, uyusmazlikYolu, zaman = new Date().toISOString() } = {}) {
  let defter = O.defterBos();
  const tutulan = tutulanYolu ? await oku(tutulanYolu) : null, uy = uyusmazlikYolu ? await oku(uyusmazlikYolu) : null;
  defter = O.gozlemIsle(defter, [...(tutulan ? O.monthlyTutulanGozlemleri(tutulan) : []), ...(uy ? O.eskiUyusmazlikGozlemleri(uy) : [])]);
  return { defter, markdown: O.gunlukOzet({ defter, zaman }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [tutulanYolu, uyusmazlikYolu] = process.argv.slice(2);
  console.log((await ozetUret({ tutulanYolu, uyusmazlikYolu })).markdown);
}

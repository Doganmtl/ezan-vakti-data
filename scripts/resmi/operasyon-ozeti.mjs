// Günlük operasyon özeti CLI (salt okunur, ağsız): mevcut kayıtlardan tek özet üretir; hiçbir dosyaya yazmaz (stdout).
//   node scripts/resmi/operasyon-ozeti.mjs [docs/v1/yurtdisi/vakit-meta.json] [monthly-tutulan.json] [uyusmazlik.json]
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as O from "./olay-yonetimi.mjs";

const oku = async (f) => { try { return JSON.parse(await fs.readFile(f, "utf8")); } catch { return null; } };

export async function ozetUret({ metaYolu, tutulanYolu, uyusmazlikYolu, tohumYolu = "config/karantina-sinif-tohumu.json", zaman = new Date().toISOString() }) {
  const meta = await oku(metaYolu), tohum = await oku(tohumYolu);
  let defter = O.defterBos();
  const tutulan = tutulanYolu ? await oku(tutulanYolu) : null, uy = uyusmazlikYolu ? await oku(uyusmazlikYolu) : null;
  defter = O.gozlemIsle(defter, [...(tutulan ? O.monthlyTutulanGozlemleri(tutulan) : []), ...(uy ? O.eskiUyusmazlikGozlemleri(uy) : [])]);
  const karantina = meta ? O.karantinaDagilimi(meta.karantina, tohum, { bugun: zaman.slice(0, 10) }) : null;
  return { defter, karantina, markdown: O.gunlukOzet({ defter, karantina, zaman }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [metaYolu = "docs/v1/yurtdisi/vakit-meta.json", tutulanYolu, uyusmazlikYolu] = process.argv.slice(2);
  console.log((await ozetUret({ metaYolu, tutulanYolu, uyusmazlikYolu })).markdown);
}

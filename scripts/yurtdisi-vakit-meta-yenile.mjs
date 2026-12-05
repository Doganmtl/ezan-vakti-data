// Çevrimdışı (0 HTTP) vakit-meta.json yenileyici: resmî katalog (çapalar) değişince toplamHedef/hazır/taze/karantina sayımlarını
// mevcut vakit dosyalarından yeniden hesaplar. Zaman alanları (guncelleme, gun, sonVakitGuncelleme kaynağı), hataSayisi ve sonCalisma
// korunur; sayımlar meta.gun gününe göre yapılır (deterministik). Katalog dışına çıkan hedeflerin karantina kaydı düşer.
// --karantina-dus 1,2,3 : çapası düzeltilen hedeflerin karantina kaydını elle düşürür (bir sonraki zamanlanmış çalışmada aday olur).
//
// Kullanım: node scripts/yurtdisi-vakit-meta-yenile.mjs [--karantina-dus <id,...>] [--dizin docs/v1/yurtdisi]
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as M from "./resmi/yurtdisi-vakit-motor.mjs";
import { yazToplu } from "./atomik-yaz.mjs";

export async function metaYenile({ dizin = "docs/v1/yurtdisi", karantinaDus = [] } = {}) {
  const eski = JSON.parse(await fs.readFile(path.join(dizin, "vakit-meta.json"), "utf8"));
  M.vakitMetaDogrula(eski);
  const hedefler = await M.hedefleriOku(dizin);
  const idler = new Set(hedefler.map((h) => h.vakitIlceId));
  const dus = new Set(karantinaDus);
  const karantina = M.karantinaHaritasi(eski.karantina ?? []);
  const dusen = [];
  for (const id of [...karantina.keys()]) if (!idler.has(id) || dus.has(id)) { karantina.delete(id); dusen.push(id); }
  const durumlar = await M.durumlariOku(dizin, hedefler, { bugun: eski.gun, simdi: eski.guncelleme });
  const yeni = M.vakitMetaUret({ hedefler, durumlar, simdi: eski.guncelleme, gun: eski.gun, karantina, hataSayisi: eski.hataSayisi, sonCalisma: eski.sonCalisma ?? null });
  M.vakitMetaDogrula(yeni);
  await yazToplu([[path.join(dizin, "vakit-meta.json"), yeni, 1]]);
  return { onceki: { toplamHedef: eski.toplamHedef, taze: eski.taze, karantinaSayisi: eski.karantinaSayisi, bekleyen: eski.bekleyen },
    yeni: { toplamHedef: yeni.toplamHedef, taze: yeni.taze, karantinaSayisi: yeni.karantinaSayisi, bekleyen: yeni.bekleyen }, dusenKarantina: dusen.sort((a, b) => a - b) };
}

export function argumanlar(argv) {
  const s = { dizin: "docs/v1/yurtdisi", karantinaDus: [] };
  for (let i = 0; i < argv.length; i++) {
    const [ad, esit] = argv[i].split("=", 2);
    const deger = () => { const v = esit ?? argv[++i]; if (!v || v.startsWith("--")) throw Error(`${ad} için değer yok`); return v; };
    if (ad === "--dizin") s.dizin = deger();
    else if (ad === "--karantina-dus") {
      s.karantinaDus = deger().split(",").map((x) => Number(x.trim()));
      if (s.karantinaDus.some((x) => !Number.isSafeInteger(x) || x < 1)) throw Error("geçersiz --karantina-dus");
    } else throw Error(`bilinmeyen argüman: ${argv[i]}`);
  }
  return s;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  metaYenile(argumanlar(process.argv.slice(2))).then((r) => console.log(JSON.stringify(r)), (e) => { console.error(`HATA: ${e?.message ?? e}`); process.exitCode = 1; });
}

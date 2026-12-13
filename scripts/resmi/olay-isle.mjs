// Pipeline entegrasyonu: mevcut Monthly / DateRange / yurt dışı workflow'larının SON adımı (yeni workflow yok).
// Çıkış her zaman 0: olay yönetimi hatası yayını, kotayı ya da doğrulamayı ETKİLEMEZ (adım yayından sonra ve continue-on-error).
// Girdi dosyaları ortam değişkenleriyle verilir; hiçbiri yoksa o kaynak atlanır (kota/özet bulunamazsa olay kapanışı etkilenmez).
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as O from "./olay-yonetimi.mjs";
import * as D from "./olay-defteri.mjs";

const oku = async (f) => { if (!f) return null; try { return JSON.parse(await fs.readFile(f, "utf8")); } catch { return null; } };

/** Saf çekirdek. Dönüş: { defter, ozet }. defterDurumu: olay-defteri.defterOku sonucu (ok/yok dışında YAZMA yapılmaz). */
export function isle({ defter, tutulan, uyusmazlik, kanitlar, karantina, tohum, yayinDogrulama, sonDogrulama, yayindaIdler, kind, calisma, zaman }) {
  let d = defter;
  const g = [];
  if (tutulan) g.push(...O.monthlyTutulanGozlemleri(tutulan));
  if (uyusmazlik) g.push(...O.eskiUyusmazlikGozlemleri(uyusmazlik));
  if (karantina) g.push(...O.karantinaGozlemleri(karantina, tohum, zaman));
  d = O.gozlemIsle(d, g);
  const kapanis = [];
  if (tutulan && kanitlar) kapanis.push(...O.esitlikKapanisi(tutulan, kanitlar, zaman));
  if (karantina && yayindaIdler) kapanis.push(...O.karantinaKapanisi(d, karantina, yayindaIdler, zaman));
  // Yayın bütünlüğü: sorun → olay (KONTROL_ALTINDA), kurtarma sonrası ikinci doğrulama temizse kanıtlı kapanış, değilse deneme sayılır (sınır → INSAN_KARARI).
  const yayinSorunu = [];
  if (yayinDogrulama?.sorunVar) {
    const idler = [...yayinDogrulama.kayip, ...yayinDogrulama.farkli].map((y) => Number(/(\d+)\.json$/.exec(y)?.[1])).filter(Number.isFinite);
    const imza = String(kind ?? "?");
    d = O.gozlemIsle(d, [{ aile: "YAYIN_SIZINTISI", imza, kokNeden: "Yazılan veri ile main'deki yayın uyuşmuyor (manifest)", anahtar: `${calisma}|${(idler.length ? idler : [0]).join(",")}`, zaman, konumlar: idler.length ? idler : [0], durum: O.DURUM.KONTROL_ALTINDA }]);
    const id = O.olayId("YAYIN_SIZINTISI", imza);
    if (sonDogrulama && !sonDogrulama.sorunVar) {
      d = O.gozlemIsle(d, [{ aile: "YAYIN_SIZINTISI", imza, tur: "kapanis", anahtar: `kurtarma|${calisma}`, zaman, konumlar: idler.length ? idler : [0],
        kanit: { karsilastirilabilir: true, tur: "YAYIN_MANIFEST_ESIT", alindi: zaman, calisma: String(calisma), beklenen: sonDogrulama.beklenen } }]);
    } else {
      const r = O.kurtarmaDenemesi(d.olaylar[id], String(calisma));
      d = { ...d, olaylar: { ...d.olaylar, [id]: r.olay } };
      yayinSorunu.push({ kind, kayip: yayinDogrulama.kayip.length, farkli: yayinDogrulama.farkli.length, metaSorunu: yayinDogrulama.metaSorunu, durum: r.olay.durum });
    }
  }
  d = O.gozlemIsle(d, kapanis);
  return { defter: d, kapanisSayisi: kapanis.length, yayinSorunu };
}

async function butunlukOzeti(e) {
  if (!e.YAYIN_DOGRULAMA) return null;
  const b = (await oku(e.YAYIN_DOGRULAMA_SON)) ?? (await oku(e.YAYIN_DOGRULAMA));
  return b ? { sorunVar: b.sorunVar, kayip: b.kayip ?? [], farkli: b.farkli ?? [], yazilan: b.beklenen, yayinda: b.ok } : null;
}

export async function calistir(e = process.env) {
  const zaman = e.OLAY_ZAMAN ?? new Date().toISOString(), calisma = e.GITHUB_RUN_ID ?? "yerel";
  const dosya = e.OLAY_DEFTERI;
  const satirlar = [];
  if (!dosya) return { atlandi: true };
  const kurulumVar = !!(await oku(e.OLAY_KURULUM));
  const o = await D.defterOku(dosya, { kurulumVar });
  if (!["ok", "yok"].includes(o.durum)) {
    // Bozuk / eksik / yeni şema: ASLA sıfırlanmaz ve üzerine yazılmaz. İnsan kontrolü gerekir.
    console.log(`::warning title=Olay defteri okunamadı::${o.durum}: ${o.sebep}; defter DEĞİŞTİRİLMEDİ`);
    return { durum: o.durum, sebep: o.sebep, markdown: `### Olay defteri sorunu\n\n**${o.durum}**: ${o.sebep}. Defter değiştirilmedi; insan kontrolü gerekir.\n` };
  }
  const meta = await oku(e.VAKIT_META), tohum = await oku(e.KARANTINA_TOHUM ?? "config/karantina-sinif-tohumu.json");
  const kanitOzet = await oku(e.KARSILASTIRMA_OZET);
  let yayindaIdler = null;
  if (e.YURTDISI_VAKIT_DIZIN) { try { yayindaIdler = (await fs.readdir(e.YURTDISI_VAKIT_DIZIN)).map((f) => Number(f.replace(/\.json$/, ""))).filter(Number.isFinite); } catch { yayindaIdler = null; } }
  const r = isle({ defter: o.defter, tutulan: await oku(e.AWQAT_TUTULAN_DEFTERI), uyusmazlik: await oku(e.AWQAT_UYUSMAZLIK_DEFTERI), kanitlar: kanitOzet?.kanitlar ?? null,
    karantina: meta?.karantina ?? null, tohum, yayinDogrulama: await oku(e.YAYIN_DOGRULAMA), sonDogrulama: await oku(e.YAYIN_DOGRULAMA_SON), yayindaIdler, kind: e.YAYIN_KIND, calisma, zaman });
  // Eşzamanlı yazım: diskteki güncel defter ile birleştir, sonra atomik yaz.
  const guncel = await D.defterOku(dosya, { kurulumVar });
  const yazilacak = guncel.durum === "ok" ? D.birlestir(guncel.defter, r.defter) : guncel.durum === "yok" ? r.defter : null;
  if (!yazilacak) { console.log(`::warning title=Olay defteri yazılamadı::${guncel.durum}: ${guncel.sebep}`); return { durum: guncel.durum }; }
  await D.defterYaz(dosya, yazilacak);
  if (e.OLAY_KURULUM && !kurulumVar) await fs.writeFile(e.OLAY_KURULUM, JSON.stringify({ surum: 1, zaman }) + "\n");
  const kota = await oku(e.KOTA_DURUM);
  const karDag = meta ? O.karantinaDagilimi(meta.karantina, tohum, { bugun: zaman.slice(0, 10) }) : null;
  const markdown = O.gunlukOzet({ defter: yazilacak, karantina: karDag, butunluk: await butunlukOzeti(e),
    kota: kota ? `kota-durum.json okundu (${kota.okumaZamani ?? "zaman bilinmiyor"})` : "bilinmiyor (kota-durum.json yok; olay kapanışı etkilenmedi)", zaman });
  return { durum: "ok", markdown, ozet: { olay: Object.keys(yazilacak.olaylar).length, kapanis: r.kapanisSayisi, yayinSorunu: r.yayinSorunu } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const r = await calistir();
    if (r.markdown) console.log(r.markdown);
    if (r.ozet) console.log(`OLAY_OZET ${JSON.stringify(r.ozet)}`);
  } catch (err) { console.log(`::warning title=Olay yönetimi adımı::${String(err.message).slice(0, 300)} (yayın etkilenmedi)`); }
  process.exitCode = 0;
}

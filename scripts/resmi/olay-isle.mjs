// Pipeline entegrasyonu: mevcut Türkiye Monthly / DateRange workflow'larının SON adımı (yeni workflow yok).
// Çıkış her zaman 0: olay yönetimi hatası yayını, kotayı ya da doğrulamayı ETKİLEMEZ (adım yayından sonra ve continue-on-error).
// Girdi dosyaları ortam değişkenleriyle verilir; hiçbiri yoksa o kaynak atlanır (kota/özet bulunamazsa olay kapanışı etkilenmez).
import fs from "node:fs/promises";
import { realpathSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as O from "./olay-yonetimi.mjs";
import * as D from "./olay-defteri.mjs";
import * as K27 from "./kapsam-2027-takip.mjs";
import { operasyonOzetMarkdown } from "./operasyon-izleme.mjs";

const oku = async (f) => { if (!f) return null; try { return JSON.parse(await fs.readFile(f, "utf8")); } catch { return null; } };

/** Saf çekirdek. Dönüş: { defter, kapanisSayisi, yayinSorunu }. */
export function isle({ defter, tutulan, uyusmazlik, kanitlar, yayinDogrulama, sonDogrulama, denetim, kind, calisma, zaman }) {
  let d = defter;
  const g = [];
  if (tutulan) g.push(...O.monthlyTutulanGozlemleri(tutulan));
  if (uyusmazlik) g.push(...O.eskiUyusmazlikGozlemleri(uyusmazlik));
  d = O.gozlemIsle(d, g);
  const kapanis = [];
  if (tutulan && kanitlar) kapanis.push(...O.esitlikKapanisi(tutulan, kanitlar, zaman));
  // Yayın bütünlüğü: sorun → olay (KONTROL_ALTINDA), kurtarma sonrası ikinci doğrulama temizse kanıtlı kapanış, değilse deneme sayılır (sınır → INSAN_KARARI).
  const yayinSorunu = [];
  if (yayinDogrulama?.sorunVar) {
    const idler = [...yayinDogrulama.kayip, ...yayinDogrulama.farkli].map((y) => Number(/(\d+)\.json$/.exec(y)?.[1])).filter(Number.isFinite);
    const imza = String(kind ?? "?");
    d = O.gozlemIsle(d, [{ aile: "YAYIN_SIZINTISI", imza, kokNeden: "Yazılan veri ile main'deki yayın uyuşmuyor (manifest)", anahtar: `${calisma}|${(idler.length ? idler : [0]).join(",")}`, zaman, konumlar: idler.length ? idler : [0], durum: O.DURUM.KONTROL_ALTINDA }]);
    const id = O.olayId("YAYIN_SIZINTISI", imza);
    if (sonDogrulama && sonDogrulama.denetim !== "basarisiz" && !sonDogrulama.sorunVar) {
      d = O.gozlemIsle(d, [{ aile: "YAYIN_SIZINTISI", imza, tur: "kapanis", anahtar: `kurtarma|${calisma}`, zaman, konumlar: idler.length ? idler : [0],
        kanit: { karsilastirilabilir: true, tur: "YAYIN_MANIFEST_ESIT", alindi: zaman, calisma: String(calisma), beklenen: sonDogrulama.beklenen } }]);
    } else {
      const o = d.olaylar[id];
      if (o && (o.kurtarmaDenemeleri ?? []).length >= 2 && o.durum !== O.DURUM.INSAN_KARARI) d = O.durumAyarla(d, id, O.DURUM.INSAN_KARARI, { zaman, sebep: "kurtarma tekrar sınırı" });
      yayinSorunu.push({ kind, kayip: yayinDogrulama.kayip.length, farkli: yayinDogrulama.farkli.length, metaSorunu: yayinDogrulama.metaSorunu, durum: d.olaylar[id]?.durum });
    }
  }
  // Denetim başarısızlığı (manifest yok/bozuk, doğrulama/kurtarma hatası) AÇIK olaydır; başarılı kontrol gibi raporlanmaz (AUT-007).
  if (denetim?.beklenen) {
    const imza = String(kind ?? "?");
    if (denetim.basarisiz) d = O.gozlemIsle(d, [{ aile: "DENETIM_BASARISIZLIGI", imza, kokNeden: `Yayın bütünlüğü denetimi tamamlanamadı: ${denetim.sebep ?? "?"}`, anahtar: `${calisma}`, zaman, konumlar: [0], durum: O.DURUM.ACIK }]);
    else if (d.olaylar[O.olayId("DENETIM_BASARISIZLIGI", imza)]) d = O.gozlemIsle(d, [{ aile: "DENETIM_BASARISIZLIGI", imza, tur: "kapanis", anahtar: `tamam|${calisma}`, zaman, konumlar: [0], kanit: { karsilastirilabilir: true, tur: "DENETIM_TAMAM", alindi: zaman, calisma: String(calisma) } }]);
  }
  d = O.gozlemIsle(d, kapanis);
  return { defter: d, kapanisSayisi: kapanis.length, yayinSorunu };
}

async function denetimDurumu(e) {
  const beklenen = ["success", "failure"].includes(e.YAYIN_ADIMI ?? "");
  if (!beklenen) return { beklenen: false };
  const ilk = await oku(e.YAYIN_DOGRULAMA), son = await oku(e.YAYIN_DOGRULAMA_SON);
  const sebep = e.MANIFEST_ADIMI && e.MANIFEST_ADIMI !== "success" ? `manifest adımı ${e.MANIFEST_ADIMI}`
    : !ilk ? "doğrulama sonucu yok (manifest eksik/bozuk ya da adım çalışmadı)" : ilk.denetim === "basarisiz" ? ilk.sebep
    : !son ? "ikinci doğrulama sonucu yok" : son.denetim === "basarisiz" ? son.sebep : null;
  return { beklenen: true, basarisiz: !!sebep, sebep };
}

async function butunlukOzeti(e, denetim) {
  if (denetim?.basarisiz) return { denetimBasarisiz: true, sebep: denetim.sebep };
  if (!e.YAYIN_DOGRULAMA) return null;
  const b = (await oku(e.YAYIN_DOGRULAMA_SON)) ?? (await oku(e.YAYIN_DOGRULAMA));
  return b ? { sorunVar: b.sorunVar, kayip: b.kayip ?? [], farkli: b.farkli ?? [], yazilan: b.beklenen, yayinda: b.ok } : null;
}

export async function calistir(e = process.env) {
  const zaman = e.OLAY_ZAMAN ?? new Date().toISOString(), calisma = e.GITHUB_RUN_ID ?? "yerel";
  const dosya = e.OLAY_DEFTERI;
  if (!dosya) return { atlandi: true };
  const kurulumVar = !!(await oku(e.OLAY_KURULUM));
  const o = await D.defterOku(dosya, { kurulumVar });
  if (!["ok", "yok"].includes(o.durum)) {
    console.log(`::warning title=Olay defteri okunamadı::${o.durum}: ${o.sebep}; defter DEĞİŞTİRİLMEDİ`);
    return { durum: o.durum, sebep: o.sebep, markdown: `### Olay defteri sorunu\n\n**${o.durum}**: ${o.sebep}. Defter değiştirilmedi; insan kontrolü gerekir.\n` };
  }
  const kanitOzet = await oku(e.KARSILASTIRMA_OZET);
  const denetim = await denetimDurumu(e);
  const r = isle({ defter: o.defter, tutulan: await oku(e.AWQAT_TUTULAN_DEFTERI), uyusmazlik: await oku(e.AWQAT_UYUSMAZLIK_DEFTERI), kanitlar: kanitOzet?.kanitlar ?? null,
    yayinDogrulama: await oku(e.YAYIN_DOGRULAMA), sonDogrulama: await oku(e.YAYIN_DOGRULAMA_SON), denetim, kind: e.YAYIN_KIND, calisma, zaman });
  const guncel = await D.defterOku(dosya, { kurulumVar });
  const yazilacak = guncel.durum === "ok" ? D.birlestir(guncel.defter, r.defter) : guncel.durum === "yok" ? r.defter : null;
  if (!yazilacak) { console.log(`::warning title=Olay defteri yazılamadı::${guncel.durum}: ${guncel.sebep}`); return { durum: guncel.durum }; }
  await D.defterYaz(dosya, yazilacak);
  if (e.OLAY_KURULUM && !kurulumVar) await fs.writeFile(e.OLAY_KURULUM, JSON.stringify({ surum: 1, zaman }) + "\n");
  const kota = await oku(e.KOTA_DURUM);
  let kapsam2027Ozeti = null;
  const k27Yol = e.KAPSAM_2027_DEFTERI || path.join(path.dirname(dosya), "kapsam-2027.json");
  const k27Var = await fs.access(k27Yol).then(() => true, () => false);
  if (e.KAPSAM_2027_DEFTERI || k27Var) {
    try {
      let kd27 = await K27.takipOku(k27Yol);
      const sonDog = (await oku(e.YAYIN_DOGRULAMA_SON)) ?? (await oku(e.YAYIN_DOGRULAMA));
      if (sonDog && !sonDog.sorunVar && sonDog.denetim !== "basarisiz") {
        const onayIdler = Object.keys(kd27.kayitlar ?? {}).filter((id) => kd27.kayitlar[id]?.runId === String(calisma)).map(Number);
        if (onayIdler.length) {
          kd27 = K27.yayinOnayla(kd27, { cityIds: onayIdler, zaman, runId: calisma });
          await K27.takipYaz(k27Yol, kd27);
        }
      }
      kapsam2027Ozeti = K27.takipOzeti(kd27, { bugun: zaman.slice(0, 10) });
    } catch { /* pasif 2027 izleme hatası olay yönetimini etkilemez */ }
  }
  const opOzetGirdi = await oku(e.OPERASYON_OZET);
  const ekMd = (opOzetGirdi || kapsam2027Ozeti) ? ("\n" + operasyonOzetMarkdown({ sayaclar: opOzetGirdi, kapsam2027: kapsam2027Ozeti })) : "";
  const markdown = O.gunlukOzet({ defter: yazilacak, butunluk: await butunlukOzeti(e, denetim),
    kota: kota ? `kota-durum.json okundu (${kota.okumaZamani ?? "zaman bilinmiyor"})` : "bilinmiyor (kota-durum.json yok; olay kapanışı etkilenmedi)", zaman }) + ekMd;
  return { durum: "ok", markdown, ozet: { olay: Object.keys(yazilacak.olaylar).length, kapanis: r.kapanisSayisi, yayinSorunu: r.yayinSorunu, denetimBasarisiz: !!denetim.basarisiz, ...(kapsam2027Ozeti ? { kapsam2027: kapsam2027Ozeti } : {}) } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const r = await calistir();
    if (r.markdown) console.log(r.markdown);
    if (r.ozet) console.log(`OLAY_OZET ${JSON.stringify(r.ozet)}`);
  } catch (err) { console.log(`::warning title=Olay yönetimi adımı::${String(err.message).slice(0, 300)} (yayın etkilenmedi)`); }
  process.exitCode = 0;
}

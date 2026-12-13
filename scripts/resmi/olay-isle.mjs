// Pipeline entegrasyonu: mevcut Monthly / DateRange / yurt dışı workflow'larının SON adımı (yeni workflow yok).
// Çıkış her zaman 0: olay yönetimi hatası yayını, kotayı ya da doğrulamayı ETKİLEMEZ (adım yayından sonra ve continue-on-error).
// Girdi dosyaları ortam değişkenleriyle verilir; hiçbiri yoksa o kaynak atlanır (kota/özet bulunamazsa olay kapanışı etkilenmez).
import fs from "node:fs/promises";
import { realpathSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as O from "./olay-yonetimi.mjs";
import * as D from "./olay-defteri.mjs";
import { execFileSync } from "node:child_process";

const oku = async (f) => { if (!f) return null; try { return JSON.parse(await fs.readFile(f, "utf8")); } catch { return null; } };

/** Saf çekirdek. Dönüş: { defter, ozet }. defterDurumu: olay-defteri.defterOku sonucu (ok/yok dışında YAZMA yapılmaz). */
export function isle({ defter, tutulan, uyusmazlik, kanitlar, karantina, tohum, yayinDogrulama, sonDogrulama, anaKanit, denetim, kind, calisma, zaman }) {
  let d = defter;
  const g = [];
  if (tutulan) g.push(...O.monthlyTutulanGozlemleri(tutulan));
  if (uyusmazlik) g.push(...O.eskiUyusmazlikGozlemleri(uyusmazlik));
  if (karantina) g.push(...O.karantinaGozlemleri(karantina, tohum, zaman));
  d = O.gozlemIsle(d, g);
  const kapanis = [];
  if (tutulan && kanitlar) kapanis.push(...O.esitlikKapanisi(tutulan, kanitlar, zaman));
  if (karantina && anaKanit) kapanis.push(...O.karantinaKapanisi(d, karantina, anaKanit, zaman));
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
      // Sorun sürüyor. Deneme sayısı kurtarma ÖNCESİNDE (yayin-manifest kurtarmaOnKontrol) kalıcı deftere yazılır; burada yalnız sınır kontrol edilir.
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

const GUN_MS = 86_400_000;
/** Gerçek main'den (yalnız okuma) karantina kapanış kanıtı üretici. anaOku(yol) → Buffer|null. */
export async function anaKanitUretici({ anaOku, bugun, simdi }) {
  const metaB = anaOku("docs/v1/yurtdisi/vakit-meta.json"), resmiB = anaOku("docs/v1/yurtdisi/resmi/meta.json");
  if (!metaB || !resmiB) return { karantina: null, kanit: () => ({ gecerli: false, sebep: "main'de meta yok" }) };
  const meta = JSON.parse(metaB.toString("utf8"));
  const { capaKonumlari, dosyaOfsetDogrula } = await import("./yurtdisi-vakit-motor.mjs");
  const { sozlesme2Dogrula } = await import("./sozlesme2.mjs");
  let capa; try { capa = capaKonumlari(JSON.parse(resmiB.toString("utf8"))); } catch { capa = new Map(); }
  const hala = new Set((meta.karantina ?? []).map((k) => k.id));
  const esik = new Date(Date.parse(bugun + "T00:00:00Z") + 130 * GUN_MS).toISOString().slice(0, 10);
  const kanit = (id) => {
    try {
      if (hala.has(id)) return { gecerli: false, sebep: "main'de hâlâ karantinada" };
      const b = anaOku(`docs/v1/yurtdisi/vakitler/${id}.json`); if (!b) return { gecerli: false, sebep: "main'de dosya yok" };
      const d = JSON.parse(b.toString("utf8"));
      sozlesme2Dogrula(d, { simdi });
      const konum = capa.get(id); if (!konum?.tz) return { gecerli: false, sebep: "çapa/tz yok" };
      dosyaOfsetDogrula(d, konum.tz);                         // coğrafi anlam: dosya ofsetleri çapanın IANA saat dilimiyle uyumlu
      if (!(d.gecerlilik?.son > esik)) return { gecerli: false, sebep: "tarih kapsamı yetersiz" };
      return { gecerli: true };
    } catch (e) { return { gecerli: false, sebep: String(e.message).slice(0, 100) }; }
  };
  return { karantina: meta.karantina ?? [], kanit, meta };
}

function gitAnaOkuyucu() {
  try { execFileSync("git", ["fetch", "--no-tags", "--depth=1", "origin", "refs/heads/main"], { stdio: "ignore" }); } catch { return null; }
  return (yol) => { try { return execFileSync("git", ["show", `FETCH_HEAD:${yol}`], { stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 }); } catch { return null; } };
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

export async function calistir(e = process.env, { anaOku = null } = {}) {
  const zaman = e.OLAY_ZAMAN ?? new Date().toISOString(), calisma = e.GITHUB_RUN_ID ?? "yerel";
  const dosya = e.OLAY_DEFTERI;
  if (!dosya) return { atlandi: true };
  const kurulumVar = !!(await oku(e.OLAY_KURULUM));
  const o = await D.defterOku(dosya, { kurulumVar });
  if (!["ok", "yok"].includes(o.durum)) {
    // Bozuk / eksik / yeni şema: ASLA sıfırlanmaz ve üzerine yazılmaz. İnsan kontrolü gerekir.
    console.log(`::warning title=Olay defteri okunamadı::${o.durum}: ${o.sebep}; defter DEĞİŞTİRİLMEDİ`);
    return { durum: o.durum, sebep: o.sebep, markdown: `### Olay defteri sorunu\n\n**${o.durum}**: ${o.sebep}. Defter değiştirilmedi; insan kontrolü gerekir.\n` };
  }
  const tohum = await oku(e.KARANTINA_TOHUM ?? "config/karantina-sinif-tohumu.json");
  const kanitOzet = await oku(e.KARSILASTIRMA_OZET);
  // Karantina yaşam döngüsü GERÇEK main'e dayanır (yerel çalışma ağacına değil). Main okunamazsa karantina gözlemi/kapanışı yapılmaz.
  const oku_ = anaOku ?? (e.YURTDISI_KARANTINA === "evet" ? gitAnaOkuyucu() : null);
  const ana = oku_ ? await anaKanitUretici({ anaOku: oku_, bugun: zaman.slice(0, 10), simdi: zaman }) : null;
  const denetim = await denetimDurumu(e);
  const r = isle({ defter: o.defter, tutulan: await oku(e.AWQAT_TUTULAN_DEFTERI), uyusmazlik: await oku(e.AWQAT_UYUSMAZLIK_DEFTERI), kanitlar: kanitOzet?.kanitlar ?? null,
    karantina: ana?.karantina ?? null, tohum, yayinDogrulama: await oku(e.YAYIN_DOGRULAMA), sonDogrulama: await oku(e.YAYIN_DOGRULAMA_SON), anaKanit: ana?.kanit ?? null, denetim, kind: e.YAYIN_KIND, calisma, zaman });
  // Eşzamanlı yazım: diskteki güncel defter ile birleştir, sonra atomik yaz.
  const guncel = await D.defterOku(dosya, { kurulumVar });
  const yazilacak = guncel.durum === "ok" ? D.birlestir(guncel.defter, r.defter) : guncel.durum === "yok" ? r.defter : null;
  if (!yazilacak) { console.log(`::warning title=Olay defteri yazılamadı::${guncel.durum}: ${guncel.sebep}`); return { durum: guncel.durum }; }
  await D.defterYaz(dosya, yazilacak);
  if (e.OLAY_KURULUM && !kurulumVar) await fs.writeFile(e.OLAY_KURULUM, JSON.stringify({ surum: 1, zaman }) + "\n");
  const kota = await oku(e.KOTA_DURUM);
  const karDag = ana?.karantina ? O.karantinaDagilimi(ana.karantina, tohum, { bugun: zaman.slice(0, 10) }) : null;
  const markdown = O.gunlukOzet({ defter: yazilacak, karantina: karDag, butunluk: await butunlukOzeti(e, denetim),
    kota: kota ? `kota-durum.json okundu (${kota.okumaZamani ?? "zaman bilinmiyor"})` : "bilinmiyor (kota-durum.json yok; olay kapanışı etkilenmedi)", zaman });
  return { durum: "ok", markdown, ozet: { olay: Object.keys(yazilacak.olaylar).length, kapanis: r.kapanisSayisi, yayinSorunu: r.yayinSorunu, denetimBasarisiz: !!denetim.basarisiz } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const r = await calistir();
    if (r.markdown) console.log(r.markdown);
    if (r.ozet) console.log(`OLAY_OZET ${JSON.stringify(r.ozet)}`);
  } catch (err) { console.log(`::warning title=Olay yönetimi adımı::${String(err.message).slice(0, 300)} (yayın etkilenmedi)`); }
  process.exitCode = 0;
}

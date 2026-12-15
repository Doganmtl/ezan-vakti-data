// Operasyon olay yönetimi (O1–O4 çekirdeği, Türkiye kapsamı): saf, ağsız, çevrimdışı.
// Mevcut Türkiye kayıtlarını (monthly-tutulan.json, uyusmazlik.json, yayın bütünlüğü) OKUR ve tek bir olay görünümü üretir.
import crypto from "node:crypto";

export const DURUM = Object.freeze({ ACIK: "ACIK", KONTROL_ALTINDA: "KONTROL_ALTINDA", DOGRULAMA_BEKLIYOR: "DOGRULAMA_BEKLIYOR", COZULDU: "COZULDU", INSAN_KARARI: "INSAN_KARARI" });

// ---- Olay kaydı (O1) ----
/** Olay kimliği = kök neden parmak izi: aynı imza aynı olaydır (tekrar sayısı artar, yeni olay açılmaz). */
export const olayId = (aile, imza) => "O-" + crypto.createHash("sha256").update(`${aile}|${imza}`).digest("hex").slice(0, 12);

export const OLAY_SURUM = 2;
export const SINIR = Object.freeze({ anahtar: 50, cozumGecmisi: 30, kanit: 30 });
export const defterBos = () => ({ surum: OLAY_SURUM, olaylar: {} });

const olayBos = (g) => ({ id: olayId(g.aile, g.imza), aile: g.aile, imza: g.imza, kokNeden: g.kokNeden ?? null, durum: DURUM.ACIK, ilkGorulme: g.zaman, sonGorulme: g.zaman, tekrar: 0,
  konumlar: [], konumDurum: {}, cozulenKonumlar: [], anahtarlar: [], kapanisAnahtarlari: [], cozumGecmisi: [], kanitlar: [], kurtarmaDenemeleri: [], cozum: null });
export const kapaliKonumlar = (konumlar, kd) => konumlar.filter((k) => kd?.[k]?.d === "kapali");
const sirala = (a) => [...new Set(a)].sort((x, y) => x - y);

/**
 * Gözlemleri deftere işler. İdempotent: aynı (olay, anahtar) ikinci kez sayılmaz.
 *  tespit  (varsayılan): { aile, imza, kokNeden?, anahtar, zaman, konumlar, durum? }  → konum açılır/yeniden açılır, tekrar sayılır.
 *  kapanis: { tur: "kapanis", aile, imza, anahtar, zaman, konumlar, kanit }  → YALNIZ karşılaştırılabilir kanıtla (kanit.karsilastirilabilir === true)
 *           ve yalnız olayda zaten bulunan konumlar için; tüm konumlar kapanınca olay COZULDU olur.
 * D28 tutulan olay KONTROL_ALTINDA kalır; doğrudan COZULDU durumu gözlemle verilemez.
 */
export function gozlemIsle(defter, gozlemler) {
  if (defter?.surum !== OLAY_SURUM) throw new Error("olay defteri şema sürümü uyumsuz (önce göç ettirin)");
  const olaylar = { ...defter.olaylar };
  for (const g of gozlemler) {
    if (g.durum === DURUM.COZULDU) throw new Error("COZULDU durumu doğrudan verilemez: kanıtlı kapanış gerekir");
    const id = olayId(g.aile, g.imza);
    const o = olaylar[id] ?? olayBos(g);
    if (o.anahtarlar.includes(g.anahtar) || (o.kapanisAnahtarlari ?? []).includes(g.anahtar)) { olaylar[id] = o; continue; }
    const kapanisMi = g.tur === "kapanis";
    const yeni = { ...o, anahtarlar: kapanisMi ? o.anahtarlar : [...o.anahtarlar, g.anahtar].slice(-SINIR.anahtar), kapanisAnahtarlari: kapanisMi ? [...(o.kapanisAnahtarlari ?? []), g.anahtar].slice(-SINIR.anahtar) : (o.kapanisAnahtarlari ?? []), kokNeden: o.kokNeden ?? g.kokNeden ?? null,
      sonGorulme: g.zaman > o.sonGorulme ? g.zaman : o.sonGorulme, ilkGorulme: g.zaman < o.ilkGorulme ? g.zaman : o.ilkGorulme };
    if (g.tur === "kapanis") {
      if (g.kanit?.karsilastirilabilir !== true) throw new Error("kapanış karşılaştırılabilir doğrulama kanıtı gerektirir");
      const kapanan = sirala((g.konumlar ?? []).filter((k) => o.konumlar.includes(k)));
      if (!kapanan.length) { olaylar[id] = { ...o, kapanisAnahtarlari: yeni.kapanisAnahtarlari }; continue; }
      yeni.konumDurum = { ...o.konumDurum, ...Object.fromEntries(kapanan.map((k) => [k, { d: "kapali", z: g.zaman }])) };
      yeni.cozulenKonumlar = kapaliKonumlar(yeni.konumlar, yeni.konumDurum);
      yeni.cozumGecmisi = [...o.cozumGecmisi, { zaman: g.zaman, konumlar: kapanan, tur: g.kanit.tur ?? "?" }].slice(-SINIR.cozumGecmisi);
      yeni.kanitlar = [...o.kanitlar, { zaman: g.zaman, ...g.kanit }].slice(-SINIR.kanit);
      const hepsi = yeni.konumlar.every((k) => yeni.cozulenKonumlar.includes(k));
      if (hepsi) { yeni.durum = DURUM.COZULDU; yeni.cozum = { tur: g.kanit.tur, zaman: g.zaman, dogrulandi: true, kanit: g.kanit }; }
      else yeni.durum = o.durum === DURUM.COZULDU ? DURUM.KONTROL_ALTINDA : o.durum;
    } else {
      yeni.tekrar = o.tekrar + 1;
      yeni.konumlar = sirala([...o.konumlar, ...(g.konumlar ?? [])]);
      yeni.konumDurum = { ...o.konumDurum, ...Object.fromEntries((g.konumlar ?? []).map((k) => [k, { d: "acik", z: g.zaman }])) };
      yeni.cozulenKonumlar = kapaliKonumlar(yeni.konumlar, yeni.konumDurum);
      yeni.durum = g.durum ?? (o.durum === DURUM.COZULDU ? DURUM.ACIK : o.durum);
      if (o.durum === DURUM.COZULDU) { yeni.cozum = null; yeni.yenidenAcilma = (o.yenidenAcilma ?? 0) + 1; }
    }
    olaylar[id] = yeni;
  }
  return { surum: OLAY_SURUM, olaylar };
}

/** İnsan kararı / durum geçişi (kurtarma sınırı, bozuk kanıt vb.). COZULDU'ya geçiş buradan yapılamaz. */
export function durumAyarla(defter, id, durum, { zaman, sebep }) {
  if (durum === DURUM.COZULDU) throw new Error("COZULDU yalnız kanıtlı kapanışla olur");
  const o = defter.olaylar[id]; if (!o) throw new Error("olay yok");
  return { ...defter, olaylar: { ...defter.olaylar, [id]: { ...o, durum, durumNotu: { zaman, sebep } } } };
}

/** Çözüm kütüphanesi: daha önce DOĞRULANMIŞ çözümü olan imza için kayıt. */
export function cozumOner(defter, aile, imza) {
  const o = defter.olaylar[olayId(aile, imza)];
  return o?.cozum?.dogrulandi ? o.cozum : null;
}

const dkOf = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s)); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const VAKIT = ["İmsak", "Güneş", "Öğle", "İkindi", "Akşam", "Yatsı"];
export const DAKIKA_KOK_NEDEN = "Monthly–DateRange vakit yuvarlama farkı (D28: yayındaki veri korundu)";

/** monthly-tutulan.json (D28) → tespit gözlemleri (KONTROL_ALTINDA). İmza: vakit adı + yön; konum başına anahtar. */
export function monthlyTutulanGozlemleri(kayit) {
  const out = [];
  for (const [id, v] of Object.entries(kayit?.ilceler ?? {})) {
    const e = dkOf(v.eski), y = dkOf(v.yeni);
    const yon = e === null || y === null ? "?" : y > e ? "+" : y < e ? "-" : "0";
    out.push({ aile: "DAKIKA_SAPMASI", imza: `${VAKIT[v.vakit] ?? v.vakit}|${yon}`, kokNeden: DAKIKA_KOK_NEDEN, anahtar: `${id}|${v.tarih}|${v.eski}>${v.yeni}|${v.sayi}`, zaman: v.sonTespit, konumlar: [Number(id)], durum: DURUM.KONTROL_ALTINDA });
  }
  return out;
}

/**
 * Gerçek eşitlik kanıtı → kapanış gözlemleri. kanitlar: [{ id, sonuc, ilk, son, alindi, calisma }] (aylik-dogrulama.karsilastir çıktısından).
 * Kapanır YALNIZ: sonuc "esit" + karşılaştırma penceresi tutulan tarihi kapsıyor + kanıt, son tespitten SONRA alınmış.
 */
export function esitlikKapanisi(kayit, kanitlar, zaman) {
  const kn = new Map((kanitlar ?? []).map((k) => [Number(k.id), k]));
  const out = [];
  for (const [id, v] of Object.entries(kayit?.ilceler ?? {})) {
    const k = kn.get(Number(id));
    if (!k || k.sonuc !== "esit" || !k.ilk || !k.son || !k.alindi) continue;
    if (!(k.ilk <= v.tarih && v.tarih <= k.son)) continue;
    if (!(Date.parse(k.alindi) > Date.parse(v.sonTespit))) continue;
    const g = monthlyTutulanGozlemleri({ ilceler: { [id]: v } })[0];
    out.push({ aile: g.aile, imza: g.imza, tur: "kapanis", anahtar: `esit|${id}|${k.alindi}`, zaman, konumlar: [Number(id)],
      kanit: { karsilastirilabilir: true, tur: "MONTHLY_ESITLIK", ilk: k.ilk, son: k.son, alindi: k.alindi, calisma: String(k.calisma ?? "") } });
  }
  return out;
}

/** D25 uyusmazlik.json eski olaylarını D28 sonrası görünüme çevirir: MANUAL_REVIEW_REQUIRED → KONTROL_ALTINDA (çözülmüş SAYILMAZ). */
export function eskiUyusmazlikGozlemleri(uyusmazlik) {
  return (uyusmazlik?.olaylar ?? []).map((o) => ({ aile: "DAKIKA_SAPMASI", imza: `eski-${o.id}`, kokNeden: "D28 öncesi Monthly–DateRange farkı (D25 kaydı)", anahtar: `${o.id}|${o.tespitSayisi ?? 1}`, zaman: o.sonTespit ?? o.ilkTespit, konumlar: (o.ilceler ?? []).map((i) => i.id),
    durum: o.durum === "MANUAL_REVIEW_REQUIRED" ? DURUM.KONTROL_ALTINDA : DURUM.ACIK }));
}

// ---- Yayın bütünlüğü (O3) ----
export function yayinButunlugu(yazilan, yayinda) {
  const kayip = [], farkli = [];
  for (const [id, sha] of Object.entries(yazilan)) {
    if (!(id in yayinda)) kayip.push(Number(id)); else if (yayinda[id] !== sha) farkli.push(Number(id));
  }
  const fazla = Object.keys(yayinda).filter((id) => !(id in yazilan)).map(Number);
  return { sorunVar: kayip.length + farkli.length > 0, yazilan: Object.keys(yazilan).length, yayinda: Object.keys(yayinda).length, kayip: kayip.sort((a, b) => a - b), farkli: farkli.sort((a, b) => a - b), fazla: fazla.sort((a, b) => a - b) };
}

/** Kurtarma döngüsü sınırı: aynı sorun için en çok `azami` otomatik deneme; sonra güvenli durdur (insan kararı). Idempotent: aynı koşu iki kez sayılmaz. */
export function kurtarmaDenemesi(olay, calisma, azami = 2) {
  const gecmis = olay.kurtarmaDenemeleri ?? [];
  if (gecmis.includes(calisma)) return { izin: false, sebep: "bu-calisma-zaten-denendi", olay };
  if (gecmis.length >= azami) return { izin: false, sebep: "tekrar-siniri", olay: { ...olay, durum: DURUM.INSAN_KARARI } };
  return { izin: true, olay: { ...olay, kurtarmaDenemeleri: [...gecmis, calisma] } };
}

// ---- Günlük özet (G) ----
export function gunlukOzet({ defter, butunluk = null, kota = null, zaman }) {
  const olaylar = Object.values(defter.olaylar);
  const sayi = (d) => olaylar.filter((o) => o.durum === d).length;
  const tekrar = olaylar.filter((o) => o.tekrar > 1).length;
  const insan = olaylar.filter((o) => o.durum === DURUM.INSAN_KARARI);
  const yeni = olaylar.filter((o) => o.ilkGorulme >= zaman.slice(0, 10)).length;
  const cozulen = olaylar.filter((o) => o.durum === DURUM.COZULDU && (o.cozum?.zaman ?? "") >= zaman.slice(0, 10)).length;
  const satir = [`# Operasyon özeti (${zaman})`, "",
    `| Gösterge | Değer |`, `|---|---|`,
    `| Yeni olay | ${yeni} |`, `| Otomatik çözülen (bugün) | ${cozulen} |`, `| Kontrol altında | ${sayi(DURUM.KONTROL_ALTINDA)} |`, `| Açık | ${sayi(DURUM.ACIK)} |`, `| Doğrulama bekliyor | ${sayi(DURUM.DOGRULAMA_BEKLIYOR)} |`, `| Tekrarlayan | ${tekrar} |`,
    `| İnsan kararı gereken olay | ${insan.length} |`];
  if (butunluk?.denetimBasarisiz) satir.push(`| Yayın bütünlüğü | **DENETLENEMEDİ**: ${butunluk.sebep ?? "?"} |`);
  else if (butunluk) satir.push(`| Yayın bütünlüğü | ${butunluk.sorunVar ? `SORUN: kayıp ${butunluk.kayip.length}, farklı ${butunluk.farkli.length}` : `temiz (${butunluk.yazilan}/${butunluk.yayinda})`} |`);
  if (kota) satir.push(`| Kota tüketimi | ${kota} |`);
  const gercek = insan.length + (butunluk?.sorunVar || butunluk?.denetimBasarisiz ? 1 : 0);
  satir.push("", gercek ? `**Bugün insan müdahalesi gerekir: EVET (${gercek})**` : "**Bugün insan müdahalesi gerekir: HAYIR**", "");
  return satir.join("\n");
}

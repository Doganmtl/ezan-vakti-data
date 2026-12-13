// Operasyon olay yönetimi (O1–O4 çekirdeği): saf, ağsız, çevrimdışı. Mevcut kayıtları (monthly-tutulan.json, uyusmazlik.json,
// vakit-meta.json karantinası) OKUR ve tek bir olay görünümü üretir; hiçbir kuralı, eşiği, kotayı ya da karantina davranışını değiştirmez.
// Yalnız etiketler ve raporlar: karantina süreleri/yeniden deneme politikası aynen kalır (parmak izi yalnız ÖNİZLEME).
import crypto from "node:crypto";

export const DURUM = Object.freeze({ ACIK: "ACIK", KONTROL_ALTINDA: "KONTROL_ALTINDA", DOGRULAMA_BEKLIYOR: "DOGRULAMA_BEKLIYOR", COZULDU: "COZULDU", INSAN_KARARI: "INSAN_KARARI" });

/** Sınıf başına güvenli prosedür. insanKarari: rutin otomasyonla çözülemez, Dogan'ın kararı gerekir. */
export const SINIFLAR = Object.freeze({
  GECE_YARISI_SOZLESMESI: { ad: "Gece yarısı veri sözleşmesi", prosedur: "Yol A şalteri (YATSI_GECE_GECISI_ETKIN) 13 Ara 2026 Dogan onayıyla açıldı; gece geçişli dosya yalnız vakitler-ya adresine yazılır; bu sınıf O5 parmak izi ile yeniden değerlendirilir.", yenidenDeneme: "yol-a-acik", insanKarari: false, bagimlilik: { mobil: true, diyanet: false }, otomatik: "kosullu", onay: "Yol A şalteri açıldı (Dogan onayı, 13 Ara 2026); kapatmak da açık onay ister" },
  COGRAFI_CAPA: { ad: "Coğrafi çapa uyuşmazlığı", prosedur: "Çevrimdışı çapa aday seçici (D26 kuralları aynen); net aday toplu onaya hazırlanır, belirsiz aday zorla yayınlanmaz.", yenidenDeneme: "capa-degisti", insanKarari: false, bagimlilik: { mobil: false, diyanet: false }, otomatik: "hazirlik", onay: "Çapa değişikliği toplu onay ister (D26 aynen)" },
  DIYANET_KAYNAK: { ad: "Diyanet kaynak doğrulaması", prosedur: "Kaynak verisi değişmiş olabilir: normal karantina süresinde yeniden denenir; kural gevşetilmez.", yenidenDeneme: "her-zaman", insanKarari: false, bagimlilik: { mobil: false, diyanet: true }, otomatik: "kosullu", onay: null },
  KUTUP: { ad: "Kutup bölgesi", prosedur: "Diyanet ne verirse o; eksik vakit boş gösterimi mobil sözleşmeye bağlıdır.", yenidenDeneme: "sozlesme-degisti", insanKarari: true, bagimlilik: { mobil: true, diyanet: false }, otomatik: "hayir", onay: "Mobil sözleşme kararı" },
  SAAT_DILIMI: { ad: "Saat dilimi uyuşmazlığı", prosedur: "Çapa saat dilimi kararı Dogan'ındır (katalog değişikliği onay ister).", yenidenDeneme: "karar-sonrasi", insanKarari: true, bagimlilik: { mobil: false, diyanet: false }, otomatik: "hayir", onay: "Saat dilimi kararı Dogan'ındır" },
  GECICI_TEKNIK: { ad: "Geçici teknik hata", prosedur: "Sonraki zamanlanmış koşuda aynı yolla yeniden denenir.", yenidenDeneme: "her-zaman", insanKarari: false, bagimlilik: { mobil: false, diyanet: false }, otomatik: "evet", onay: null },
  BELIRSIZ: { ad: "Belirsiz kök neden", prosedur: "Otomatik işlem yok; kanıt toplandıkça sınıflanır.", yenidenDeneme: "her-zaman", insanKarari: true, bagimlilik: { mobil: false, diyanet: false }, otomatik: "hayir", onay: "Kanıt gelene kadar karar yok" },
});

const IZINLI = [-60, 0, 60];

/** Tek karantina kaydını sınıflar. tohum: config/karantina-sinif-tohumu.json (kanıtlı analiz), yoksa tanı+kod kuralları. */
export function karantinaSinifla(k, tohum = null) {
  const t = tohum?.siniflar?.[String(k.id)];
  if (t && SINIFLAR[t]) return { sinif: t, kanit: "analiz-tohumu" };
  const tani = k.tani;
  if (tani) {
    if (tani.n === "kesin" || tani.n === "olasi") return { sinif: "GECE_YARISI_SOZLESMESI", kanit: `tani-gece-${tani.n}` };
    const d = tani.f?.d;
    if (Number.isFinite(d) && !IZINLI.includes(d)) return { sinif: Math.abs(d) >= 120 && d % 60 === 0 ? "SAAT_DILIMI" : "COGRAFI_CAPA", kanit: "tani-ofset" };
    if (tani.k === 0) return { sinif: "COGRAFI_CAPA", kanit: "tani-kimlik" };
  }
  if (k.kod === "GECE_YARISI") return { sinif: "GECE_YARISI_SOZLESMESI", kanit: "kod" };
  if (k.kod === "TABAN") return { sinif: "COGRAFI_CAPA", kanit: "kod" };
  if (k.kod === "DOGRULAMA") return { sinif: "DIYANET_KAYNAK", kanit: "kod-dusuk" };
  if (k.kod === "GECICI" || k.kod === "AG") return { sinif: "GECICI_TEKNIK", kanit: "kod" };
  // D30 site sağlaması: SAGLAMA = hiçbir API adayı sitedekiyle eşleşmedi (Diyanet kaynak sorunu), SITE = site okunamadı (geçici teknik).
  if (k.kod === "SAGLAMA") return { sinif: "DIYANET_KAYNAK", kanit: "kod-dusuk" };
  if (k.kod === "SITE" || k.kod === "SITE_KAPSAM") return { sinif: "GECICI_TEKNIK", kanit: "kod" };
  return { sinif: "BELIRSIZ", kanit: "yok" };
}

const GUVEN_SIRA = { yok: 0, dusuk: 1, orta: 2, yuksek: 3 };
const KANIT_GUVEN = { "analiz-tohumu": "orta", "tani-gece-kesin": "yuksek", "tani-gece-olasi": "dusuk", "tani-ofset": "orta", "tani-kimlik": "orta", kod: "dusuk", "kod-dusuk": "dusuk", yok: "yok" };

/** Karantina kaydı için tam sınıflandırma: kök neden, güven, kanıt, önerilen çözüm, otomatik çözülebilirlik, bağımlılıklar, insan kararı, sonraki değerlendirme.
 *  Düşük/yok güven KESİN kök neden değildir (kokNedenKesin=false) ve hiçbir otomatik prosedür seçmez. Sınıflandırma yayın izni VERMEZ (yayinIzni=false). */
export function karantinaZengin(k, tohum = null) {
  const r = karantinaSinifla(k, tohum), s = SINIFLAR[r.sinif];
  let guven = tohum?.guven?.[String(k.id)] && r.kanit === "analiz-tohumu" ? tohum.guven[String(k.id)] : KANIT_GUVEN[r.kanit] ?? "yok";
  const kesin = GUVEN_SIRA[guven] >= GUVEN_SIRA.orta;
  return { id: k.id, kokNedenSinifi: r.sinif, kokNeden: s.ad, guven, kokNedenKesin: kesin, kanit: r.kanit, onerilenCozum: s.prosedur,
    otomatikCozulebilir: kesin ? s.otomatik : "hayir",
    bagimlilik: { insanKarari: s.insanKarari || !kesin, mobilGelistirme: s.bagimlilik.mobil, diyanetKaynagi: s.bagimlilik.diyanet },
    onay: s.onay, sonrakiDegerlendirme: { kosul: s.yenidenDeneme, tarih: k.sonrakiDeneme ?? null }, yayinIzni: false };
}

export function karantinaDagilimi(karantina, tohum = null, { bugun = null } = {}) {
  const sinif = {}, kanit = {}, liste = [];
  for (const k of karantina ?? []) {
    const z = karantinaZengin(k, tohum);
    sinif[z.kokNedenSinifi] = (sinif[z.kokNedenSinifi] ?? 0) + 1;
    kanit[z.kanit] = (kanit[z.kanit] ?? 0) + 1;
    liste.push({ ...z, sinif: z.kokNedenSinifi, insanKarari: z.bagimlilik.insanKarari, sonrakiDeneme: k.sonrakiDeneme, vadesiGeldi: !!bugun && k.sonrakiDeneme <= bugun });
  }
  const guven = {}; for (const x of liste) guven[x.guven] = (guven[x.guven] ?? 0) + 1;
  return { toplam: liste.length, sinif, kanit, guven, insanKarariGereken: liste.filter((x) => x.insanKarari).length, mobilBagimli: liste.filter((x) => x.bagimlilik.mobilGelistirme).length,
    diyanetBagimli: liste.filter((x) => x.bagimlilik.diyanetKaynagi).length, kesinOlmayan: liste.filter((x) => !x.kokNedenKesin).length, liste };
}

/** O5 ÖNİZLEME (davranış değiştirmez): ret girdisi değişmediyse yeniden deneme "boş" olur. Parmak izi sınıf+kod+tanı+kapı sürümü+Yol A durumu. */
export function girdiParmakIzi(k, { sinif, kapiSurumu = "1", yolAAcik = false, capaSurumu = "" } = {}) {
  const girdi = JSON.stringify([k.id, k.kod, sinif, k.tani ?? null, kapiSurumu, !!yolAAcik, capaSurumu]);
  return crypto.createHash("sha256").update(girdi).digest("hex").slice(0, 16);
}

/** Yeniden deneme önizlemesi: hangi kayıtlar "boş deneme" olurdu? Yalnız sayar. `onceki`: {id: parmakIzi} (önceki ret anındaki). */
export function yenidenDenemeOnizleme(dagilim, karantina, onceki = {}, baglam = {}) {
  const id2k = new Map((karantina ?? []).map((k) => [k.id, k]));
  let bos = 0, denenecek = 0;
  for (const x of dagilim.liste) {
    const politika = SINIFLAR[x.sinif].yenidenDeneme;
    const iz = girdiParmakIzi(id2k.get(x.id), { ...baglam, sinif: x.sinif });
    if (politika !== "her-zaman" && onceki[x.id] === iz) bos++; else denenecek++;
  }
  return { bosOlacak: bos, denenecek };
}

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
      if (!kapanan.length) { olaylar[id] = { ...o, kapanisAnahtarlari: yeni.kapanisAnahtarlari }; continue; } // olayda olmayan konum kapatılamaz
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
      yeni.konumDurum = { ...o.konumDurum, ...Object.fromEntries((g.konumlar ?? []).map((k) => [k, { d: "acik", z: g.zaman }])) }; // yeniden görülen konum yeniden açılır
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

/** Çözüm kütüphanesi: daha önce DOĞRULANMIŞ çözümü olan imza için kayıt (yalnız öneri; uygulama prosedür kütüphanesi koşullarına bağlıdır). */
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
 * "ortak-yok", "tutuldu", "degisti", kanıtı olmayan/kontrol edilmeyen konum: eşit KABUL EDİLMEZ.
 */
export function esitlikKapanisi(kayit, kanitlar, zaman) {
  const kn = new Map((kanitlar ?? []).map((k) => [Number(k.id), k]));
  const out = [];
  for (const [id, v] of Object.entries(kayit?.ilceler ?? {})) {
    const k = kn.get(Number(id));
    if (!k || k.sonuc !== "esit" || !k.ilk || !k.son || !k.alindi) continue;
    if (!(k.ilk <= v.tarih && v.tarih <= k.son)) continue;       // tutulan tarih karşılaştırma kapsamında değil
    if (!(Date.parse(k.alindi) > Date.parse(v.sonTespit))) continue; // kanıt tespitten eski/aynı çalışma: sayılmaz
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

/** vakit-meta karantinası → tespit gözlemleri. İnsan kararı gereken sınıf INSAN_KARARI, diğerleri KONTROL_ALTINDA (karantina kapısı zaten tutuyor). */
export function karantinaGozlemleri(karantina, tohum, zaman) {
  return (karantina ?? []).map((k) => {
    const r = karantinaSinifla(k, tohum);
    return { aile: "KARANTINA", imza: r.sinif, kokNeden: SINIFLAR[r.sinif].ad, anahtar: `${k.id}|${k.ilkRed}`, zaman: k.sonRed ? `${k.sonRed}T00:00:00.000Z` : zaman, konumlar: [k.id],
      durum: SINIFLAR[r.sinif].insanKarari ? DURUM.INSAN_KARARI : DURUM.KONTROL_ALTINDA };
  });
}
/**
 * Karantina kapanışı (AUT-008): YEREL dosya varlığı yetmez. anaKanit(id) → { gecerli: bool, sebep? } GERÇEK main üzerinde doğrulanmış kanıttır
 * (konum kimliği, geçerli dosya, ofset/coğrafi anlam, yeterli tarih kapsamı, güncel main vakit-meta'da karantinadan çıkmış). Kanıt yoksa kapanmaz.
 */
export function karantinaKapanisi(defter, karantina, anaKanit, zaman) {
  const hala = new Set((karantina ?? []).map((k) => k.id));
  const out = [];
  for (const o of Object.values(defter.olaylar)) {
    if (o.aile !== "KARANTINA") continue;
    const kapanacak = o.konumlar.filter((k) => !o.cozulenKonumlar.includes(k) && !hala.has(k) && anaKanit(k)?.gecerli === true);
    if (kapanacak.length) out.push({ aile: o.aile, imza: o.imza, tur: "kapanis", anahtar: `yayin|${zaman}|${kapanacak.join(",")}`, zaman, konumlar: kapanacak, kanit: { karsilastirilabilir: true, tur: "KARANTINADAN_CIKTI_MAIN_DOGRULANDI", alindi: zaman } });
  }
  return out;
}

// ---- Yayın bütünlüğü (O3) ----
/**
 * Yazılan ↔ yayınlanan karşılaştırması (saf). yazilan/yayinda: {id: sha256}. Dönüş: kayıp (hiç yok), farkli (içerik/SHA ayrı), fazla.
 * Kayıp ya da farklı varsa sızıntı vardır: hedefler zaten "yok/bekleyen" kaldığından sonraki zamanlanmış koşu yeniden alır; Diyanet isteği YOK.
 */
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
export function gunlukOzet({ defter, karantina = null, butunluk = null, kota = null, zaman }) {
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
  if (karantina) satir.push(`| Karantina (toplam / insan kararı) | ${karantina.toplam} / ${karantina.insanKarariGereken} |`, `| Karantina dağılımı | ${Object.entries(karantina.sinif).map(([k, v]) => `${k}: ${v}`).join(", ") || "—"} |`);
  if (butunluk?.denetimBasarisiz) satir.push(`| Yayın bütünlüğü | **DENETLENEMEDİ**: ${butunluk.sebep ?? "?"} |`);
  else if (butunluk) satir.push(`| Yayın bütünlüğü | ${butunluk.sorunVar ? `SORUN: kayıp ${butunluk.kayip.length}, farklı ${butunluk.farkli.length}` : `temiz (${butunluk.yazilan}/${butunluk.yayinda})`} |`);
  if (kota) satir.push(`| Kota tüketimi | ${kota} |`);
  const gercek = insan.length + (butunluk?.sorunVar || butunluk?.denetimBasarisiz ? 1 : 0);
  satir.push("", gercek ? `**Bugün insan müdahalesi gerekir: EVET (${gercek})**` : "**Bugün insan müdahalesi gerekir: HAYIR**", "");
  return satir.join("\n");
}

// Operasyon olay yönetimi (O1–O4 çekirdeği): saf, ağsız, çevrimdışı. Mevcut kayıtları (monthly-tutulan.json, uyusmazlik.json,
// vakit-meta.json karantinası) OKUR ve tek bir olay görünümü üretir; hiçbir kuralı, eşiği, kotayı ya da karantina davranışını değiştirmez.
// Yalnız etiketler ve raporlar: karantina süreleri/yeniden deneme politikası aynen kalır (parmak izi yalnız ÖNİZLEME).
import crypto from "node:crypto";

export const DURUM = Object.freeze({ ACIK: "ACIK", KONTROL_ALTINDA: "KONTROL_ALTINDA", DOGRULAMA_BEKLIYOR: "DOGRULAMA_BEKLIYOR", COZULDU: "COZULDU", INSAN_KARARI: "INSAN_KARARI" });

/** Sınıf başına güvenli prosedür. insanKarari: rutin otomasyonla çözülemez, Dogan'ın kararı gerekir. */
export const SINIFLAR = Object.freeze({
  GECE_YARISI_SOZLESMESI: { ad: "Gece yarısı veri sözleşmesi", prosedur: "Yol A şalteri (YATSI_GECE_GECISI_ETKIN) mobil yayından sonra onayla açılır; açıldığında bu sınıf yeniden değerlendirilir.", yenidenDeneme: "yol-a-acik", insanKarari: false },
  COGRAFI_CAPA: { ad: "Coğrafi çapa uyuşmazlığı", prosedur: "Çevrimdışı çapa aday seçici (D26 kuralları aynen); net aday toplu onaya hazırlanır, belirsiz aday zorla yayınlanmaz.", yenidenDeneme: "capa-degisti", insanKarari: false },
  DIYANET_KAYNAK: { ad: "Diyanet kaynak doğrulaması", prosedur: "Kaynak verisi değişmiş olabilir: normal karantina süresinde yeniden denenir; kural gevşetilmez.", yenidenDeneme: "her-zaman", insanKarari: false },
  KUTUP: { ad: "Kutup bölgesi", prosedur: "Diyanet ne verirse o; eksik vakit boş gösterimi mobil sözleşmeye bağlıdır.", yenidenDeneme: "sozlesme-degisti", insanKarari: true },
  SAAT_DILIMI: { ad: "Saat dilimi uyuşmazlığı", prosedur: "Çapa saat dilimi kararı Dogan'ındır (katalog değişikliği onay ister).", yenidenDeneme: "karar-sonrasi", insanKarari: true },
  GECICI_TEKNIK: { ad: "Geçici teknik hata", prosedur: "Sonraki zamanlanmış koşuda aynı yolla yeniden denenir.", yenidenDeneme: "her-zaman", insanKarari: false },
  BELIRSIZ: { ad: "Belirsiz kök neden", prosedur: "Otomatik işlem yok; kanıt toplandıkça sınıflanır.", yenidenDeneme: "her-zaman", insanKarari: true },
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
  return { sinif: "BELIRSIZ", kanit: "yok" };
}

export function karantinaDagilimi(karantina, tohum = null, { bugun = null } = {}) {
  const sinif = {}, kanit = {}, liste = [];
  for (const k of karantina ?? []) {
    const r = karantinaSinifla(k, tohum);
    sinif[r.sinif] = (sinif[r.sinif] ?? 0) + 1;
    kanit[r.kanit] = (kanit[r.kanit] ?? 0) + 1;
    liste.push({ id: k.id, sinif: r.sinif, kanit: r.kanit, insanKarari: SINIFLAR[r.sinif].insanKarari, sonrakiDeneme: k.sonrakiDeneme, vadesiGeldi: !!bugun && k.sonrakiDeneme <= bugun });
  }
  return { toplam: liste.length, sinif, kanit, insanKarariGereken: liste.filter((x) => x.insanKarari).length, liste };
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

export const defterBos = () => ({ surum: 1, olaylar: {} });

/**
 * Gözlemleri deftere işler. İdempotent: aynı (olay, anahtar) ikinci kez sayılmaz.
 * gozlem: { aile, imza, anahtar, zaman, konumlar:[id], durum?, cozum? }
 * D28 tutulan olay KONTROL_ALTINDA kalır; yalnız gerçek eşitlik gözleminde (durum: COZULDU) kapanır.
 */
export function gozlemIsle(defter, gozlemler) {
  const olaylar = { ...defter.olaylar };
  for (const g of gozlemler) {
    const id = olayId(g.aile, g.imza);
    const o = olaylar[id] ?? { id, aile: g.aile, imza: g.imza, durum: DURUM.ACIK, ilkGorulme: g.zaman, sonGorulme: g.zaman, tekrar: 0, konumlar: [], anahtarlar: [], cozum: null };
    if (o.anahtarlar.includes(g.anahtar)) { olaylar[id] = o; continue; }
    const yeni = { ...o, tekrar: o.tekrar + 1, sonGorulme: g.zaman > o.sonGorulme ? g.zaman : o.sonGorulme, ilkGorulme: g.zaman < o.ilkGorulme ? g.zaman : o.ilkGorulme,
      konumlar: [...new Set([...o.konumlar, ...(g.konumlar ?? [])])].sort((a, b) => a - b), anahtarlar: [...o.anahtarlar, g.anahtar].slice(-50) };
    if (g.durum) {
      if (g.durum === DURUM.COZULDU && !g.cozum) throw new Error("COZULDU gözlemi çözüm kaydı olmadan işlenemez");
      yeni.durum = g.durum; if (g.cozum) yeni.cozum = g.cozum;
    } else if (o.durum === DURUM.COZULDU) yeni.durum = DURUM.ACIK; // çözülen sorun geri geldi: yeniden açılır (tekrar sayılır)
    olaylar[id] = yeni;
  }
  return { surum: 1, olaylar };
}

/** Çözüm kütüphanesi: daha önce DOĞRULANMIŞ çözümü olan imza için güvenli prosedür önerisi (yalnız öneri; uygulama mevcut mekanizmalarla). */
export function cozumOner(defter, aile, imza) {
  const o = defter.olaylar[olayId(aile, imza)];
  return o?.cozum?.dogrulandi ? o.cozum : null;
}

/** monthly-tutulan.json (D28) → gözlemler. İmza: vakit adı + yön; ilçe başına olay ayrı değil, aile imzasıyla birleşir. */
const VAKIT = ["İmsak", "Güneş", "Öğle", "İkindi", "Akşam", "Yatsı"];
export function monthlyTutulanGozlemleri(kayit) {
  const out = [];
  for (const [id, v] of Object.entries(kayit?.ilceler ?? {})) {
    const yon = (v.azamiDakika ?? 1) >= 0 && String(v.yeni) > String(v.eski) ? "+" : "-";
    out.push({ aile: "DAKIKA_SAPMASI", imza: `${VAKIT[v.vakit] ?? v.vakit}|${yon}${v.azamiDakika ?? "?"}dk`, anahtar: `${id}|${v.tarih}|${v.eski}>${v.yeni}|${v.sayi}`, zaman: v.sonTespit, konumlar: [Number(id)], durum: DURUM.KONTROL_ALTINDA });
  }
  return out;
}

/**
 * Gerçek eşitlik: aynı ilçenin sonraki Monthly doğrulaması eşit çıktıysa (esitIlceler) o ilçenin sapma tutması kapanır.
 * Dönüş: gözlemler (COZULDU) — ancak o olayın TÜM konumları eşitse olay çözülür; bir kısmı eşitse olay KONTROL_ALTINDA kalır.
 */
export function esitlikKapanisi(defter, kayit, esitIlceler, zaman) {
  const esit = new Set(esitIlceler.map(Number));
  const out = [];
  const gruplar = new Map();
  for (const g of monthlyTutulanGozlemleri(kayit)) {
    const id = olayId(g.aile, g.imza);
    gruplar.set(id, [...(gruplar.get(id) ?? []), g]);
  }
  for (const [, gs] of gruplar) {
    if (!gs.every((g) => esit.has(g.konumlar[0]))) continue;
    out.push({ ...gs[0], anahtar: `esit|${zaman}|${gs.map((g) => g.konumlar[0]).join(",")}`, konumlar: gs.map((g) => g.konumlar[0]), zaman, durum: DURUM.COZULDU, cozum: { tur: "MONTHLY_ESITLIK", zaman, dogrulandi: true } });
  }
  return out;
}

/** D25 uyusmazlik.json eski olaylarını D28 sonrası görünüme çevirir: MANUAL_REVIEW_REQUIRED + D28 öncesi → KONTROL_ALTINDA (çözülmüş SAYILMAZ). */
export function eskiUyusmazlikGozlemleri(uyusmazlik) {
  return (uyusmazlik?.olaylar ?? []).map((o) => ({ aile: "DAKIKA_SAPMASI", imza: `eski-${o.id}`, anahtar: `${o.id}|${o.tespitSayisi ?? 1}`, zaman: o.sonTespit ?? o.ilkTespit, konumlar: (o.ilceler ?? []).map((i) => i.id),
    durum: o.durum === "MANUAL_REVIEW_REQUIRED" ? DURUM.KONTROL_ALTINDA : o.durum === "AUTO_RECOVERY_SUCCESS" || o.durum === "PUBLISHED" ? DURUM.COZULDU : DURUM.ACIK,
    ...(o.durum === "AUTO_RECOVERY_SUCCESS" || o.durum === "PUBLISHED" ? { cozum: { tur: "D25_KURTARMA", dogrulandi: true, zaman: o.sonTespit } } : {}) }));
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
  if (butunluk) satir.push(`| Yayın bütünlüğü | ${butunluk.sorunVar ? `SORUN: kayıp ${butunluk.kayip.length}, farklı ${butunluk.farkli.length}` : `temiz (${butunluk.yazilan}/${butunluk.yayinda})`} |`);
  if (kota) satir.push(`| Kota tüketimi | ${kota} |`);
  const gercek = insan.length + (butunluk?.sorunVar ? 1 : 0);
  satir.push("", gercek ? `**Bugün insan müdahalesi gerekir: EVET (${gercek})**` : "**Bugün insan müdahalesi gerekir: HAYIR**", "");
  return satir.join("\n");
}

// Veri sözleşmesi 2 (8. tur): v1 vakit dosyasının geriye uyumlu genişlemesi. Saf; ağ ve dosya sistemi yok.
// v1 okuyucuları yalnız {guncelleme, gunler} okur ve bilinmeyen alanları yok sayar (Android ignoreUnknownKeys,
// iOS Decodable). Yeni alanların anlamları SOZLESME.md "Sözleşme 2" bölümündedir; özet:
//   guncelleme     : vakit İÇERİĞİNİN (surum) en son değiştiği an. Yalnız doğrulama yapıldığında İLERLEMEZ.
//   kaynak.alindi  : temel verinin resmi API'den alındığı an (yanıt zamanı). Diyanet'in yayın zamanı bilinmez; uydurulmaz.
//   duzeltmeler    : temel veri alındıktan sonra resmi Monthly ile yapılan içerik düzeltmeleri (en yeni sonda, en çok 10).
//   dogrulama      : en son resmi karşılaştırma; yalnız [ilk, son] aralığını doğrular, dosyanın tamamını değil.
//   surum          : "sha256:" + kanonik vakit metninin tam SHA-256 değeri (hicri metin dahil değildir).
import { createHash } from "node:crypto";
import { isoTarih, gunEkle } from "../v1-dogrulama.mjs";

export const SOZLESME = 2;
export const KAYNAK_TURLERI = Object.freeze(["resmi-yillik", "resmi-aylik", "ayna"]);
export const UCLAR = Object.freeze(["DateRange", "Monthly", "ayna"]);
export const ILERI_TOLERANS_MS = 5 * 60_000;
export const AZAMI_DUZELTME = 10;
export const OFSET_MIN = -720;
export const OFSET_MAX = 840;
const SAAT = /^([01]\d|2[0-3]):[0-5]\d$/;
const ZAMAN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const ISO_GUN = /^\d{4}-\d{2}-\d{2}$/;
const ISO_OFSET = /(Z|([+-])(\d{2}):?(\d{2}))$/;

/** ISO-8601 zaman damgasından UTC ofsetini dakika cinsinden ayrıştırır (-720..+840, 15 dk katı). */
export function isoOfsetDk(iso) {
  if (typeof iso !== "string") throw Error("geçersiz ISO ofseti");
  const m = ISO_OFSET.exec(iso.trim());
  if (!m) throw Error("ISO ofseti bulunamadı");
  if (m[1] === "Z") return 0;
  const isaret = m[2] === "-" ? -1 : 1;
  const saat = Number(m[3]), dk = Number(m[4]);
  if (dk >= 60 || dk % 15 !== 0) throw Error("geçersiz ofset dakikası");
  const toplam = isaret * (saat * 60 + dk);
  if (toplam < OFSET_MIN || toplam > OFSET_MAX) throw Error(`ofset aralık dışı (${OFSET_MIN}..${OFSET_MAX}): ${toplam}`);
  return toplam;
}

/**
 * Kanonik vakit metni (Swift/Kotlin ile aynı sonucu verecek kadar basit):
 * her gün bir satır "YYYY-MM-DD HH:MM×6" (ofset varsa " o=<dk>"), tarih sırasıyla, satır sonu "\n", UTF-8.
 * Türkiye dosyalarında (o === undefined) mevcut biçim bayt düzeyinde aynı kalır.
 */
export function kanonikMetin(gunler) {
  return [...gunler].map((g) => [isoTarih(g.t), g.v, g.o]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([d, v, o]) => (o === undefined ? `${d} ${v.join(" ")}\n` : `${d} ${v.join(" ")} o=${o}\n`)).join("");
}
export const surumHesapla = (gunler) => "sha256:" + createHash("sha256").update(kanonikMetin(gunler), "utf8").digest("hex");

export function zamanDogrula(z, simdi, ad) {
  if (typeof z !== "string" || !ZAMAN.test(z) || !Number.isFinite(Date.parse(z))) throw Error(`${ad}: UTC "Z" zaman damgası değil`);
  if (simdi && Date.parse(z) > Date.parse(simdi) + ILERI_TOLERANS_MS) throw Error(`${ad}: gelecekteki zaman damgası`);
  return Date.parse(z);
}

// Yol A — yatsının gece yarısını aşması (Dogan kararı, 12 Ara 2026).
// Veri formatı DEĞİŞMEZ (d/x alanı, sözleşme 3 yok): gece yarısından sonra kalan yatsı "00:MM" yazılır ve
// "ertesi günün ilk saatleri" sayılır. Yalnız yatsı (6. vakit) için, kapalı kanıt kümesiyle kabul edilir:
//   (a) gün içi ilk 5 vakit kesin artan, akşam ≥ aksamAsgariDk (öğleden sonra), yatsı < yatsiUstSinirDk;
//   (b) yatsı < akşam (gece yarısı sonrası) ya da kaynak "24:MM" yazıyor;
//   (c) komşu günlerle süreklilik: genişletilmiş yatsı (dk, ertesi gün = +1440) günden güne ≤ gunlukSureklilikDk değişir.
// Kanıt yoksa gerçek bozuk veridir (rastgele sıra ihlali): reddedilir. Diyanet saati asla değiştirilmez.
// ETKIN=false iken davranış öncekiyle birebir aynıdır; ETKIN=true iken gece geçişli dosya yalnız vakitler-ya adresine yazılır.
/**
 * ANA ŞALTER — AÇIK (true; Dogan onayı, 13 Ara 2026). Yayındaki Android/iOS okuyucuları (PrayerDataPolicy.valid,
 * ResmiYillik.dogrula) gün içinde kesin artan sırayı şart koşar ve gece geçişli bir dosyayı KOMPLE reddeder. Bu yüzden
 * gece geçişli dosya YALNIZ `vakitler-ya/{id}.json` adresine yazılır (yayin-dogrula: eski adres + Yol A günü reddedilir;
 * vakitler-ya serisi olan kimlikte eski adres donar). Ortam değişkeni YATSI_GECE_GECISI=1/0 yalnız test ve yerel deneme içindir.
 */
export const YATSI_GECE_GECISI_ETKIN = true;
export const YATSI_UST_SINIR_DK = 180;
export const AKSAM_ASGARI_DK = 900;
export const GUNLUK_SUREKLILIK_DK = 30;

/** Kapı açık mı? Ortam değişkeni (test/yerel deneme) yapılandırmayı geçersiz kılar. */
export function geceGecisiEtkin() {
  const e = process.env.YATSI_GECE_GECISI;
  if (e === "1") return true;
  if (e === "0") return false;
  return YATSI_GECE_GECISI_ETKIN;
}

const dk = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const SAAT24 = /^24:[0-5]\d$/;

/** Ham saat metni geçerli mi? "24:MM" yalnız yatsı (indeks 5) için ve kapı açıkken kabul edilir. */
export const saatGecerli = (s, indeks, gece = geceGecisiEtkin()) => SAAT.test(s) || (gece && indeks === 5 && SAAT24.test(s));
/** Kaynak yatsıyı "24:MM" yazıyorsa (kapı açıkken) "00:MM" yapar: aynı an, ertesi günün ilk saatleri. Başka her şey aynen kalır. */
export const yatsiSaatiNormallestir = (s, indeks, gece = geceGecisiEtkin()) => (gece && indeks === 5 && SAAT24.test(s) ? `00:${s.slice(3)}` : s);
/** Dakikaya çevirir; yatsı için "24:MM" → 1440+MM (genişletilmiş). */
export const saatDakika = (s) => (SAAT24.test(s) ? 1440 + Number(s.slice(3, 5)) : dk(s));

/** Günün yatsısı ertesi güne geçmiş mi? (a)+(b) koşulları; süreklilik (c) seri düzeyinde ayrıca denetlenir. */
export function yatsiErtesiGun(v) {
  if (!Array.isArray(v) || v.length !== 6) return false;
  const m = v.map(saatDakika);
  for (let i = 1; i < 5; i++) if (!(m[i] > m[i - 1])) return false;
  if (m[4] < AKSAM_ASGARI_DK) return false;
  if (m[5] >= 1440) return m[5] - 1440 < YATSI_UST_SINIR_DK; // "24:MM"
  return m[5] < m[4] && m[5] < YATSI_UST_SINIR_DK;            // "00:MM".."02:59", akşamdan küçük
}

/** Dosyada gece yarısını aşan yatsılı (Yol A) en az bir gün var mı? Eski okuyucular böyle bir dosyayı komple reddeder → yalnız vakitler-ya adresine gidebilir. */
export const dosyaYolAGunuVar = (gunler) => Array.isArray(gunler) && gunler.some((g) => yatsiErtesiGun(g.v));

/** Günün 6 vakti sıralı mı? Kapalıyken: kesin artan. Açıkken: kesin artan ya da yatsıErtesiGun. */
export function sirali(v, gece = geceGecisiEtkin()) {
  const m = v.map(saatDakika);
  if (m.every((x, i) => i === 0 || x > m[i - 1])) return true;
  return gece && yatsiErtesiGun(v);
}

/** Genişletilmiş yatsı dakikası (ertesi gün = +1440). */
export function yatsiGenisletilmis(v) {
  const y = saatDakika(v[5]);
  return y >= 1440 ? y : y < saatDakika(v[4]) ? y + 1440 : y;
}

/**
 * Seri sürekliliği: ardışık günlerden en az biri ertesi-gün yatsılıysa genişletilmiş yatsı farkı ≤ eşik olmalı.
 * Dönüş: ihlal eden ilk günün indeksi ya da -1. (Kapı kapalıysa hiç denetlenmez, -1.)
 */
export function sureklilikIhlali(gunVakitleri, gece = geceGecisiEtkin()) {
  if (!gece) return -1;
  for (let i = 1; i < gunVakitleri.length; i++) {
    const a = gunVakitleri[i - 1], b = gunVakitleri[i];
    if (!(yatsiErtesiGun(a) || yatsiErtesiGun(b))) continue;
    if (Math.abs(yatsiGenisletilmis(b) - yatsiGenisletilmis(a)) > GUNLUK_SUREKLILIK_DK) return i;
  }
  return -1;
}

/** Gün listesi: geçerli, tekrarsız, kesintisiz; opsiyonel ofset (o) ve DST tutarlılığını doğrular; [ilk, son] döner. */
export function gunlerKesintisiz(gunler, { ofsetZorunlu = false } = {}) {
  if (!Array.isArray(gunler) || !gunler.length) throw Error("boş vakit listesi");
  let ofsetli = 0, ofsetsiz = 0;
  const satirlar = gunler.map((g) => {
    const d = isoTarih(g?.t);
    if (!Array.isArray(g.v) || g.v.length !== 6 || g.v.some((s) => typeof s !== "string" || !SAAT.test(s))) throw Error(`${d}: geçersiz vakit`);
    if (!sirali(g.v)) throw Error(`${d}: vakit sırası`);
    if (g.h !== undefined && (typeof g.h !== "string" || g.h.length > 60)) throw Error(`${d}: geçersiz hicri tarih`);
    if (g.o !== undefined) {
      if (!Number.isSafeInteger(g.o) || g.o < OFSET_MIN || g.o > OFSET_MAX || g.o % 15 !== 0) throw Error(`${d}: geçersiz ofset (${g.o})`);
      ofsetli++;
    } else {
      ofsetsiz++;
    }
    return { d, o: g.o, v: g.v };
  }).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  const ihlal = sureklilikIhlali(satirlar.map((x) => x.v)); // yalnız Yol A kapısı açıkken denetlenir
  if (ihlal >= 0) throw Error(`${satirlar[ihlal].d}: yatsı gece geçişi günden güne süreksiz (bozuk veri)`);
  if (ofsetli > 0 && ofsetsiz > 0) throw Error("ofset alanı tüm günlerde tutarlı olmalı");
  if (ofsetZorunlu && ofsetli !== satirlar.length) throw Error("yurt dışı vakit dosyasında ofset (o) zorunlu");
  let dstGecis = 0;
  for (let i = 1; i < satirlar.length; i++) {
    if (satirlar[i].d === satirlar[i - 1].d) throw Error("tekrarlanan tarih: " + satirlar[i].d);
    if (gunEkle(satirlar[i - 1].d, 1) !== satirlar[i].d) throw Error("eksik gün: " + gunEkle(satirlar[i - 1].d, 1));
    if (ofsetli > 0) {
      const fark = Math.abs(satirlar[i].o - satirlar[i - 1].o);
      if (fark > 0) {
        if (fark !== 30 && fark !== 60) throw Error(`${satirlar[i].d}: geçersiz DST ofset sıçraması (${fark} dk)`);
        dstGecis++;
      }
    }
  }
  const azamiGecis = Math.max(2, Math.ceil(satirlar.length / 183) * 2);
  if (dstGecis > azamiGecis) throw Error(`tutarsız DST geçiş sayısı: ${dstGecis}`);
  const temel = { ilk: satirlar[0].d, son: satirlar.at(-1).d, gun: satirlar.length };
  return ofsetli > 0 ? { ...temel, ofsetli: true, dstGecis } : temel;
}

/** `guncelleme` = içeriğin son değiştiği an: temel alım ya da en son düzeltme. */
export function beklenenGuncelleme(d) {
  const z = [d.kaynak.alindi, ...(d.duzeltmeler ?? []).map((x) => x.zaman)];
  return z.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));
}

/** Tek dosyanın sözleşme 2 kurallarına uyduğunu doğrular; hata fırlatır. */
export function sozlesme2Dogrula(d, { simdi, ofsetZorunlu = false } = {}) {
  if (d?.sozlesme !== SOZLESME) throw Error("sözleşme 2 değil");
  const k = d.kaynak;
  if (!k || !KAYNAK_TURLERI.includes(k.tur) || !UCLAR.includes(k.uc)) throw Error("geçersiz kaynak");
  if (k.tur === "resmi-yillik" && k.uc !== "DateRange") throw Error("resmi-yillik yalnız DateRange temelli olabilir");
  if (k.tur !== "ayna" && (!Number.isSafeInteger(k.resmiId) || k.resmiId <= 0)) throw Error("resmi kaynakta resmiId zorunlu");
  if (!k.calisma || typeof k.calisma.runId !== "string" || !k.calisma.runId) throw Error("kaynak.calisma.runId zorunlu");
  const alindi = zamanDogrula(k.alindi, simdi, "kaynak.alindi");
  const kap = gunlerKesintisiz(d.gunler, { ofsetZorunlu });
  if (!d.gecerlilik || d.gecerlilik.ilk !== kap.ilk || d.gecerlilik.son !== kap.son) throw Error("gecerlilik gün listesiyle tutarsız");
  if (d.surum !== surumHesapla(d.gunler)) throw Error("surum içerikle tutarsız");
  const dz = d.duzeltmeler ?? [];
  if (!Array.isArray(dz) || dz.length > AZAMI_DUZELTME) throw Error("geçersiz düzeltme listesi");
  let onceki = alindi;
  for (const x of dz) {
    const z = zamanDogrula(x.zaman, simdi, "duzeltme.zaman");
    if (z < onceki) throw Error("düzeltmeler zaman sırasında değil");
    if (x.uc !== "Monthly" || !ISO_GUN.test(x.ilk ?? "") || !ISO_GUN.test(x.son ?? "") || !(x.gun > 0)) throw Error("geçersiz düzeltme kaydı");
    onceki = z;
  }
  if (d.guncelleme !== beklenenGuncelleme(d)) throw Error("guncelleme içeriğin son değiştiği an değil");
  if (d.dogrulama != null) {
    const v = d.dogrulama;
    const z = zamanDogrula(v.zaman, simdi, "dogrulama.zaman");
    if (z < Date.parse(d.guncelleme)) throw Error("doğrulama içerik sürümünden eski");
    if (!["Monthly", "DateRange"].includes(v.uc) || !["esit", "duzeltildi"].includes(v.sonuc)) throw Error("geçersiz doğrulama");
    if (!ISO_GUN.test(v.ilk ?? "") || !ISO_GUN.test(v.son ?? "") || v.ilk > v.son || v.ilk < kap.ilk || v.son > kap.son) throw Error("doğrulama aralığı geçerlilik dışında");
    let n = 0; for (let x = v.ilk; x <= v.son; x = gunEkle(x, 1)) n++;
    if (v.gun !== n) throw Error("doğrulama gün sayısı aralıkla tutarsız");
    if (!v.calisma || typeof v.calisma.runId !== "string") throw Error("dogrulama.calisma zorunlu");
  }
  return { ...kap, tur: k.tur };
}

/**
 * Yayın geçişi (HEAD → yeni). Dönüş: "ilk" | "yenilendi" | "dogrulandi". Kurallar:
 * - Sözleşme 2'den eski biçime dönüş yok.
 * - Aynı surum: içerik, kaynak, geçerlilik, düzeltmeler ve guncelleme AYNEN kalır (sahte güncellik yok); yalnız doğrulama ilerleyebilir.
 * - Farklı surum: guncelleme ilerlemeli; temel veri daha eski bir alımla ezilemez (kaynak.alindi geriye gidemez).
 */
export function gecisTuru(eski, yeni) {
  if (eski?.sozlesme === SOZLESME && yeni?.sozlesme !== SOZLESME) throw Error("sözleşme 2'den eski biçime dönüş");
  if (yeni?.sozlesme !== SOZLESME) return null; // v1 kuralları uygulanır (çağıran)
  if (!eski) return "ilk";
  if (eski.sozlesme !== SOZLESME) { if (Date.parse(yeni.guncelleme) < Date.parse(eski.guncelleme)) throw Error("guncelleme geriye gidiyor"); return "ilk"; }
  if (Date.parse(yeni.kaynak.alindi) < Date.parse(eski.kaynak.alindi)) throw Error("daha eski resmi alım yeni veriyi ezemez");
  if (yeni.surum === eski.surum) {
    const ayni = (x) => JSON.stringify([x.guncelleme, x.kaynak, x.gecerlilik, x.duzeltmeler ?? [], x.gunler]);
    if (ayni(yeni) !== ayni(eski)) throw Error("içerik aynıyken veri/zaman alanı değişmiş (sahte güncellik)");
    if (!yeni.dogrulama || (eski.dogrulama && Date.parse(yeni.dogrulama.zaman) <= Date.parse(eski.dogrulama.zaman))) throw Error("doğrulama ilerlemiyor");
    return "dogrulandi";
  }
  if (Date.parse(yeni.guncelleme) <= Date.parse(eski.guncelleme)) throw Error("içerik değişti ama guncelleme ilerlemedi");
  return "yenilendi";
}

/**
 * Mevcut v1 okuyucusunun indirme kabulü (Android PrayerDataPolicy.valid / iOS PrayerDataPolicy.valid, PR #5/#6):
 * damga ≤ şimdi+5 dk ve ≥ şimdi−14 gün, önceki damgadan eski değil, tarihler tekil, 6 sıralı vakit, bugün ve yarın var.
 * Bilinmeyen alanlar yok sayılır. Test amaçlı birebir taklit; mobil kaynak kodu değiştirilmez.
 */
export function eskiOkuyucuKabul(dosya, simdi, onceki = null) {
  try {
    const { guncelleme, gunler } = JSON.parse(JSON.stringify(dosya)); // yalnız bilinen alanlar okunur
    const z = Date.parse(guncelleme), n = Date.parse(simdi);
    if (!(z <= n + 300_000 && z >= n - 14 * 86_400_000)) return false;
    if (onceki && z < Date.parse(onceki.guncelleme)) return false;
    const t = new Set();
    for (const g of gunler) { const d = isoTarih(g.t); if (t.has(d)) return false; t.add(d);
      if (g.v.length !== 6 || g.v.some((s) => !SAAT.test(s)) || g.v.some((s, i) => i > 0 && s <= g.v[i - 1])) return false; }
    const bugun = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(n));
    return t.has(bugun) && t.has(gunEkle(bugun, 1));
  } catch { return false; }
}

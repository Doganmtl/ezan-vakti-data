// Katman 0 karantina tanısı (D11): reddedilen DateRange yanıtından YALNIZ türetilmiş öznitelikler üretir.
// Saf ve ağsız: ek HTTP yok, kota defterine/dosyaya yazmaz. Saat değeri (HH:MM), ham JSON, kimlik bilgisi, URL, serbest metin
// içermez; şema kapalıdır (bilinmeyen anahtar → red), sınır 400 bayt. Üretim hatası karantinayı etkilemez (sessizce null).
import { dkSaat, gunesOglesiUtcDk, ianaOfsetDk, TEMKIN_DK, IZINLI_FARK_DK } from "./yurtdisi-ofset.mjs";

export const TANI_SURUM = 1;
export const TANI_BAYT_SINIRI = 400;
const MAKS_GUN = 400;
const SAAT_OK = /^([01]\d|2[0-3]):[0-5]\d$/;
const SAAT_24 = /^24:[0-5]\d$/;
const GUN_RE = /^\d{4}-\d{2}-\d{2}$/;
const SAAT_DESENI = /\d{1,2}:\d{2}/;
const ANAHTARLAR = ["v", "g", "t", "b", "s", "a", "n", "e", "f", "k"];
const tam = (x, a, b) => Number.isSafeInteger(x) && x >= a && x <= b;

/**
 * Şema (hepsi zorunlu; null izinli olanlar belirtildi):
 *  v: 1 | g: gün sayısı | t: tekil tarih sayısı | b: 6 alan için biçim sınıfı "o"(geçerli) "x"("24:xx") "r"(geçersiz/boş), en kötüsü
 *  s: ilk sıra ihlali {i: gün indeksi, k: 1..5 (k. vakit önceki ile kıyaslandı), y: "T" ters | "E" eşit} | null
 *  a: 5 ardışık vakit farkının [min,max] dakikası (yalnız tam geçerli günlerden) | null
 *  n: gece yarısı sınıfı "yok" | "olasi" (yalnız yatsı sıra ihlalinden; kesin DEĞİL) | "kesin" (izinli kaydırma uygulanınca en az bir gün aralık dışı kaldı)
 *  e: kaydırma sonrası aralık dışı kalan gün sayısı | f: {h: ham ofset, i: IANA ofseti, d: i−h, u: uygulanan kaydırma | null} | null
 *  k: yanıt kimliği hedefle tutarlı mı (1/0) | null
 */
export function taniUret(ham, sozlesme, { resmiId, konum } = {}) {
  try {
    if (!Array.isArray(ham) || !sozlesme?.vakit?.alanlar) return null;
    const alanlar = sozlesme.vakit.alanlar, tarihAlani = sozlesme.vakit.tarih, isoAlani = sozlesme.vakit.ofsetIso ?? "gregorianDateLongIso8601";
    const satirlar = ham.slice(0, MAKS_GUN);
    const sinif = Array(6).fill("o"), agirlik = { o: 0, x: 1, r: 2 };
    const tarihler = new Set(), aralik = Array.from({ length: 5 }, () => [Infinity, -Infinity]);
    let sira = null, tamGun = 0, aralikDisi = 0, kimlikHata = false, kimlikGoruldu = false, ilkOfset = null, ofsetSayisi = 0;
    satirlar.forEach((x, i) => {
      tarihler.add(String(x?.[tarihAlani] ?? ""));
      const id = x?.cityId ?? x?.placeId;
      if (id !== undefined && id !== null && resmiId !== undefined) { kimlikGoruldu = true; if (Number(id) !== Number(resmiId)) kimlikHata = true; }
      const v = alanlar.map((k) => String(x?.[k] ?? "").trim().slice(0, 5));
      const sn = v.map((s) => (SAAT_OK.test(s) ? "o" : SAAT_24.test(s) ? "x" : "r"));
      sn.forEach((c, j) => { if (agirlik[c] > agirlik[sinif[j]]) sinif[j] = c; });
      if (sn.some((c) => c !== "o")) return;
      tamGun++;
      const m = v.map(dkSaat);
      for (let k = 1; k < 6; k++) {
        const f = m[k] - m[k - 1];
        if (f <= 0 && sira === null) sira = { i, k, y: f < 0 ? "T" : "E" };
        if (k <= 5) { aralik[k - 1][0] = Math.min(aralik[k - 1][0], f); aralik[k - 1][1] = Math.max(aralik[k - 1][1], f); }
      }
      // Ham ofset ve uygulanacak kaydırma (kapıdaki aynı formüller; hata → bu gün için ofset yok).
      try {
        const iso = String(x?.[isoAlani] ?? "").slice(0, 10);
        if (!GUN_RE.test(iso) || !Number.isFinite(konum?.lon) || !konum?.tz) return;
        const hh = Math.round((m[2] - gunesOglesiUtcDk(iso, konum.lon) - TEMKIN_DK) / 15) * 15;
        const ii = ianaOfsetDk(konum.tz, iso), d = ii - hh;
        ofsetSayisi++;
        if (ilkOfset === null) ilkOfset = { h: hh, i: ii, d, u: IZINLI_FARK_DK.includes(d) ? d : null };
        if (IZINLI_FARK_DK.includes(d) && m.some((dk) => dk + d < 0 || dk + d >= 1440)) aralikDisi++;
      } catch { /* ofset yok: tanı eksik kalır, red etkilenmez */ }
    });
    const yatsiGeceAdayi = sira !== null && sira.k === 5 && sira.y === "T";
    const n = aralikDisi > 0 ? "kesin" : yatsiGeceAdayi ? "olasi" : "yok";
    const t = { v: TANI_SURUM, g: satirlar.length, t: tarihler.size, b: sinif.join(""), s: sira,
      a: tamGun ? aralik.map(([a, b]) => [a, b]) : null, n, e: aralikDisi, f: ilkOfset,
      k: kimlikGoruldu ? (kimlikHata ? 0 : 1) : null };
    return taniDogrula(t);
  } catch { return null; }
}

/** Kapalı şema doğrulayıcısı (fail-closed): geçerliyse aynı nesneyi döndürür, değilse hata. */
export function taniDogrula(t) {
  const hata = (m) => { throw Error(`tani: ${m}`); };
  if (t === null || typeof t !== "object" || Array.isArray(t)) hata("nesne değil");
  const ks = Object.keys(t);
  if (ks.length !== ANAHTARLAR.length || !ANAHTARLAR.every((k) => ks.includes(k))) hata("anahtarlar şemaya uymuyor");
  if (t.v !== TANI_SURUM) hata("v");
  if (!tam(t.g, 0, MAKS_GUN) || !tam(t.t, 0, MAKS_GUN) || t.t > t.g) hata("g/t");
  if (typeof t.b !== "string" || !/^[oxr]{6}$/.test(t.b)) hata("b");
  if (t.s !== null) {
    if (typeof t.s !== "object" || Object.keys(t.s).sort().join() !== "i,k,y" || !tam(t.s.i, 0, MAKS_GUN - 1) || !tam(t.s.k, 1, 5) || !["T", "E"].includes(t.s.y)) hata("s");
  }
  if (t.a !== null) {
    if (!Array.isArray(t.a) || t.a.length !== 5 || !t.a.every((p) => Array.isArray(p) && p.length === 2 && tam(p[0], -1440, 1440) && tam(p[1], -1440, 1440) && p[0] <= p[1])) hata("a");
  }
  if (!["yok", "olasi", "kesin"].includes(t.n)) hata("n");
  if (!tam(t.e, 0, MAKS_GUN)) hata("e");
  if (t.f !== null) {
    const f = t.f;
    if (typeof f !== "object" || Object.keys(f).sort().join() !== "d,h,i,u") hata("f anahtarları");
    if (!tam(f.h, -1440, 1440) || f.h % 15 !== 0 || !tam(f.i, -1440, 1440)) hata("f.h/f.i");
    if (f.d !== f.i - f.h) hata("f.d ≠ i−h");                       // ham ofset ↔ kaydırma tutarlılığı
    if (f.u !== (IZINLI_FARK_DK.includes(f.d) ? f.d : null)) hata("f.u kaydırma kapıyla tutarsız");
  }
  if (t.k !== null && t.k !== 0 && t.k !== 1) hata("k");
  // Gece yarısı sınıfı yalnız kanıta bağlıdır: "kesin" ofset kaydırması + aralık dışı gün ister; "olasi" yalnız yatsı sıra ihlalinden doğar.
  if (t.n === "kesin" && t.e < 1) hata("n=kesin kanıtsız");
  if (t.n === "olasi" && !(t.s !== null && t.s.k === 5 && t.s.y === "T")) hata("n=olasi sıra ihlaline dayanmıyor");
  if (t.e > 0 && t.n !== "kesin") hata("e>0 iken n=kesin olmalı");
  const js = JSON.stringify(t);
  if (Buffer.byteLength(js) > TANI_BAYT_SINIRI) hata(`${TANI_BAYT_SINIRI} bayt sınırı aşıldı`);
  if (SAAT_DESENI.test(js)) hata("saat deseni içeriyor");
  return t;
}

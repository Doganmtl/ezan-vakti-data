// Diyanet servis kotası defteri (28.11.2026). Operasyonel HTTP defterinden (defter.mjs) AYRIDIR.
// Her gönderilen kota sayılan istek (giriş, yenileme ve Quota/My hariç; başarısızlar dahil) üç dönemde sayılır:
//   gun (İstanbul takvim günü), ay (YYYY-MM), yil (YYYY); anahtarlar "hizmet" (hizmet toplamı) ve "hizmet|parametre".
// Dönem değişince yalnız o dönemin sayacı sıfırlanır. Bozuk → bozuk: true → o çalışmada istek yok.
// Ani kesinti (runner ölümü, `always()` adımları da çalışmaz): ÖNCEDEN YAZMA. Çalışma ilk sayılan istekten önce seçtiği her
// (hizmet, parametre) için en kötü durumu `rezervasyonlar`a yazar ve dala push eder. Normal bitişte kendi rezervasyonu gerçek
// sayılarla değiştirilir. Başka bir çalışmanın açık kalmış rezervasyonu okunurken TÜKETİLMİŞ sayılır (fazla sayım, asla eksik).
// Kalıcılık: depodaki `kota-defteri` dalı (iş akışları sırayla çalışır, her durumda commit + push). Üretimde zorunlu=true:
// dosya yoksa sayaç sıfırlanmaz, defter bozuk sayılır (cache/dal kaybında tüketim sıfırlanmaz).
import fs from "node:fs/promises";
import path from "node:path";
import { hizmetParametre, ciftAnahtari, takvimGunuDogrula, kanonikParametre } from "./kota.mjs";

const bos = (gun) => ({ gun, ay: gun.slice(0, 7), yil: gun.slice(0, 4), sayac: { gun: {}, ay: {}, yil: {} }, acik: { gun: {}, ay: {}, yil: {} } });
const sayacGecerli = (x) => x && typeof x === "object" && !Array.isArray(x) && Object.values(x).every((v) => Number.isSafeInteger(v) && v >= 0);
const denemeGecerli = (v) => v === undefined || (Number.isSafeInteger(v) && v >= 1);

const rezGecerli = (r) => r && typeof r.calisma === "string" && r.calisma.length > 0 && takvimGunuDogrula(r.gun ?? "") && denemeGecerli(r.deneme) && sayacGecerli(r.kota);
const kapanisGecerli = (x) => x && typeof x === "object" && !Array.isArray(x)
  && typeof x.calisma === "string" && x.calisma.length > 0
  && takvimGunuDogrula(x.gun ?? "") && denemeGecerli(x.deneme)
  && sayacGecerli(x.kota)
  && (x.kapatilan === undefined || (Array.isArray(x.kapatilan) && x.kapatilan.every((s) => typeof s === "string" && s.length > 0)));

/** Defter sayaç/rezervasyon anahtarını doğrular ve kanonikleştirir ("PrayerTime/DateRange|09515" → "PrayerTime/DateRange|9515"). */
export function defterAnahtariKanonik(k) {
  if (typeof k !== "string" || !k) return null;
  const parcalar = k.split("|");
  if (parcalar.length === 1) return k.trim() === k ? k : null;
  if (parcalar.length !== 2) return null;
  const [h, hamP] = parcalar;
  if (!h || h.trim() !== h) return null;
  const p = kanonikParametre(h, hamP);
  if (p === null) return null;
  return ciftAnahtari(h, p);
}

// 4 Aralık 2026'da parametresiz toplu katalog çağrıları aynı hizmet toplamına yazıldı.
// Yalnız bu dönemin kalıcı sayaçlarını ayır. İstek, rezervasyon ve kapanışlar bu yoldan geçmez.
export function katalogArsiviniAyir(sayac, gun) {
  const etkin = { ...sayac }, arsiv = {};
  if (gun >= "2026-12-04" && gun <= "2026-12-31") {
    for (const donem of ["ay", "yil"]) {
      for (const hizmet of ["Place/States", "Place/Cities"]) {
        const k = hizmet + "|", s = sayac[donem];
        if (!Object.hasOwn(s, k)) continue;
        const n = s[k];
        if (!Number.isSafeInteger(s[hizmet]) || s[hizmet] < n) throw Error("tutarsız katalog toplamı");
        if (!arsiv[donem]) {
          etkin[donem] = { ...s };
          arsiv[donem] = {};
        }
        arsiv[donem][k] = n;
        delete etkin[donem][k];
        etkin[donem][hizmet] -= n;
      }
    }
  }
  return { etkin, arsiv };
}

// Diskte sürüm 1'i koru. Geçmişi etkin kota hesabına geri katmadan bir kez sakla.
export function katalogArsiviniKat(sayac, arsiv) {
  const sonuc = { ...sayac };
  for (const [donem, kayitlar] of Object.entries(arsiv ?? {})) {
    const s = { ...sayac[donem] };
    for (const [k, n] of Object.entries(kayitlar)) {
      const hizmet = k.slice(0, -1);
      if (Object.hasOwn(s, k) || !Number.isSafeInteger(s[hizmet] + n)) throw Error("katalog arşivi yazılamadı");
      s[k] = n;
      s[hizmet] += n;
    }
    sonuc[donem] = s;
  }
  return sonuc;
}

function sayacNormalizeEt(obj) {
  const out = {};
  for (const [k, n] of Object.entries(obj ?? {})) {
    const ck = defterAnahtariKanonik(k);
    if (!ck) throw Error(`geçersiz defter anahtarı: ${k}`);
    out[ck] = (out[ck] ?? 0) + n;
  }
  return out;
}

function gunFarki(g1, g2) {
  const t1 = Date.parse(`${g1}T00:00:00Z`), t2 = Date.parse(`${g2}T00:00:00Z`);
  return Math.round((t1 - t2) / 86_400_000);
}

/** Rezervasyonun İstanbul günü (yazıldığı çalışmanın günü). */
const rezGunu = (r) => r.gun;

let tmpSayac = 0;

/**
 * Dönüş: { gun, ay, yil, sayac: {gun, ay, yil}, acik: {gun, ay, yil}, bozuk, yok?, devralinan: [calisma] }.
 * calisma: bu çalışmanın kimliği; başka çalışmaların açık rezervasyonları tüketilmiş sayılıp sayaçlara (ve ayrı acik haritasına) katılır.
 */
export async function kotaDefteriOku(dosya, bugun, { zorunlu = false, calisma = null } = {}) {
  if (!takvimGunuDogrula(bugun)) return { gun: String(bugun ?? ""), ay: "", yil: "", sayac: { gun: {}, ay: {}, yil: {} }, acik: { gun: {}, ay: {}, yil: {} }, bozuk: true, sebep: "geçersiz tarih" };
  if (!dosya) return zorunlu ? { ...bos(bugun), bozuk: true, sebep: "defter yolu yok" } : { ...bos(bugun), bozuk: false, yok: true };
  let ham;
  try { ham = await fs.readFile(dosya, "utf8"); }
  catch (e) { return e.code === "ENOENT" && !zorunlu ? { ...bos(bugun), bozuk: false, yok: true } : { ...bos(bugun), bozuk: true, sebep: e.code === "ENOENT" ? "defter dosyası yok (zorunlu)" : "okunamadı" }; }
  try {
    const d = JSON.parse(ham);
    if (d?.surum !== 1 || !takvimGunuDogrula(d.gun ?? "") || !["gun", "ay", "yil"].every((k) => sayacGecerli(d.sayac?.[k]))) throw Error("biçim");
    if (d.gun > bugun) throw Error("gelecek tarih");
    const rez = d.rezervasyonlar ?? [];
    if (!Array.isArray(rez) || !rez.every(rezGecerli)) throw Error("rezervasyon");
    if (rez.some((r) => r.gun > bugun)) throw Error("gelecek tarihli rezervasyon");
    const kap = d.kapananCalismalar;
    if (kap !== undefined) {
      if (!kap || typeof kap !== "object" || Array.isArray(kap)) throw Error("kapananCalismalar");
      for (const v of Object.values(kap)) {
        if (!kapanisGecerli(v)) throw Error("kapananCalismalar kaydı");
        if (v.gun > bugun) throw Error("gelecek tarihli kapanış");
      }
    }
    const y = bos(bugun);
    if (d.gun === bugun) y.sayac.gun = sayacNormalizeEt(d.sayac.gun);
    if (d.gun.startsWith(y.yil)) {
      const { etkin, arsiv } = katalogArsiviniAyir(d.sayac, d.gun);
      if (d.gun.startsWith(y.ay)) y.sayac.ay = sayacNormalizeEt(etkin.ay);
      y.sayac.yil = sayacNormalizeEt(etkin.yil);
      if (Object.keys(arsiv).length) y.katalogArsivi = arsiv;
    }
    // Açık rezervasyonlar: başka çalışmanınki tüketilmiş sayılır (ani kesinti); bu çalışmanınki (yeniden deneme) de aynı.
    const devralinan = [];
    for (const r of rez) {
      const g = rezGunu(r);
      const normKota = sayacNormalizeEt(r.kota);
      for (const [k, n] of Object.entries(normKota)) {
        if (g === bugun) { y.sayac.gun[k] = (y.sayac.gun[k] ?? 0) + n; y.acik.gun[k] = (y.acik.gun[k] ?? 0) + n; }
        if (g.slice(0, 7) === y.ay) { y.sayac.ay[k] = (y.sayac.ay[k] ?? 0) + n; y.acik.ay[k] = (y.acik.ay[k] ?? 0) + n; }
        if (g.slice(0, 4) === y.yil) { y.sayac.yil[k] = (y.sayac.yil[k] ?? 0) + n; y.acik.yil[k] = (y.acik.yil[k] ?? 0) + n; }
      }
      devralinan.push(r.calisma);
    }
    void calisma;
    const kapananNorm = kap ? Object.fromEntries(Object.entries(kap).map(([id, v]) => [id, { ...v, kota: sayacNormalizeEt(v.kota) }])) : undefined;
    return {
      ...y, bozuk: false, devralinan,
      ...(d.uyusmazlikKurulum ? { uyusmazlikKurulum: d.uyusmazlikKurulum } : {}),
      ...(kapananNorm && Object.keys(kapananNorm).length ? { kapananCalismalar: kapananNorm } : {}),
    };
  } catch { return { ...bos(bugun), bozuk: true }; }
}

/**
 * Önceden yazma: bu çalışmanın en kötü durum tüketimini rezervasyon olarak ekler (sayaçlara değil). planlanan: [{hizmet, parametre}].
 * Aynı (calisma, gun) anahtarına sahip açık rezervasyon varsa kota sayaçlarını birleştirir (mükerrer kayıtla ezilmez).
 */
export function rezervasyonEkle(defter, { calisma, deneme, planlanan, azami = 2, gun = defter.gun, zaman = new Date().toISOString() }) {
  const cId = String(calisma ?? "").trim();
  if (!cId) throw new Error("rezervasyon: çalışma kimliği yok");
  if (!takvimGunuDogrula(gun)) throw new Error(`rezervasyon: geçersiz tarih (${gun})`);
  if (!Number.isSafeInteger(azami) || azami < 1) throw new Error(`rezervasyon: geçersiz azami (${azami})`);
  if (!denemeGecerli(deneme)) throw new Error(`rezervasyon: geçersiz deneme (${deneme})`);
  const denemeNorm = deneme ?? 1;
  const kota = {};
  for (const { hizmet, parametre } of planlanan) {
    const p = kanonikParametre(hizmet, parametre);
    if (p === null) throw new Error(`rezervasyon: geçersiz parametre (${hizmet}|${parametre})`);
    kota[hizmet] = (kota[hizmet] ?? 0) + azami;
    const k = ciftAnahtari(hizmet, p);
    kota[k] = (kota[k] ?? 0) + azami;
  }
  const mevcut = [...(defter.rezervasyonlar ?? [])];
  const idx = mevcut.findIndex((r) => r.calisma === cId && (r.deneme ?? 1) === denemeNorm && r.gun === gun);
  if (idx >= 0) {
    const birlesik = { ...mevcut[idx].kota };
    for (const [k, n] of Object.entries(kota)) birlesik[k] = (birlesik[k] ?? 0) + n;
    mevcut[idx] = { ...mevcut[idx], ...(deneme !== undefined ? { deneme } : {}), zaman, kota: birlesik };
    return { ...defter, rezervasyonlar: mevcut };
  }
  return { ...defter, rezervasyonlar: [...mevcut, { calisma: cId, ...(deneme !== undefined ? { deneme } : {}), gun, zaman, kota }] };
}

/** İstemcinin bu çalışmadaki sayaçlarını ({anahtar: n}) dönemlere ekler (yeni nesne). Bu çalışmanın (ve denemenin) rezervasyonu kaldırılır ve kapanış kaydedilir. */
export function kotaDefterineEkle(defter, istekSayilari, { calisma = null, deneme, gun = defter.gun, zaman = new Date().toISOString() } = {}) {
  if (!denemeGecerli(deneme)) throw new Error(`kotaDefterineEkle: geçersiz deneme (${deneme})`);
  const kapatilanList = calisma === null ? [] : [].concat(calisma).map((x) => String(x).trim()).filter(Boolean);
  const denemeNorm = deneme ?? 1;
  const d = {
    ...defter,
    sayac: {
      gun: { ...(defter.sayac?.gun ?? {}) },
      ay: { ...(defter.sayac?.ay ?? {}) },
      yil: { ...(defter.sayac?.yil ?? {}) },
    },
    rezervasyonlar: (defter.rezervasyonlar ?? []).filter((r) => {
      if (!kapatilanList.length) return true;
      if (!kapatilanList.includes(r.calisma)) return true;
      return deneme !== undefined && (r.deneme ?? 1) !== denemeNorm;
    }),
  };
  const ekKota = {};
  for (const [a, n] of Object.entries(istekSayilari ?? {})) {
    const c = hizmetParametre(a);
    if (!c) continue;
    for (const k of [c.hizmet, ciftAnahtari(c.hizmet, c.parametre)]) {
      ekKota[k] = (ekKota[k] ?? 0) + n;
      for (const donem of ["gun", "ay", "yil"]) d.sayac[donem][k] = (d.sayac[donem][k] ?? 0) + n;
    }
  }
  if (kapatilanList.length && takvimGunuDogrula(gun ?? "")) {
    const anaCalisma = kapatilanList[0];
    const kapKey = `${anaCalisma}#${denemeNorm}|${gun}`;
    const mevcutKap = { ...(defter.kapananCalismalar ?? {}) };
    const onceki = mevcutKap[kapKey];
    const birlesikKota = { ...(onceki?.kota ?? {}) };
    for (const [k, n] of Object.entries(ekKota)) birlesikKota[k] = (birlesikKota[k] ?? 0) + n;
    const birlesikKapatilan = [...new Set([...(onceki?.kapatilan ?? []), ...kapatilanList])];
    mevcutKap[kapKey] = { calisma: anaCalisma, deneme: denemeNorm, gun, zaman, kapatilan: birlesikKapatilan, kota: birlesikKota };
    d.kapananCalismalar = mevcutKap;
  }
  return d;
}

/** Bu çalışmadaki sayaçları { hizmet: n, "hizmet|parametre": n } biçimine çevirir. */
export function calismaSayaci(istekSayilari) {
  return kotaDefterineEkle({ sayac: { gun: {}, ay: {}, yil: {} } }, istekSayilari).sayac.gun;
}

export async function kotaDefteriYaz(dosya, defter) {
  if (defter.bozuk) return null; // bozuk defterin üzerine yazılmaz (elle incelenir)
  let kap = undefined;
  if (defter.kapananCalismalar && Object.keys(defter.kapananCalismalar).length) {
    const taze = Object.fromEntries(Object.entries(defter.kapananCalismalar).filter(([, v]) => takvimGunuDogrula(v?.gun ?? "") && gunFarki(defter.gun, v.gun) <= 7));
    if (Object.keys(taze).length) kap = taze;
  }
  const d = {
    surum: 1, gun: defter.gun, sayac: katalogArsiviniKat(defter.sayac, defter.katalogArsivi),
    ...(defter.uyusmazlikKurulum ? { uyusmazlikKurulum: defter.uyusmazlikKurulum } : {}),
    ...(defter.rezervasyonlar?.length ? { rezervasyonlar: defter.rezervasyonlar } : {}),
    ...(kap ? { kapananCalismalar: kap } : {}),
  };
  await fs.mkdir(path.dirname(dosya), { recursive: true });
  const tmp = `${dosya}.${process.pid}.${++tmpSayac}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(d, null, 1) + "\n");
  await fs.rename(tmp, dosya);
  // Çağıranın kota tablosu da yalnız etkin sayaçları görür.
  return defter.katalogArsivi ? { ...d, sayac: defter.sayac, katalogArsivi: defter.katalogArsivi } : d;
}

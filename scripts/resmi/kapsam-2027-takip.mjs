// Ek Kotasız Pasif 2027 Veri Kapsamı Takibi (Türkiye kapsamı).
// - Yeni workflow veya ek cron oluşturmaz; ek Awqat API isteği (0 kota) ATMAZ.
// - Normal Türkiye (DateRange/Monthly) akışlarının zaten aldığı yanıtların
//   tarih aralığını pasif olarak gözlemler.
// - D11 uyumu: Hiçbir namaz vakti saati (HH:MM) veya ham API içeriği kaydedilmez; yalnız tarih kapsamı
//   ve çekim/yayın/gözlem zaman damgaları tutulur.
// - Kota defteri güvenliği: awqat-kota.json, awqat.json, kota-durum.json ve kota-guvenilmez.json
//   dosyalarına yazma girişimi kesinlikle reddedilir; pasif takip hatası kota defterini bozamaz.
// - Birkaç şehrin 2027 verisi döndürmesiyle küresel hazırlık ilan edilmez (`kureselHazirIlanEdildi: false`).
import fs from "node:fs/promises";
import path from "node:path";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isoTarih } from "../v1-dogrulama.mjs";

export const TAKIP_SURUM = 1;
export const HEDEF_YIL = "2027";
const ISO_GUN_RE = /^\d{4}-\d{2}-\d{2}$/;
const SAAT_D11_RE = /(?<!T\d\d:)(?<![T\d])(?:[01]\d|2[0-3]):[0-5]\d(?![:\d])/;
const YASAK_KOTA_DOSYALARI = new Set(["awqat-kota.json", "awqat.json", "kota-durum.json", "kota-guvenilmez.json"]);
const GUN_MS = 86_400_000;
const SAAT_MS = 3_600_000;

export const KAPSAM_DURUMLARI = Object.freeze({
  VERI_YOK: "veri-yok",
  YALNIZ_2026: "yalniz-2026",
  KISMI_2027: "kismi-2027",
  YILLIK_2027: "yillik-2027",
});

export function kapsamDurumuHesapla({ gun2027 = 0, ilk = null, son = null } = {}) {
  if (!ilk || !son) return KAPSAM_DURUMLARI.VERI_YOK;
  if (!Number.isSafeInteger(gun2027) || gun2027 <= 0) return KAPSAM_DURUMLARI.YALNIZ_2026;
  if (gun2027 >= 365) return KAPSAM_DURUMLARI.YILLIK_2027;
  return KAPSAM_DURUMLARI.KISMI_2027;
}

export const takipBos = () => ({
  surum: TAKIP_SURUM,
  hedefYil: HEDEF_YIL,
  sonGuncelleme: null,
  sonGozlemTarihi: null,
  sonGozlemZamani: null,
  kayitlar: {},
});

/** Bölüm 16.3 & D11: Pasif takip verisinde saat metni (HH:MM) veya şema bozukluğu olmadığını doğrular. */
export function takipDogrula(veri) {
  if (!veri || typeof veri !== "object" || veri.surum !== TAKIP_SURUM || !veri.kayitlar || typeof veri.kayitlar !== "object") {
    throw Object.assign(Error("kapsam-2027: geçersiz pasif takip şeması"), { kod: "TAKIP_SEMA" });
  }
  const metin = JSON.stringify(veri);
  if (SAAT_D11_RE.test(metin)) {
    throw Object.assign(Error("kapsam-2027: D11 ihlali — namaz vakti saati (HH:MM) pasif takip defterine yazılamaz"), { kod: "D11_SAAT_YASAK" });
  }
  return veri;
}

export async function takipOku(dosya) {
  if (!dosya) return takipBos();
  try {
    const d = JSON.parse(await fs.readFile(dosya, "utf8"));
    if (d?.surum !== TAKIP_SURUM || !d.kayitlar || typeof d.kayitlar !== "object") return takipBos();
    return {
      ...takipBos(),
      ...d,
      sonGozlemZamani: d.sonGozlemZamani ?? null,
    };
  } catch {
    return takipBos();
  }
}

export async function takipYaz(dosya, veri) {
  if (!dosya || !veri) return;
  const tabanAd = path.basename(dosya).toLowerCase();
  if (YASAK_KOTA_DOSYALARI.has(tabanAd)) {
    throw Object.assign(Error(`kapsam-2027: kota defteri koruması — "${tabanAd}" dosyasına yazılamaz`), { kod: "KOTA_DEFTERI_KORUMASI" });
  }
  takipDogrula(veri);
  await fs.mkdir(path.dirname(dosya), { recursive: true });
  const tmp = `${dosya}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(veri, null, 1) + "\n", "utf8");
  await fs.rename(tmp, dosya);
}

/** Gün listesinden (v1 {t} veya ISO dizge) yalnız tarih kapsamını çıkarır (D11: vakit saati yok). */
export function tarihlerden2027Hesapla(gunler) {
  if (!Array.isArray(gunler) || !gunler.length) return null;
  const tarihler = [];
  for (const g of gunler) {
    const ham = typeof g === "string" ? g : g?.t;
    if (!ham) continue;
    const iso = ISO_GUN_RE.test(ham) ? ham : isoTarih(ham);
    tarihler.push(iso);
  }
  if (!tarihler.length) return null;
  tarihler.sort();
  const tekil = [...new Set(tarihler)];
  const t2027 = tekil.filter((d) => d.startsWith(`${HEDEF_YIL}-`));
  return {
    toplamGun: tekil.length,
    ilk: tekil[0],
    son: tekil.at(-1),
    gun2027: t2027.length,
    ilk2027: t2027[0] ?? null,
    son2027: t2027.at(-1) ?? null,
    kapsamDurumu: kapsamDurumuHesapla({ gun2027: t2027.length, ilk: tekil[0], son: tekil.at(-1) }),
  };
}

/**
 * Normal bir API yanıtından elde edilen tarih kapsamını pasif deftere işler (saf).
 * Bölüm 16.2:
 * - sentetik === true veya gecmisTekrar === true işaretli girdiler reddedilir (sahte gözlem yazılmaz).
 * - Aynı şehir için önceki sonCekimZamani'ndan daha eski bir geçmiş yanıt tekrar verilse bile
 *   sonGozlemZamani / sonGozlemTarihi ileri taşınmaz.
 */
export function gozlemKaydet(defter, {
  cityId,
  ulke = "TR",
  bolge = "turkiye",
  uc,
  ilk,
  son,
  gun2027,
  ilk2027 = null,
  son2027 = null,
  zaman,
  runId = "yerel",
  yayinlandi = false,
  sentetik = false,
  gecmisTekrar = false,
}) {
  if (sentetik === true || gecmisTekrar === true) return defter;
  if (!Number.isSafeInteger(Number(cityId)) || !ISO_GUN_RE.test(ilk ?? "") || !ISO_GUN_RE.test(son ?? "")) return defter;
  if (typeof zaman !== "string" || !Number.isFinite(Date.parse(zaman))) return defter;
  const anahtar = String(cityId);
  const onceki = defter.kayitlar?.[anahtar] ?? null;
  // Geçmiş yanıtın yeniden oynatılması: kayıtlı son çekim zamanından eski veya eşitse yeni gözlem sayılmaz
  if (onceki?.sonCekimZamani && Date.parse(zaman) <= Date.parse(onceki.sonCekimZamani)) {
    return defter;
  }
  const gun2027Sayi = Number.isSafeInteger(gun2027) ? gun2027 : 0;
  const kapsamDurumu = kapsamDurumuHesapla({ gun2027: gun2027Sayi, ilk, son });
  const yeniKayit = {
    cityId: Number(cityId),
    ulke: ulke ?? onceki?.ulke ?? "TR",
    bolge: bolge ?? onceki?.bolge ?? "turkiye",
    uc: String(uc ?? onceki?.uc ?? "DateRange"),
    ilk,
    son,
    gun2027: gun2027Sayi,
    ilk2027: ilk2027 ?? null,
    son2027: son2027 ?? null,
    kapsamDurumu,
    sonCekimZamani: zaman,
    sonYayinZamani: yayinlandi ? zaman : (onceki?.sonYayinZamani ?? null),
    sonGozlemZamani: zaman,
    runId: String(runId),
  };
  const gozlemGun = String(zaman).slice(0, 10);
  const sonGozlemTarihi = !defter.sonGozlemTarihi || gozlemGun > defter.sonGozlemTarihi ? gozlemGun : defter.sonGozlemTarihi;
  const sonGozlemZamani = !defter.sonGozlemZamani || zaman > defter.sonGozlemZamani ? zaman : defter.sonGozlemZamani;
  const sonGuncelleme = !defter.sonGuncelleme || zaman > defter.sonGuncelleme ? zaman : defter.sonGuncelleme;
  return {
    ...defter,
    sonGuncelleme,
    sonGozlemTarihi,
    sonGozlemZamani,
    kayitlar: { ...defter.kayitlar, [anahtar]: yeniKayit },
  };
}

/**
 * Doğrulanmış yayın sonrasında ilgili şehirlerin yalnız `sonYayinZamani` alanını günceller (saf).
 * Bölüm 16.1 & 16.2: `sonGozlemZamani` ve `sonGozlemTarihi` ASLA ileri alınmaz (yeni API çekimi olmadan
 * sahte gözlem üretilmez).
 */
export function yayinOnayla(defter, { cityIds = [], zaman, runId = "yerel" }) {
  if (!Array.isArray(cityIds) || !cityIds.length) return defter;
  const kayitlar = { ...(defter.kayitlar ?? {}) };
  let degisti = false;
  for (const rawId of cityIds) {
    const anahtar = String(rawId);
    const k = kayitlar[anahtar];
    if (!k) continue;
    if (!k.sonYayinZamani || zaman > k.sonYayinZamani) {
      kayitlar[anahtar] = { ...k, sonYayinZamani: zaman, yayinRunId: String(runId) };
      degisti = true;
    }
  }
  if (!degisti) return defter;
  const sonGuncelleme = !defter.sonGuncelleme || zaman > defter.sonGuncelleme ? zaman : defter.sonGuncelleme;
  return { ...defter, sonGuncelleme, kayitlar };
}

/** Güncellik, gözlem boşluğu (gün ve saat), ülke/bölge ve kapsam durumu özeti. Küresel hazırlık asla ilan edilmez. */
export function takipOzeti(defter, { bugun, simdi = null }) {
  const kayitlar = Object.values(defter?.kayitlar ?? {});
  const ulkeOzeti = {};
  const bolgeOzeti = {};
  const kapsamDurumuOzeti = {
    [KAPSAM_DURUMLARI.VERI_YOK]: 0,
    [KAPSAM_DURUMLARI.YALNIZ_2026]: 0,
    [KAPSAM_DURUMLARI.KISMI_2027]: 0,
    [KAPSAM_DURUMLARI.YILLIK_2027]: 0,
  };
  let yil2027GorulenSehir = 0;
  let enIleriSon = null;
  let sonCekimZamani = null;
  let sonYayinZamani = null;

  for (const k of kayitlar) {
    const kd = k.kapsamDurumu ?? kapsamDurumuHesapla(k);
    kapsamDurumuOzeti[kd] = (kapsamDurumuOzeti[kd] ?? 0) + 1;
    if (k.gun2027 > 0) yil2027GorulenSehir++;
    if (!enIleriSon || k.son > enIleriSon) enIleriSon = k.son;
    if (k.sonCekimZamani && (!sonCekimZamani || k.sonCekimZamani > sonCekimZamani)) sonCekimZamani = k.sonCekimZamani;
    if (k.sonYayinZamani && (!sonYayinZamani || k.sonYayinZamani > sonYayinZamani)) sonYayinZamani = k.sonYayinZamani;

    const u = k.ulke ?? "BILINMEYEN";
    ulkeOzeti[u] ??= { sehir: 0, yil2027Sehir: 0, enIleriSon: null };
    ulkeOzeti[u].sehir++;
    if (k.gun2027 > 0) ulkeOzeti[u].yil2027Sehir++;
    if (!ulkeOzeti[u].enIleriSon || k.son > ulkeOzeti[u].enIleriSon) ulkeOzeti[u].enIleriSon = k.son;

    const b = k.bolge ?? "diger";
    bolgeOzeti[b] ??= { sehir: 0, yil2027Sehir: 0, enIleriSon: null };
    bolgeOzeti[b].sehir++;
    if (k.gun2027 > 0) bolgeOzeti[b].yil2027Sehir++;
    if (!bolgeOzeti[b].enIleriSon || k.son > bolgeOzeti[b].enIleriSon) bolgeOzeti[b].enIleriSon = k.son;
  }

  const sonGozlem = defter?.sonGozlemTarihi ?? null;
  const sonGozlemZamani = defter?.sonGozlemZamani ?? sonCekimZamani ?? null;
  let kontrolBosluguGun = null;
  if (sonGozlem && ISO_GUN_RE.test(sonGozlem) && ISO_GUN_RE.test(bugun ?? "")) {
    kontrolBosluguGun = Math.max(0, Math.round((Date.parse(`${bugun}T00:00:00Z`) - Date.parse(`${sonGozlem}T00:00:00Z`)) / GUN_MS));
  }
  let gozlemBulunmayanSureSaat = null;
  const referansSimdi = simdi ?? (ISO_GUN_RE.test(bugun ?? "") ? `${bugun}T23:59:59.000Z` : null);
  if (sonGozlemZamani && referansSimdi && Number.isFinite(Date.parse(sonGozlemZamani)) && Number.isFinite(Date.parse(referansSimdi))) {
    gozlemBulunmayanSureSaat = Math.max(0, Math.round(((Date.parse(referansSimdi) - Date.parse(sonGozlemZamani)) / SAAT_MS) * 10) / 10);
  }

  const genelKapsamDurumu = kayitlar.length === 0
    ? KAPSAM_DURUMLARI.VERI_YOK
    : (kapsamDurumuOzeti[KAPSAM_DURUMLARI.YILLIK_2027] === kayitlar.length
      ? KAPSAM_DURUMLARI.YILLIK_2027
      : (yil2027GorulenSehir > 0 ? KAPSAM_DURUMLARI.KISMI_2027 : KAPSAM_DURUMLARI.YALNIZ_2026));

  return {
    sonGozlemTarihi: sonGozlem,
    sonGozlemZamani,
    sonCekimZamani,
    sonYayinZamani,
    bugunGozlemVar: !!sonGozlem && sonGozlem === bugun,
    kontrolBosluguGun,
    gozlemBulunmayanSureSaat,
    izlenenSehir: kayitlar.length,
    yil2027GorulenSehir,
    enIleriSon,
    kapsamDurumu: genelKapsamDurumu,
    kapsamDurumuOzeti,
    ulkeOzeti,
    bolgeOzeti,
    kureselHazirIlanEdildi: false,
  };
}

/** Eşzamanlı kota-defteri push yarışında iki pasif kapsam defterini kayıpsız birleştirir (saf). */
export function takipBirlestir(a, b) {
  const sol = a?.surum === TAKIP_SURUM ? a : takipBos();
  const sag = b?.surum === TAKIP_SURUM ? b : takipBos();
  const birlesik = { ...(sag.kayitlar ?? {}) };
  for (const [id, k] of Object.entries(sol.kayitlar ?? {})) {
    const m = birlesik[id];
    if (!m) { birlesik[id] = k; continue; }
    const dahaYeni = (k.sonCekimZamani ?? "") >= (m.sonCekimZamani ?? "") ? k : m;
    const eski = dahaYeni === k ? m : k;
    const sonYayinZamani = [k.sonYayinZamani, m.sonYayinZamani].filter(Boolean).sort().at(-1) ?? null;
    const sonGozlemZamani = [k.sonGozlemZamani, m.sonGozlemZamani, dahaYeni.sonCekimZamani].filter(Boolean).sort().at(-1) ?? null;
    birlesik[id] = { ...eski, ...dahaYeni, sonYayinZamani, sonGozlemZamani };
  }
  const sonGuncelleme = [sol.sonGuncelleme, sag.sonGuncelleme].filter(Boolean).sort().at(-1) ?? null;
  const sonGozlemTarihi = [sol.sonGozlemTarihi, sag.sonGozlemTarihi].filter(Boolean).sort().at(-1) ?? null;
  const sonGozlemZamani = [sol.sonGozlemZamani, sag.sonGozlemZamani].filter(Boolean).sort().at(-1) ?? null;
  return { surum: TAKIP_SURUM, hedefYil: HEDEF_YIL, sonGuncelleme, sonGozlemTarihi, sonGozlemZamani, kayitlar: birlesik };
}

// CLI: defter-dali.sh eşzamanlı birleştirme için: `node scripts/resmi/kapsam-2027-takip.mjs birlestir <ours> <hedef>`
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)) && process.argv[2] === "birlestir") {
  const [, , , oursYol, hedefYol] = process.argv;
  const ours = await takipOku(oursYol);
  const mevcut = await takipOku(hedefYol);
  await takipYaz(hedefYol, takipBirlestir(ours, mevcut));
}

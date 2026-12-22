// Türkiye'deki tüm il ve ilçelerin namaz vakitlerini Diyanet kaynaklı veriden çeker,
// doğrular ve docs/v1 altına küçük JSON dosyaları olarak yazar (GitHub Pages ile yayınlanır).
//
// Çıktı:
//   docs/v1/iller.json                 [{ id, ad }]
//   docs/v1/ilceler/{ilId}.json        [{ id, ad }]
//   docs/v1/vakitler/{ilceId}.json     { guncelleme, gunler: [{ t: "18.11.2026", v: [imsak, gunes, ogle, ikindi, aksam, yatsi], h }] }
//   docs/v1/meta.json                  { guncelleme, kaynak, ilSayisi, ilceSayisi, uyarilar }
//
// Bir şey ters giderse (eksik il, bozuk veri, çok sayıda hatalı ilçe) hiçbir dosyaya dokunmadan
// hata koduyla çıkar; böylece yayındaki veri bozulmaz ve GitHub size e-posta ile haber verir.
//
// Ortam değişkenleri (hepsi isteğe bağlı):
//   VERI_KAYNAGI resmi (varsayılan; tek üretim kaynağı: Awqat Salah resmi API). "ayna" yalnız testler içindir:
//                SOURCE_URL ile verilen yerel (127.0.0.1 / localhost) eski biçim JSON sunucusu; dış adres reddedilir.
//   SOURCE_URL   Yalnız VERI_KAYNAGI=ayna testlerinde yerel sahte sunucu adresi (varsayılanı yok)
//   OUT_DIR      Çıktı klasörü (varsayılan: docs/v1)
//   DELAY_MS     İstekler arası bekleme, kaynağı yormamak için (varsayılan: 2000)
//   TODAY        Test için "bugün" (YYYY-MM-DD)

import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { yazToplu } from "./atomik-yaz.mjs";
import { isoTarih, gunEkle, listeDogrula, gunlerDogrula } from "./v1-dogrulama.mjs";
import { gecisYukle, onayliEklemeler, ilceBirlestir, resmiAdlariKoru } from "./kimlik.mjs";
import { siniflandir, yayinKarari, dilimSec, oncelik, aralikAdayi } from "./esik.mjs";
import { bilinenEksikYukle } from "./bilinen-eksik.mjs";
import { metaOlustur } from "./resmi/meta.mjs";
import { calismaGunu } from "./resmi/kota.mjs";

const SOURCE = (process.env.SOURCE_URL ?? "").replace(/\/$/, "");
/** Üçüncü taraf ayna/yedek kaynak yoktur: "ayna" modu yalnız yerel sahte sunucuya (test) bağlanabilir. */
const yerelTestAdresiMi = (url) => /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/.test(url);
const OUT = process.env.OUT_DIR ?? "docs/v1";
const DELAY_MS = Number(process.env.DELAY_MS ?? 2000);           // kaynak ~1 istek/sn'de 429 veriyor
const RETRY_BASE_MS = Number(process.env.RETRY_BASE_MS ?? 1000);
const RATE_LIMIT_WAIT_MS = Number(process.env.RATE_LIMIT_WAIT_MS ?? 60_000);
const TURKIYE = 2;

const BEKLENEN_IL_SAYISI = 81;
const MIN_ILERI_GUN = 14;        // her ilçe için en az bu kadar gün ileriye veri olmalı
const GECMIS_TUT_GUN = 2;        // geçmişe dönük tutulan gün (gece yarısı/yatsı hesabı için)
// Kaynaktan alınamayan ilçe oranı (yedekle karşılananlar dahil). Üstü kaynak çapında arıza sayılır.
const MAX_HATALI_ILCE_ORANI = Number(process.env.MAX_HATALI_ILCE_ORANI ?? 0.02);
// Kullanılabilir verisi kalmayan (tükenmiş + eksik) ilçe oranı. D06-A, kullanıcı onaylı (27.11.2026):
// 868 aktif ilçede %1 ≈ 8 ilçe. Bunun altı tek tük kaynak hatasıdır ve kısmi yayın diğer ilçeleri korur;
// üstü sistematik sorundur, hiçbir dosya yazılmaz.
const MAX_KRITIK_ILCE_ORANI = Number(process.env.MAX_KRITIK_ILCE_ORANI ?? 0.01);

// Bilinen istisnalar kaynağa göre config/bilinen-eksik.json'dan okunur (ayna: 33292; resmi: boş).
// İlçe listesinde kalırlar; dosyalarına dokunulmaz, oranlara girmezler.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Tarih yardımcıları (İstanbul saati) ----------

function bugunIstanbul() {
  return calismaGunu(process.env, null, { ekUrlAlanlari: ["SOURCE_URL"] });
}
/** "18.11.2026" → "2026-11-18" */


// ---------- Ağ ----------

async function getJson(url, deneme = 6) {
  let sonHata;
  for (let i = 0; i < deneme; i++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "ezan-vakti-data (github actions)" },
        signal: AbortSignal.timeout(Number(process.env.REQUEST_TIMEOUT_MS ?? 20_000)),
        redirect: "error",
      });
      if (res.status === 429) {
        // Kaynak "çok fazla istek" dedi: söylediği kadar (yoksa 60 sn, giderek artan) bekle ve tekrar dene.
        const retryAfter = Number(res.headers.get("retry-after"));
        const bekle = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : RATE_LIMIT_WAIT_MS * (i + 1);
        console.log(`  … 429 (çok fazla istek), ${Math.round(bekle / 1000)} sn bekleniyor`);
        sonHata = new Error("HTTP 429");
        await sleep(bekle);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      sonHata = e;
      await sleep(RETRY_BASE_MS * 2 ** i); // 1, 2, 4, 8 … sn
    }
  }
  throw new Error(`${url} alınamadı: ${sonHata?.message}`);
}

// ---------- Doğrulama ----------

// ROACH-07: Kesmeden önce tam saat doğrulaması (HH:MM veya HH:MM:SS; yalnız string).
const SAAT_TAM = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;
const TARIH = /^\d{2}\.\d{2}\.\d{4}$/;
const dakika = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Kaynağın bir gününü sadeleştirir; geçersizse hata fırlatır. */
function gunuDonustur(g) {
  if (!g || typeof g !== "object" || Array.isArray(g)) throw new Error("geçersiz gün kaydı");
  if (typeof g.MiladiTarihKisa !== "string") throw new Error("geçersiz tarih");
  const t = g.MiladiTarihKisa.trim();
  isoTarih(t);
  if (!TARIH.test(t)) throw new Error(`geçersiz tarih: "${t}"`);
  const v = [g.Imsak, g.Gunes, g.Ogle, g.Ikindi, g.Aksam, g.Yatsi].map((x) => {
    if (typeof x !== "string") throw new Error(`${t}: geçersiz saat`);
    const m = SAAT_TAM.exec(x.trim());
    if (!m) throw new Error(`${t}: geçersiz saat "${x}"`);
    return `${m[1]}:${m[2]}`;
  });
  for (let i = 1; i < 6; i++) {
    if (dakika(v[i]) <= dakika(v[i - 1])) throw new Error(`${t}: vakitler sıralı değil (${v.join(" ")})`);
  }
  const h = typeof g.HicriTarihUzun === "string" && g.HicriTarihUzun.trim() ? g.HicriTarihUzun.trim() : undefined;
  return h ? { t, v, h } : { t, v };
}

// ---------- Dosya ----------

async function okuJson(dosya) {
  try {
    return JSON.parse(await fs.readFile(dosya, "utf8"));
  } catch {
    return null;
  }
}


/**
 * Yeni kaynak verisini eski dosyayla birleştirir. Bugün ve sonrası YALNIZ yeni veriden gelir; eski dosyadan
 * yalnız son GECMIS_TUT_GUN geçmiş gün (gece yarısı/yatsı için) taşınır. Böylece eski kayıtlar yeni zaman
 * damgasıyla "güncel" görünmez. Kapsam (bugün..+14) birleştirmeden ÖNCE yeni veri üzerinde doğrulanır.
 */
function birlestir(eski, yeni, bugun) {
  const alt = gunEkle(bugun, -GECMIS_TUT_GUN);
  const yeniTarih = new Set(yeni.map((g) => g.t));
  const gecmis = (eski ?? []).filter((g) => {
    try { const iso = isoTarih(g.t); return iso >= alt && iso < bugun && !yeniTarih.has(g.t); } catch { return false; }
  });
  return [...gecmis, ...yeni.filter((g) => isoTarih(g.t) >= alt)]
    .sort((a, b) => (isoTarih(a.t) < isoTarih(b.t) ? -1 : 1));
}

// ---------- Kaynaklar ----------
// Her kaynak: { ad, kaynakMetni, iller(), ilceler(il), vakitler(ilceId) }. Kimlikler her zaman v1 kimliğidir.

function aynaKaynagi() {
  if (!yerelTestAdresiMi(SOURCE)) throw new Error("VERI_KAYNAGI=ayna yalnız yerel test sunucusuyla (SOURCE_URL=http://127.0.0.1:…) çalışır; üçüncü taraf ayna/yedek kaynak kullanılmaz.");
  return {
    ad: "ayna",
    kaynakMetni: "Yerel test kaynağı (yalnız çevrimdışı testler)",
    async iller() {
      return (await getJson(`${SOURCE}/sehirler/${TURKIYE}`))
        .map((x) => ({ id: Number(x.SehirID), ad: String(x.SehirAdi).trim() }))
        .filter((x) => Number.isInteger(x.id) && x.ad);
    },
    async ilceler(il) {
      await sleep(DELAY_MS);
      return (await getJson(`${SOURCE}/ilceler/${il.id}`))
        .map((x) => ({ id: Number(x.IlceID), ad: String(x.IlceAdi).trim() }))
        .filter((x) => Number.isInteger(x.id) && x.ad);
    },
    async vakitler(id) {
      await sleep(DELAY_MS);
      const ham = await getJson(`${SOURCE}/vakitler/${id}`);
      if (!Array.isArray(ham) || ham.length === 0) throw new Error("boş vakit listesi");
      return ham.map(gunuDonustur);
    },
  };
}

/**
 * Resmi Awqat Salah kaynağı. İl/ilçe listeleri YAYINDAKİ dosyalardan gelir (kimlik koruması; resmi yer
 * kimlikleri henüz doğrulanmadı), vakitler eşleme tablosundaki doğrulanmış `resmi` kimlikle çekilir.
 * Eşlemesi olmayan ilçe kaynaktan alınamamış sayılır ve sınıflandırılır. Açık onay ve istek sınırı zorunlu.
 */
export async function resmiKaynagi({ simdi } = {}) {
  if (process.env.RESMI_KAYNAK_ONAYI !== "evet") throw new Error("Resmi kaynak için RESMI_KAYNAK_ONAYI=evet gerekir (kullanıcı onayı).");
  const envSinir = Number(process.env.RESMI_TOPLAM_ISTEK_SINIRI);
  if (!Number.isSafeInteger(envSinir) || envSinir < 1) throw new Error("RESMI_TOPLAM_ISTEK_SINIRI tanımlı değil: kota belirsiz, varsayılan kullanılmaz.");
  // Günlük ortak tavan (9. tur, kullanıcı onaylı): bütün Data operasyonları için günde en çok GUNLUK_ISTEK_TAVANI HTTP isteği
  // (giriş, yenileme, Quota/My, başarısız ve tekrarlanan istekler dahil). Çalışmalar arası defter: AWQAT_DEFTER (Actions cache).
  const K = await import("./resmi/kota.mjs");
  const { kotaDefteriOku, calismaSayaci } = await import("./resmi/kota-defteri.mjs");
  const saat = K.calismaSaati(process.env, { simdi });
  const { defterOku, calismaSiniri } = await import("./resmi/defter.mjs");
  const zorunlu = process.env.KOTA_DEFTERI_ZORUNLU === "evet"; // üretim: kalıcı defter dalı; dosya yoksa sıfırlanmaz
  const calismaGunuStr = K.calismaGunu(process.env, saat);
  const defter = await defterOku(process.env.AWQAT_DEFTER, calismaGunuStr, { zorunlu });
  const { tavanOku } = await import("./resmi/defter.mjs");
  const sinir = calismaSiniri({ envSinir, tavan: tavanOku(process.env.GUNLUK_ISTEK_TAVANI), defter });
  console.log(`Günlük defter: bugün ${Number.isFinite(defter.toplam) ? defter.toplam : "okunamadı"} istek kayıtlı (${defter.calismalar.length} çalışma); bu çalışmanın tavanı ${sinir}.`);
  if (sinir < 4) throw new Error(`Günlük istek tavanı doldu (kalan ${sinir}); istek gönderilmedi, hiçbir dosya değiştirilmedi.`);
  const { AwqatIstemci } = await import("./resmi/awqat-adaptor.mjs");
  const sozlesme = JSON.parse(await fs.readFile(process.env.AWQAT_SOZLESME ?? "config/awqat-sozlesme.json", "utf8"));
  if (process.env.AWQAT_BASE_URL) sozlesme.baseUrl = process.env.AWQAT_BASE_URL; // yalnız testler (yerel sahte sunucu)
  const tablo = JSON.parse(await fs.readFile(process.env.ESLESME_TABLOSU ?? "eslesme/ilce-kimlikleri.json", "utf8"));
  const kotaDefteri = await kotaDefteriOku(process.env.AWQAT_KOTA_DEFTERI, calismaGunuStr, { zorunlu });
  if (kotaDefteri.bozuk) throw Object.assign(new Error("kota defteri bozuk; istek gönderilmedi, hiçbir dosya değiştirilmedi"), { kod: "KOTA" });
  if (kotaDefteri.yok) console.log("Kota defteri yok: boş başlıyor (Quota/My yabancı kullanım kontrolü uygulanır).");
  let aktifKapi = null;
  const istemci = new AwqatIstemci({ sozlesme, email: process.env.AWQAT_EMAIL, sifre: process.env.AWQAT_PASSWORD,
    toplamIstekSiniri: sinir, timeoutMs: Number(process.env.REQUEST_TIMEOUT_MS ?? 20_000),
    simdi: saat,
    // ROACH-01: Her gerçek veri isteği ve her yeniden denemeden (401/429/5xx/AG) hemen önce taze saatle geçerlilik ve hak kontrolü.
    istekOncesi: ({ uc: istekUc, simdi: an }) => {
      if (istekUc === "kota" || istekUc === "kotaTum" || !aktifKapi) return;
      const iz = K.parametreIzni({
        durum: aktifKapi.durum,
        hizmet: aktifKapi.hizmet,
        parametre: aktifKapi.parametre,
        kotaDefteri,
        calisma: calismaSayaci(istemci.istekSayilari),
        kural: sozlesme.kota,
        azami: 1,
        simdi: an,
      });
      if (!iz.izin) throw Object.assign(new Error(`kota: ${iz.sebep}; istek gönderilmedi`), { kod: iz.hizmetDoldu ? "KOTA_HIZMET" : "KOTA_PARAMETRE" });
    },
    ...(process.env.AWQAT_TEST_HIZLI === "1" ? { bekle: async () => {} } : {}) });
  const okuListe = async (f) => { const x = await okuJson(f); if (!Array.isArray(x)) throw new Error(`${f} okunamadı`); return x; };
  // Uç seçimi (8. tur): Monthly (varsayılan; mevcut yayın + yıllık dosya doğrulaması) ya da DateRange (yıllık resmi veri).
  // İki uç ayrı çalışmalarda yayınlanır: birinin hatası diğerinin yayınlanmış verisini etkilemez.
  const uc = process.env.RESMI_UC ?? "Monthly";
  if (!["Monthly", "DateRange"].includes(uc)) throw new Error("RESMI_UC Monthly veya DateRange olmalı");
  const calisma = { runId: process.env.GITHUB_RUN_ID ?? "yerel", commit: process.env.GITHUB_SHA ?? null };
  const calismaKimligi = calisma.runId;
  const { vakitDonustur } = await import("./resmi/awqat-adaptor.mjs");
  const Y = await import("./resmi/yillik.mjs"), A = await import("./resmi/aylik-dogrulama.mjs");
  const resmiId = (id) => { const r = tablo.ilceler?.[id]?.resmi; if (!Number.isSafeInteger(r)) throw new Error("resmi kimlik eşlemesi doğrulanmadı"); return r; };
  // Diyanet servis kotası defteri (AWQAT_KOTA_DEFTERI; Actions cache): gün/ay/yıl × hizmet ve hizmet|parametre.
  // Operasyonel HTTP defterinden (AWQAT_DEFTER) ayrıdır. Bozuksa istek yok. Kurallar: scripts/resmi/kota.mjs.
  const hizmet = uc === "DateRange" ? K.DATERANGE : "PrayerTime/Monthly";
  let kotaDurumu = null; // kotaIzni() belirler
  const sonKota = { kota: null, zaman: null };
  // Her parametre isteğinden önce (R1–R3 + hizmet toplamı). Hizmet dolduysa çalışma kalan ilçeleri istemez (KOTA_HIZMET);
  // yalnız bu parametre dolduysa o ilçe atlanır, diğerleri sürer (KOTA_PARAMETRE). İkisi de kaynak hatası sayılmaz.
  // Ani kesinti testi (yalnız yerel sahte sunucuda): n sayılan istekten sonra süreç SIGKILL ile ölür (always() adımları gibi
  // finally de çalışmaz). Üretimde etkisizdir.
  const kesintiN = /^https?:\/\/127\.0\.0\.1[:/]/.test(process.env.AWQAT_BASE_URL ?? "") ? Number(process.env.TEST_ANI_KESINTI_SONRASI) : NaN;
  let kontrolSayisi = 0;
  // Kurtarma (D25): DateRange kapısı, Monthly çalışmasında ayrı hizmet olarak aynı Quota/My okumasından (ek çağrı yok) hesaplanır.
  const ciftKontrol = async (parametre, { hizmetAdi = hizmet, durum = kotaDurumu } = {}) => {
    if (Number.isSafeInteger(kesintiN) && ++kontrolSayisi > kesintiN) process.kill(process.pid, "SIGKILL");
    const r = K.parametreIzni({ durum, hizmet: hizmetAdi, parametre, kotaDefteri, calisma: calismaSayaci(istemci.istekSayilari),
      kural: sozlesme.kota, azami: sozlesme.kota.calismaBasinaUcParametreAzami, simdi: saat() });
    if (!r.izin) throw Object.assign(new Error(`kota: ${r.sebep}; istek gönderilmedi`), { kod: r.hizmetDoldu ? "KOTA_HIZMET" : "KOTA_PARAMETRE" });
  };
  const kapiIleCalistir = async (kapiBilgi, fn) => {
    aktifKapi = kapiBilgi;
    try { return await fn(); } finally { aktifKapi = null; }
  };
  /**
   * DateRange'den bir ilçenin 365 günlük yıllık dosyasını üretir (yalnız bellekte; yazmaz). kapi: kota kapısı seçenekleri
   * (Monthly çalışmasındaki kurtarma DateRange hizmetini kullanır). Şema/kimlik/bütünlük hatası DOGRULAMA kodudur (D12).
   */
  const dateRangeYenile = async (id, eski, { bugun, simdi, kapi } = {}) => {
    const r = resmiId(id), g = Y.aralikGovdesi(r, bugun);
    await ciftKontrol(String(r), kapi);
    await sleep(DELAY_MS);
    const ham = await kapiIleCalistir(
      { hizmet: kapi?.hizmetAdi ?? hizmet, parametre: String(r), durum: kapi?.durum ?? kotaDurumu },
      () => istemci.getir("aralik", {}, { cityId: g.cityId, startDate: g.startDate, endDate: g.endDate }),
    );
    const alindi = new Date().toISOString();
    const dogrula = (fn) => { try { return fn(); } catch (e) { throw Object.assign(new Error(`doğrulama: ${e.message}`), { kod: "DOGRULAMA" }); } };
    if (!Array.isArray(ham)) throw Object.assign(new Error("doğrulama: DateRange yanıtı liste değil"), { kod: "DOGRULAMA" });
    const gunler = dogrula(() => ham.map((x) => vakitDonustur(x, sozlesme)));
    dogrula(() => Y.aralikDogrula(gunler, {
      ilk: g.ilk, son: g.son, resmiId: r,
      // ROACH-06: cityId ve placeId alanlarının ikisi de korunarak tüm satırlarda birlikte doğrulanır.
      yanitKimlikleri: ham.map((x) => (x && typeof x === "object" && !Array.isArray(x) ? { cityId: x.cityId, placeId: x.placeId } : x)),
    }));
    const arsiv = Y.arsivKaydi({ v1Id: id, resmiId: r, gunler, alindi, calisma, ham, simdi: alindi });
    const dosya = Y.yayinDosyasi(arsiv, { eski, calisma });
    return { dosya, tur: dosya.surum === eski?.surum && eski?.sozlesme === 2 ? "dogrulandi" : "yenilendi", arsiv };
  };
  return {
    ad: "resmi",
    uc,
    defter,
    kotaDefteri,
    sonKota,
    kural: sozlesme.kota,
    sinir,
    kaynakMetni: "T.C. Diyanet İşleri Başkanlığı (Awqat Salah resmi API)",
    istemci,
    // Quota/My: 1 istek (kota sayılmaz). Bu çalışmanın hizmeti için sunucu + kural + kota defteri kararı (kota.mjs).
    // Dönüş: bu hizmete gidecek veri isteği üst sınırı; ayrıca operasyonel tavan (giriş, bu okuma, olası yenileme için 3 ayrılır).
    /**
     * Önceden yazma (ani kesinti, D24): ilk sayılan istekten önce seçilen her ilçe için en kötü durum (azami istek) kota
     * defterine, çalışma HTTP tavanı operasyonel deftere rezervasyon olarak yazılır; üretimde (KOTA_DEFTERI_ZORUNLU) dala push
     * edilir. Push başarısızsa istek gönderilmez.
     */
    async oncedenYaz(secilenIdler) {
      if (!process.env.AWQAT_KOTA_DEFTERI && !process.env.AWQAT_DEFTER) return;
      const { rezervasyonEkle, kotaDefteriYaz } = await import("./resmi/kota-defteri.mjs");
      const { rezervYaz, denemeOku } = await import("./resmi/defter.mjs");
      const calismaId = process.env.GITHUB_RUN_ID ?? "yerel";
      const deneme = denemeOku(process.env);
      const planlanan = [...secilenIdler].map((id) => { try { return { hizmet, parametre: String(resmiId(id)) }; } catch { return null; } }).filter(Boolean);
      const sonrakiDefter = rezervasyonEkle(kotaDefteri, { calisma: calismaId, deneme, planlanan, azami: sozlesme.kota.calismaBasinaUcParametreAzami, gun: calismaGunuStr });
      if (process.env.AWQAT_KOTA_DEFTERI) await kotaDefteriYaz(process.env.AWQAT_KOTA_DEFTERI, sonrakiDefter);
      if (process.env.AWQAT_DEFTER) await rezervYaz(process.env.AWQAT_DEFTER, defter, { calisma: calismaId, deneme, uc, istek: sinir });
      if (process.env.KOTA_DEFTERI_ZORUNLU === "evet") {
        const { execFileSync } = await import("node:child_process");
        try { execFileSync("bash", ["scripts/defter-dali.sh", "kaydet"], { stdio: "inherit" }); }
        catch {
          if (process.env.AWQAT_KOTA_DEFTERI) await kotaDefteriYaz(process.env.AWQAT_KOTA_DEFTERI, kotaDefteri);
          throw Object.assign(new Error("önceden yazma (rezervasyon) kalıcı dala kaydedilemedi; istek gönderilmedi"), { kod: "KOTA" });
        }
      }
      Object.assign(kotaDefteri, sonrakiDefter);
      console.log(`Önceden yazma: ${planlanan.length} parametre × ${sozlesme.kota.calismaBasinaUcParametreAzami} istek rezerve; HTTP ${sinir}.`);
    },
    async kotaIzni() {
      // includeUnused=true: kotalı bütün hizmetler sınırlarıyla (kullanılmamış olanlar dahil; OpenAPI v1, run 46126362363).
      const kota = await istemci.getir("kotaTum", {});
      console.log(`KOTA_OZET ${JSON.stringify(K.kotaLogOzeti(kota))}`);
      const yapi = K.kotaYapisi(kota);
      if (!yapi.okunabilir) console.error(`Kota ayrıştırılamadı: ${yapi.neden}; yapı ${JSON.stringify(yapi.ozet)}`);
      sonKota.kota = kota; sonKota.zaman = new Date(saat()).toISOString(); // anlık görüntü için (ek istek yok)
      kotaDurumu = K.hizmetDurumu(kota, { hizmet, kotaDefteri, kural: sozlesme.kota, bugun: calismaGunuStr, simdi: saat() });
      console.log(`KOTA_DURUM ${JSON.stringify(K.kotaDurumJson(kotaDurumu))}`);
      if (!kotaDurumu.izin) throw Object.assign(new Error(`${kotaDurumu.sebep}; istek gönderilmedi`), { kod: "KOTA" });
      const azami = sozlesme.kota.calismaBasinaUcParametreAzami;
      // Hizmet kalanı: her parametre en kötü durumda azami istek; son parametre de sığmalı.
      return Math.max(0, Math.min(kotaDurumu.kalan - (azami - 1), sinir - 3));
    },
    iller: () => okuListe(path.join(OUT, "iller.json")),
    ilceler: (il) => okuListe(path.join(OUT, "ilceler", `${il.id}.json`)),
    async vakitler(id) {
      const resmi = tablo.ilceler?.[id]?.resmi;
      if (!Number.isSafeInteger(resmi)) throw new Error("resmi kimlik eşlemesi doğrulanmadı");
      await ciftKontrol(String(resmi));
      await sleep(DELAY_MS);
      return kapiIleCalistir({ hizmet, parametre: String(resmi), durum: kotaDurumu }, () => istemci.aylik(resmi));
    },
    /**
     * Sözleşme 2 dosyası üretir ya da null (eski Monthly yolu). Dönüş: { dosya, tur, karsilastirma? }.
     *  DateRange: yıllık resmi dosya ("yenilendi"; içerik aynıysa yalnız doğrulama: "dogrulandi").
     *  Monthly + yıllık dosya: karşılaştırma ("dogrulandi" | "duzeltildi"); ortak gün yoksa kaynak hatası.
     */
    /** D30: site sağlaması için kullanılan Diyanet sitesi kimliği (Awqat cityId ile aynı). */
    sagiamaId: (id) => resmiId(id),
    async dosyaUret(id, eski, { bugun, simdi, siteOku = null }) {
      if (uc === "DateRange") return dateRangeYenile(id, eski, { bugun, simdi, siteOku });
      if (eski?.sozlesme !== 2 || eski.kaynak?.tur !== "resmi-yillik") return null;
      const r = resmiId(id);
      await ciftKontrol(String(r));
      await sleep(DELAY_MS);
      let ay;
      try { ay = await kapiIleCalistir({ hizmet, parametre: String(r), durum: kotaDurumu }, () => istemci.aylik(r)); } catch (e) { if (e.kod === "VERI") e.kod = "DOGRULAMA"; throw e; }
      let k;
      try { k = A.karsilastir(eski, ay, { alindi: new Date().toISOString(), calisma, simdi }); }
      catch (e) { throw Object.assign(new Error(`doğrulama: ${e.message}`), { kod: "DOGRULAMA" }); }
      if (k.sonuc === "ortak-yok") throw new Error("Monthly yanıtı yıllık dosyayla ortak gün içermiyor");
      // D30 + Faz II: Monthly ↔ yayındaki fark site tarafından hücre bazında çözülür; çözülemeyen hücre yalnız bugüne aitse
      // D24 kota kontrolü ve rezervasyonla gerçek Daily API ucu sorgulanıp üçlü hakemlik [DateRange, Monthly, Daily] yapılır.
      if (siteOku && k.sonuc === "degisti") {
        let site = null, erisim = null;
        try { site = await siteOku(); } catch (e) { erisim = e.kod ?? "SITE_ERISIM"; }
        if (site) {
          const { monthlyHakemi } = await import("./resmi/site-sagiama.mjs");
          k = monthlyHakemi(k, eski, site.tablo, { alindi: new Date().toISOString(), calisma });
          const cozulmeyenTarihler = k.hakem?.cozulemeyenTarihler ?? [];
          const gunAlt = gunEkle(bugun, -1), gunUst = gunEkle(bugun, 1);
          if (k.sonuc === "degisti" && cozulmeyenTarihler.length > 0 && cozulmeyenTarihler.every((t) => t >= gunAlt && t <= gunUst) && sonKota.kota && istemci.toplamIstek + sozlesme.kota.calismaBasinaUcParametreAzami <= sinir) {
            const dailyDurum = K.hizmetDurumu(sonKota.kota, { hizmet: "PrayerTime/Daily", kotaDefteri, kural: sozlesme.kota, bugun: calismaGunuStr, simdi: saat() });
            if (dailyDurum.izin) {
              try {
                await ciftKontrol(String(r), { hizmetAdi: "PrayerTime/Daily", durum: dailyDurum });
                if (process.env.AWQAT_KOTA_DEFTERI) {
                  const { rezervasyonEkle, kotaDefteriYaz } = await import("./resmi/kota-defteri.mjs");
                  const { denemeOku } = await import("./resmi/defter.mjs");
                  const sonrakiDefter = rezervasyonEkle(kotaDefteri, { calisma: `${calismaKimligi}:daily`, deneme: denemeOku(process.env), planlanan: [{ hizmet: "PrayerTime/Daily", parametre: String(r) }], azami: sozlesme.kota.calismaBasinaUcParametreAzami, gun: calismaGunuStr });
                  await kotaDefteriYaz(process.env.AWQAT_KOTA_DEFTERI, sonrakiDefter);
                  if (process.env.KOTA_DEFTERI_ZORUNLU === "evet") {
                    const { execFileSync } = await import("node:child_process");
                    try { execFileSync("bash", ["scripts/defter-dali.sh", "kaydet"], { stdio: "inherit" }); }
                    catch {
                      await kotaDefteriYaz(process.env.AWQAT_KOTA_DEFTERI, kotaDefteri);
                      throw Object.assign(new Error("Daily önceden yazma kalıcı dala kaydedilemedi; istek gönderilmedi"), { kod: "KOTA" });
                    }
                  }
                  Object.assign(kotaDefteri, sonrakiDefter);
                }
                await sleep(DELAY_MS);
                const dailyGunler = await kapiIleCalistir({ hizmet: "PrayerTime/Daily", parametre: String(r), durum: dailyDurum }, () => istemci.gunlukVakit(r));
                k = monthlyHakemi(k, eski, site.tablo, { alindi: new Date().toISOString(), calisma, dailyGunler });
              } catch (e) {
                if (["KOTA", "YETKI", "GIRIS", "KOTA_KORUMA", "KOTA_HIZMET", "KOTA_PARAMETRE"].includes(e?.kod) && !/kalıcı dala/.test(String(e?.message ?? ""))) throw e;
                /* Daily erişilemez/rezervasyon yazılamazsa D28 yayındakini korur */
              }
            }
          }
        } else {
          k = { ...k, hakem: { degisti: 0, korundu: 0, cozulemeyen: 0, erisim } }; // site okunamadı: çözülemedi → D28 yayındakini korur
        }
      }
      const dogrulandi = k.sonuc === "esit" || (k.sonuc === "hakemli" && k.hakem.degisti === 0);
      return { dosya: k.dosya, tur: dogrulandi ? "dogrulandi" : "duzeltildi", karsilastirma: k };
    },

    // ---- Otomatik iyileştirme (D25): yalnız Monthly çalışmasında; mantık ve durum makinesi scripts/resmi/uyusmazlik.mjs ----
    /** Bu çalışmadaki DateRange ve Monthly veri istekleri (giriş/Quota/My hariç). */
    apiSayilari() {
      const s = { dateRange: 0, monthly: 0 };
      for (const [a, n] of Object.entries(istemci.istekSayilari)) { const c = K.hizmetParametre(a); if (c?.hizmet === K.DATERANGE) s.dateRange += n; else if (c?.hizmet === "PrayerTime/Monthly") s.monthly += n; }
      return s;
    },
    /** İstek göndermez. Her ilçe: 1 DateRange + 1 Monthly yeniden doğrulama. Kapılar: Quota/My (mevcut okuma), kota defteri, parametre/aylık sınırlar, HTTP tavanı. */
    kurtarmaHazir(idler) {
      if (uc !== "Monthly" || !sonKota.kota) return { tamam: false, sebep: "kurtarma yalnız geçerli Quota/My okuması olan Monthly çalışmasında" };
      const kalan = sinir - istemci.toplamIstek, gerek = 2 * idler.length + 2; // +2: her biri için en çok 1 tekrar payı
      if (kalan < gerek) return { tamam: false, sebep: `HTTP tavanında yer yok (kalan ${kalan}, gerekli ${gerek}); sonraki normal çalışmaya kaldı` };
      const an = saat();
      const drDurum = K.hizmetDurumu(sonKota.kota, { hizmet: K.DATERANGE, kotaDefteri, kural: sozlesme.kota, bugun: calismaGunuStr, simdi: an });
      if (!drDurum.izin) return { tamam: false, sebep: `DateRange kotası: ${drDurum.sebep}` };
      const calismaS = (() => { const c = {}; for (const [a, n] of Object.entries(istemci.istekSayilari)) { const h = K.hizmetParametre(a); if (h) { c[h.hizmet] = (c[h.hizmet] ?? 0) + n; const k2 = K.ciftAnahtari(h.hizmet, h.parametre); c[k2] = (c[k2] ?? 0) + n; } } return c; })();
      const azami = sozlesme.kota.calismaBasinaUcParametreAzami;
      for (const id of idler) {
        let r; try { r = String(resmiId(id)); } catch (e) { return { tamam: false, sebep: `ilçe ${id}: ${e.message}` }; }
        const dr = K.parametreIzni({ durum: drDurum, hizmet: K.DATERANGE, parametre: r, kotaDefteri, calisma: calismaS, kural: sozlesme.kota, azami, simdi: an });
        if (!dr.izin) return { tamam: false, sebep: `ilçe ${id}: ${dr.sebep}` };
        const mo = K.parametreIzni({ durum: kotaDurumu, hizmet, parametre: r, kotaDefteri, calisma: calismaS, kural: sozlesme.kota, azami, simdi: an });
        if (!mo.izin) return { tamam: false, sebep: `ilçe ${id}: ${mo.sebep}` };
      }
      return { tamam: true, sebep: "kota ve HTTP bütçesi yeterli" };
    },
    /** DateRange rezervasyonu (ayrı çalışma kimliği: ana rezervasyonu ezmez) kalıcı dala yazılır; başarısızsa istek gönderilmez. */
    async kurtarmaOncedenYaz(idler) {
      if (!process.env.AWQAT_KOTA_DEFTERI) return;
      const { rezervasyonEkle, kotaDefteriYaz } = await import("./resmi/kota-defteri.mjs");
      const { denemeOku } = await import("./resmi/defter.mjs");
      const sonrakiDefter = rezervasyonEkle(kotaDefteri, { calisma: `${calismaKimligi}:kurtarma`, deneme: denemeOku(process.env),
        planlanan: idler.map((id) => ({ hizmet: K.DATERANGE, parametre: String(resmiId(id)) })), azami: sozlesme.kota.calismaBasinaUcParametreAzami, gun: calismaGunuStr });
      await kotaDefteriYaz(process.env.AWQAT_KOTA_DEFTERI, sonrakiDefter);
      if (process.env.KOTA_DEFTERI_ZORUNLU === "evet") {
        const { execFileSync } = await import("node:child_process");
        try { execFileSync("bash", ["scripts/defter-dali.sh", "kaydet"], { stdio: "inherit" }); }
        catch {
          await kotaDefteriYaz(process.env.AWQAT_KOTA_DEFTERI, kotaDefteri);
          throw new Error("kurtarma rezervasyonu kalıcı dala kaydedilemedi");
        }
      }
      Object.assign(kotaDefteri, sonrakiDefter);
      console.log(`Kurtarma rezervasyonu: ${idler.length} DateRange parametresi × ${sozlesme.kota.calismaBasinaUcParametreAzami}.`);
    },
    /**
     * C+D: her ilçe için DateRange (365 gün) → bellekte aday dosya → Monthly yeniden doğrulama. İlk hatada durur (kalan ilçelere istek yok).
     * adaylar: [{ id, eski, tarih }]. Yazma yok; dönen dosyalar çağıranın doğrulamasından sonra yayına girer.
     */
    async kurtar(adaylar, { bugun, simdi }) {
      const drDurum = K.hizmetDurumu(sonKota.kota, { hizmet: K.DATERANGE, kotaDefteri, kural: sozlesme.kota, bugun: calismaGunuStr, simdi: saat() });
      const sonuc = [];
      for (const a of adaylar) {
        const r = resmiId(a.id);
        const dr = await dateRangeYenile(a.id, a.eski, { bugun, simdi, kapi: { hizmetAdi: K.DATERANGE, durum: drDurum } });
        await ciftKontrol(String(r));
        await sleep(DELAY_MS);
        let ay;
        try { ay = await kapiIleCalistir({ hizmet, parametre: String(r), durum: kotaDurumu }, () => istemci.aylik(r)); } catch (e) { if (e.kod === "VERI") e.kod = "DOGRULAMA"; throw e; }
        let k;
        try { k = A.karsilastir(dr.dosya, ay, { alindi: new Date().toISOString(), calisma, simdi }); }
        catch (e) { throw Object.assign(new Error(`doğrulama: ${e.message}`), { kod: "DOGRULAMA" }); }
        // Eski uyuşmazlık tarihi Monthly kapsamında DEĞİLSE başarı sayılmaz.
        const kapsam = k.ortak && a.tarih >= k.ortak.ilk && a.tarih <= k.ortak.son;
        const durum = k.sonuc === "ortak-yok" || !kapsam ? "kapsam-disi" : k.sonuc === "esit" ? "esit" : "devam";
        sonuc.push({ id: a.id, sonuc: durum, dosya: k.dosya, tur: dr.dosya.surum === a.eski?.surum ? "dogrulandi" : "yenilendi", karsilastirma: k });
        if (durum !== "esit") break; // uyuşmazlık sürüyor: başka ilçeye istek gitmez
      }
      return sonuc;
    },
  };
}

// ---------- Ana akış ----------

async function main() {
  const bugun = bugunIstanbul();
  const simdi = new Date().toISOString();
  const uyarilar = [];
  const secim = process.env.VERI_KAYNAGI ?? "resmi";
  if (!["ayna", "resmi"].includes(secim)) throw new Error("VERI_KAYNAGI ayna veya resmi olmalı");
  const kaynak = secim === "resmi" ? await resmiKaynagi() : aynaKaynagi();
  defterKaynagi = kaynak;
  console.log(`Kaynak: ${kaynak.ad}  Bugün: ${bugun}`);

  // 1) İller
  const iller = await kaynak.iller();
  if (iller.length !== BEKLENEN_IL_SAYISI) {
    throw new Error(`${BEKLENEN_IL_SAYISI} il bekleniyordu, ${iller.length} geldi. Hiçbir dosya değiştirilmedi.`);
  }
  listeDogrula(iller);
  const bilinenEksik = await bilinenEksikYukle(kaynak.ad);
  const onayli = onayliEklemeler(await gecisYukle());
  // Doğrulanmış resmi adlar her kaynak modunda korunur (ayna farklı yazım getirse bile).
  const adTablosu = await okuJson(process.env.ESLESME_TABLOSU ?? "eslesme/ilce-kimlikleri.json");
  const gorulenIlceler = new Set();
  const durum = { basarili: 0, yedek: [], kisaKapsam: [], tukenmis: [], eksik: [], bilinenEksik: [], planliBekleyen: [] };
  const dilimBoyutu = process.env.DILIM_BOYUTU ? Number(process.env.DILIM_BOYUTU) : undefined;

  // 2a) İlçe listeleri ve mevcut dosyalar (ağdan vakit çekmeden önce)
  const ilceListeleri = new Map();
  const vakitDosyalari = new Map();
  const isler = []; // {il, ilce, eski, kaynaktaYok}
  for (const [i, il] of iller.entries()) {
    const kaynakIlceler = await kaynak.ilceler(il);
    if (kaynakIlceler.length === 0) throw new Error(`${il.ad} için ilçe listesi boş geldi.`);
    // Kayıtlı konumları koru: yayındaki kimlikler kalır, yeni kimlik yalnız onaylı geçişle eklenir.
    const birlesik = ilceBirlestir(await okuJson(path.join(OUT, "ilceler", `${il.id}.json`)), kaynakIlceler, onayli.get(il.id));
    const { kaynaktaYok, reddedilen } = birlesik, ilceler = resmiAdlariKoru(birlesik.liste, adTablosu);
    for (const id of reddedilen) uyarilar.push(`${il.ad}: kaynakta onaysız yeni ilçe ${id}, yayına eklenmedi (eslesme/onayli-gecisler.json)`);
    const yok = new Set(kaynaktaYok);
    listeDogrula(ilceler, gorulenIlceler);
    ilceListeleri.set(il.id, ilceler);
    process.stdout.write(`[${i + 1}/${iller.length}] ${il.ad}: ${ilceler.length} ilçe\n`);
    for (const ilce of ilceler) isler.push({ il, ilce, eski: await okuJson(path.join(OUT, "vakitler", `${ilce.id}.json`)), kaynaktaYok: yok.has(ilce.id) });
  }
  const toplamIlce = isler.length;

  // 2b) Kademeli seçim (DILIM_BOYUTU verilirse): en az kapsamı kalanlar önce. Seçilmeyenler "planliBekleyen":
  // kaynak hatası sayılmaz, dosyalarına dokunulmaz; verisi tükenmişse yine "kullanılamaz" sayılır.
  const mod = kaynak.uc; // ayna: undefined → eski öncelik (sonKullanim)
  // Öncelikli ilçeler (gözden geçirilmiş config; ilk kontrollü üretim dilimi): yalnız resmi modda, yenilemesi gelmemiş yıllık dosyaları istemez.
  const oncelikli = mod ? new Set((await okuJson(process.env.ONCELIKLI_ILCELER_DOSYASI ?? "config/oncelikli-ilceler.json"))?.ilceler ?? []) : new Set();
  // Hedefli çalışma (ILCE_LISTESI, virgüllü kimlikler; yalnız resmi modda): yalnız listedeki ilçeler istenir. DateRange'de
  // yenilemesi gelmemiş yıllık dosya da istenir (insan incelemesi sonrası bilinçli yenileme); liste dışı ilçelere hiç istek gitmez.
  const hedef = mod && process.env.ILCE_LISTESI?.trim() ? new Set(process.env.ILCE_LISTESI.split(",").map((x) => Number(x.trim()))) : null;
  if (hedef) {
    const bilinen = new Set(isler.filter((x) => !bilinenEksik.has(x.ilce.id)).map((x) => x.ilce.id));
    const yok = [...hedef].filter((id) => !bilinen.has(id));
    if (yok.length) throw new Error(`ILCE_LISTESI geçersiz kimlikler içeriyor: ${yok.join(", ")}. İstek gönderilmedi.`);
  }
  const adaylar = isler.filter((x) => !bilinenEksik.has(x.ilce.id) && (!hedef || hedef.has(x.ilce.id))).map((x) => ({ id: x.ilce.id, sonGun: hedef && mod === "DateRange" ? "1|hedefli" : oncelik(x.eski, { mod, bugun, oncelikli: oncelikli.has(x.ilce.id) }) }));
  // Resmi kaynakta günlük kalan hak çalışmanın başında okunur; dilim bu hakkı aşamaz (bilinmiyorsa küçük güvenli sınır).
  let boyut = dilimBoyutu;
  let kotaIzin = null;
  // DateRange: yenilenecek yıllık dosya yoksa giriş ve Quota/My dahil hiç istek gönderilmeden normal biter (zamanlanmış çalışmalar için).
  if (kaynak.kotaIzni && mod === "DateRange" && !adaylar.some((x) => aralikAdayi(x.sonGun))) {
    console.log("Yenilenecek yıllık dosya yok; istek gönderilmedi, hiçbir dosya değiştirilmedi (normal).");
    return;
  }
  if (kaynak.kotaIzni) {
    kotaIzin = await kaynak.kotaIzni();
    boyut = Math.min(boyut ?? adaylar.length, kotaIzin);
    // DateRange: yenilemesi gelmemiş yıllık dosyalar istenmez (kota israfı yok).
    if (mod === "DateRange") boyut = Math.min(boyut, adaylar.filter((x) => aralikAdayi(x.sonGun)).length);
    console.log(`Kota: izin verilen ${kotaIzin} istek; bu çalışmada en çok ${boyut} ilçe.`);
    if (boyut < 1) throw new Error(mod === "DateRange" && kotaIzin > 0 ? "Yenilenecek yıllık dosya yok; istek gönderilmedi." : "Günlük kalan hak yok ya da bilinmiyor; istek gönderilmedi, hiçbir dosya değiştirilmedi.");
  }
  // D25: PENDING_QUOTA olaylarının ilçeleri sonraki normal Monthly çalışmasında dilime ÖNCELİKLİ alınır (sırayı beklemez);
  // böylece bekleyen iyileştirme dilim dönüşünü beklemeden yeniden değerlendirilir. Yayın doğrulayıcısı için dilim "hedefli" işaretlenir.
  let zorunlu = new Set();
  if (mod === "Monthly" && !hedef && process.env.AWQAT_UYUSMAZLIK_DEFTERI && kaynak.kotaDefteri) {
    const U0 = await import("./resmi/uyusmazlik.mjs");
    const o = await U0.defterOku(process.env.AWQAT_UYUSMAZLIK_DEFTERI, { kurulum: { kayitli: !!kaynak.kotaDefteri.uyusmazlikKurulum } });
    if (o.defter) zorunlu = new Set([...U0.bekleyenIlceler(o.defter)].filter((id) => adaylar.some((a) => a.id === id)).sort((a, b) => a - b).slice(0, boyut ?? Infinity));
    if (zorunlu.size) console.log(`Bekleyen uyuşmazlık ilçeleri dilime öncelikli alındı: ${[...zorunlu].join(",")}`);
  }
  // D30: Diyanet sitesi sağlaması (yalnız SITE_SAGLAMA=1; veri ASLA siteden alınmaz, site yalnız hangi API değerinin yayınlanacağını doğrular).
  const SG = await import("./resmi/site-sagiama.mjs");
  const hamSiteTaban = process.env.SITE_TABAN;
  if (hamSiteTaban !== undefined && hamSiteTaban !== "" && !/^http:\/\/127\.0\.0\.1:\d+$/.test(hamSiteTaban)) {
    throw new Error(`Geçersiz SITE_TABAN (yalnız http://127.0.0.1:<port> kabul edilir): ${hamSiteTaban}`);
  }
  const siteTaban = hamSiteTaban ? hamSiteTaban : undefined; // yalnız yerel test sunucusu
  const siteKapi = process.env.SITE_SAGLAMA === "1" ? SG.siteKapisiKur({ taban: siteTaban }) : null;
  const siteOzeti = { saglanamadi: [], eslesmedi: [] };
  // D28 + Faz II: son 7 günde tutulmuş ilçeler dilimi tıkamasın diye bekletilir; ancak SITE_SAGLAMA=1 iken henüz site hakemi
  // denenmemiş eski D28 kayıtları (ör. 7 ilçe) bekletilmez ve yeniden değerlendirme için dilime öncelikli alınır.
  let bekle = new Set(), tutulanKume = new Set();
  if (mod === "Monthly" && !hedef && process.env.TUTMA_UYUSMAZLIK === "evet" && process.env.AWQAT_TUTULAN_DEFTERI) {
    const T0 = await import("./resmi/dakika-tutma.mjs");
    const tutKayit = await T0.kayitOku(process.env.AWQAT_TUTULAN_DEFTERI);
    if (siteKapi) {
      const hakemAday = [...T0.hakemBekleyenler(tutKayit)].filter((id) => adaylar.some((a) => a.id === id) && !zorunlu.has(id)).sort((a, b) => a - b);
      for (const id of hakemAday) {
        if (boyut !== undefined && zorunlu.size >= boyut) break;
        zorunlu.add(id);
      }
      if (hakemAday.length) console.log(`D30 site hakemi bekleyen eski tutulan ilçeler öncelikli alındı: ${hakemAday.join(",")}`);
    }
    bekle = new Set([...T0.beklemedekiler(tutKayit, simdi, { siteSaglamaEtkin: !!siteKapi })].filter((id) => adaylar.some((a) => a.id === id) && !zorunlu.has(id)));
    if (bekle.size) console.log(`uyuşmazlık nedeniyle bekleme süresindeki ilçeler dilime alınmadı: ${[...bekle].join(",")}`);
  }
  const kalanBoyut = boyut === undefined ? undefined : boyut - zorunlu.size;
  const secilen = new Set([...(kalanBoyut !== undefined && kalanBoyut < 1 ? [] : dilimSec(adaylar.filter((a) => !zorunlu.has(a.id) && !bekle.has(a.id)), kalanBoyut)), ...zorunlu]);
  if (kaynak.oncedenYaz) await kaynak.oncedenYaz(secilen);
  let planliKullanilamaz = 0, hizmetDoldu = false, kotaAtlanan = 0;
  const sozlesme2Durum = { yenilendi: [], dogrulandi: [], duzeltildi: [] }, karsilastirmalar = [];
  karsilastirmaKaynagi = { karsilastirmalar, alindi: () => new Date().toISOString() };
  uyusmazlikOzeti = null;

  // 2c) Vakitler
  for (const { il, ilce, eski, kaynaktaYok } of isler) {
    if (bilinenEksik.has(ilce.id)) {
      // Bilinen istisna: dosyaya dokunulmaz, oranlara girmez, ayrıca raporlanır.
      durum.bilinenEksik.push(ilce.id);
      durum[siniflandir(eski, bugun)].push(ilce.id);
      continue;
    }
    if (!secilen.has(ilce.id) || hizmetDoldu) {
      durum.planliBekleyen.push(ilce.id);
      if (["tukenmis", "eksik"].includes(siniflandir(eski, bugun))) planliKullanilamaz++;
      continue;
    }
    try {
      if (kaynaktaYok) throw new Error("kaynağın ilçe listesinde yok; kimlik korunuyor");
      // D30 (13 Ara 17:46 talimatı): site YALNIZ Monthly–DateRange uyuşmazlığında hakemdir; bu yüzden ancak uyuşmazlık çıkınca (tembel) okunur.
      // Site okunamazsa yalnız o ilçenin uyuşmazlığı çözülemez → D28: yayındaki dosya korunur; uyuşmazlığı olmayan ilçeler ve diğerleri etkilenmez.
      const siteOku = siteKapi ? async () => siteKapi.oku(kaynak.sagiamaId ? kaynak.sagiamaId(ilce.id) : ilce.id) : null;
      const uretim = kaynak.dosyaUret ? await kaynak.dosyaUret(ilce.id, eski, { bugun, simdi, siteOku }) : null;
      if (uretim) {
        const { sozlesme2Dogrula, gecisTuru } = await import("./resmi/sozlesme2.mjs");
        try { sozlesme2Dogrula(uretim.dosya, { simdi: new Date().toISOString() }); gecisTuru(eski, uretim.dosya); gunlerDogrula(uretim.dosya.gunler, bugun, MIN_ILERI_GUN); }
        catch (e) { throw Object.assign(new Error(`bütünlük: ${e.message}`), { kod: "DOGRULAMA" }); }
        vakitDosyalari.set(ilce.id, uretim.dosya);
        sozlesme2Durum[uretim.tur].push(ilce.id);
        if (uretim.karsilastirma) karsilastirmalar.push({ id: ilce.id, ...uretim.karsilastirma });
        pasif2027Kayitlar.push({ cityId: kaynak.sagiamaId ? kaynak.sagiamaId(ilce.id) : ilce.id, ulke: "TR", bolge: "turkiye", uc: mod ?? "DateRange", gunler: uretim.dosya.gunler, zaman: uretim.dosya.dogrulama?.zaman ?? uretim.dosya.guncelleme });
        durum.basarili++;
        continue;
      }
      const yeni = await kaynak.vakitler(ilce.id);
      if (new Set(yeni.map((x) => x.t)).size !== yeni.length) throw Error("tekrarlanan tarih");
      // Kapsam yalnız yeni veriyle sağlanmalı; eski kayıtlar boşluk dolduramaz.
      gunlerDogrula(yeni.filter((g) => isoTarih(g.t) >= bugun), bugun);
      const gunler = birlestir(eski?.gunler, yeni, bugun);
      gunlerDogrula(gunler, bugun);
      const son = gunler.at(-1);
      if (!son || isoTarih(son.t) < gunEkle(bugun, MIN_ILERI_GUN)) throw new Error(`yetersiz veri: son gün ${son?.t ?? "yok"}`);
      vakitDosyalari.set(ilce.id, { guncelleme: simdi, gunler });
      durum.basarili++;
    } catch (e) {
      // Diyanet kotası (bu hizmet ya da bu parametre) dolu: istek gönderilmedi; ilçe planlı bekleyen, kaynak hatası değil.
      if (e.kod === "KOTA_HIZMET" || e.kod === "KOTA_PARAMETRE") {
        if (e.kod === "KOTA_HIZMET" && !hizmetDoldu) { hizmetDoldu = true; uyarilar.push(`Kota: ${e.message} — kalan seçili ilçeler sonraki döneme kaldı.`); }
        if (e.kod === "KOTA_PARAMETRE") uyarilar.push(`${il.ad}/${ilce.ad} (${ilce.id}): ${e.message}`);
        kotaAtlanan++;
        durum.planliBekleyen.push(ilce.id);
        if (["tukenmis", "eksik"].includes(siniflandir(eski, bugun))) planliKullanilamaz++;
        continue;
      }
      uyarilar.push(`${il.ad}/${ilce.ad} (${ilce.id}): ${e.message}`);
      if (e.kod === "SITE" || e.kod === "SITE_KAPSAM") { siteOzeti.saglanamadi.push(ilce.id); console.log(`::warning title=Site sağlaması yapılamadı::${ilce.id}: ${e.message}`); }
      if (e.kod === "SAGLAMA") { siteOzeti.eslesmedi.push(ilce.id); console.log(`::warning title=Site sağlaması eşleşmedi::${ilce.id}: ${e.message}`); }
      if (e.kod === "KOTA" || e.kod === "YETKI" || e.kod === "GIRIS" || e.kod === "DOGRULAMA" || e.kod === "KOTA_KORUMA" && /toplam/.test(e.message)) {
        throw new Error(`Resmi kaynak durduruldu (${e.kod}): ${e.message}. Hiçbir dosya değiştirilmedi.`);
      }
      // Eski dosyaya dokunulmaz ve zaman damgası yenilenmez; yalnızca sınıflandırılır.
      const sinif = siniflandir(eski, bugun);
      durum[sinif].push(ilce.id);
      if (sinif !== "yedek") uyarilar.push(`  ↳ ${ilce.ad}: ${{ kisaKapsam: "yedek 7 günden kısa", tukenmis: "yedek veri tükenmiş", eksik: "yedek dosya yok" }[sinif]}`);
    }
  }

  // D28 (revize): uyuşmazlık bulunan HER ilçede (büyüklük/sayı fark etmez) yayındaki dosya AYNEN korunur (Monthly üzerine yazmaz,
  // ek istek yok); bu ilçeler D12 sayımına ve D25 kurtarmasına girmez, koşu durmaz. Bozuk/geçersiz veri karsilastir() ve doğrulayıcılarda hata verir. Dilimden çıkarılıp planlı bekleyen sayılır (kaynak hatası değildir).
  if (mod === "Monthly" && process.env.TUTMA_UYUSMAZLIK === "evet" && karsilastirmalar.length) {
    const T = await import("./resmi/dakika-tutma.mjs");
    const tutulan = T.tutulacaklar(karsilastirmalar);
    if (tutulan.length) {
      const adlar1 = new Map(isler.map((x) => [x.ilce.id, `${x.il.ad}/${x.ilce.ad}`]));
      for (const t of tutulan) {
        const x = isler.find((y) => y.ilce.id === t.id);
        vakitDosyalari.delete(t.id);
        sozlesme2Durum.duzeltildi = sozlesme2Durum.duzeltildi.filter((id) => id !== t.id);
        durum.basarili--;
        // Kaynak hatası DEĞİL (veri sağlıklı): dilimden çıkarılıp "planlı bekleyen" sayılır; D06 kaynak hatası oranına girmez.
        secilen.delete(t.id); tutulanKume.add(t.id); durum.planliBekleyen.push(t.id);
        if (["tukenmis", "eksik"].includes(siniflandir(x.eski, bugun))) planliKullanilamaz++;
        karsilastirmalar[karsilastirmalar.findIndex((k) => k.id === t.id)] = { id: t.id, sonuc: "tutuldu", farklar: [], azamiDakika: 0 };
        console.log(`::warning title=Monthly–DateRange uyuşmazlığı::${adlar1.get(t.id)} (${t.id}) ${t.tarih} vakit ${t.vakit}: yayındaki ${t.eski} korundu (Monthly ${t.yeni}); ${t.farkSayisi} fark, en büyük ${t.azamiDakika} dk`);
      }
      tutulanOzeti = { tutulan, calisma: process.env.GITHUB_RUN_ID ?? "yerel" };
      console.log(`TUTULAN_UYUSMAZLIK ${JSON.stringify(tutulanOzeti)}`);
      if (process.env.AWQAT_TUTULAN_DEFTERI) await T.kayitYaz(process.env.AWQAT_TUTULAN_DEFTERI, T.kayitaEkle(await T.kayitOku(process.env.AWQAT_TUTULAN_DEFTERI), tutulan, { zaman: simdi, calisma: tutulanOzeti.calisma, hakemDenendi: !!siteKapi }));
    }
    // Hakemle veya eşitlikle çözülen ilçeleri aktif tutma beklemesinden çıkar (olay geçmişi korunur).
    const cozulenler = karsilastirmalar.filter((k) => k.sonuc === "esit" || k.sonuc === "hakemli").map((k) => k.id);
    if (cozulenler.length && process.env.AWQAT_TUTULAN_DEFTERI) {
      const mevcutTutulan = await T.kayitOku(process.env.AWQAT_TUTULAN_DEFTERI);
      const guncelTutulan = T.kayittanCikar(mevcutTutulan, cozulenler);
      if (Object.keys(guncelTutulan.ilceler).length !== Object.keys(mevcutTutulan.ilceler).length) {
        await T.kayitYaz(process.env.AWQAT_TUTULAN_DEFTERI, guncelTutulan);
      }
    }
  }

  // Monthly doğrulamasında sistematik fark → güvenli durdurma (hiçbir dosya yazılmaz), insan incelemesi.
  // D25: uyuşmazlık makine okunur kayda alınır; yalnız dar koşullarda (≤2 ilçe, ilçe başına 1 vakit, ≤1 dk, kota/HTTP uygun, aynı
  // uyuşmazlıkta önceki deneme yok) ayrı ve sınırlı bir kurtarma yapılır. D12 eşiği değişmez: kurtarma sonrası eşik yeniden uygulanır.
  if (karsilastirmalar.length) {
    const { sistematikKarar } = await import("./resmi/aylik-dogrulama.mjs");
    const U = await import("./resmi/uyusmazlik.mjs");
    const farkli = () => karsilastirmalar.filter((k) => k.sonuc === "degisti");
    let sk = sistematikKarar(karsilastirmalar);
    console.log(`Doğrulama: ${JSON.stringify(sk)}`);
    const kontrolEdilen = karsilastirmalar.filter((k) => k.sonuc !== "ortak-yok").length;
    const adlar = new Map(isler.map((x) => [x.ilce.id, { il: x.il.ad, ilce: x.ilce.ad }]));
    const kayit = U.kayitOlustur({ karsilastirmalar, adlar, kontrolEdilen, calisma: { runId: process.env.GITHUB_RUN_ID ?? "yerel" }, zaman: new Date().toISOString() });
    if (kayit.ilceler.length) console.log(`UYUSMAZLIK_KAYDI ${JSON.stringify(kayit)}`);
    uyusmazlikOzeti = { ...U.ozetBos(kontrolEdilen), uyusmazlikIlce: kayit.ilceler.length, ilceler: kayit.ilceler.map((i) => i.id), olayId: kayit.uyusmazlikId };
    const defterYolu = process.env.AWQAT_UYUSMAZLIK_DEFTERI, zaman = new Date().toISOString(), calismaId = process.env.GITHUB_RUN_ID ?? "yerel";
    const kurulum = { kayitli: !!kaynak.kotaDefteri?.uyusmazlikKurulum, kaydet: (z) => { kaynak.kotaDefteri.uyusmazlikKurulum = { zaman: z }; } };
    const bekleyenSay = async () => { const o = defterYolu ? await U.defterOku(defterYolu, { kurulum }) : {}; return o.defter ? U.bekleyenIlceler(o.defter).size : 0; };
    // Bekleyen (PENDING_QUOTA) olaylar bu çalışmanın karşılaştırmalarıyla uzlaştırılır: kapsam dışı/geçmiş → insan incelemesi, eşitlenen → SUPERSEDED.
    if (defterYolu && kaynak.kurtar) {
      const o = await U.defterOku(defterYolu, { kurulum });
      if (o.defter) {
        const u = U.bekleyenleriUzlastir(o.defter, { karsilastirmalar, bugun, zaman, calisma: calismaId, aktifKayit: kayit.ilceler.length ? kayit : null });
        if (u.degisen.length) { await U.defterYaz(defterYolu, u.defter); console.log(`BEKLEYEN_UZLASTIRMA ${JSON.stringify(u.degisen)}`); }
      }
    }
    // Güvenli yayın politikası: D12 aşılmasa bile >1 dk ya da çok vakit/tarih farkı otomatik yayınlanmaz.
    let durdur = sk.durdur, durdurSebep = sk.sebep;
    const politika = kayit.ilceler.length ? U.guvenliYayinIhlali(kayit) : null;
    if (!durdur && politika) { durdur = true; durdurSebep = `güvenli yayın politikası: ${politika.sebep}`; }
    if (durdur && kaynak.kurtar && defterYolu) {
      const adaylar = farkli().map((k) => ({ id: k.id, eski: isler.find((x) => x.ilce.id === k.id).eski, tarih: k.farklar[0].tarih }));
      const r = await U.otomatikIyilestir({ kayit, defterYolu, kaynak, adaylar, ctx: { bugun, simdi }, zaman, calisma: calismaId, kontrolEdilen, kurulum });
      uyusmazlikOzeti = r.ozet;
      console.log(`OTOMATIK_IYILESTIRME ${JSON.stringify({ sonuc: r.sonuc, ...r.ozet })}`);
      if (r.sonuc === "BASARILI") {
        // Aday dosyaları aynı bütünlük doğrulamasından geçir; ancak sonra çalışma sonuçlarına kat. Başarısızlık → hiçbir şey yazılmaz.
        try {
          for (const [id, y] of r.yenilenen) {
            const eski = isler.find((x) => x.ilce.id === id).eski;
            const { sozlesme2Dogrula, gecisTuru } = await import("./resmi/sozlesme2.mjs");
            sozlesme2Dogrula(y.dosya, { simdi: new Date().toISOString() }); gecisTuru(eski, y.dosya); gunlerDogrula(y.dosya.gunler, bugun);
          }
        } catch (e) {
          throw new Error(`Doğrulama durduruldu: otomatik iyileştirme adayı bütünlük doğrulamasını geçemedi (${e.message}). Hiçbir dosya değiştirilmedi.`);
        }
        for (const [id, y] of r.yenilenen) {
          vakitDosyalari.set(id, y.dosya);
          sozlesme2Durum.duzeltildi = sozlesme2Durum.duzeltildi.filter((x) => x !== id);
          sozlesme2Durum[y.tur].push(id);
          const i = karsilastirmalar.findIndex((k) => k.id === id);
          karsilastirmalar[i] = { id, ...y.karsilastirma };
        }
        sk = sistematikKarar(karsilastirmalar);
        durdur = sk.durdur; durdurSebep = sk.sebep;
        console.log(`Doğrulama (kurtarma sonrası): ${JSON.stringify(sk)}`);
      }
    }
    if (uyusmazlikOzeti) uyusmazlikOzeti = { ...uyusmazlikOzeti, bekleyen: Math.max(uyusmazlikOzeti.bekleyen ?? 0, await bekleyenSay()) };
    if (durdur) {
      const ornek = farkli().slice(0, 5).map((k) => ({ id: k.id, fark: k.farklar.slice(0, 3) }));
      console.log(`::error title=Resmi veri farkı::${durdurSebep}. İnsan incelemesi gerekli.`);
      throw new Error(`Doğrulama durduruldu: ${durdurSebep}. Farklı ilçeler: ${farkli().map((k) => k.id).join(",")}. Örnek: ${JSON.stringify(ornek)}. Hiçbir dosya değiştirilmedi.`);
    }
  }
  if (siteKapi) console.log(`SITE_SAGLAMA_OZET ${JSON.stringify({ ...siteKapi.istatistik(), saglanamadi: siteOzeti.saglanamadi.length, eslesmedi: siteOzeti.eslesmedi.length, ilceler: [...siteOzeti.saglanamadi, ...siteOzeti.eslesmedi].slice(0, 50) })}`);
  const karar = yayinKarari({ toplam: toplamIlce, ...durum, planliKullanilamaz }, { maxKaynakHatasi: MAX_HATALI_ILCE_ORANI, maxKullanilamaz: MAX_KRITIK_ILCE_ORANI });
  console.log(`Karar: ${JSON.stringify(karar)}`);
  if (karar.kritikUyari) {
    const m = `KRİTİK: Türkiye genelinde ${karar.turkiyeKullanilamaz} ilçede kullanılabilir veri yok (sınır ${karar.sinirTurkiye}); bunun ${karar.bekleyenKullanilamaz} tanesi planlı bekleyen. Başarılı ilçeler yine yayınlanır.`;
    uyarilar.unshift(m);
    console.log(`::warning title=Kullanılabilirlik::${m}`);
  }
  if (!karar.yayinla) {
    console.error(uyarilar.join("\n"));
    throw new Error(`Yayın durduruldu: ${karar.sebep} (aktif ${karar.aktif}). Hiçbir dosya değiştirilmedi.`);
  }

  // 3) Stage all JSON, then replace; metadata last.
  const entries = [[path.join(OUT, "iller.json"), iller]];
  for (const [ilId, ilceler] of ilceListeleri) entries.push([path.join(OUT, "ilceler", `${ilId}.json`), ilceler]);
  for (const [ilceId, veri] of vakitDosyalari) entries.push([path.join(OUT, "vakitler", `${ilceId}.json`), veri]);
  entries.push([path.join(OUT, "meta.json"), metaOlustur(await okuJson(path.join(OUT, "meta.json")), {
    guncelleme: simdi,
    kaynak: kaynak.kaynakMetni,
    kaynakTuru: kaynak.ad,
    ilSayisi: iller.length,
    ilceSayisi: toplamIlce,
    guncellenenIlce: vakitDosyalari.size,
    aynayaBirakilanIlce: durum.bilinenEksik.length,
    durum,
    kullanilabilirlik: { kritikUyari: karar.kritikUyari, turkiyeKullanilamaz: karar.turkiyeKullanilamaz, bekleyenKullanilamaz: karar.bekleyenKullanilamaz, sinir: karar.sinirTurkiye },
    dilim: hedef || zorunlu.size || bekle.size || tutulanKume.size ? { boyut: boyut ?? secilen.size, secilen: secilen.size, kotaIzin, hedefli: true, ...(mod ? { mod } : {}) } : boyut !== undefined && secilen.size < adaylar.length ? { boyut, secilen: secilen.size, kotaIzin, ...(mod ? { mod } : {}) } : null,
    ...(kaynak.istemci ? { resmiIstek: { calisma: kaynak.istemci.toplamIstek, gunlukOnce: kaynak.defter.toplam, tavan: kaynak.sinir } } : {}),
    ...(mod ? { uc: mod, sozlesme2: { ...sozlesme2Durum, yenidenCek: sozlesme2Durum.duzeltildi, arsiv: "yazılmadı (D11: kalıcı ham arşiv yeri ve yeniden yayın izni kesinleşmedi)" } } : {}),
    ...(uyusmazlikOzeti ? { uyusmazlik: uyusmazlikOzeti } : {}),
    uyarilar,
  })]);
  await yazToplu(entries);

  console.log(`\nTamam: ${iller.length} il, ${toplamIlce} ilçe, ${vakitDosyalari.size} güncellendi, ${uyarilar.length} uyarı.`);
  if (kaynak.istemci) console.log(`Resmi API istek sayısı: ${JSON.stringify(kaynak.istemci.toplamIstek)}`);
  if (uyarilar.length) console.log(uyarilar.join("\n"));
}

// Defter her durumda yazılır (başarısız çalışmanın istekleri de günlük tavana sayılır).
let defterKaynagi = null;
let uyusmazlikOzeti = null;
let karsilastirmaKaynagi = null; // olay yönetimi: karşılaştırma kanıtı (yalnız rapor; veri akışını etkilemez)
let tutulanOzeti = null; // D28: uyuşmazlık nedeniyle korunan ilçeler (Actions özeti için)
const pasif2027Kayitlar = []; // Etap 1 / Paket 3: ek kotasız pasif 2027 tarih kapsamı gözlemleri
// çalışma sonunda UYUSMAZLIK_OZET dosyasına (başarısız çalışmada da) yazılır
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
main().catch((e) => {
  console.error(`HATA: ${e.message}`);
  process.exitCode = 1;
}).finally(async () => {
  if (karsilastirmaKaynagi && process.env.KARSILASTIRMA_OZET) {
    // Yalnız GERÇEK karşılaştırma sonuçları kanıttır: "esit" ve "degisti"; "tutuldu"/"ortak-yok" kanıt DEĞİLDİR. Hata raporu veri akışını etkilemez.
    const kanitlar = karsilastirmaKaynagi.karsilastirmalar.filter((k) => ["esit", "degisti"].includes(k.sonuc) && k.ortak).map((k) => ({ id: k.id, sonuc: k.sonuc, ilk: k.ortak.ilk, son: k.ortak.son, gun: k.ortak.gun, alindi: k.dosya?.dogrulama?.zaman ?? karsilastirmaKaynagi.alindi(), calisma: process.env.GITHUB_RUN_ID ?? "yerel" }));
    await fs.writeFile(process.env.KARSILASTIRMA_OZET, JSON.stringify({ surum: 1, kanitlar }, null, 1) + "\n").catch(() => {});
  }
  if (tutulanOzeti && process.env.TUTULAN_OZET) await fs.writeFile(process.env.TUTULAN_OZET, JSON.stringify(tutulanOzeti, null, 1) + "\n").catch(() => {});
  if (uyusmazlikOzeti && process.env.UYUSMAZLIK_OZET) await fs.writeFile(process.env.UYUSMAZLIK_OZET, JSON.stringify(uyusmazlikOzeti, null, 1) + "\n").catch(() => {});
  if (defterKaynagi?.istemci && process.env.AWQAT_DEFTER) {
    const { defterYaz, denemeOku } = await import("./resmi/defter.mjs");
    await defterYaz(process.env.AWQAT_DEFTER, defterKaynagi.defter, { calisma: process.env.GITHUB_RUN_ID ?? "yerel", deneme: denemeOku(process.env), uc: defterKaynagi.uc, istek: defterKaynagi.istemci.toplamIstek });
    console.log(`Günlük defter: bu çalışma ${defterKaynagi.istemci.toplamIstek} istek; bugün toplam ${defterKaynagi.defter.toplam + defterKaynagi.istemci.toplamIstek}.`);
  }
  if (pasif2027Kayitlar.length && (process.env.KAPSAM_2027_DEFTERI || process.env.AWQAT_KOTA_DEFTERI)) {
    try {
      const K27 = await import("./resmi/kapsam-2027-takip.mjs");
      const hedef27 = process.env.KAPSAM_2027_DEFTERI || path.join(path.dirname(process.env.AWQAT_KOTA_DEFTERI), "kapsam-2027.json");
      let kd27 = await K27.takipOku(hedef27);
      const runId = process.env.GITHUB_RUN_ID ?? "yerel";
      for (const p of pasif2027Kayitlar) {
        const oz = K27.tarihlerden2027Hesapla(p.gunler);
        if (oz) kd27 = K27.gozlemKaydet(kd27, { cityId: p.cityId, ulke: p.ulke, bolge: p.bolge, uc: p.uc, ...oz, zaman: p.zaman, runId });
      }
      await K27.takipYaz(hedef27, kd27);
    } catch { /* pasif 2027 takibi ana akışı etkilemez */ }
  }
  if (defterKaynagi?.kotaDefteri && process.env.AWQAT_KOTA_DEFTERI) {
    const { kotaDefterineEkle, kotaDefteriYaz } = await import("./resmi/kota-defteri.mjs");
    const { denemeOku } = await import("./resmi/defter.mjs");
    const runId = process.env.GITHUB_RUN_ID ?? "yerel";
    // Başarısız istekler de hakkı tüketir: istemci her gönderimi saydı.
    const d = await kotaDefteriYaz(process.env.AWQAT_KOTA_DEFTERI, kotaDefterineEkle(defterKaynagi.kotaDefteri, defterKaynagi.istemci.istekSayilari, { calisma: [runId, `${runId}:kurtarma`, `${runId}:daily`], deneme: denemeOku(process.env), gun: defterKaynagi.kotaDefteri.gun }));
    if (d) { const t = (x) => Object.entries(x).filter(([a]) => !a.includes("|")).map(([a, n]) => `${a} ${n}`).join(", ") || "yok";
      console.log(`Kota defteri: bugün ${t(d.sayac.gun)}; bu ay ${t(d.sayac.ay)}; bu yıl ${t(d.sayac.yil)}.`);
      const { kotaDurumuYaz } = await import("./resmi/kota-tablo.mjs");
      const path = await import("node:path");
      const yazildi = await kotaDurumuYaz(path.dirname(process.env.AWQAT_KOTA_DEFTERI), { kota: defterKaynagi.sonKota.kota, okumaZamani: defterKaynagi.sonKota.zaman,
        kotaDefteri: d, kural: defterKaynagi.kural, bugun: d.gun, simdi: defterKaynagi.sonKota.zaman, kaynak: `${process.env.GITHUB_WORKFLOW ?? "yerel"} #${process.env.GITHUB_RUN_ID ?? "yerel"} (${defterKaynagi.uc})` });
      if (yazildi) console.log(`Kota durumu kaydedildi (okuma ${yazildi.okumaZamani}).`); }
    else console.log("Kota defteri bozuk; yazılmadı.");
  }
});
}

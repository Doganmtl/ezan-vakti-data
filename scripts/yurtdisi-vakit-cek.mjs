// Faz 1C: yurt dışı yıllık (365 gün, ofsetli `o`, sözleşme 2) vakit çekici. Kaldığı yerden devam eder: taze dosyaları atlar,
// yalnız dosyası olmayan, yenilemesi gelmiş ya da geçersiz hedefleri DateRange ile çeker. Saf mantık motorda
// (scripts/resmi/yurtdisi-vakit-motor.mjs); kota kapısı mevcut D24 kurallarıyla (scripts/resmi/kota.mjs, defter.mjs, kota-defteri.mjs).
//
// Kullanım:
//   node scripts/yurtdisi-vakit-cek.mjs [--limit N] [--ulke <countryId|iso2>] [--kuru-calis] [--cikti-dizini <yol>] [--katalog-dizini <yol>]
//   Ortam yedekleri (iş akışı): LIMIT, ULKE, KURU_CALIS=true|evet, CIKTI_DIZINI, KATALOG_DIZINI, TODAY (test).
//
// Güvenceler:
//   --kuru-calis       : kimlik bilgisi istemez, istemci kurmaz; 0 HTTP isteğiyle hedef/aday sayısını ve ilk 10 hedefi raporlar.
//   aday sayısı 0      : kota kapısından (Quota/My) ÖNCE erken çıkış; giriş, Quota/My ve DateRange isteği yok. Tüm hedefler
//                        taze ya da aktif karantinadaysa (bakım modu) da böyledir; hiçbir dosya yazılmaz.
//   karantina          : reddedilen hedef vakit-meta.json karantina listesine girer, sonrakiDeneme gününe kadar istenmez
//                        (doğrulama 30/90/180 gün, geçici HTTP 7 gün); başarılı çekim kaydı siler. Bozuk liste → istek yok, çıkış 1.
//   kota kapısı dolu   : (Quota/My aşımı, parametre/ay sınırı, 429, çalışma istek tavanı) güvenli duruş; o ana kadar doğrulanmış
//                        dosyalar ve vakit-meta.json atomik yazılır, defterler her durumda kaydedilir.
//   doğrulama hatası   : (ISO alanı yok/bozuk, vakit sırası, eksik gün, güneş öğlesi sapması, tz ile uyumsuz taban ofset,
//                        gece yarısı taşması) o hedefin dosyası yazılmaz (fail-closed), hata sayılır.
//   hedef kapsamı      : yalnız resmi/meta.json çapalarında lat/lon/IANA tz'si olan vakitIlceId (Faz 1C.2).
//   eski tz veritabanı : (process.versions.tz < 2026c) kota kapısından önce durur; istek yok, çıkış 1.
// Çıkış kodu: 0 = tamam ya da kota nedeniyle güvenli duruş; 2 = en az bir yanıt reddedildi (geçerliler yine yazıldı);
//             1 = kimlik/ağ/yetki ya da ön koşul hatası.
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { yazToplu } from "./atomik-yaz.mjs";
import * as M from "./resmi/yurtdisi-vakit-motor.mjs";
import { karantinaSinifla, SINIFLAR } from "./resmi/olay-yonetimi.mjs";
import { YATSI_GECE_GECISI_ETKIN, dosyaYolAGunuVar } from "./resmi/sozlesme2.mjs";
import { tzVerisiDogrula } from "./resmi/yurtdisi-ofset.mjs";
import { gunEkle } from "./v1-dogrulama.mjs";
import { siteKapisiKur, hamKarar, eksikSiteGunu, sagiamaOzeti } from "./resmi/site-sagiama.mjs";

export const VARSAYILAN_LIMIT = 50;
/** Zamanlanmış (cron) çalışmanın yer sayısı: 100 DateRange + giriş + Quota/My = 102 HTTP ≤ 110 (D24). */
export const ZAMANLANMIS_LIMIT = 100;
export const AZAMI_LIMIT = 500;
const VARSAYILAN_DIZIN = "docs/v1/yurtdisi";
const SOZLESME_DOSYA = "config/awqat-sozlesme.json";
/** Bu hatalarda çalışma durur (yeni istek yok); o ana kadarki geçerli dosyalar yine yazılır. */
const KOTA_DURUS = new Set(["KOTA", "KOTA_HIZMET", "KOTA_KORUMA"]);
const DIGER_DURUS = new Set(["YETKI", "GIRIS", "YENILE", "TOKEN", "AG", "SOZLESME", "KIMLIK"]);

export const bugunIstanbul = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());

/** Önceki vakit-meta.json karantina listesi. Dosya yoksa ya da karantina öncesi biçimdeyse boş; bozuksa hata (fail-closed). */
export async function karantinaOku(ciktiDizini) {
  let ham;
  try { ham = await fs.readFile(path.join(ciktiDizini, "vakit-meta.json"), "utf8"); }
  catch (e) { if (e.code === "ENOENT") return new Map(); throw e; }
  let m;
  try { m = JSON.parse(ham); } catch { throw Object.assign(Error("vakit-meta.json okunamadı; karantina bilinmiyor, istek gönderilmedi"), { kod: "KARANTINA" }); }
  try { return M.karantinaHaritasi(m?.karantina ?? []); }
  catch (e) { throw Object.assign(Error(`${e.message}; istek gönderilmedi`), { kod: "KARANTINA" }); }
}

/** Argümanlar (+ ortam yedekleri). Hatalı değer → hata (istek yok). */
export function argumanlariCoz(argv = [], env = {}) {
  const deger = (ad) => {
    const i = argv.findIndex((a) => a === ad || a.startsWith(ad + "="));
    if (i < 0) return undefined;
    if (argv[i].includes("=")) return argv[i].slice(ad.length + 1);
    const s = argv[i + 1];
    if (s === undefined || s.startsWith("--")) throw Error(`${ad} için değer yok`);
    return s;
  };
  const bilinen = ["--limit", "--ulke", "--kuru-calis", "--cikti-dizini", "--katalog-dizini"];
  for (const a of argv) if (a.startsWith("--") && !bilinen.includes(a.split("=")[0])) throw Error(`bilinmeyen argüman: ${a}`);
  const hamLimit = deger("--limit") ?? (env.LIMIT || undefined) ?? String(VARSAYILAN_LIMIT);
  const limit = Number(hamLimit);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > AZAMI_LIMIT) throw Error(`geçersiz --limit: ${hamLimit} (1..${AZAMI_LIMIT})`);
  const ulke = (deger("--ulke") ?? env.ULKE ?? "").trim() || null;
  if (ulke !== null && !/^(\d+|[A-Za-z]{2})$/.test(ulke)) throw Error(`geçersiz --ulke: ${ulke} (countryId ya da iso2)`);
  const kuruCalis = argv.includes("--kuru-calis") || ["true", "evet", "1"].includes(String(env.KURU_CALIS ?? "").trim().toLowerCase());
  return { limit, ulke, kuruCalis,
    ciktiDizini: deger("--cikti-dizini") ?? (env.CIKTI_DIZINI || VARSAYILAN_DIZIN),
    katalogDizini: deger("--katalog-dizini") ?? (env.KATALOG_DIZINI || VARSAYILAN_DIZIN) };
}

/**
 * Resmî kota kapısı (D24): operasyonel HTTP defteri + Diyanet kota defteri + Quota/My + AwqatIstemci. Kurulumu ağ isteği
 * göndermez; ilk istek kotaIzni() içindedir (giriş + Quota/My).
 */
export async function resmiKapiKur({ env, sozlesme, bugun, log = console.log, fetchFn }) {
  const { AwqatIstemci } = await import("./resmi/awqat-adaptor.mjs");
  const { defterOku, calismaSiniri, defterYaz, rezervYaz, tavanOku } = await import("./resmi/defter.mjs");
  const KD = await import("./resmi/kota-defteri.mjs");
  const K = await import("./resmi/kota.mjs");
  if (!env.AWQAT_EMAIL || !env.AWQAT_PASSWORD) throw Object.assign(Error("AWQAT_EMAIL ve AWQAT_PASSWORD zorunludur"), { kod: "KIMLIK" });
  const envSinir = Number(env.RESMI_TOPLAM_ISTEK_SINIRI);
  if (!Number.isSafeInteger(envSinir) || envSinir < 1) throw Object.assign(Error("RESMI_TOPLAM_ISTEK_SINIRI tanımlı değil: kota belirsiz, varsayılan kullanılmaz"), { kod: "KIMLIK" });
  const zorunlu = env.KOTA_DEFTERI_ZORUNLU === "evet";
  const calismaId = env.GITHUB_RUN_ID ?? "yerel";
  const defter = await defterOku(env.AWQAT_DEFTER, bugun, { zorunlu });
  const sinir = calismaSiniri({ envSinir, tavan: tavanOku(env.GUNLUK_ISTEK_TAVANI), defter });
  if (sinir < 4) throw Object.assign(Error(`çalışma istek tavanı yetersiz (${sinir}); istek gönderilmedi`), { kod: "KOTA" });
  const kotaDefteri = await KD.kotaDefteriOku(env.AWQAT_KOTA_DEFTERI, bugun, { zorunlu, calisma: calismaId });
  if (kotaDefteri.bozuk) throw Object.assign(Error("kota defteri bozuk; istek gönderilmedi"), { kod: "KOTA" });
  const azami = sozlesme.kota.calismaBasinaUcParametreAzami;
  const hizli = env.AWQAT_TEST_HIZLI === "1" && /^http:\/\/127\.0\.0\.1:/.test(sozlesme.baseUrl);
  const istemci = new AwqatIstemci({ sozlesme, email: env.AWQAT_EMAIL, sifre: env.AWQAT_PASSWORD, toplamIstekSiniri: sinir,
    timeoutMs: Number(env.REQUEST_TIMEOUT_MS ?? 20_000), ...(fetchFn ? { fetchFn } : {}), ...(hizli ? { bekle: async () => {} } : {}) });
  let durum = null, kayitli = false;
  return {
    istemci, sinir,
    /** Quota/My (1 istek, kota sayılmaz) + hizmet kararı. Dönüş: bu çalışmada istenebilecek en çok hedef sayısı. */
    async kotaIzni() {
      const kota = await istemci.getir("kotaTum", {});
      log(`KOTA_OZET ${JSON.stringify(K.kotaLogOzeti(kota))}`);
      durum = K.hizmetDurumu(kota, { hizmet: K.DATERANGE, kotaDefteri, kural: sozlesme.kota, bugun });
      log(`KOTA_DURUM ${JSON.stringify({ izin: durum.izin, sebep: durum.sebep })}`);
      if (!durum.izin) throw Object.assign(Error(`${durum.sebep}; DateRange isteği gönderilmedi`), { kod: "KOTA" });
      return Math.max(0, Math.min(durum.kalan - (azami - 1), sinir - 3));
    },
    parametreIzni(resmiId) {
      return K.parametreIzni({ durum, hizmet: K.DATERANGE, parametre: String(resmiId), kotaDefteri,
        calisma: KD.calismaSayaci(istemci.istekSayilari), kural: sozlesme.kota, azami });
    },
    /** Önceden yazma (ani kesinti): seçilen her yer için en kötü durum rezervasyonu; üretimde dala push edilir. */
    async oncedenYaz(resmiIdler) {
      Object.assign(kotaDefteri, KD.rezervasyonEkle(kotaDefteri, { calisma: calismaId, planlanan: resmiIdler.map((p) => ({ hizmet: K.DATERANGE, parametre: String(p) })), azami }));
      if (env.AWQAT_KOTA_DEFTERI) await KD.kotaDefteriYaz(env.AWQAT_KOTA_DEFTERI, kotaDefteri);
      if (env.AWQAT_DEFTER) await rezervYaz(env.AWQAT_DEFTER, defter, { calisma: calismaId, uc: "YurtdisiDateRange", istek: sinir });
      if (zorunlu) {
        const { execFileSync } = await import("node:child_process");
        try { execFileSync("bash", ["scripts/defter-dali.sh", "kaydet"], { stdio: "inherit" }); }
        catch { throw Object.assign(Error("önceden yazma (rezervasyon) kalıcı dala kaydedilemedi; istek gönderilmedi"), { kod: "KOTA" }); }
      }
      log(`Önceden yazma: ${resmiIdler.length} yer × ${azami} istek rezerve; HTTP ${sinir}.`);
    },
    aralik: (g) => istemci.getir("aralik", {}, { cityId: g.cityId, startDate: g.startDate, endDate: g.endDate }),
    /** Defterler her durumda (başarısız/yarım çalışma dahil) yazılır; bir kez. */
    async kaydet() {
      if (kayitli) return; kayitli = true;
      if (env.AWQAT_DEFTER) await defterYaz(env.AWQAT_DEFTER, defter, { calisma: calismaId, uc: "YurtdisiDateRange", istek: istemci.toplamIstek });
      if (env.AWQAT_KOTA_DEFTERI) await KD.kotaDefteriYaz(env.AWQAT_KOTA_DEFTERI, KD.kotaDefterineEkle(kotaDefteri, istemci.istekSayilari, { calisma: calismaId }));
      log(`Defter: bu çalışma ${istemci.toplamIstek} HTTP isteği.`);
    },
  };
}

/**
 * Çekim akışı (bağımlılık enjeksiyonlu; testler sahte kapı ya da yerel HTTP ile çalışır).
 * kapiKur: async () => kapı (yalnız ağ gerektiğinde çağrılır). Dönüş: rapor nesnesi.
 */
export async function vakitCekCalistir({ secenekler, sozlesme, bugun = bugunIstanbul(), simdi = () => new Date().toISOString(),
  calisma = { runId: "yerel", commit: null }, kapiKur, log = console.log, siteKapi = null }) {
  const { limit, ulke, kuruCalis, ciktiDizini, katalogDizini } = secenekler;
  const tumHedefler = await M.hedefleriOku(katalogDizini);
  const hedefler = M.ulkeSuz(tumHedefler, ulke);
  const baslangic = simdi();
  const durumlar = await M.durumlariOku(ciktiDizini, hedefler, { bugun, simdi: baslangic });
  // Önceki karantina; katalogdan çıkmış id'lerin kayıtları atılır (yayın kapısı karantina ⊂ hedef kümesi ister).
  const tumIdler = new Set(tumHedefler.map((h) => h.vakitIlceId));
  const karantina = new Map([...(await karantinaOku(ciktiDizini))].filter(([id]) => tumIdler.has(id)));
  // O5 (Dogan onaylı B politikası): aynı girdiyle düşen karantina 7 günde bir kontrollü örneklemeyle denenir (sınıf politikası "her-zaman" olanlar hariç).
  const tasimaO5 = await M.tasimaOku(ciktiDizini);
  let tohum = null; try { tohum = JSON.parse(await fs.readFile("config/karantina-sinif-tohumu.json", "utf8")); } catch { /* tohum yok: kod/tanı kurallarıyla sınıflanır */ }
  // Yol A kapı sürümü: 13 Ara 2026'da gün doğrulaması (gunlerDogrula) Yol A'yı tanımıyordu; düzeltmeden sonra bu sınıfın kayıtları yeniden değerlendirilir. Gece yarısı kapısında yeni düzeltme olursa artırılır.
  const YOL_A_KAPI_SURUMU = "2";
  const politikaFn = (k) => SINIFLAR[karantinaSinifla(k, tohum).sinif].yenidenDeneme;
  // Yol A durumu yalnız tetikleyicisi buna bağlı sınıfın ("yol-a-acik") parmak izine girer; diğer sınıflar için sabit false (şalter açılınca değişmez).
  const girdiFn = (k, h) => M.girdiParmakIzi({ id: k.id, kod: k.kod, tani: k.tani ?? null, yolAAcik: politikaFn(k) === "yol-a-acik" ? YATSI_GECE_GECISI_ETKIN : false, kapiSurumu: politikaFn(k) === "yol-a-acik" ? YOL_A_KAPI_SURUMU : M.KAPI_SURUMU, katalogImza: tasimaO5?.katalogImza ?? "", lat: h?.lat ?? null, lon: h?.lon ?? null, tz: h?.tz ?? null });
  // Erken yeniden değerlendirme (Dogan onaylı O6): Yol A şalteri açıkken, şalter kapalıyken düşmüş (girdisiz ya da parmak izi farklı) "yol-a-acik" sınıfı kayıtları vadesini beklemez.
  // Sıra ihlali yatsıda değil imsak/güneşte ise (tani.s.k === 1: yüksek enlem yaz günü imsak değeri) Yol A ile ilgisi yoktur; erken denenmez.
  const yatsiDisiIhlal = (k) => Number.isInteger(k.tani?.s?.k) && k.tani.s.k !== 5;
  const erkenFn = (k, h) => YATSI_GECE_GECISI_ETKIN && politikaFn(k) === "yol-a-acik" && !yatsiDisiIhlal(k) && (!k.girdi || girdiFn(k, h) !== k.girdi);
  const ornekleme = { politika: politikaFn, girdi: girdiFn, erken: erkenFn };
  const adaylar = M.adaylariSec(hedefler, durumlar, karantina, bugun, ornekleme);
  const karantinadaki = hedefler.filter((h) => durumlar.get(h.vakitIlceId)?.durum !== "taze" && M.karantinaAktif(karantina.get(h.vakitIlceId), bugun)).length;
  const sayim = { yok: 0, eski: 0, gecersiz: 0, taze: 0 };
  for (const d of durumlar.values()) sayim[d.durum]++;
  const rapor = { toplamHedef: hedefler.length, katalogHedef: tumHedefler.length, kapsamDisi: tumHedefler.kapsamDisi ?? 0, aday: adaylar.length, karantina: karantinadaki, durumlar: sayim, http: 0,
    ilk10: adaylar.slice(0, 10).map((h) => ({ vakitIlceId: h.vakitIlceId, ad: h.ad, iso2: h.iso2, countryId: h.countryId, aktif: h.aktif, yerlesim: h.yerlesim })) };

  if (kuruCalis) {
    rapor.kuruCalis = true; rapor.secilecek = Math.min(limit, adaylar.length);
    return rapor;
  }
  // 0 aday (hepsi taze ya da aktif karantinada): kota kapısından ÖNCE erken çıkış (0 giriş / 0 Quota/My / 0 DateRange).
  // Dosyaya dokunulmaz.
  if (adaylar.length === 0) { rapor.erkenCikis = true; return rapor; }
  // Eski tz veritabanı (IANA ofsetleri yanlış) → kota kapısından ÖNCE dur; istek yok, dosyaya dokunulmaz.
  tzVerisiDogrula();

  // D30: site sağlaması olmadan yurt dışı yayını YOKTUR (kapatma anahtarı yok). Kota kapısından önce durur; istek atılmaz.
  if (!siteKapi) throw Object.assign(new Error("site sağlama kapısı yok; yayın ve API isteği yapılmadı"), { kod: "SITE_KAPISI_YOK" });
  const kapi = await kapiKur();
  const yeni = new Map(), reddedilen = [], kotaAtlanan = [];
  let durdu = null, secilen = [];
  try {
    const izin = await kapi.kotaIzni();
    const boyut = Math.min(limit, adaylar.length, izin);
    log(`Kota: izin ${izin}; bu çalışmada en çok ${boyut} yer (aday ${adaylar.length}, limit ${limit}).`);
    if (boyut < 1) throw Object.assign(Error("kota izni yok; DateRange isteği gönderilmedi"), { kod: "KOTA" });
    secilen = adaylar.slice(0, boyut);
    // D30: site sağlaması API isteğinden ÖNCE hazırlanır. Site okunamayan yer karantinada bekler (kod SITE, 1 gün); onun için DateRange isteği
    // ve kota rezervasyonu yapılmaz. Site değerleri yalnız bellekte karşılaştırma içindir; hiçbir dosyaya/kayda yazılmaz.
    const siteler = new Map();
    {
      const kalan = [];
      for (const h of secilen) {
        try {
          const s = await siteKapi.oku(h.vakitIlceId);
          // D29/D30: istenecek DateRange penceresinin her günü sitede yoksa veri doğrulanamaz; API isteği ATILMAZ (kota harcanmaz), konum karantinada bekler.
          const pen = M.aralikIstegi(h.vakitIlceId, bugun), isolar = [];
          for (let d = pen.ilk; d <= pen.son; d = gunEkle(d, 1)) isolar.push(d);
          const eksik = eksikSiteGunu(isolar, s.tablo);
          if (eksik > 0) {
            reddedilen.push({ vakitIlceId: h.vakitIlceId, sebep: `site kapsamı: ${eksik}/${isolar.length} gün doğrulanamaz` });
            karantina.set(h.vakitIlceId, M.karantinayaAl(karantina.get(h.vakitIlceId), { id: h.vakitIlceId, kod: "SITE_KAPSAM", bugun }));
            log(`  ⏸ ${h.vakitIlceId} ${h.ad}: ${eksik}/${isolar.length} gün sitede yok (doğrulanamaz); API isteği atılmadı`);
            continue;
          }
          siteler.set(h.vakitIlceId, s); kalan.push(h);
        } catch (e) {
          reddedilen.push({ vakitIlceId: h.vakitIlceId, sebep: `site sağlanamadı: ${e.kod ?? "SITE_ERISIM"}` });
          karantina.set(h.vakitIlceId, M.karantinayaAl(karantina.get(h.vakitIlceId), { id: h.vakitIlceId, kod: "SITE", bugun }));
          log(`  ⏸ ${h.vakitIlceId} ${h.ad}: site sağlaması yapılamadı (${e.kod ?? "SITE_ERISIM"}); API isteği atılmadı, karantinada bekliyor`);
        }
      }
      secilen = kalan;
    }
    if (secilen.length) await kapi.oncedenYaz(secilen.map((h) => h.vakitIlceId));
    for (const h of secilen) {
      const id = h.vakitIlceId;
      const pi = kapi.parametreIzni(id);
      if (!pi.izin) {
        if (pi.hizmetDoldu) throw Object.assign(Error(`kota: ${pi.sebep}`), { kod: "KOTA_HIZMET" });
        kotaAtlanan.push({ vakitIlceId: id, sebep: pi.sebep });
        continue;
      }
      const g = M.aralikIstegi(id, bugun);
      let ham;
      try { ham = await kapi.aralik(g); }
      catch (e) {
        if (KOTA_DURUS.has(e.kod) || DIGER_DURUS.has(e.kod)) throw e;
        reddedilen.push({ vakitIlceId: id, sebep: `${e.kod ?? "HATA"}: ${e.message}` });
        karantina.set(id, M.karantinayaAl(karantina.get(id), { id, kod: M.redKodu(e, "http"), bugun }));
        continue;
      }
      try {
        const konum = { lat: h.lat, lon: h.lon, tz: h.tz };
        // D29: saatler Awqat'tan geldiği gibi; D30: HER gün sitedeki aynı tarihle birebir eşit olmalı (tolerans/başka yıl yok), aksi halde yayın yok.
        const gunler = M.aralikAyristir(ham, sozlesme, { ilk: g.ilk, son: g.son, resmiId: id, konum });
        {
          const s = siteler.get(id);
          const karar = hamKarar(gunler, s.tablo);
          const ozet = sagiamaOzeti(karar, s.zaman);
          if (karar.sonuc !== "eslesti") throw Object.assign(Error(`site sağlaması ${karar.sonuc}: ${karar.sebep}`), { kod: karar.sonuc === "saglanamadi" ? "SITE_KAPSAM" : "SAGLAMA" });
          gunler.ofsetIzi = { ...gunler.ofsetIzi, sagiama: ozet };
          log(`  ≈ ${id} ${h.ad}: site sağlaması geçti (${ozet.tamGun}/${ozet.toplam} gün birebir)`);
        }
        const eski = durumlar.get(id)?.dosya ?? null;
        const alindi = simdi();
        const { dosya, tur } = M.yayinDosyasiUret({ resmiId: id, gunler, alindi, calisma, eski, bugun });
        yeni.set(id, dosya);
        karantina.delete(id);
        durumlar.set(id, M.dosyaDurumu(dosya, { bugun, simdi: alindi, tz: h.tz }));
        log(`  ✓ ${id} ${h.iso2 ?? h.countryId} ${h.ad}: ${tur} (${dosya.gecerlilik.ilk}..${dosya.gecerlilik.son})`);
      } catch (e) {
        reddedilen.push({ vakitIlceId: id, sebep: `doğrulama: ${e.message}` });
        // Katman 0 tanı: ham yanıttan yalnız türetilmiş öznitelik; üretim/doğrulama hatası karantinayı etkilemez (null → alan yok).
        // Site sağlaması reddinde (SAGLAMA/SITE) tanı üretilmez: sınıf kod'dan gelir, tanı kuralı gece yarısı sınıfına yanlış yönlendirmesin.
        const tani = e.kod === "SAGLAMA" || e.kod === "SITE" || e.kod === "SITE_KAPSAM" ? null : M.taniUret(ham, sozlesme, { resmiId: id, konum: { lat: h.lat, lon: h.lon, tz: h.tz } });
        { const kayit = M.karantinayaAl(karantina.get(id), { id, kod: M.redKodu(e, "dogrulama"), bugun, tani }); karantina.set(id, M.karantinayaAl(karantina.get(id), { id, kod: kayit.kod, bugun, tani, girdi: girdiFn(kayit, h) })); }
        log(`  ✗ ${id} ${h.ad}: reddedildi (${e.message}); dosya yazılmadı`);
      }
    }
  } catch (e) {
    durdu = { kod: e.kod ?? "HATA", sebep: e.message };
    log(`DURDU (${durdu.kod}): ${durdu.sebep}`);
  } finally {
    // Kısmi ilerleme tutarlı kaydedilir: geçerli yeni dosyalar + çalışma SONRASI duruma göre vakit-meta.json (tek atomik toplu yazım).
    const bitis = simdi();
    const meta = M.vakitMetaUret({ hedefler: tumHedefler === hedefler ? hedefler : tumHedefler,
      durumlar: tumHedefler === hedefler ? durumlar : new Map([...(await M.durumlariOku(ciktiDizini, tumHedefler, { bugun, simdi: bitis })), ...durumlar]),
      simdi: bitis, gun: bugun, karantina, hataSayisi: reddedilen.length,
      sonCalisma: { runId: calisma.runId, ulke: ulke ?? null, secilen: secilen.length, yazilan: yeni.size, reddedilen: reddedilen.length,
        kotaAtlanan: kotaAtlanan.length, durdu: durdu ? durdu.kod : null } });
    M.vakitMetaDogrula(meta);
    const tasima = await M.tasimaOku(ciktiDizini);
    // Yol A serisi YAPIŞKANDIR: gece yarısı geçişli gün içeren dosya ya da vakitler-ya'da zaten serisi olan kimlik → vakitler-ya (eski adres dondurulur; yıllık veride geçiş kalmasa da seri eski adrese dönmez).
    const yaVar = (id) => fs.access(path.join(ciktiDizini, "vakitler-ya", `${id}.json`)).then(() => true, () => false);
    const girdiler = [];
    for (const [id, d] of [...yeni].sort((a, b) => a[0] - b[0])) girdiler.push([M.vakitDosyaYolu(ciktiDizini, tasima, id, { yaGecisli: dosyaYolAGunuVar(d.gunler) || await yaVar(id) }), d]);
    girdiler.push([path.join(ciktiDizini, "vakit-meta.json"), meta, 1]);
    await yazToplu(girdiler);
    rapor.meta = meta;
    if (kapi) { rapor.http = kapi.istemci?.toplamIstek ?? rapor.http; await kapi.kaydet?.(); }
  }
  Object.assign(rapor, { secilen: secilen.length, yazilan: yeni.size, reddedilen, kotaAtlanan, durdu });
  return rapor;
}

/** Rapor → çıkış kodu. */
export const cikisKodu = (r) => (r.durdu && !KOTA_DURUS.has(r.durdu.kod) ? 1 : (r.reddedilen?.length ? 2 : 0));

async function ana() {
  const env = process.env;
  const secenekler = argumanlariCoz(process.argv.slice(2), env);
  const sozlesme = JSON.parse(await fs.readFile(env.AWQAT_SOZLESME ?? SOZLESME_DOSYA, "utf8"));
  if (env.AWQAT_BASE_URL) {
    // Yalnız yerel sahte sunucu (testler); canlı adres sözleşmeden gelir.
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(env.AWQAT_BASE_URL)) throw Error("AWQAT_BASE_URL yalnız yerel test sunucusu olabilir");
    sozlesme.baseUrl = env.AWQAT_BASE_URL;
  }
  const bugun = env.TODAY ?? bugunIstanbul();
  const rapor = await vakitCekCalistir({ secenekler, sozlesme, bugun,
    calisma: { runId: env.GITHUB_RUN_ID ?? "yerel", commit: env.GITHUB_SHA ?? null },
    kapiKur: () => resmiKapiKur({ env, sozlesme, bugun }),
    // D30: Diyanet sitesi sağlaması (üretim hattında HER ZAMAN açık; kapatma anahtarı yoktur).
    siteKapi: siteKapisiKur({}) });
  if (rapor.kuruCalis) {
    console.log(`KURU_CALIS toplam hedef ${rapor.toplamHedef}, aday ${rapor.aday}, bu çalışmada seçilecek ${rapor.secilecek} (limit ${secenekler.limit}); HTTP isteği: ${rapor.http}`);
    console.log(`Kapsam dışı (lat/lon/tz çapası yok, çekilmez): ${rapor.kapsamDisi}`);
    console.log(`Aktif karantinada (bu çalışmada istenmez): ${rapor.karantina}`);
    console.log("Öncelikli ilk 10:");
    for (const [i, h] of rapor.ilk10.entries()) console.log(`  ${i + 1}. ${h.vakitIlceId} ${h.iso2 ?? h.countryId} ${h.ad}${h.aktif ? ` (çapa, ${h.yerlesim} yerleşim)` : ""}`);
  } else if (rapor.erkenCikis) {
    console.log(`Aday yok (${rapor.toplamHedef} hedefin ${rapor.durumlar.taze}'i taze, ${rapor.karantina}'i aktif karantinada); istek gönderilmedi (0 giriş / 0 Quota / 0 DateRange), hiçbir dosya değiştirilmedi.`);
  } else {
    console.log(`Tamam: seçilen ${rapor.secilen}, yazılan ${rapor.yazilan}, reddedilen ${rapor.reddedilen.length}, kota nedeniyle atlanan ${rapor.kotaAtlanan.length}; HTTP ${rapor.http}.`);
    for (const r of rapor.reddedilen) console.log(`::warning title=Yurt dışı vakit reddedildi::${r.vakitIlceId}: ${r.sebep}`);
  }
  console.log(`YURTDISI_VAKIT_OZET ${JSON.stringify({ ...rapor, ilk10: undefined, reddedilen: rapor.reddedilen?.length, kotaAtlanan: rapor.kotaAtlanan?.length })}`);
  process.exitCode = cikisKodu(rapor);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  ana().catch((e) => { console.error(`HATA: ${e?.message ?? e}`); process.exitCode = 1; });
}

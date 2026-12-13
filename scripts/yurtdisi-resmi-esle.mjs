// Yalnız GeoNames'e ağ erişimi; Diyanet girdileri mevcut yerel JSON'lardan okunur.
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { inflateRawSync, createInflateRaw, crc32 as zlibCrc32 } from "node:zlib";
import { createReadStream, createWriteStream } from "node:fs";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import readline from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import { admin1Parse, citiesParse, resmiKatalogUret, resmiKatalogDogrula, alternatifAdSatiriParse, alternatifAdlarIndeksle, kktcKuzeyMi, adSozluguDogrula, yerelDiller } from "./resmi/yurtdisi-resmi-esle-motor.mjs";
import { ulkeKapsamiUygula, kapsamIsoKumesi } from "./resmi/yurtdisi-ulke-kapsam.mjs";
import { ulkeEslemeDogrula } from "./resmi/yurtdisi-ulke-esleme.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SUNUCU = "https://download.geonames.org/export/dump/";
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const jsonOku = async (p) => JSON.parse(await fs.readFile(p, "utf8"));
/** Diyanet ad sözlüğü (ekzonim/tarihî ad/yazım → GeoNames kimliği), gerekçeli redler ve yerel ad düzeltmeleri. */
export const AD_SOZLUGU = "config/yurtdisi-ad-sozlugu.json";
/** 207 Diyanet ülkesinin ISO/GeoNames kapsamı (scripts/yurtdisi-ulke-esleme-uret.mjs ile üretilir). */
export const ULKE_ESLEME = "config/yurtdisi-ulke-esleme.json";

/** Diyanet ham kataloğu (docs/v1/yurtdisi): eşleme tablosundaki ülkelerin tamamı (207). */
export async function diyanetYerelOku(repo = REPO) {
  const esleme = await jsonOku(path.join(repo, ULKE_ESLEME));
  ulkeEslemeDogrula(esleme);
  const eyaletler = [], sehirler = [], iz = crypto.createHash("sha256");
  const oku = async (rel) => { const b = await fs.readFile(path.join(repo, rel)); iz.update(rel + "\n").update(b); return JSON.parse(b.toString("utf8")); };
  for (const u of [...esleme.ulkeler].sort((a, b) => a.countryId - b.countryId)) {
    const es = await oku(`docs/v1/yurtdisi/eyaletler/${u.countryId}.json`);
    for (const e of es) {
      eyaletler.push({ ...e, countryId: u.countryId });
      for (const s of await oku(`docs/v1/yurtdisi/sehirler/${e.id}.json`)) sehirler.push({ ...s, stateId: e.id });
    }
  }
  return { esleme, diyanetVerisi: { eyaletler, sehirler }, girdiSha256: iz.digest("hex") };
}

function crc32(b) {
  let crc = 0xffffffff;
  for (const v of b) { crc ^= v; for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)); }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Yalnız adı sabit (cities5000.txt / cities500.txt) girdiyi belleğe açar; arşiv yollarını diske çıkarmaz. */
export function citiesZipAc(zip, hedefAd = "cities5000.txt") {
  if (!/^cities(500|5000)\.txt$/.test(hedefAd)) throw Error("İzinsiz ZIP girdisi");
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) if (zip.readUInt32LE(i) === 0x06054b50 && i + 22 + zip.readUInt16LE(i + 20) === zip.length) { eocd = i; break; }
  if (eocd < 0 || zip.readUInt16LE(eocd + 4) || zip.readUInt16LE(eocd + 6)) throw Error("Geçersiz/parçalı ZIP");
  let p = zip.readUInt32LE(eocd + 16), bulundu;
  const adet = zip.readUInt16LE(eocd + 10);
  for (let i = 0; i < adet; i++) {
    if (p + 46 > eocd || zip.readUInt32LE(p) !== 0x02014b50) throw Error("Bozuk ZIP dizini");
    const adLen = zip.readUInt16LE(p + 28), ekLen = zip.readUInt16LE(p + 30), yorumLen = zip.readUInt16LE(p + 32);
    const ad = zip.subarray(p + 46, p + 46 + adLen).toString("utf8");
    if (ad === hedefAd) {
      if (bulundu || zip.readUInt16LE(p + 8) & 1) throw Error("Tekrarlı/şifreli ZIP girdisi");
      const ofset = zip.readUInt32LE(p + 42), boyut = zip.readUInt32LE(p + 20), acikBoyut = zip.readUInt32LE(p + 24), yontem = zip.readUInt16LE(p + 10);
      if (acikBoyut > 150 * 1024 * 1024 || ofset + 30 > zip.length || zip.readUInt32LE(ofset) !== 0x04034b50) throw Error("ZIP boyut/başlık sınırı");
      const bas = ofset + 30 + zip.readUInt16LE(ofset + 26) + zip.readUInt16LE(ofset + 28);
      if (bas + boyut > p) throw Error("ZIP sıkıştırılmış veri sınırı");
      const veri = zip.subarray(bas, bas + boyut);
      bulundu = yontem === 8 ? inflateRawSync(veri, { maxOutputLength: 150 * 1024 * 1024 }) : yontem === 0 ? veri : null;
      if (!bulundu || bulundu.length !== acikBoyut || crc32(bulundu) !== zip.readUInt32LE(p + 16)) throw Error("ZIP boyut/CRC doğrulaması başarısız");
    }
    p += 46 + adLen + ekLen + yorumLen;
  }
  if (!bulundu) throw Error(`${hedefAd} ZIP içinde yok`);
  return bulundu;
}

const INDIRME_SINIRI = { "admin1CodesASCII.txt": 40, "cities5000.zip": 40, "cities500.zip": 40, "alternateNamesV2.zip": 400 };
/** Akışla .part dosyasına indirir (bellekte tutmaz); boyut sınırı aşılırsa yarım dosya silinir. */
async function indir(dizin, dosya) {
  const limit = INDIRME_SINIRI[dosya] * 1024 * 1024;
  if (!limit) throw Error(`İzinsiz GeoNames dosyası: ${dosya}`);
  const res = await fetch(SUNUCU + dosya, { signal: AbortSignal.timeout(dosya === "alternateNamesV2.zip" ? 900000 : 120000), redirect: "error" });
  if (!res.ok) throw Error(`GeoNames ${dosya}: HTTP ${res.status}`);
  if (Number(res.headers.get("content-length")) > limit) throw Error("GeoNames indirme boyut sınırı");
  const hedef = path.join(dizin, dosya), gecici = hedef + ".part";
  let boyut = 0;
  const sayac = new Transform({ transform(b, _e, cb) { boyut += b.length; cb(boyut > limit ? Error("GeoNames indirme boyut sınırı") : null, b); } });
  try { await pipeline(Readable.fromWeb(res.body), sayac, createWriteStream(gecici)); }
  catch (e) { await fs.rm(gecici, { force: true }); throw e; }
  await fs.rename(gecici, hedef);
}

/** ZIP'teki tek girdiyi diske çıkarmadan akışla satır satır okur; sonda boyut ve CRC32 doğrulanır. */
export async function zipSatirlari(dosyaYolu, hedefAd, satirFn, { azamiAcik = 2 * 1024 ** 3 } = {}) {
  const fh = await fs.open(dosyaYolu, "r");
  let girdi;
  try {
    const { size } = await fh.stat();
    const kuyrukBoy = Math.min(size, 65557), kuyruk = Buffer.alloc(kuyrukBoy);
    await fh.read(kuyruk, 0, kuyrukBoy, size - kuyrukBoy);
    let eocd = -1;
    for (let i = kuyrukBoy - 22; i >= 0; i--) if (kuyruk.readUInt32LE(i) === 0x06054b50 && i + 22 + kuyruk.readUInt16LE(i + 20) === kuyrukBoy) { eocd = i; break; }
    if (eocd < 0 || kuyruk.readUInt16LE(eocd + 4) || kuyruk.readUInt16LE(eocd + 6)) throw Error("Geçersiz/parçalı ZIP");
    const dizinBoy = kuyruk.readUInt32LE(eocd + 12), dizinOfset = kuyruk.readUInt32LE(eocd + 16), adet = kuyruk.readUInt16LE(eocd + 10);
    if (dizinOfset === 0xffffffff || dizinOfset + dizinBoy > size) throw Error("ZIP64/bozuk ZIP dizini desteklenmez");
    const dizin = Buffer.alloc(dizinBoy); await fh.read(dizin, 0, dizinBoy, dizinOfset);
    let p = 0;
    for (let i = 0; i < adet; i++) {
      if (p + 46 > dizinBoy || dizin.readUInt32LE(p) !== 0x02014b50) throw Error("Bozuk ZIP dizini");
      const adLen = dizin.readUInt16LE(p + 28), ekLen = dizin.readUInt16LE(p + 30), yorumLen = dizin.readUInt16LE(p + 32);
      if (dizin.subarray(p + 46, p + 46 + adLen).toString("utf8") === hedefAd) {
        if (girdi || dizin.readUInt16LE(p + 8) & 1) throw Error("Tekrarlı/şifreli ZIP girdisi");
        girdi = { yontem: dizin.readUInt16LE(p + 10), crc: dizin.readUInt32LE(p + 16), boyut: dizin.readUInt32LE(p + 20), acikBoyut: dizin.readUInt32LE(p + 24), ofset: dizin.readUInt32LE(p + 42) };
      }
      p += 46 + adLen + ekLen + yorumLen;
    }
    if (!girdi) throw Error(`${hedefAd} ZIP içinde yok`);
    if ([girdi.boyut, girdi.acikBoyut, girdi.ofset].includes(0xffffffff) || girdi.acikBoyut > azamiAcik || girdi.yontem !== 8) throw Error("ZIP boyut/yöntem sınırı");
    const baslik = Buffer.alloc(30); await fh.read(baslik, 0, 30, girdi.ofset);
    if (baslik.readUInt32LE(0) !== 0x04034b50) throw Error("ZIP yerel başlığı bozuk");
    girdi.bas = girdi.ofset + 30 + baslik.readUInt16LE(26) + baslik.readUInt16LE(28);
    if (girdi.bas + girdi.boyut > dizinOfset) throw Error("ZIP sıkıştırılmış veri sınırı");
  } finally { await fh.close(); }
  let crc = 0, acik = 0;
  const denetci = new Transform({ transform(b, _e, cb) { acik += b.length; crc = zlibCrc32(b, crc); cb(acik > girdi.acikBoyut ? Error("ZIP açık boyut aşıldı") : null, b); } });
  const boru = pipeline(createReadStream(dosyaYolu, { start: girdi.bas, end: girdi.bas + girdi.boyut - 1 }), createInflateRaw(), denetci);
  const okuma = (async () => { for await (const satir of readline.createInterface({ input: denetci, crlfDelay: Infinity })) satirFn(satir); })();
  await Promise.all([boru, okuma]);
  if (acik !== girdi.acikBoyut || (crc >>> 0) !== girdi.crc) throw Error("ZIP boyut/CRC doğrulaması başarısız");
}

async function dosyaSha(yol) {
  const h = crypto.createHash("sha256");
  for await (const b of createReadStream(yol)) h.update(b);
  return h.digest("hex");
}

export function argumanlar(argv) {
  let dizin;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--geonames-dizini") { if (!argv[i + 1] || argv[i + 1].startsWith("--")) throw Error("--geonames-dizini değeri eksik"); dizin = argv[++i]; }
    else if (argv[i].startsWith("--geonames-dizini=")) { dizin = argv[i].slice(18); if (!dizin) throw Error("GeoNames dizini boş"); }
    else throw Error(`Bilinmeyen argüman: ${argv[i]}`);
  }
  return { dizin: path.resolve(dizin ?? path.join(os.tmpdir(), "ezan-vakti-geonames")), cevrimdisi: dizin !== undefined };
}

export async function uret(argv = process.argv.slice(2)) {
  const { dizin, cevrimdisi } = argumanlar(argv);
  const repoRel = path.relative(REPO, dizin);
  if (!repoRel.startsWith("..") && !path.isAbsolute(repoRel)) throw Error("Ham GeoNames dizini repo dışında olmalı");
  await fs.mkdir(dizin, { recursive: true });
  const varMi = async (ad) => fs.access(path.join(dizin, ad)).then(() => true, () => false);
  if (!(await varMi("admin1CodesASCII.txt"))) { if (cevrimdisi) throw Error("Yerel admin1CodesASCII.txt eksik"); await indir(dizin, "admin1CodesASCII.txt"); }
  for (const n of ["500", "5000"]) {
    if (await varMi(`cities${n}.txt`)) continue;
    if (!(await varMi(`cities${n}.zip`))) { if (cevrimdisi) throw Error(`Yerel cities${n}.txt/zip eksik`); await indir(dizin, `cities${n}.zip`); }
    const gecici = path.join(dizin, `cities${n}.txt.part`);
    await fs.writeFile(gecici, citiesZipAc(await fs.readFile(path.join(dizin, `cities${n}.zip`)), `cities${n}.txt`));
    await fs.rename(gecici, path.join(dizin, `cities${n}.txt`));
  }
  if (!(await varMi("alternateNamesV2.zip"))) { if (cevrimdisi) throw Error("Yerel alternateNamesV2.zip eksik"); await indir(dizin, "alternateNamesV2.zip"); }
  const utf8 = (b) => new TextDecoder("utf-8", { fatal: true }).decode(b);
  const [adminHam, sehirHam, sehir500Ham, yerel] = await Promise.all([fs.readFile(path.join(dizin, "admin1CodesASCII.txt")), fs.readFile(path.join(dizin, "cities5000.txt")),
    fs.readFile(path.join(dizin, "cities500.txt")), diyanetYerelOku()]);
  const adSozlugu = adSozluguDogrula(await jsonOku(path.join(REPO, AD_SOZLUGU)));
  const isoSet = kapsamIsoKumesi(yerel.esleme);
  // PPLX (şehir bölümü) yalnız Diyanet çapa koordinatı olarak tutulur; motor kullanıcı listesinden dışlar.
  // Ülke kapsamı (Kırım/Ukrayna admin1 ayrımı, IL.WE → Filistin, Kudüs = GeoNames 281184) motordan önce uygulanır.
  const kapsam = ulkeKapsamiUygula(yerel.esleme, { admin1: admin1Parse(utf8(adminHam)).filter((a) => isoSet.has(a.iso2)),
    sehirler: citiesParse(utf8(sehirHam), isoSet, { semtDahil: true }), ikincil: citiesParse(utf8(sehir500Ham), isoSet, { semtDahil: true }) });
  const { geonamesAdmin1, geonamesSehirler, geonamesSehirlerIkincil } = kapsam;
  // alternateNamesV2: yalnız yerel dil kuralı olan ülkelerin (yerelDiller; Faz 1'in 21 ülkesi) admin1 + kullanıcıya gösterilecek
  // şehir kimlikleri (KKTC: kuzey cities500) akışla süzülür; diğer ülkelerde yerel ad GeoNames adıdır (motor kuralı).
  const yerelDilli = (iso2) => yerelDiller(iso2).length > 0;
  const idSet = new Set([...geonamesAdmin1.filter((a) => yerelDilli(a.iso2)).map((a) => a.geonameId), ...geonamesSehirler.filter((s) => yerelDilli(s.iso2)).map((s) => s.geonameId),
    ...geonamesSehirlerIkincil.filter((s) => s.iso2 === "CY" && kktcKuzeyMi(s)).map((s) => s.geonameId)]);
  const altKayitlar = [];
  const altZip = path.join(dizin, "alternateNamesV2.zip");
  await zipSatirlari(altZip, "alternateNamesV2.txt", (satir) => { if (satir) { const k = alternatifAdSatiriParse(satir, idSet); if (k) altKayitlar.push(k); } });
  const yerelAdlar = alternatifAdlarIndeksle(altKayitlar);
  const katalog = kapsam.geriCevir(resmiKatalogUret({ faz1Ulkeler: kapsam.motorUlkeleri, diyanetVerisi: yerel.diyanetVerisi, geonamesAdmin1, geonamesSehirler, geonamesSehirlerIkincil, yerelAdlar, adSozlugu }));
  katalog.meta.kaynaklar = { geonames: { ad: "GeoNames", url: "https://www.geonames.org/", lisans: "CC-BY-4.0", lisansUrl: "https://creativecommons.org/licenses/by/4.0/",
    atif: "GeoNames coğrafi verisinden idari katalog türetilmiş ve yerel Diyanet kimlikleriyle eşlenmiştir. Değişiklikler: NFC ad sunumu, filtreleme ve coğrafi eşleme. GeoNames doğruluk/tamlık garantisi vermez.",
    belgeler: ["admin1CodesASCII.txt", "cities5000.zip", "cities500.zip", "alternateNamesV2.zip"].map((ad) => ({ ad, url: SUNUCU + ad })), admin1Sha256: sha(adminHam), cities5000TxtSha256: sha(sehirHam),
    cities500TxtSha256: sha(sehir500Ham), alternateNamesV2ZipSha256: await dosyaSha(altZip), alternatifAdKaydi: altKayitlar.length },
    diyanet: { tur: "yerel-katalog", girdiSha256: yerel.girdiSha256, canliIstek: 0 },
    adSozlugu: { dosya: AD_SOZLUGU, capa: adSozlugu.capa.length, reddet: adSozlugu.reddet.length, yerelAd: adSozlugu.yerelAd.length } };
  katalog.meta.ulkeKapsami = { dosya: ULKE_ESLEME, ulkeSayisi: katalog.ulkeler.length,
    not: "207 Diyanet ülkesi. Kırım (29) = GeoNames UA.11 + UA.20, Ukrayna (40) bunlar hariç; Filistin (204) = PS + IL.WE (PS.WE eyaletine katılır); İsrail (205) IL.WE ve Kudüs hariç; Kudüs (206) = yalnız GeoNames 281184 (iso2 yok, tek eyalet şehrin kendisi); Ascension (213) = SH.01. Siyasi sınır süzgeçleri kullanıcı onaylıdır (Aralık 2026). Yerel dil kuralı (alternateNamesV2) Faz 1'in 21 ülkesinde; diğer ülkelerde adYerel GeoNames adıdır." };
  katalog.meta.ortam = { node: process.versions.node, icu: process.versions.icu, tzdata: process.versions.tz };
  katalog.meta.toplam = Object.fromEntries(["resmiEyalet", "resmiSehir", "diyanetSehir", "capalananDiyanet", "capalananIkincil", "capalananSozluk", "capalananTolerans", "dogrudan", "yakinKonum", "eslesmeyen"].map((k) => [k, katalog.meta.istatistikler.reduce((n, u) => n + u[k], 0)]));
  Object.assign(katalog.meta, resmiKatalogDogrula(katalog, yerel.diyanetVerisi));
  const out = path.join(REPO, "docs/v1/yurtdisi/resmi");
  // Katalog kimlik imzası/taşıma zinciri otomasyonu: yazmadan ÖNCEKİ katalog yedeklenir; yazımdan sonra gecisKaydet imzayı, taşıma kayıtlarını ve (varsa) anlam adreslerini üretir.
  // Çapa değiştirmeyen güncelleme onay istemez; çapa değişimi CAPA_ONAY_VEREN/CAPA_ONAY_TARIH/CAPA_GECIS_ID olmadan reddedilir ve katalog eski haline döner.
  const yedek = await fs.mkdtemp(path.join(os.tmpdir(), "resmi-yedek-"));
  const eskiVar = await fs.stat(path.join(out, "meta.json")).then(() => true, () => false);
  if (eskiVar) await fs.cp(out, yedek, { recursive: true });
  const dosyalar = new Map([["ulkeler.json", katalog.ulkeler], ["meta.json", katalog.meta]]);
  for (const u of katalog.ulkeler) { dosyalar.set(`eyaletler/${u.id}.json`, katalog.eyaletler[u.id]); dosyalar.set(`sehirler/${u.id}.json`, katalog.sehirler[u.id]); }
  let bayt = 0;
  for (const [rel, veri] of [...dosyalar].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
    const hedef = path.join(out, rel), metin = JSON.stringify(veri) + "\n";
    await fs.mkdir(path.dirname(hedef), { recursive: true });
    await fs.writeFile(hedef + ".part", metin, "utf8"); await fs.rename(hedef + ".part", hedef);
    bayt += Buffer.byteLength(metin);
  }
  if (eskiVar) {
    const { gecisKaydet } = await import("./resmi/capa-gecis.mjs");
    const onay = process.env.CAPA_ONAY_VEREN ? { veren: process.env.CAPA_ONAY_VEREN, tarih: process.env.CAPA_ONAY_TARIH ?? "", kaynak: process.env.CAPA_ONAY_KAYNAK ?? "ortam" } : undefined;
    try { katalog.gecis = await gecisKaydet({ repo: REPO, eskiDizin: yedek, gecisId: process.env.CAPA_GECIS_ID || undefined, onay }); }
    catch (e) { await fs.rm(out, { recursive: true, force: true }); await fs.cp(yedek, out, { recursive: true }); throw new Error(`katalog geri alındı: ${e.message}`); }
    finally { await fs.rm(yedek, { recursive: true, force: true }); }
  }
  console.log(JSON.stringify({ ...katalog.meta.toplam, maksMesafeKm: Math.max(...katalog.meta.istatistikler.map((i) => i.maksMesafeKm)), yerelAdKaynaklari: katalog.meta.yerelAdKaynaklari,
    caprazTzIhlali: katalog.meta.caprazTzIhlali, kirikIdSayisi: katalog.meta.kirikIdSayisi, kktcGuneyIhlali: katalog.meta.kktcGuneyIhlali, bozukAdSayisi: katalog.meta.bozukAdSayisi, komsuIhlali: katalog.meta.komsuIhlali, dosya: dosyalar.size, bayt, geonamesDizini: dizin }));
  return katalog;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  uret().catch((e) => { console.error(e.message); process.exitCode = 1; });
}

// Yalnız GeoNames'e ağ erişimi; Diyanet girdileri mevcut yerel JSON'lardan okunur.
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";
import { admin1Parse, citiesParse, resmiKatalogUret, resmiKatalogDogrula } from "./resmi/yurtdisi-resmi-esle-motor.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SUNUCU = "https://download.geonames.org/export/dump/";
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const jsonOku = async (p) => JSON.parse(await fs.readFile(p, "utf8"));

export async function diyanetYerelOku(repo = REPO) {
  const faz1 = await jsonOku(path.join(repo, "scripts/yurtdisi-faz1-ulkeler.json"));
  const eyaletler = [], sehirler = [], iz = crypto.createHash("sha256");
  const oku = async (rel) => { const b = await fs.readFile(path.join(repo, rel)); iz.update(rel + "\n").update(b); return JSON.parse(b.toString("utf8")); };
  for (const u of [...faz1.ulkeler].sort((a, b) => a.countryId - b.countryId)) {
    const es = await oku(`docs/v1/yurtdisi/eyaletler/${u.countryId}.json`);
    for (const e of es) {
      eyaletler.push({ ...e, countryId: u.countryId });
      for (const s of await oku(`docs/v1/yurtdisi/sehirler/${e.id}.json`)) sehirler.push({ ...s, stateId: e.id });
    }
  }
  return { faz1, diyanetVerisi: { eyaletler, sehirler }, girdiSha256: iz.digest("hex") };
}

function crc32(b) {
  let crc = 0xffffffff;
  for (const v of b) { crc ^= v; for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)); }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Yalnız adı sabit cities5000.txt girdisini açar; arşiv yollarını diske çıkarmaz. */
export function citiesZipAc(zip) {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) if (zip.readUInt32LE(i) === 0x06054b50 && i + 22 + zip.readUInt16LE(i + 20) === zip.length) { eocd = i; break; }
  if (eocd < 0 || zip.readUInt16LE(eocd + 4) || zip.readUInt16LE(eocd + 6)) throw Error("Geçersiz/parçalı ZIP");
  let p = zip.readUInt32LE(eocd + 16), bulundu;
  const adet = zip.readUInt16LE(eocd + 10);
  for (let i = 0; i < adet; i++) {
    if (p + 46 > eocd || zip.readUInt32LE(p) !== 0x02014b50) throw Error("Bozuk ZIP dizini");
    const adLen = zip.readUInt16LE(p + 28), ekLen = zip.readUInt16LE(p + 30), yorumLen = zip.readUInt16LE(p + 32);
    const ad = zip.subarray(p + 46, p + 46 + adLen).toString("utf8");
    if (ad === "cities5000.txt") {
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
  if (!bulundu) throw Error("cities5000.txt ZIP içinde yok");
  return bulundu;
}

async function indir(dizin, dosya) {
  const url = SUNUCU + dosya;
  const res = await fetch(url, { signal: AbortSignal.timeout(60000), redirect: "error" });
  if (!res.ok) throw Error(`GeoNames ${dosya}: HTTP ${res.status}`);
  const limit = 40 * 1024 * 1024;
  if (Number(res.headers.get("content-length")) > limit) throw Error("GeoNames indirme boyut sınırı");
  let boyut = 0; const parcalar = [];
  for await (const b of res.body) { boyut += b.length; if (boyut > limit) throw Error("GeoNames indirme boyut sınırı"); parcalar.push(b); }
  const veri = Buffer.concat(parcalar), hedef = path.join(dizin, dosya), gecici = hedef + ".part";
  await fs.writeFile(gecici, veri);
  await fs.rename(gecici, hedef);
  return veri;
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
  if (!(await varMi("cities5000.txt"))) {
    if (!(await varMi("cities5000.zip"))) { if (cevrimdisi) throw Error("Yerel cities5000.txt/zip eksik"); await indir(dizin, "cities5000.zip"); }
    await fs.writeFile(path.join(dizin, "cities5000.txt"), citiesZipAc(await fs.readFile(path.join(dizin, "cities5000.zip"))));
  }
  const [adminHam, sehirHam, yerel] = await Promise.all([fs.readFile(path.join(dizin, "admin1CodesASCII.txt")), fs.readFile(path.join(dizin, "cities5000.txt")), diyanetYerelOku()]);
  const geonamesAdmin1 = admin1Parse(new TextDecoder("utf-8", { fatal: true }).decode(adminHam));
  const geonamesSehirler = citiesParse(new TextDecoder("utf-8", { fatal: true }).decode(sehirHam), new Set(yerel.faz1.ulkeler.map((u) => u.iso2)));
  const katalog = resmiKatalogUret({ faz1Ulkeler: yerel.faz1, diyanetVerisi: yerel.diyanetVerisi, geonamesAdmin1, geonamesSehirler });
  katalog.meta.kaynaklar = { geonames: { ad: "GeoNames", url: "https://www.geonames.org/", lisans: "CC-BY-4.0", lisansUrl: "https://creativecommons.org/licenses/by/4.0/",
    atif: "GeoNames coğrafi verisinden idari katalog türetilmiş ve yerel Diyanet kimlikleriyle eşlenmiştir. Değişiklikler: NFC ad sunumu, filtreleme ve coğrafi eşleme. GeoNames doğruluk/tamlık garantisi vermez.",
    belgeler: ["admin1CodesASCII.txt", "cities5000.zip"].map((ad) => ({ ad, url: SUNUCU + ad })), admin1Sha256: sha(adminHam), cities5000TxtSha256: sha(sehirHam) },
    diyanet: { tur: "yerel-katalog", girdiSha256: yerel.girdiSha256, canliIstek: 0 } };
  katalog.meta.ortam = { node: process.versions.node, icu: process.versions.icu, tzdata: process.versions.tz };
  katalog.meta.toplam = Object.fromEntries(["resmiEyalet", "resmiSehir", "diyanetSehir", "capalananDiyanet", "dogrudan", "yakinKonum", "eslesmeyen"].map((k) => [k, katalog.meta.istatistikler.reduce((n, u) => n + u[k], 0)]));
  Object.assign(katalog.meta, resmiKatalogDogrula(katalog, yerel.diyanetVerisi));
  const out = path.join(REPO, "docs/v1/yurtdisi/resmi");
  const dosyalar = new Map([["ulkeler.json", katalog.ulkeler], ["meta.json", katalog.meta]]);
  for (const u of katalog.ulkeler) { dosyalar.set(`eyaletler/${u.id}.json`, katalog.eyaletler[u.id]); dosyalar.set(`sehirler/${u.id}.json`, katalog.sehirler[u.id]); }
  let bayt = 0;
  for (const [rel, veri] of [...dosyalar].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
    const hedef = path.join(out, rel), metin = JSON.stringify(veri) + "\n";
    await fs.mkdir(path.dirname(hedef), { recursive: true });
    await fs.writeFile(hedef + ".part", metin, "utf8"); await fs.rename(hedef + ".part", hedef);
    bayt += Buffer.byteLength(metin);
  }
  console.log(JSON.stringify({ ...katalog.meta.toplam, caprazTzIhlali: katalog.meta.caprazTzIhlali, kirikIdSayisi: katalog.meta.kirikIdSayisi, dosya: dosyalar.size, bayt, geonamesDizini: dizin }));
  return katalog;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  uret().catch((e) => { console.error(e.message); process.exitCode = 1; });
}

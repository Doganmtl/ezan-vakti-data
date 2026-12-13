// Çapa geçişi: kalıcı, geriye dönük uyumlu kimlik taşıma kaydı. Bir çapa düzeltmesi yerleşimlerin vakit kimliğini değiştirdiğinde
// (yerleşim → vakitIlceId eşlemesi), istemcideki kayıtlı seçim eski kimlikte kalır. Bu modül (a) eski/yeni katalogdan taşıma kayıtlarını
// üretir, (b) istemcinin kullanacağı saf çözümleyiciyi tanımlar (tek, idempotent, döngüsüz), (c) onaysız çapa değişimini yakalar.
// Hiçbir vakit saati, kota, eşleştirme (D26) veya karantina kuralına dokunmaz; yalnız kimlik haritası.
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";

export const TASIMA_SURUM = 2;

const kat = async (dizin, ad) => JSON.parse(await fs.readFile(path.join(dizin, ad), "utf8"));

/** Katalog dizininden (docs/v1/yurtdisi/resmi) eşleşmiş yerleşimlerin haritası: "ülkeId:geonameId" → {ad, vakitIlceId}. */
export async function yerlesimHaritasi(dizin) {
  const meta = await kat(dizin, "meta.json");
  const ulkeler = [...new Set((meta.capalar ?? []).map((c) => c.countryId))];
  const harita = new Map();
  for (const u of ulkeler) {
    const liste = await kat(path.join(dizin, "sehirler"), `${u}.json`);
    for (const s of liste) if (s.eslesti && Number.isSafeInteger(s.vakitIlceId)) harita.set(`${u}:${s.id}`, { ad: s.ad, vakitIlceId: s.vakitIlceId });
  }
  return harita;
}

/** Eski → yeni katalog farkından taşıma kayıtları. Eşleşmesi kalkan yerleşim (kayıp) hata: kayıp 0 kuralı. */
export function tasimaKayitlari(eskiHarita, yeniHarita, gecisId) {
  if (!/^[a-z0-9-]{3,40}$/.test(gecisId)) throw Error("capa-gecis: geçersiz gecisId");
  const kayitlar = [];
  for (const [anahtar, e] of eskiHarita) {
    const y = yeniHarita.get(anahtar);
    if (!y) throw Error(`capa-gecis: yerleşim kaybı ${anahtar}`);
    if (y.vakitIlceId !== e.vakitIlceId) kayitlar.push({ g: Number(anahtar.split(":")[1]), u: Number(anahtar.split(":")[0]), ad: e.ad, eski: e.vakitIlceId, yeni: y.vakitIlceId, gecis: gecisId });
  }
  // Kalan adaşlar: aynı ülke+ad+eski kimlikte olup taşınmayan yerleşim, telefondan ayırt edilemez → "yeni = eski" kaydı çözümleyiciyi
  // "belirsiz"e düşürür (seçim yerinde kalır, zorla eşleştirme yok).
  const anahtar = (k) => `${k.u}|${String(k.ad).normalize("NFC").trim().toLocaleLowerCase("tr")}|${k.eski}`;
  const tasinanlar = new Set(kayitlar.map(anahtar));
  const tasinanId = new Set(kayitlar.map((k) => `${k.u}:${k.g}`));
  const kalanlar = [];
  for (const [ak, e] of eskiHarita) {
    const [u, g] = ak.split(":").map(Number);
    if (tasinanId.has(ak)) continue;
    const y = yeniHarita.get(ak);
    if (y.vakitIlceId !== e.vakitIlceId) continue;
    const k = { g, u, ad: e.ad, eski: e.vakitIlceId, yeni: e.vakitIlceId, gecis: gecisId };
    if (tasinanlar.has(anahtar(k))) kalanlar.push(k);
  }
  return [...kayitlar, ...kalanlar].sort((a, b) => a.u - b.u || a.g - b.g);
}

/** Katalog kimlik imzası: eşleşmiş her yerleşimin "ülke:geonameId:vakitIlceId" satırlarının sıralı özeti. Katalog, tasima.json ve istemci önbelleği bununla bağlanır. */
export function kimlikImzasi(harita) {
  const satirlar = [...harita].map(([k, v]) => `${k}:${v.vakitIlceId}`).sort();
  return createHash("sha256").update(satirlar.join("\n")).digest("hex").slice(0, 16);
}

/** Takas/zincir: aynı geçişte bir kimlik hem taşıma kaynağı hem hedefi ise (A→B ve B→C ya da B→A) o kimlikteki imzasız (eski sürüm) seçim, geçişten önce mi sonra mı yapıldığı bilinmedikçe kesin ayırt edilemez → takas=true. */
export function takasIsaretle(kayitlar) {
  const tasinan = kayitlar.filter((k) => k.yeni !== k.eski);
  const yeniler = new Set(tasinan.map((k) => `${k.gecis}|${k.yeni}`)), eskiler = new Set(tasinan.map((k) => `${k.gecis}|${k.eski}`));
  return kayitlar.map((k) => (yeniler.has(`${k.gecis}|${k.eski}`) || eskiler.has(`${k.gecis}|${k.yeni}`) ? { ...k, takas: true } : k));
}

/**
 * İstemci çözümleyici (saf; Android/iOS aynı durum makinesini uygular).
 * tasima: {katalogImza, gecisler:[{id, onceki, sonraki}], kayitlar}; secim: {vakitIlceId, ad, katalogImza?} (seçim anındaki katalog imzası; eski kayıtta yok; secimZamani ISO — imzasız seçim katalog yayınından önceyse takas kaydında da taşınır);
 * uygulanan: işlenmiş geçiş id'leri; ctx: {yerelKatalogImza, dosyaVar(id)→true|false|null}.
 * Durumlar (geçiş başına): "uygulandi" | "belirsiz" | "dosya-bekliyor" | "katalog-bekliyor"; tasima yoksa/okunamadıysa "bekliyor".
 * Yalnız "uygulandi" ve "gerek yok" geçişleri uygulanan listesine girer; belirsiz/bekleyen geçiş başarılı sayılmaz ve seçim DEĞİŞMEZ.
 * Kurallar: eksik/eski/tutarsız katalogla taşıma yok; seçim, geçişin "sonraki" katalog imzasıyla yapılmışsa zaten yeni sayılır (taşıma yok);
 * imzasız (eski sürüm) seçim takas kaydında → belirsiz; hedef vakit dosyası yoksa → dosya-bekliyor; zorla eşleştirme yok.
 */
export function tasimaCoz(tasima, secim, uygulanan = [], ctx = {}) {
  const adNorm = (s) => String(s ?? "").normalize("NFC").trim().toLocaleLowerCase("tr");
  const yapildi = new Set(uygulanan);
  let id = secim.vakitIlceId;
  if (!tasima || !Array.isArray(tasima.kayitlar)) return { vakitIlceId: id, uygulanan: [...yapildi], durum: "bekliyor", durumlar: {} };
  const durumlar = {};
  const sira = tasima.gecisler ?? [];
  const damga = secim.katalogImza ?? null;
  const damgaIndeksi = damga === null ? -1 : sira.findIndex((g) => g.sonraki === damga);
  for (let i = 0; i < sira.length; i++) {
    const g = sira[i];
    if (yapildi.has(g.id)) continue;
    if (!ctx.yerelKatalogImza || ctx.yerelKatalogImza !== tasima.katalogImza) { durumlar[g.id] = "katalog-bekliyor"; break; }
    if (damgaIndeksi >= i) { yapildi.add(g.id); continue; } // seçim bu geçişten sonraki katalogla yapılmış: zaten yeni
    if (damga !== null && !sira.some((x) => x.onceki === damga || x.sonraki === damga)) { durumlar[g.id] = "belirsiz"; break; } // tanınmayan katalog imzası
    const hedefler = new Map();
    // Yerleşim kimliği (g) kayıtlı seçimde varsa ad yerine KESİN kimlik esas alınır (aynı adlı yerleşimler ayrışır); yoksa ad+eski kimlik.
    const gKesin = Number.isSafeInteger(secim.g) && secim.g > 0;
    for (const k of tasima.kayitlar) if (k.gecis === g.id && k.eski === id && (gKesin ? k.g === secim.g && (secim.u === undefined || k.u === secim.u) : adNorm(k.ad) === adNorm(secim.ad))) hedefler.set(k.yeni, k);
    if (hedefler.size === 0) { yapildi.add(g.id); continue; }
    const kayitlar = [...hedefler.values()];
    const eskiSecim = damga === null && g.yayinTarihi && secim.secimZamani && secim.secimZamani < g.yayinTarihi; // imzasız seçim, katalog yayınından ÖNCE yapılmış
    if (hedefler.size > 1 || (damga === null && !eskiSecim && kayitlar.some((k) => k.takas))) { durumlar[g.id] = "belirsiz"; break; }
    const [yeni] = hedefler.keys();
    if (yeni === id) { yapildi.add(g.id); continue; }
    if (ctx.dosyaVar?.(yeni) !== true) { durumlar[g.id] = "dosya-bekliyor"; break; }
    id = yeni; yapildi.add(g.id); durumlar[g.id] = "uygulandi";
  }
  const bekleyen = Object.values(durumlar).find((d) => d !== "uygulandi");
  const durum = bekleyen ?? (Object.values(durumlar).includes("uygulandi") ? "uygulandi" : "ayni");
  return { vakitIlceId: id, uygulanan: [...yapildi], durum, durumlar };
}

/** Çapa tabanı: vakitIlceId → geonameId (donmuş referans). Defterde onaylı olmayan her fark hatadır. */
export function capaFarklari(capalar, taban) {
  const farklar = [];
  for (const c of capalar) {
    const t = taban[String(c.vakitIlceId)];
    if (t !== undefined && t !== c.geonameId) farklar.push({ vakitIlceId: c.vakitIlceId, taban: t, simdi: c.geonameId });
  }
  return farklar;
}

/** Defter denetimi: tabandan farklı her çapa defterde onaylı bir geçiş zincirinin sonu olmalı (zincir ayrıca doğrulanır); her geçişin onay kaydı olmalı. */
export function gecisDefteriDogrula(defter, capalar, taban, tasima = null) {
  const hatalar = [];
  const ids = new Set();
  for (const g of defter.gecisler ?? []) {
    if (ids.has(g.gecisId)) hatalar.push(`tekrarlanan gecisId ${g.gecisId}`);
    ids.add(g.gecisId);
    if (!g.onay?.veren || !/^\d{4}-\d{2}-\d{2}$/.test(g.onay?.tarih ?? "")) hatalar.push(`onay kaydı eksik ${g.gecisId}`);
  }
  const defterde = new Set();
  for (const g of defter.gecisler ?? []) for (const d of g.degisiklikler ?? []) defterde.add(d.vakitIlceId);
  for (const f of capaFarklari(capalar, taban)) if (!defterde.has(f.vakitIlceId)) hatalar.push(`onaysız çapa değişimi ${f.vakitIlceId}: ${f.taban}→${f.simdi}`);
  if (tasima) for (const k of tasima.kayitlar ?? []) if (!ids.has(k.gecis)) hatalar.push(`taşıma kaydı defterde yok: ${k.gecis}`);
  hatalar.push(...capaZinciriDogrula(defter, capalar, taban));
  return hatalar;
}

/** Ardışık değişiklik: her vakit kimliği için defterdeki değişiklikler (taban → … → şimdi) zincir kurmalı, kendine dönmemeli ve sonuç yayındaki çapaya eşit olmalı. */
export function capaZinciriDogrula(defter, capalar, taban) {
  const hatalar = [];
  const son = new Map(Object.entries(taban).map(([k, v]) => [Number(k), v]));
  for (const g of defter.gecisler ?? []) for (const d of g.degisiklikler ?? []) {
    if (d.eskiGeonameId === d.yeniGeonameId) hatalar.push(`${g.gecisId}: ${d.vakitIlceId} kendine dönüyor`);
    if (son.get(d.vakitIlceId) !== d.eskiGeonameId) hatalar.push(`${g.gecisId}: ${d.vakitIlceId} zincir kopuk (beklenen ${son.get(d.vakitIlceId)}, defter ${d.eskiGeonameId})`);
    son.set(d.vakitIlceId, d.yeniGeonameId);
  }
  for (const c of capalar) if (son.get(c.vakitIlceId) !== undefined && son.get(c.vakitIlceId) !== c.geonameId) hatalar.push(`${c.vakitIlceId}: defter sonucu ${son.get(c.vakitIlceId)} ≠ katalog ${c.geonameId}`);
  return hatalar;
}

/**
 * Kalıcı otomasyon girişi: yeni bir çapa geçişini deftere, tasima.json'a ve meta.kimlikImzasi'na işler (ekleyerek; önceki geçişler korunur).
 * eskiDizin: değişiklikten ÖNCEKİ yayındaki katalog (docs/v1/yurtdisi/resmi); repo: depo kökü; onay: {veren, tarih, kaynak}.
 * Zincir/taban/yerleşim kaybı denetimleri başarısızsa hiçbir şey yazılmaz.
 */
export async function gecisKaydet({ repo, eskiDizin, gecisId, onay, kuru = false }) {
  const yeniDizin = path.join(repo, "docs/v1/yurtdisi/resmi");
  const E = await yerlesimHaritasi(eskiDizin), Y = await yerlesimHaritasi(yeniDizin);
  const em = await kat(eskiDizin, "meta.json"), ym = await kat(yeniDizin, "meta.json");
  const defterYolu = path.join(repo, "config/capa-gecis.json"), tabanYolu = path.join(repo, "config/capa-taban.json"), tasimaYolu = path.join(yeniDizin, "tasima.json");
  const oku = async (y, v) => { try { return JSON.parse(await fs.readFile(y, "utf8")); } catch { return v; } };
  const defter = await oku(defterYolu, { surum: 1, gecisler: [] });
  const taban = await oku(tabanYolu, Object.fromEntries(em.capalar.map((c) => [c.vakitIlceId, c.geonameId])));
  const tasima = await oku(tasimaYolu, { surum: 2, gecisler: [], kayitlar: [] });
  if (defter.gecisler.some((g) => g.gecisId === gecisId)) throw Error(`capa-gecis: ${gecisId} zaten kayıtlı`);
  const eskiCapa = new Map(em.capalar.map((c) => [c.vakitIlceId, c.geonameId]));
  const degisiklikler = ym.capalar.filter((c) => eskiCapa.get(c.vakitIlceId) !== c.geonameId).map((c) => ({ vakitIlceId: c.vakitIlceId, eskiGeonameId: eskiCapa.get(c.vakitIlceId), yeniGeonameId: c.geonameId }));
  // Coğrafi yayın güvenliği: aynı tz/DST tek başına kanıt DEĞİLDİR. Çapa ülke/tz/DST değiştiriyor ya da 250 km'den uzağa taşınıyorsa
  // dosya aynı adreste yeni anlamla sunulamaz (eski uygulama/katalog yanlış yerleşimin saatini alır): geçiş reddedilir, yeni adres (anlam adresi) gerekir.
  const eskiCapaTam = new Map(em.capalar.map((c) => [c.vakitIlceId, c]));
  const anlamDegisen = ym.capalar.filter((c) => { const o = eskiCapaTam.get(c.vakitIlceId); return o && o.geonameId !== c.geonameId && (o.countryId !== c.countryId || o.tz !== c.tz || kmUzak(o, c) > 250); });
  const anlamlar = [];
  for (const c of anlamDegisen) {
    const o = eskiCapaTam.get(c.vakitIlceId);
    const eskiAdres = `yurtdisi/vakitler/${c.vakitIlceId}.json`;
    let eskiDosyaImza = null;
    try { eskiDosyaImza = createHash("sha256").update(await fs.readFile(path.join(repo, "docs/v1", eskiAdres))).digest("hex").slice(0, 16); } catch { /* eski adreste dosya yok */ }
    const anlam = anlamKimligi(c);
    anlamlar.push({ gecis: gecisId, vakitIlceId: c.vakitIlceId, anlam, adres: anlamAdresi(c.vakitIlceId, anlam), eskiAdres, eskiDurum: eskiDosyaImza ? "dondurulur" : "yok", eskiDosyaImza,
      eski: { geonameId: o.geonameId, countryId: o.countryId, tz: o.tz }, yeni: { geonameId: c.geonameId, countryId: c.countryId, tz: c.tz }, neden: kmUzak(o, c) > 250 ? "uzaklik>250km" : "ulke/tz" });
  }
  const imzaOnce = kimlikImzasi(E), imzaSonra = kimlikImzasi(Y);
  const son = tasima.gecisler.at(-1);
  if (son && son.sonraki !== imzaOnce) throw Error("capa-gecis: önceki geçişin sonraki imzası eski katalogla eşleşmiyor (zincir kopuk)");
  const yeniKayitlar = takasIsaretle(tasimaKayitlari(E, Y, gecisId));
  const sonDefter = { ...defter, gecisler: [...defter.gecisler, { gecisId, onay, degisiklikler }] };
  const sonTasima = { surum: 2, katalogImza: imzaSonra, gecisler: [...tasima.gecisler, { id: gecisId, onceki: imzaOnce, sonraki: imzaSonra, yayinTarihi: null }], kayitlar: [...tasima.kayitlar, ...yeniKayitlar], anlamlar: [...(tasima.anlamlar ?? []), ...anlamlar] };
  const hatalar = [...gecisDefteriDogrula(sonDefter, ym.capalar, taban, sonTasima), ...anlamTutarliligi(sonTasima, { kimlikImzasi: imzaSonra })];
  if (hatalar.length) throw Error(`capa-gecis: ${hatalar.join("; ")}`);
  if (!kuru) {
    ym.kimlikImzasi = imzaSonra;
    await fs.writeFile(path.join(yeniDizin, "meta.json"), JSON.stringify(ym) + "\n");
    await fs.writeFile(defterYolu, JSON.stringify(sonDefter, null, 1) + "\n");
    await fs.writeFile(tabanYolu, JSON.stringify(taban) + "\n");
    await fs.writeFile(tasimaYolu, JSON.stringify(sonTasima) + "\n");
  }
  return { gecisId, anlamAdresi: anlamlar.length, degisiklik: degisiklikler.length, tasimaKaydi: yeniKayitlar.length, takas: yeniKayitlar.filter((k) => k.takas).length, imzaOnce, imzaSonra };
}

function kmUzak(a, b) {
  const r = Math.PI / 180, d = (x) => x * r;
  const h = Math.sin(d(b.lat - a.lat) / 2) ** 2 + Math.cos(d(a.lat)) * Math.cos(d(b.lat)) * Math.sin(d(b.lon - a.lon) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Coğrafi anlam kimliği: kimlik + çapa yerleşimi + ülke + tz. Aynı tz/DST tek başına güvence değildir; çapa yerleşimi anlamın parçasıdır. */
export function anlamKimligi(c) {
  return createHash("sha256").update(`${c.vakitIlceId}|${c.geonameId}|${c.countryId}|${c.tz}`).digest("hex").slice(0, 12);
}
export const anlamAdresi = (vakitIlceId, anlam) => `yurtdisi/vakitler-anlam/${vakitIlceId}-${anlam}.json`;

/**
 * Vakit dosyası adresleri (yayın + istemci için tek kural). Anlamı değişen kimlik için YENİ adres `vakitler-anlam/{id}-{anlam}.json`;
 * eski adres (`vakitler/{id}.json`) yeni anlamla ASLA yazılmaz/ezilmez (eski katalog/uygulama kendi anlamını görür).
 * yaz: yayın hattının yazacağı adres. oku: istemcinin okuyacağı adres; yeni katalogdaki istemci yeni adresi okur ve yoksa eskiye DÜŞMEZ (dosya-bekliyor);
 * eski katalogdaki istemci eski adresi okur.
 */
export function vakitAdresleri(tasima, vakitIlceId, { yerelKatalogImza = null, yaGecisli = false } = {}) {
  const a = [...(tasima?.anlamlar ?? [])].reverse().find((x) => x.vakitIlceId === vakitIlceId);
  const eski = `yurtdisi/vakitler/${vakitIlceId}.json`;
  const ya = `yurtdisi/vakitler-ya/${vakitIlceId}.json`;
  if (!a) {
    // Anlamsız kimlik: gece yarısı geçişli (Yol A) seri ayrı adrese; istemci önce vakitler-ya'yı dener, 404'te vakitler'e düşer.
    return { yaz: yaGecisli ? ya : eski, oku: eski, okuSirasi: [ya, eski], anlamli: false };
  }
  const yeniKatalog = yerelKatalogImza !== null && yerelKatalogImza === tasima.katalogImza;
  // Anlamlı kimlik: anlam adresi önceliklidir ve gece yarısı geçişli günleri de taşıyabilir (yalnız yeni katalogdaki, Yol A bilen istemci okur).
  // Eski katalogdaki istemci eski adresi okur; yeni katalogdaki istemci anlam adresinde dosya yoksa ESKİYE/vakitler-ya'ya DÜŞMEZ.
  return { yaz: a.adres, oku: yeniKatalog ? a.adres : eski, okuSirasi: yeniKatalog ? [a.adres] : [eski], anlamli: true, eskiyeDusme: false };
}

/** Tutarlılık: katalog imzası, taşıma dosyası, anlam kayıtları ve (varsa) vakit dosyaları. Eski adres dosyası donmuşsa içeriği değişmemiş olmalı. */
export function anlamTutarliligi(tasima, { kimlikImzasi: katalogImza, dosyaImzasi = () => null } = {}) {
  const hatalar = [];
  if (katalogImza !== undefined && tasima.katalogImza !== katalogImza) hatalar.push(`katalog imzası uyuşmuyor (${tasima.katalogImza} ≠ ${katalogImza})`);
  const gecisIds = new Set((tasima.gecisler ?? []).map((g) => g.id));
  const gorulen = new Set();
  for (const a of tasima.anlamlar ?? []) {
    if (!gecisIds.has(a.gecis)) hatalar.push(`anlam kaydı bilinmeyen geçişte: ${a.vakitIlceId}`);
    if (a.adres !== anlamAdresi(a.vakitIlceId, a.anlam)) hatalar.push(`anlam adresi tutarsız: ${a.vakitIlceId}`);
    if (a.adres === a.eskiAdres) hatalar.push(`yeni adres eski adresle aynı: ${a.vakitIlceId}`);
    if (gorulen.has(a.adres)) hatalar.push(`tekrarlanan anlam adresi: ${a.adres}`);
    gorulen.add(a.adres);
    if (a.eskiDurum === "dondurulur" && dosyaImzasi(a.eskiAdres) !== a.eskiDosyaImza) hatalar.push(`eski adres dosyası değişmiş (ezilmiş): ${a.eskiAdres}`);
  }
  return hatalar;
}

/** Donmuş eski adres güncelliğini yitirirse (dosyanın son günü geçti) eski anlamla bile yanlış/eskimiş vakit gösterilmez: yalnız yeni katalog + yeni adres yolu kalır. */
export function eskiAdresKullanilabilir(dosyaSonGun, bugun) {
  return typeof dosyaSonGun === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dosyaSonGun) && bugun <= dosyaSonGun;
}

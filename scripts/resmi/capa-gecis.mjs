// Çapa geçişi: kalıcı, geriye dönük uyumlu kimlik taşıma kaydı. Bir çapa düzeltmesi yerleşimlerin vakit kimliğini değiştirdiğinde
// (yerleşim → vakitIlceId eşlemesi), istemcideki kayıtlı seçim eski kimlikte kalır. Bu modül (a) eski/yeni katalogdan taşıma kayıtlarını
// üretir, (b) istemcinin kullanacağı saf çözümleyiciyi tanımlar (tek, idempotent, döngüsüz), (c) onaysız çapa değişimini yakalar.
// Hiçbir vakit saati, kota, eşleştirme (D26) veya karantina kuralına dokunmaz; yalnız kimlik haritası.
import fs from "node:fs/promises";
import path from "node:path";

export const TASIMA_SURUM = 1;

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

/**
 * İstemci çözümleyici (saf; Android/iOS aynı kuralı uygular). Girdi: kayıtlı seçim {vakitIlceId, ad}, tasima.json (gecisler sırası + kayitlar)
 * ve istemcinin uyguladığı geçişler `uygulanan` (dizi). Her geçiş seçime EN ÇOK BİR KEZ uygulanır ve uygulandı diye kaydedilir; böylece
 * aynı ad+eski kimlikli başka bir yerleşimin kaydı, taşınmış seçimi ikinci kez kaydırmaz (idempotans, zincir güvenliği).
 * Çıktı: {vakitIlceId, uygulanan, durum}; durum "ayni" | "tasindi" | "belirsiz" (aynı eski kimlik+ad birden çok farklı yeni kimlik → ZORLA EŞLEŞTİRME YOK,
 * seçim kalır, geçiş işaretlenir). Yeni kurulum/yeni seçimde istemci `uygulanan`ı tasima.gecisler ile doldurur.
 */
export function tasimaCoz(tasima, secim, uygulanan = []) {
  const adNorm = (s) => String(s ?? "").normalize("NFC").trim().toLocaleLowerCase("tr");
  const yapildi = new Set(uygulanan);
  let id = secim.vakitIlceId, durum = "ayni";
  for (const gecis of tasima.gecisler ?? []) {
    if (yapildi.has(gecis)) continue;
    yapildi.add(gecis);
    const hedefler = new Set(tasima.kayitlar.filter((k) => k.gecis === gecis && k.eski === id && adNorm(k.ad) === adNorm(secim.ad)).map((k) => k.yeni));
    if (hedefler.size === 1) { [id] = hedefler; durum = "tasindi"; }
    else if (hedefler.size > 1) { durum = "belirsiz"; }
  }
  return { vakitIlceId: id, uygulanan: [...yapildi], durum };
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

/** Defter denetimi: her çapa farkı onaylı bir geçişte (eskiGeonameId=taban, yeniGeonameId=şimdi) yer almalı; onay kaydı Dogan/tarih içermeli. */
export function gecisDefteriDogrula(defter, capalar, taban, tasima = null) {
  const hatalar = [];
  const ids = new Set();
  for (const g of defter.gecisler ?? []) {
    if (ids.has(g.gecisId)) hatalar.push(`tekrarlanan gecisId ${g.gecisId}`);
    ids.add(g.gecisId);
    if (!g.onay?.veren || !/^\d{4}-\d{2}-\d{2}$/.test(g.onay?.tarih ?? "")) hatalar.push(`onay kaydı eksik ${g.gecisId}`);
  }
  const onayli = new Map();
  for (const g of defter.gecisler ?? []) for (const d of g.degisiklikler ?? []) onayli.set(`${d.vakitIlceId}:${d.eskiGeonameId}:${d.yeniGeonameId}`, g.gecisId);
  for (const f of capaFarklari(capalar, taban)) if (!onayli.has(`${f.vakitIlceId}:${f.taban}:${f.simdi}`)) hatalar.push(`onaysız çapa değişimi ${f.vakitIlceId}: ${f.taban}→${f.simdi}`);
  if (tasima) for (const k of tasima.kayitlar ?? []) if (!ids.has(k.gecis)) hatalar.push(`taşıma kaydı defterde yok: ${k.gecis}`);
  return hatalar;
}

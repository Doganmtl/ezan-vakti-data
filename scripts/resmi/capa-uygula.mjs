// Onaylı çapa değişikliklerini yayınlı kataloğa UYGULAR (çevrimdışı; ağ yok). Önce capaEtkisi kapısı (baseline 0 fark, kayıp 0) geçmelidir;
// sonra ad sözlüğüne `ayni-ad` kayıtları eklenir, etkilenen ülkelerin şehir dosyaları ve meta (çapalar, istatistik, toplam, sözlük sayısı) güncellenir
// ve gerçek yayın kapısı (resmiKatalogDogrula) çalıştırılır. Dönüş: yazılan dosyalar ve özet. dryRun=true ise hiçbir şey yazılmaz.
import fs from "node:fs/promises";
import path from "node:path";
import { capaEtkisi } from "./capa-etki.mjs";
import { resmiKatalogDogrula } from "./yurtdisi-resmi-esle-motor.mjs";
import { diyanetYerelOku, AD_SOZLUGU } from "../yurtdisi-resmi-esle.mjs";

const oku = async (p) => JSON.parse(await fs.readFile(p, "utf8"));
const yaz = (p, v) => fs.writeFile(p, JSON.stringify(v) + "\n");
const SAYAC = ["capalananSozluk", "capalananIkincil", "capalananTolerans", "dogrudan", "yakinKonum", "eslesmeyen"];

/** degisiklikler: [{ vakitIlceId, yeniGeonameId, not }]. */
export async function capaUygula(repo, degisiklikler, { dryRun = false } = {}) {
  const R = path.join(repo, "docs/v1/yurtdisi/resmi");
  const meta = await oku(path.join(R, "meta.json")), ulkeler = await oku(path.join(R, "ulkeler.json")), sehirler = {}, eyaletler = {};
  for (const u of ulkeler) { sehirler[u.id] = await oku(path.join(R, `sehirler/${u.id}.json`)); eyaletler[u.id] = await oku(path.join(R, `eyaletler/${u.id}.json`)); }
  const etki = capaEtkisi({ meta, ulkeler, sehirler, eyaletler }, degisiklikler, { cikti: true });
  if (!etki.kapi) throw Error(`çapa etkisi kapısı kapalı: gecerli=${etki.gecerli} kayip=${etki.toplu?.kayip} eksik=${etki.toplu?.eksik?.length}`);
  const yeniSehirler = etki.yeniSehirler, yeniCapalar = etki.yeniCapalar;

  // Komşu düşürme kümesi değişmemeli (meta.komsuDusurulenler elle güncellenmez)
  const dusen = (s) => Object.values(s).flat().filter((x) => x.sebep === "kendi-diyanet-kaydi-capasiz").map((x) => x.id).sort().join();
  if (dusen(sehirler) !== dusen(yeniSehirler)) throw Error("komşu-düşürülen küme değişiyor; bu araç onu güncellemez (durduruldu)");

  const m2 = JSON.parse(JSON.stringify(meta));
  m2.capalar = yeniCapalar;
  const degisenUlkeler = ulkeler.filter((u) => JSON.stringify(yeniSehirler[u.id]) !== JSON.stringify(sehirler[u.id]) || degisiklikler.some((d) => yeniCapalar.find((c) => c.vakitIlceId === d.vakitIlceId)?.countryId === u.id));
  for (const u of degisenUlkeler) {
    const st = m2.istatistikler.find((i) => i.countryId === u.id), ss = yeniSehirler[u.id], once = { ...st };
    Object.assign(st, {
      capalananSozluk: m2.capalar.filter((c) => c.countryId === u.id && c.capaYontemi.startsWith("sozluk-")).length,
      capalananIkincil: m2.capalar.filter((c) => c.countryId === u.id && c.capaKaynagi === "cities500").length,
      capalananTolerans: m2.capalar.filter((c) => c.countryId === u.id && c.eslemeSeviyesi === 6).length,
      dogrudan: ss.filter((s) => s.eslemeYontemi === "dogrudan").length, yakinKonum: ss.filter((s) => s.eslemeYontemi === "yakin-konum").length, eslesmeyen: ss.filter((s) => !s.eslesti).length,
      maksMesafeKm: Math.max(0, ...ss.filter((s) => s.eslesti).map((s) => s.mesafeKm)),
    });
    for (const k of SAYAC) m2.toplam[k] += st[k] - once[k];
  }
  // Sözlük
  const sozP = path.join(repo, AD_SOZLUGU), soz = await oku(sozP);
  const eklenen = [];
  for (const d of degisiklikler) {
    const c = meta.capalar.find((x) => x.vakitIlceId === d.vakitIlceId);
    if (soz.capa.some((x) => x.iso2 === c.iso2 && x.diyanet === c.diyanetAd)) throw Error(`sözlükte zaten var: ${c.iso2} ${c.diyanetAd}`);
    const girdi = { iso2: c.iso2, diyanet: c.diyanetAd, geonameId: d.yeniGeonameId, tur: "ayni-ad", not: d.not };
    soz.capa.push(girdi); eklenen.push(girdi);
  }
  m2.kaynaklar.adSozlugu.capa = soz.capa.length;

  // Gerçek yayın kapısı (sözlük dosyası yazılmadan önce: yalnız katalog + Diyanet yerel verisi)
  const yerel = await diyanetYerelOku(repo);
  const dogrula = resmiKatalogDogrula({ ulkeler, eyaletler, sehirler: { ...sehirler, ...yeniSehirler }, meta: m2 }, yerel.diyanetVerisi);
  const yazilan = [];
  if (!dryRun) {
    await fs.writeFile(sozP, JSON.stringify(soz, null, 1) + "\n"); yazilan.push(AD_SOZLUGU);
    await yaz(path.join(R, "meta.json"), m2); yazilan.push("docs/v1/yurtdisi/resmi/meta.json");
    for (const u of degisenUlkeler) { await yaz(path.join(R, `sehirler/${u.id}.json`), yeniSehirler[u.id]); yazilan.push(`docs/v1/yurtdisi/resmi/sehirler/${u.id}.json`); }
  }
  return { etki: { toplu: etki.toplu, baseline: etki.baseline }, degisenUlkeler: degisenUlkeler.map((u) => u.iso2), eklenenSozluk: eklenen, kapi: dogrula, yazilan };
}

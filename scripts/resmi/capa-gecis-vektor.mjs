// Ortak test vektörleri (sunucu + Android + iOS): referans durum makinesi tasimaCoz ve vakitAdresleri çıktıları.
import fs from "node:fs/promises";
import { tasimaCoz, vakitAdresleri } from "./capa-gecis.mjs";

export async function vektorUret(repo) {
  const tasima = JSON.parse(await fs.readFile(`${repo}/docs/v1/yurtdisi/resmi/tasima.json`, "utf8"));
  const g = tasima.gecisler[0];
  const durumlar = {
    tamam: { yerelKatalogImza: tasima.katalogImza, dosya: "var" },
    "dosya-yok": { yerelKatalogImza: tasima.katalogImza, dosya: "yok" },
    "katalog-eski": { yerelKatalogImza: "eski-imza", dosya: "var" },
    "katalog-yok": { yerelKatalogImza: null, dosya: "var" },
  };
  const ctxOf = (c) => ({ yerelKatalogImza: c.yerelKatalogImza, dosyaVar: () => c.dosya === "var" });
  const vaka = [];
  const secimler = [
    (k) => ({ ad: "damga-onceki", secim: { vakitIlceId: k.eski, ad: k.ad, katalogImza: g.onceki } }),
    (k) => ({ ad: "damga-sonraki", secim: { vakitIlceId: k.yeni, ad: k.ad, katalogImza: g.sonraki } }),
    (k) => ({ ad: "imzasiz", secim: { vakitIlceId: k.eski, ad: k.ad } }),
    (k) => ({ ad: "tanimayan-damga", secim: { vakitIlceId: k.eski, ad: k.ad, katalogImza: "bilinmeyen" } }),
  ];
  for (const k of tasima.kayitlar) for (const mk of secimler) for (const [dAd, c] of Object.entries(durumlar)) {
    const { ad, secim } = mk(k);
    const r = tasimaCoz(tasima, secim, [], ctxOf(c));
    vaka.push({ ad: `${k.u}:${k.g}:${ad}:${dAd}`, secim, uygulanan: [], ctx: c, beklenen: { vakitIlceId: r.vakitIlceId, durum: r.durum, uygulanan: r.uygulanan } });
  }
  // ikinci koşu (idempotans): uygulanan listesiyle aynı girdi değişmez
  for (const k of tasima.kayitlar.filter((x) => x.yeni !== x.eski).slice(0, 30)) {
    const r = tasimaCoz(tasima, { vakitIlceId: k.eski, ad: k.ad, katalogImza: g.onceki }, [], ctxOf(durumlar.tamam));
    const r2 = tasimaCoz(tasima, { vakitIlceId: r.vakitIlceId, ad: k.ad, katalogImza: g.onceki }, r.uygulanan, ctxOf(durumlar.tamam));
    vaka.push({ ad: `${k.u}:${k.g}:ikinci-kosu`, secim: { vakitIlceId: r.vakitIlceId, ad: k.ad, katalogImza: g.onceki }, uygulanan: r.uygulanan, ctx: durumlar.tamam, beklenen: { vakitIlceId: r2.vakitIlceId, durum: r2.durum, uygulanan: r2.uygulanan } });
  }
  // Kalıcı yerleşim kimliği (g,u) ile taşıma: ad yok sayılır; adaşlar ayrışır.
  const gVaka = [];
  for (const k of tasima.kayitlar) for (const [dAd, c] of Object.entries(durumlar)) {
    const secim = { vakitIlceId: k.eski, ad: "ADI-YOK-SAYILIR", g: k.g, u: k.u, katalogImza: g.onceki };
    const r = tasimaCoz(tasima, secim, [], ctxOf(c));
    gVaka.push({ ad: `${k.u}:${k.g}:g:${dAd}`, secim, uygulanan: [], ctx: c, beklenen: { vakitIlceId: r.vakitIlceId, durum: r.durum, uygulanan: r.uygulanan } });
  }
  // İmzasız eski kayıt: yayından önce/sonra yapıldığı bilinen seçimlerle (yayinTarihi doldurulmuş tasima kopyası)
  const yayinli = structuredClone(tasima); yayinli.gecisler[0].yayinTarihi = "2027-01-05T00:00:00Z";
  const imzasiz = [];
  for (const k of tasima.kayitlar.filter((x) => x.takas)) for (const zaman of [undefined, "2026-12-01T00:00:00Z", "2027-01-06T00:00:00Z"]) {
    const secim = { vakitIlceId: k.eski, ad: k.ad, ...(zaman ? { secimZamani: zaman } : {}) };
    const r = tasimaCoz(yayinli, secim, [], ctxOf(durumlar.tamam));
    imzasiz.push({ ad: `${k.u}:${k.g}:imzasiz:${zaman ?? "zamansiz"}`, secim, uygulanan: [], ctx: durumlar.tamam, beklenen: { vakitIlceId: r.vakitIlceId, durum: r.durum, uygulanan: r.uygulanan } });
  }
  // Adres seçimi: anlam × Yol A (gece yarısı geçişli) × katalog imzası
  const adres = [];
  const idler = [...new Set([...tasima.anlamlar.map((a) => a.vakitIlceId), 15787, 99999])];
  for (const id of idler) for (const imza of [tasima.katalogImza, "eski-imza", null]) for (const yaGecisli of [false, true]) adres.push({ vakitIlceId: id, yerelKatalogImza: imza, yaGecisli, beklenen: vakitAdresleri(tasima, id, { yerelKatalogImza: imza, yaGecisli }) });
  // Çok sürümlü anlam (aynı kimlikte birden çok anlam değişimi): her katalog sürümü kendi tarihsel adresine gider.
  const coklu = structuredClone(tasima);
  const a0 = coklu.anlamlar[0];
  coklu.gecisler.push({ id: "sentetik-2", tur: "capa", onceki: coklu.katalogImza, sonraki: "sentetik-imza-2", yayinTarihi: null });
  coklu.katalogImza = "sentetik-imza-2";
  coklu.anlamlar.push({ ...a0, gecis: "sentetik-2", sira: 2, anlam: "ffffffffffff", adres: `yurtdisi/vakitler-anlam/${a0.vakitIlceId}-ffffffffffff.json`, eskiAdres: a0.adres, eskiDurum: "yok", eskiDosyaImza: null });
  const cokluAdres = [];
  for (const imza of [null, "eski-imza", tasima.gecisler[0].onceki, tasima.katalogImza, "sentetik-imza-2"]) cokluAdres.push({ vakitIlceId: a0.vakitIlceId, yerelKatalogImza: imza, beklenen: vakitAdresleri(coklu, a0.vakitIlceId, { yerelKatalogImza: imza }) });
  return { surum: 3, aciklama: "capa-gecis.mjs referans durum makinesi çıktıları; ctx.dosya var|yok = hedef vakit dosyası yayında mı; imzasizTasima yayinTarihi 2027-01-05 olan taşıma kopyasını kullanır", tasima, imzasizTasima: yayinli, cokluSurumTasima: coklu, cokluSurumAdres: cokluAdres, taşıma: vaka, gKimlikli: gVaka, imzasiz, adres };
}

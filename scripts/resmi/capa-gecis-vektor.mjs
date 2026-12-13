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
  const adres = [];
  const idler = [...new Set([...tasima.anlamlar.map((a) => a.vakitIlceId), 15787, 99999])];
  for (const id of idler) for (const imza of [tasima.katalogImza, "eski-imza", null]) adres.push({ vakitIlceId: id, yerelKatalogImza: imza, beklenen: vakitAdresleri(tasima, id, { yerelKatalogImza: imza }) });
  return { surum: 1, aciklama: "capa-gecis.mjs referans durum makinesi çıktıları; ctx.dosya var|yok = hedef vakit dosyası yayında mı", tasima, taşıma: vaka, adres };
}

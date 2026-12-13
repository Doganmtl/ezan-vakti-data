import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tasimaCoz, vakitAdresleri } from "../scripts/resmi/capa-gecis.mjs";
import { vektorUret } from "../scripts/resmi/capa-gecis-vektor.mjs";

const v = JSON.parse(fs.readFileSync(new URL("./vektorler/capa-gecis.json", import.meta.url), "utf8"));

test("ortak vektör dosyası güncel katalog/taşımadan üretilenle birebir aynı", async () => {
  const taze = await vektorUret(new URL("..", import.meta.url).pathname);
  assert.deepEqual(JSON.parse(JSON.stringify(taze)), v);
});

test("tüm taşıma vektörleri referans çözümleyiciyle geçer", () => {
  for (const c of v.taşıma) {
    const r = tasimaCoz(v.tasima, c.secim, c.uygulanan, { yerelKatalogImza: c.ctx.yerelKatalogImza, dosyaVar: () => c.ctx.dosya === "var" });
    assert.deepEqual({ vakitIlceId: r.vakitIlceId, durum: r.durum, uygulanan: r.uygulanan }, c.beklenen, c.ad);
  }
  assert.ok(v.taşıma.length > 1000);
});

test("GeoNames kimlikli ve imzasız eski kayıt vektörleri referansla geçer", () => {
  const calis = (tasima, c) => tasimaCoz(tasima, c.secim, c.uygulanan, { yerelKatalogImza: c.ctx.yerelKatalogImza, dosyaVar: () => c.ctx.dosya === "var" });
  for (const c of v.gKimlikli) { const r = calis(v.tasima, c); assert.deepEqual({ vakitIlceId: r.vakitIlceId, durum: r.durum, uygulanan: r.uygulanan }, c.beklenen, c.ad); }
  for (const c of v.imzasiz) { const r = calis(v.imzasizTasima, c); assert.deepEqual({ vakitIlceId: r.vakitIlceId, durum: r.durum, uygulanan: r.uygulanan }, c.beklenen, c.ad); }
  const bah = v.gKimlikli.filter((c) => c.ad.endsWith(":g:tamam") && c.secim.vakitIlceId === 15786);
  assert.ok(bah.some((c) => c.beklenen.vakitIlceId === 15787) && bah.some((c) => c.beklenen.vakitIlceId === 15786), "aynı adlı iki yerleşim g ile ayrışır");
  assert.ok(v.imzasiz.some((c) => c.ad.includes("2026-12-01") && c.beklenen.durum === "uygulandi") && v.imzasiz.some((c) => c.ad.includes("zamansiz") && c.beklenen.durum === "belirsiz"));
});

test("adres vektörleri: anlam × Yol A × katalog imzası", () => {
  for (const c of v.adres) assert.deepEqual(vakitAdresleri(v.tasima, c.vakitIlceId, { yerelKatalogImza: c.yerelKatalogImza, yaGecisli: c.yaGecisli }), c.beklenen);
  const anlamId = v.tasima.anlamlar[0].vakitIlceId;
  const yy = v.adres.find((c) => c.vakitIlceId === anlamId && c.yaGecisli && c.yerelKatalogImza === v.tasima.katalogImza).beklenen;
  assert.equal(yy.yaz, v.tasima.anlamlar[0].adres, "anlam + gece yarısı geçişi: anlam adresi öncelikli");
  assert.deepEqual(yy.okuSirasi, [v.tasima.anlamlar[0].adres]);
  const ya = v.adres.find((c) => c.vakitIlceId === 15787 && c.yaGecisli).beklenen;
  assert.deepEqual([ya.yaz, ya.okuSirasi], ["yurtdisi/vakitler-ya/15787.json", ["yurtdisi/vakitler-ya/15787.json", "yurtdisi/vakitler/15787.json"]]);
});

test("çok sürümlü anlam: her katalog sürümü kendi tarihsel adresini okur, yaz her zaman en yeni", () => {
  const a0 = v.tasima.anlamlar[0], a1 = v.cokluSurumTasima.anlamlar.at(-1);
  for (const c of v.cokluSurumAdres) assert.deepEqual(vakitAdresleri(v.cokluSurumTasima, c.vakitIlceId, { yerelKatalogImza: c.yerelKatalogImza }), c.beklenen);
  const oku = (imza) => v.cokluSurumAdres.find((c) => c.yerelKatalogImza === imza).beklenen;
  assert.equal(oku(v.tasima.gecisler[0].onceki).oku, a0.eskiAdres, "ilk geçişten önceki katalog: eski adres");
  assert.equal(oku(v.tasima.katalogImza).oku, a0.adres, "birinci sürüm kataloğu: birinci anlam adresi");
  assert.equal(oku("sentetik-imza-2").oku, a1.adres, "ikinci sürüm kataloğu: ikinci anlam adresi");
  for (const c of v.cokluSurumAdres) assert.equal(c.beklenen.yaz, a1.adres);
});

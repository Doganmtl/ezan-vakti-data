import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tasimaCoz, capaFarklari, gecisDefteriDogrula, tasimaKayitlari } from "../scripts/resmi/capa-gecis.mjs";

const oku = (p) => JSON.parse(fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8"));
const defter = oku("config/capa-gecis.json"), taban = oku("config/capa-taban.json");
const tasima = oku("docs/v1/yurtdisi/resmi/tasima.json"), meta = oku("docs/v1/yurtdisi/resmi/meta.json");

test("gerçek katalog: her çapa değişimi onaylı geçiş defterinde", () => {
  assert.deepEqual(gecisDefteriDogrula(defter, meta.capalar, taban, tasima), []);
  assert.equal(capaFarklari(meta.capalar, taban).length, 5);
});

test("onaysız çapa değişimi yakalanır; onay kaydı eksikse hata", () => {
  const c = structuredClone(meta.capalar); c.find((x) => x.vakitIlceId === 8573).geonameId = 1;
  assert.match(gecisDefteriDogrula(defter, c, taban).join("|"), /onaysız çapa değişimi 8573/);
  const d = structuredClone(defter); d.gecisler[0].onay = {};
  assert.match(gecisDefteriDogrula(d, meta.capalar, taban).join("|"), /onay kaydı eksik/);
});

test("her taşıma kaydı çözülür, tekrar çalıştırma değiştirmez, yeni kurulum dokunulmaz", () => {
  let belirsiz = 0;
  for (const k of tasima.kayitlar) {
    const r = tasimaCoz(tasima, { vakitIlceId: k.eski, ad: k.ad });
    const adas = tasima.kayitlar.some((x) => x.eski === k.eski && x.ad === k.ad && x.yeni !== k.yeni);
    if (adas) { assert.equal(r.durum, "belirsiz"); assert.equal(r.vakitIlceId, k.eski); belirsiz++; continue; }
    assert.equal(k.yeni === k.eski, false, "adaşsız kayıt taşınmalı");
    assert.equal(r.vakitIlceId, k.yeni); assert.equal(r.durum, "tasindi");
    const r2 = tasimaCoz(tasima, { vakitIlceId: r.vakitIlceId, ad: k.ad }, r.uygulanan);
    assert.equal(r2.vakitIlceId, k.yeni); assert.equal(r2.durum, "ayni");
    const yeniKurulum = tasimaCoz(tasima, { vakitIlceId: k.eski, ad: k.ad }, tasima.gecisler);
    assert.equal(yeniKurulum.vakitIlceId, k.eski);
  }
  assert.ok(belirsiz >= 2, "Bahawalnagar adaşları belirsiz kalmalı");
  const b = tasima.kayitlar.filter((k) => k.ad === "Bahawalnagar");
  assert.ok(b.some((k) => k.eski === 15786 && k.yeni === 15786), "kalan adaş kaydı");
});

test("aynı ad+eski kimlik: iki yerleşim → belirsiz, seçim kalır; zincir iki geçişte", () => {
  const t = { gecisler: ["a", "b"], kayitlar: [
    { g: 1, u: 1, ad: "X", eski: 1, yeni: 2, gecis: "a" }, { g: 2, u: 1, ad: "X", eski: 1, yeni: 5, gecis: "a" },
    { g: 3, u: 1, ad: "Y", eski: 1, yeni: 2, gecis: "a" }, { g: 3, u: 1, ad: "Y", eski: 2, yeni: 3, gecis: "b" }] };
  assert.equal(tasimaCoz(t, { vakitIlceId: 1, ad: "x" }).durum, "belirsiz");
  assert.equal(tasimaCoz(t, { vakitIlceId: 1, ad: "x" }).vakitIlceId, 1);
  const r = tasimaCoz(t, { vakitIlceId: 1, ad: "Y" });
  assert.deepEqual([r.vakitIlceId, r.durum], [3, "tasindi"]);
  assert.deepEqual(tasimaCoz(t, { vakitIlceId: 3, ad: "Y" }, r.uygulanan).vakitIlceId, 3);
  assert.deepEqual(tasimaCoz({ gecisler: [], kayitlar: [] }, { vakitIlceId: 9, ad: "Y" }), { vakitIlceId: 9, uygulanan: [], durum: "ayni" });
});

test("yerleşim kaybı taşıma üretimini durdurur", () => {
  const e = new Map([["1:5", { ad: "A", vakitIlceId: 1 }]]);
  assert.throws(() => tasimaKayitlari(e, new Map(), "deneme-1"), /yerleşim kaybı/);
});

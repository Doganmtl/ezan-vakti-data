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

test("adres vektörleri", () => {
  for (const c of v.adres) assert.deepEqual(vakitAdresleri(v.tasima, c.vakitIlceId, { yerelKatalogImza: c.yerelKatalogImza }), c.beklenen);
});

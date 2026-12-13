// Çapa değişikliği etkisi: yayınlı katalog (docs/v1/yurtdisi/resmi) yalnız main'de bulunur; yoksa test atlanır.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { capaEtkisi } from "../scripts/resmi/capa-etki.mjs";

const R = new URL("../docs/v1/yurtdisi/resmi/", import.meta.url);
const var_ = fs.existsSync(new URL("meta.json", R));
test("gerçek katalog: baseline 0 fark; 5 net çapa toplu paketi yerleşim kaybı vermez; Allende (Valle Hermoso) kapıyı kapatır", { skip: !var_ && "yayınlı katalog bu dalda yok (main'de çalışır)" }, () => {
  const oku = (p) => JSON.parse(fs.readFileSync(new URL(p, R), "utf8"));
  const meta = oku("meta.json"), ulkeler = oku("ulkeler.json"), sehirler = {}, eyaletler = {};
  for (const u of ulkeler) { sehirler[u.id] = oku(`sehirler/${u.id}.json`); eyaletler[u.id] = oku(`eyaletler/${u.id}.json`); }
  const kat = { meta, ulkeler, sehirler, eyaletler };
  const bes = [[12558, 1793743], [12473, 1809023], [13070, 3024643], [14101, 2656397], [15787, 1166548]].map(([vakitIlceId, yeniGeonameId]) => ({ vakitIlceId, yeniGeonameId }));
  const r = capaEtkisi(kat, bes);
  assert.equal(r.gecerli, true); assert.equal(r.baseline.fark, 0);
  assert.equal(r.toplu.kayip, 0); assert.equal(r.kapi, true);
  const a = capaEtkisi(kat, [...bes, { vakitIlceId: 15365, yeniGeonameId: 4018761 }]);
  assert.equal(a.kapi, false); assert.equal(a.toplu.kayip, 1);
});

import "./yardimci/ag-koruma.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { metaOlustur } from "../scripts/resmi/meta.mjs";

const durum = (basarili, bekleyen) => ({ basarili, yedek: [], kisaKapsam: [], tukenmis: [], eksik: [], bilinenEksik: [], planliBekleyen: bekleyen });
const yillik = { uc: "DateRange", guncelleme: "2026-11-28T01:00:00Z", guncellenenIlce: 869, durum: durum(869, []), dilim: null };
const aylik = { uc: "Monthly", guncelleme: "2026-11-29T03:23:00Z", guncellenenIlce: 30, durum: durum(30, Array.from({ length: 839 }, (_, i) => i + 31)), dilim: { boyut: 30, secilen: 30, mod: "Monthly" }, sozlesme2: { dogrulandi: [1, 2], duzeltildi: [3], yenidenCek: [3] }, resmiIstek: { calisma: 32 } };

test("Monthly 30/839 preserves legacy DateRange 869/0 and its own verification summary", () => {
  const once = structuredClone(yillik), yeni = structuredClone(aylik);
  const m = metaOlustur(yillik, aylik);
  assert.equal(m.guncellenenIlce, 869);
  assert.deepEqual(m.durum, yillik.durum);
  assert.equal(m.monthlyDogrulama.guncellenenIlce, 30);
  assert.deepEqual(m.monthlyDogrulama.durum, aylik.durum);
  assert.deepEqual(m.monthlyDogrulama.sozlesme2, aylik.sozlesme2);
  assert.deepEqual(m.dilim, aylik.dilim);
  assert.equal(m.guncelleme, aylik.guncelleme);
  assert.deepEqual(yillik, once); assert.deepEqual(aylik, yeni);
});

test("repeated Monthly runs preserve partial DateRange stats; next DateRange preserves Monthly history", () => {
  const dr = { ...yillik, guncellenenIlce: 100, durum: durum(100, [101, 102]) };
  let m = metaOlustur(null, dr);
  m = metaOlustur(m, aylik);
  m = metaOlustur(m, { ...aylik, guncellenenIlce: 20, durum: durum(20, [21]) });
  assert.equal(m.guncellenenIlce, 100); assert.deepEqual(m.durum, dr.durum);
  assert.equal(m.monthlyDogrulama.durum.basarili, 20);
  const sonraki = metaOlustur(m, yillik);
  assert.equal(sonraki.guncellenenIlce, 869);
  assert.deepEqual(sonraki.monthlyDogrulama, m.monthlyDogrulama);
});

test("Monthly without a DateRange snapshot and mirror output retain existing counters", () => {
  for (const eski of [null, { uc: "ayna" }]) {
    const m = metaOlustur(eski, aylik);
    assert.deepEqual(m.durum, aylik.durum); assert.equal(m.dateRange, undefined);
  }
  const ayna = { uc: undefined, guncellenenIlce: 868 };
  assert.deepEqual(metaOlustur(yillik, ayna), ayna);
});

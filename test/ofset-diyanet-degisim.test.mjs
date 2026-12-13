// D29 denetimi (13 Ara 2026): ofsetDuzelt Diyanet'in verdiği saatleri değiştiriyor mu? Ağ yok, dosya sistemi yalnız okuma.
// Bu dosya KARAR beklerken yazıldı: "karar" testleri (todo) altın kuralın istediği davranışı anlatır ve BUGÜN BAŞARISIZ olur.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as O from "../scripts/resmi/yurtdisi-ofset.mjs";
import { isoTarih } from "../scripts/v1-dogrulama.mjs";

const WAW = { lat: 50.26, lon: 19.46, tz: "Europe/Warsaw" }; // Diyanet tabanı UTC+1 (kış), yazın yerel saat +2
const SAK = { lat: 46.96, lon: 142.73, tz: "Asia/Sakhalin" }; // Diyanet tabanı UTC+10, tzdata +11
const kisa = (iso) => iso.split("-").reverse().join(".");
function ham(iso, konum, taban) {
  const ogle = Math.round(O.gunesOglesiUtcDk(iso, konum.lon) + 5 + taban);
  return { t: kisa(iso), v: ["04:00", "06:00", O.saatDk(ogle), "16:00", "19:00", "20:30"] };
}
const dk = (g) => g.v.map(O.dkSaat);

test("fark 0 (kış günü, Diyanet tabanı = yerel saat): altı vaktin altısı da bire bir aynı kalır", () => {
  const g = ham("2027-01-15", WAW, 60);
  const { gunler } = O.ofsetDuzelt([g], WAW, isoTarih);
  assert.deepEqual(gunler[0].v, g.v);
  assert.equal(gunler[0].o, 60);
});

test("karakterizasyon (BUGÜNKÜ davranış): yaz günü altı vaktin hepsi tam +60 dk kaydırılır ve o=120 yazılır", () => {
  const g = ham("2027-07-15", WAW, 60);
  const { gunler, iz } = O.ofsetDuzelt([g], WAW, isoTarih);
  assert.deepEqual(dk(gunler[0]).map((x, i) => x - O.dkSaat(g.v[i])), [60, 60, 60, 60, 60, 60]);
  assert.equal(gunler[0].o, 120);
  assert.deepEqual(iz.kaydirma, { 60: 1 }); // iz kaydı: "kaydırma uygulandı"
});

test("karakterizasyon (BUGÜNKÜ davranış): tzdata Diyanet'ten farklı ofset gösteriyorsa (Sahalin) kaydırma TÜM günlere yazılır", () => {
  const g = ham("2027-01-15", SAK, 600);
  const { gunler, iz } = O.ofsetDuzelt([g], SAK, isoTarih);
  assert.deepEqual(dk(gunler[0]).map((x, i) => x - O.dkSaat(g.v[i])), [60, 60, 60, 60, 60, 60]);
  assert.deepEqual(iz.hamOfset, { 600: 1 });
});

// KARAR testleri: altın kural ("kaydırılmaz") yazıldığı gibi uygulanırsa beklenen davranış. Bugün başarısız; todo olarak işaretli.
test("KARAR: kaydırma gerektiren veri değiştirilerek yayımlanmaz (Sahalin kış günü)", { todo: "Dogan kararı bekleniyor (D29)" }, () => {
  const g = ham("2027-01-15", SAK, 600);
  let sonuc = null;
  try { sonuc = O.ofsetDuzelt([g], SAK, isoTarih).gunler[0]; } catch { /* reddedilirse (karantina) kabul */ }
  if (sonuc) assert.deepEqual(sonuc.v, g.v, "Diyanet'in verdiği saatler değişmeden yazılmalı");
});

test("KARAR: yayındaki dosyalarda Diyanet saatini her günde ±60 dk kaydıran dosya yok", { todo: "Dogan kararı bekleniyor (D29)" }, () => {
  const dir = "docs/v1/yurtdisi/vakitler/", sabit = [];
  for (const f of fs.readdirSync(dir)) {
    const k = JSON.parse(fs.readFileSync(dir + f, "utf8")).kaynak?.ofset?.kaydirma;
    const anahtar = Object.keys(k ?? {});
    if (anahtar.length === 1 && anahtar[0] !== "0") sabit.push(f);
  }
  assert.deepEqual(sabit, [], `${sabit.length} dosya her günde kaydırılmış`);
});

// Katman 0 karantina tanısı: kapalı şema, 400 bayt, saat sızıntısı yok, tutarlılık, fail-safe, eski meta uyumu. Ağ yok.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as M from "../scripts/resmi/yurtdisi-vakit-motor.mjs";
import * as O from "../scripts/resmi/yurtdisi-ofset.mjs";
import { taniUret, taniDogrula, TANI_BAYT_SINIRI } from "../scripts/resmi/yurtdisi-tani.mjs";

const SOZ = JSON.parse(fs.readFileSync("config/awqat-sozlesme.json", "utf8"));
const ST = { lat: 59.32938, lon: 18.06871, tz: "Europe/Stockholm" };
const SAAT = /\d{1,2}:\d{2}/;
const gunIso = (i) => new Date(Date.UTC(2027, 0, 10 + i)).toISOString().slice(0, 10);
/** Sentetik DateRange: taban ofset sabit (varsayılan 60 = Stockholm kışı). bozuk(i, x) satırı değiştirir. */
function ham({ taban = 60, n = 365, bozuk = () => {}, id = 7 } = {}) {
  const a = [];
  for (let i = 0; i < n; i++) {
    const d = gunIso(i), og = Math.round(O.gunesOglesiUtcDk(d, ST.lon) + 5 + taban), s = O.saatDk;
    const x = { cityId: id, gregorianDateShort: d.split("-").reverse().join("."), gregorianDateLongIso8601: `${d}T00:00:00+03:00`,
      fajr: s(og - 390), sunrise: s(og - 300), dhuhr: s(og), asr: s(og + 180), maghrib: s(og + 330), isha: s(og + 420) };
    bozuk(i, x); a.push(x);
  }
  return a;
}
const uret = (h, o = {}) => taniUret(h, SOZ, { resmiId: 7, konum: ST, ...o });

test("gece yarısı kesin: izinli kaydırma sonrası aralık dışı gün var; şema geçerli, ≤400 bayt, saat deseni yok", () => {
  const t = uret(ham({ bozuk: (i, x) => { if (i === 100) x.isha = "23:30"; } }));
  assert.equal(t.n, "kesin"); assert.equal(t.e, 1); assert.deepEqual(t.f, { h: 60, i: 60, d: 0, u: 0 });
  assert.ok(Buffer.byteLength(JSON.stringify(t)) <= TANI_BAYT_SINIRI);
  assert.ok(!SAAT.test(JSON.stringify(t)));
  assert.equal(t.s, null); assert.equal(t.k, 1); assert.equal(t.g, 365); assert.equal(t.t, 365);
});

test("sıra ihlali TEK BAŞINA gece yarısını kesinleştirmez: yatsı ters → yalnız 'olasi'; yatsı dışı ihlal → 'yok'", () => {
  const t = uret(ham({ bozuk: (i, x) => { if (i === 5) x.isha = "00:20"; } }));
  assert.equal(t.n, "olasi"); assert.deepEqual(t.s, { i: 5, k: 5, y: "T" }); assert.equal(t.e, 0);
  const t2 = uret(ham({ bozuk: (i, x) => { if (i === 3) x.asr = x.sunrise; } }));
  assert.equal(t2.n, "yok"); assert.equal(t2.s.k, 3); assert.equal(t2.s.y, "T");
  const t3 = uret(ham({ bozuk: (i, x) => { if (i === 2) x.isha = x.maghrib; } }));
  assert.equal(t3.s.y, "E"); assert.equal(t3.n, "yok");
});

test("biçim sınıfları: 24:xx → x, bozuk/boş → r; en kötü sınıf alan başına tutulur; saat içermez", () => {
  const t = uret(ham({ bozuk: (i, x) => { if (i === 1) x.isha = "24:20"; if (i === 2) x.fajr = "5:10"; if (i === 3) x.dhuhr = ""; } }));
  assert.equal(t.b[0], "r"); assert.equal(t.b[2], "r"); assert.equal(t.b[5], "x"); assert.ok(!SAAT.test(JSON.stringify(t)));
});

test("ham ofset ↔ kaydırma tutarlılığı: d = i − h; izinli değilse u null (Elista benzeri +120 fark)", () => {
  const ok = uret(ham({ taban: 60 })).f; assert.equal(ok.d, ok.i - ok.h); assert.equal(ok.u, ok.d);
  const kayik = uret(ham({ taban: -60 })).f; // Stockholm kışı +60; ham −60 → d = +120
  assert.equal(kayik.d, kayik.i - kayik.h); assert.equal(kayik.d, 120); assert.equal(kayik.u, null);
  assert.throws(() => taniDogrula({ ...uret(ham()), f: { h: 60, i: 60, d: 15, u: 15 } }), /f\.d/);
  assert.throws(() => taniDogrula({ ...uret(ham()), f: { h: 60, i: 120, d: 60, u: null } }), /kaydırma/);
});

test("kapalı şema: bilinmeyen anahtar, serbest metin, saat deseni, kanıtsız kesin, 400 bayt aşımı → red", () => {
  const t = uret(ham());
  assert.deepEqual(taniDogrula(t), t);
  assert.throws(() => taniDogrula({ ...t, x: 1 }), /anahtar/);
  assert.throws(() => taniDogrula({ ...t, b: "ooo ok" }), /b/);
  assert.throws(() => taniDogrula({ ...t, b: "oooo:o" }), /b/);
  assert.throws(() => taniDogrula({ ...t, n: "kesin", e: 0 }), /kanıtsız/);
  assert.throws(() => taniDogrula({ ...t, n: "olasi" }), /olasi/);
  assert.throws(() => taniDogrula({ ...t, n: "yok", e: 2 }), /e>0/);
  assert.throws(() => taniDogrula({ ...t, s: { i: 1, k: 5, y: "T", z: "serbest metin" } }), /s/);
  assert.throws(() => taniDogrula({ ...t, a: Array(5).fill([-1440, 1440]), f: null, k: null, g: 400, t: 400, s: { i: 399, k: 5, y: "T" }, e: 400, n: "kesin", extra: "x".repeat(400) }), /anahtar|bayt/);
  assert.throws(() => taniDogrula("metin"), /nesne/);
  assert.throws(() => taniDogrula(null), /nesne/);
});

test("fail-safe: üretim hatası null döner (asla fırlatmaz); bozuk girdiler karantinayı etkilemez", () => {
  assert.equal(taniUret(null, SOZ, {}), null);
  assert.equal(taniUret([], undefined, {}), null);
  const bomba = new Proxy([], { get() { throw Error("bomba"); }, has() { throw Error("bomba"); } });
  assert.doesNotThrow(() => taniUret(bomba, SOZ, { resmiId: 1, konum: ST }));
  assert.equal(taniUret(bomba, SOZ, { resmiId: 1, konum: ST }), null);
  // Geçersiz tani → kayda eklenmez, çekirdek alanlar aynen.
  const cekirdek = { id: 5, kod: "GECE_YARISI", ilkRed: "2027-01-10", sonRed: "2027-01-10", deneme: 1, sonrakiDeneme: "2027-02-09" };
  assert.deepEqual(M.karantinayaAl(undefined, { id: 5, kod: "GECE_YARISI", bugun: "2027-01-10", tani: { v: 1, ham: "serbest" } }), cekirdek);
  assert.deepEqual(M.karantinayaAl(undefined, { id: 5, kod: "GECE_YARISI", bugun: "2027-01-10", tani: null }), cekirdek);
  const k = M.karantinayaAl(undefined, { id: 5, kod: "GECE_YARISI", bugun: "2027-01-10", tani: uret(ham()) });
  assert.deepEqual({ ...k, tani: undefined }, { ...cekirdek, tani: undefined });
  // Eski tanı yeni redde taşınmaz; süre merdiveni değişmez.
  const k2 = M.karantinayaAl(k, { id: 5, kod: "GECE_YARISI", bugun: "2027-02-09" });
  assert.equal(k2.tani, undefined); assert.equal(k2.deneme, 2); assert.equal(k2.sonrakiDeneme, "2027-05-10"); assert.equal(k2.ilkRed, "2027-01-10");
});

test("geriye uyumluluk: tani'sız karantina/meta geçerli; bozuk tani fail-closed; ağ çağrısı yok", () => {
  const eski = [{ id: 1, kod: "TABAN", ilkRed: "2026-12-05", sonRed: "2026-12-05", deneme: 1, sonrakiDeneme: "2027-01-04" }];
  assert.doesNotThrow(() => M.karantinaDogrula(eski));
  const yeni = [{ ...eski[0], tani: uret(ham()) }];
  assert.doesNotThrow(() => M.karantinaDogrula(yeni));
  assert.throws(() => M.karantinaDogrula([{ ...eski[0], tani: { v: 1 } }]), /tani/);
  assert.throws(() => M.karantinaDogrula([{ ...eski[0], tani: "ham json" }]), /tani/);
  const onceki = globalThis.fetch; let cagri = 0; globalThis.fetch = () => { cagri++; throw Error("ağ yasak"); };
  try { uret(ham()); } finally { globalThis.fetch = onceki; }
  assert.equal(cagri, 0);
  // Gerçek yayınlanmış meta (tani'sız 80 kayıt) hâlâ geçerli.
  const meta = JSON.parse(fs.readFileSync("docs/v1/yurtdisi/vakit-meta.json", "utf8"));
  assert.doesNotThrow(() => M.vakitMetaDogrula(meta));
});

test("kimlik tutarsızlığı k=0; kimlik yoksa k=null", () => {
  assert.equal(uret(ham({ id: 99 })).k, 0);
  assert.equal(uret(ham({ bozuk: (i, x) => { delete x.cityId; } })).k, null);
});

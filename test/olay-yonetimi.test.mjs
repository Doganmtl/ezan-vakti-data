import "./yardimci/ag-koruma.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import * as O from "../scripts/resmi/olay-yonetimi.mjs";
import * as D from "../scripts/resmi/olay-defteri.mjs";
import * as I from "../scripts/resmi/olay-isle.mjs";
import * as M from "../scripts/resmi/yayin-manifest.mjs";
import * as B from "../scripts/resmi/defter-birlestir.mjs";
import { prosedurSec, PROSEDURLER } from "../scripts/resmi/cozum-prosedurleri.mjs";

const KOK = path.resolve(import.meta.dirname, "..");
function betikKur(repo) {
  const src = path.join(KOK, "scripts"), dst = path.join(repo, "scripts");
  if (process.platform === "win32") fs.cpSync(src, dst, { recursive: true });
  else fs.symlinkSync(src, dst);
}
const tmp = () => fsp.mkdtemp(path.join(os.tmpdir(), "olay-test-"));
const sh = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const T0 = "2026-12-13T03:30:00.000Z", T1 = "2026-12-20T03:30:00.000Z";
const tutulanKayit = (ids = [9318, 9345]) => ({ surum: 1, olaylar: [], ilceler: Object.fromEntries(ids.map((id, i) => [id, { sonTespit: T0, sayi: 1, tarih: `2027-01-0${i + 2}`, vakit: 2, eski: "13:09", yeni: "13:10", azamiDakika: 1 }])) });
const kanit = (id, o = {}) => ({ id, sonuc: "esit", ilk: "2026-12-20", son: "2027-02-20", alindi: T1, calisma: "7", ...o });
const ok = (d) => Object.values(d.olaylar)[0];

// ---- yeniden açılma ve yanlış kapanış ----
test("yanlış kapanış engellenir: kanıtsız, doğrudan COZULDU, olayda olmayan konum", () => {
  const g = { aile: "X", imza: "y", anahtar: "1", zaman: T0, konumlar: [1, 2] };
  assert.throws(() => O.gozlemIsle(O.defterBos(), [{ ...g, durum: O.DURUM.COZULDU }]), /doğrudan verilemez/);
  const d = O.gozlemIsle(O.defterBos(), [g]);
  assert.throws(() => O.gozlemIsle(d, [{ ...g, tur: "kapanis", anahtar: "k", kanit: { tur: "?" } }]), /karşılaştırılabilir/);
  assert.throws(() => O.durumAyarla(d, ok(d).id, O.DURUM.COZULDU, { zaman: T0 }), /kanıtlı kapanış/);
  const d2 = O.gozlemIsle(d, [{ ...g, tur: "kapanis", anahtar: "k", konumlar: [99], kanit: { karsilastirilabilir: true, tur: "T" } }]);
  assert.deepEqual(ok(d2).cozulenKonumlar, []); assert.notEqual(ok(d2).durum, O.DURUM.COZULDU);
});
test("çözülmüş olay geri gelirse yeniden açılır; kayıt silinmez", () => {
  const g = { aile: "X", imza: "y", anahtar: "1", zaman: T0, konumlar: [1] };
  let d = O.gozlemIsle(O.defterBos(), [g, { ...g, tur: "kapanis", anahtar: "k", zaman: T1, kanit: { karsilastirilabilir: true, tur: "T", alindi: T1 } }]);
  assert.equal(ok(d).durum, O.DURUM.COZULDU);
  assert.equal(O.cozumOner(d, "X", "y").tur, "T");
  d = O.gozlemIsle(d, [{ ...g, anahtar: "2", zaman: "2026-12-25T00:00:00Z" }]);
  assert.equal(ok(d).durum, O.DURUM.ACIK); assert.equal(ok(d).yenidenAcilma, 1); assert.equal(ok(d).tekrar, 2); assert.equal(ok(d).cozumGecmisi.length, 1); assert.equal(O.cozumOner(d, "X", "y"), null);
});

// ---- kısmi doğrulama ----
test("kısmi doğrulama: kontrol edilmeyen, kapsam dışı, eski ve ortak-yok konum eşit kabul edilmez", () => {
  const k = tutulanKayit([9318, 9345, 9346, 9347]);
  const kanitlar = [kanit(9318), kanit(9345, { ilk: "2027-02-01", son: "2027-03-01" }), kanit(9346, { alindi: "2026-12-01T00:00:00Z" }), kanit(9347, { sonuc: "ortak-yok" })];
  const kap = O.esitlikKapanisi(k, kanitlar, T1);
  assert.deepEqual(kap.map((x) => x.konumlar[0]), [9318]);
  let d = O.gozlemIsle(O.defterBos(), O.monthlyTutulanGozlemleri(k));
  d = O.gozlemIsle(d, kap);
  assert.equal(ok(d).durum, O.DURUM.KONTROL_ALTINDA); assert.deepEqual(ok(d).cozulenKonumlar, [9318]);
  d = O.gozlemIsle(d, O.esitlikKapanisi(k, [kanit(9345), kanit(9346), kanit(9347)], T1));
  assert.equal(ok(d).durum, O.DURUM.COZULDU);
});

// ---- eşzamanlı kayıt yazımı ----
test("birleştirme: değişmeli, birleşmeli, idempotent; tekrar toplanır; kapanış/yeniden açma son zamana göre", () => {
  const base = O.gozlemIsle(O.defterBos(), O.monthlyTutulanGozlemleri(tutulanKayit([9318, 9345])));
  const a = O.gozlemIsle(base, O.esitlikKapanisi(tutulanKayit([9318, 9345]), [kanit(9318)], T1));
  const k3 = { ilceler: { 9400: { sonTespit: "2026-12-14T03:00:00Z", sayi: 1, tarih: "2027-01-04", vakit: 2, eski: "13:09", yeni: "13:10", azamiDakika: 1 } } };
  const b = O.gozlemIsle(base, O.monthlyTutulanGozlemleri(k3));
  const ab = D.birlestir(a, b), ba = D.birlestir(b, a);
  assert.deepEqual(ab, ba);
  assert.deepEqual(D.birlestir(ab, ab), ab);
  assert.deepEqual(D.birlestir(D.birlestir(a, b), base), D.birlestir(a, D.birlestir(b, base)));
  assert.equal(ok(ab).tekrar, ok(base).tekrar + 1);
  assert.deepEqual(ok(ab).cozulenKonumlar, [9318]);
  const yeniden = O.gozlemIsle(base, [{ ...O.monthlyTutulanGozlemleri(tutulanKayit([9318]))[0], anahtar: "yeni", zaman: "2026-12-30T00:00:00Z" }]);
  assert.deepEqual(ok(D.birlestir(a, yeniden)).cozulenKonumlar, []);
});

// ---- yarım kalan işlem, bozuk defter, şema ----
test("yarım kalan yazım (artık .tmp) mevcut defteri bozmaz; yazım atomik ve geri okumalı", async () => {
  const dir = await tmp(), f = path.join(dir, "olaylar.json");
  const d = O.gozlemIsle(O.defterBos(), O.monthlyTutulanGozlemleri(tutulanKayit()));
  await D.defterYaz(f, d);
  await fsp.writeFile(`${f}.99999.tmp`, '{"surum":2,"olaylar":{"yarim');
  const r = await D.defterOku(f);
  assert.equal(r.durum, "ok"); assert.deepEqual(r.defter, d);
  await assert.rejects(D.defterYaz(f, { surum: 1, olaylar: {} }), /güncel şema/);
});
test("bozuk / eksik / yeni şemalı defter sessizce sıfırlanmaz ve üzerine yazılmaz", async () => {
  const dir = await tmp(), f = path.join(dir, "olaylar.json"), kur = path.join(dir, "kurulum.json");
  const env = { OLAY_DEFTERI: f, OLAY_KURULUM: kur, OLAY_ZAMAN: T1, AWQAT_TUTULAN_DEFTERI: path.join(dir, "t.json") };
  await fsp.writeFile(env.AWQAT_TUTULAN_DEFTERI, JSON.stringify(tutulanKayit()));
  for (const [icerik, durum] of [["{bozuk", "bozuk"], [JSON.stringify({ surum: 2, olaylar: { x: { id: "y" } } }), "bozuk"], [JSON.stringify({ surum: 9, olaylar: {} }), "yeni-surum"]]) {
    await fsp.writeFile(f, icerik);
    const r = await I.calistir(env);
    assert.equal(r.durum, durum); assert.equal(await fsp.readFile(f, "utf8"), icerik);
  }
  await fsp.rm(f); await fsp.writeFile(kur, "{}");
  const r = await I.calistir(env);
  assert.equal(r.durum, "eksik"); assert.equal(fs.existsSync(f), false);
  await fsp.rm(kur); const r2 = await I.calistir(env);
  assert.equal(r2.durum, "ok"); assert.ok(fs.existsSync(f) && fs.existsSync(kur));
});
test("geriye dönük şema: surum 1 göç eder, kayıp yok; güncel sürüm değişmez", async () => {
  const dir = await tmp(), f = path.join(dir, "o.json");
  const eski = { surum: 1, olaylar: { "O-1": { id: "O-1", aile: "A", imza: "i", durum: "COZULDU", ilkGorulme: T0, sonGorulme: T1, tekrar: 3, konumlar: [1, 2], anahtarlar: ["a"], cozum: { tur: "T", dogrulandi: true } } } };
  await fsp.writeFile(f, JSON.stringify(eski));
  const r = await D.defterOku(f);
  assert.equal(r.durum, "ok"); assert.equal(r.defter.surum, O.OLAY_SURUM);
  const o = r.defter.olaylar["O-1"];
  assert.deepEqual([o.tekrar, o.konumlar, o.durum, o.cozulenKonumlar, o.cozum.tur], [3, [1, 2], "COZULDU", [1, 2], "T"]);
  assert.deepEqual(D.goc(r.defter), r.defter);
});

// ---- mükerrer workflow, kota bulunamaması ----
test("mükerrer workflow: aynı girdiyle iki koşu aynı defteri üretir; kota bilgisi yokken kapanış etkilenmez", async () => {
  const dir = await tmp(), f = path.join(dir, "olaylar.json");
  const p = (n) => path.join(dir, n);
  await fsp.writeFile(p("t.json"), JSON.stringify(tutulanKayit([9318])));
  await fsp.writeFile(p("k.json"), JSON.stringify({ kanitlar: [kanit(9318)] }));
  const env = { OLAY_DEFTERI: f, OLAY_KURULUM: p("kur.json"), AWQAT_TUTULAN_DEFTERI: p("t.json"), KARSILASTIRMA_OZET: p("k.json"), KOTA_DURUM: p("yok-kota.json"), OLAY_ZAMAN: T1, GITHUB_RUN_ID: "5" };
  const r1 = await I.calistir(env); const s1 = await fsp.readFile(f, "utf8");
  const r2 = await I.calistir(env); const s2 = await fsp.readFile(f, "utf8");
  assert.equal(s1, s2);
  assert.match(r1.markdown, /bilinmiyor/);
  assert.equal(ok(JSON.parse(s1)).durum, O.DURUM.COZULDU);
  const r3 = await I.calistir({}); assert.equal(r3.atlandi, true);
  assert.ok(r2.ozet.olay >= 1);
});

// ---- Prosedür kütüphanesi (yalnız Türkiye) ----
test("prosedür kütüphanesi: yalnız Türkiye prosedürleri; bilinmeyen kök neden için politika üretmez; önkoşul/güven aranır", () => {
  assert.deepEqual(PROSEDURLER.map((p) => p.id), ["DAKIKA_ESITLIK_BEKLE", "YAYIN_MANIFEST_KURTAR"]);
  assert.ok(PROSEDURLER.every((p) => p.id && p.yetki && p.onkosullar.length && p.dogrulama && p.tekrarSiniri && p.basarisizlik && typeof p.uygulanir === "function"));
  assert.equal(prosedurSec({ aile: "YENI_SORUN", imza: "x" }, { guven: "yuksek", onkosullarTamam: true }).sebep, "bilinmeyen-kok-neden");
  assert.equal(prosedurSec({ aile: "DAKIKA_SAPMASI", imza: "x" }, { guven: "dusuk", onkosullarTamam: true }).sebep, "dusuk-guven");
  assert.equal(prosedurSec({ aile: "DAKIKA_SAPMASI", imza: "x" }, { guven: "orta", onkosullarTamam: false }).sebep, "onkosul-eksik");
  assert.equal(prosedurSec({ aile: "DAKIKA_SAPMASI", imza: "x" }, { guven: "orta", onkosullarTamam: true }).prosedur.id, "DAKIKA_ESITLIK_BEKLE");
});

// ---- Yayın bütünlüğü + kurtarma: Türkiye (prayer kapsamı) gerçek git depolarıyla ----
async function depo() {
  const dir = await tmp(), uzak = path.join(dir, "uzak.git"), a = path.join(dir, "kosu"), b = path.join(dir, "baska");
  sh(dir, "init", "-q", "--bare", "-b", "main", uzak);
  sh(dir, "clone", "-q", uzak, a);
  sh(a, "config", "user.name", "t"); sh(a, "config", "user.email", "t@t");
  const w = (c, y, icerik) => { fs.mkdirSync(path.dirname(path.join(c, y)), { recursive: true }); fs.writeFileSync(path.join(c, y), typeof icerik === "string" ? icerik : JSON.stringify(icerik)); };
  const dosya = (g, extra = {}) => ({ guncelleme: g, gecerlilik: { ilk: "2026-12-04", son: "2027-12-03" }, surum: "x", ...extra });
  w(a, "docs/v1/vakitler/9206.json", dosya("2026-12-05T00:00:00Z")); w(a, "docs/v1/vakitler/9541.json", dosya("2026-12-05T00:00:00Z"));
  w(a, "docs/v1/meta.json", { ilSayisi: 81, ilceSayisi: 2 });
  sh(a, "add", "-A"); sh(a, "commit", "-q", "-m", "taban"); sh(a, "push", "-q", "origin", "HEAD:refs/heads/main");
  sh(dir, "clone", "-q", uzak, b); sh(b, "config", "user.name", "t"); sh(b, "config", "user.email", "t@t");
  const pushB = (m) => { sh(b, "add", "-A"); sh(b, "commit", "-q", "-m", m); sh(b, "push", "-q", "origin", "HEAD:refs/heads/main"); };
  return { dir, uzak, a, b, w, dosya, pushB };
}
const anaOkuci = (cwd) => ({ anaOku: (y) => { try { return execFileSync("git", ["show", `origin/main:${y}`], { cwd, stdio: ["ignore", "pipe", "ignore"] }); } catch { return null; } },
  anaListele: (d) => sh(cwd, "ls-tree", "-r", "--name-only", "origin/main", "--", d).split("\n").filter(Boolean), dosyaDogrula: async () => {} });
const shaOf = (cwd) => (y) => { const x = anaOkuci(cwd).anaOku(y); return x ? M.sha256(x) : null; };
const yeniVakit = async (kurulum) => { const r = await depo(); r.w(r.a, "docs/v1/vakitler/9146.json", r.dosya("2026-12-13T00:00:00Z")); r.w(r.a, "docs/v1/meta.json", { ilSayisi: 81, ilceSayisi: 3, guncelleme: "2026-12-13T00:00:00Z" }); kurulum?.(r); return r; };

test("yayın kaybı: manifest main'deki eksik/farklı dosyayı ve temiz yayını doğru ayırır", async () => {
  const { a } = await yeniVakit();
  const m = M.manifestUret({ kind: "prayer", cwd: a, calisma: "9" });
  assert.deepEqual(m.dosyalar.map((f) => f.yol), ["docs/v1/meta.json", "docs/v1/vakitler/9146.json"]);
  assert.equal(m.dosyalar[1].taban, null); assert.ok(m.dosyalar[0].taban);
  sh(a, "fetch", "-q", "origin");
  const d0 = await M.manifestDogrula(m, anaOkuci(a));
  assert.equal(d0.sorunVar, true); assert.deepEqual(d0.kayip, ["docs/v1/vakitler/9146.json"]); assert.deepEqual(d0.farkli, ["docs/v1/meta.json"]);
  sh(a, "add", "-A"); sh(a, "commit", "-q", "-m", "yayin"); sh(a, "push", "-q", "origin", "HEAD:refs/heads/main"); sh(a, "fetch", "-q", "origin");
  const d1 = await M.manifestDogrula(m, anaOkuci(a));
  assert.deepEqual([d1.sorunVar, d1.ok.length], [false, 2]);
});

test("kısmi yayın + kurtarma: eksik dosya güncel main ÜZERİNE eklenir, başka yayın ezilmez; ikinci kurtarma değişiklik üretmez", async () => {
  const { a, b, w, dosya, pushB, uzak } = await yeniVakit();
  w(a, "docs/v1/vakitler/9147.json", dosya("2026-12-13T00:00:00Z")); w(a, "docs/v1/meta.json", { ilSayisi: 81, ilceSayisi: 4, guncelleme: "2026-12-13T00:00:00Z" });
  const m = M.manifestUret({ kind: "prayer", cwd: a });
  w(b, "docs/v1/gunluk.json", { x: 1 }); w(b, "docs/v1/vakitler/9146.json", dosya("2026-12-13T00:00:00Z")); pushB("kismi+gunluk");
  const r = await M.kurtar({ manifest: m, kaynakDizin: a, cwd: a, dogrula: async () => {}, dosyaDogrula: async () => {}, env: {} });
  assert.equal(r.uygulandi, true);
  sh(a, "fetch", "-q", "origin");
  assert.equal((await M.manifestDogrula(m, anaOkuci(a))).sorunVar, false);
  assert.ok(anaOkuci(a).anaOku("docs/v1/gunluk.json"), "araya giren kapsam dışı yayın korunmalı");
  assert.equal(sh(uzak, "log", "--oneline", "main").trim().split("\n").length, 3);
  const r2 = await M.kurtar({ manifest: m, kaynakDizin: a, cwd: a, dogrula: async () => {}, dosyaDogrula: async () => {}, env: {} });
  assert.equal(r2.uygulandi, false); assert.equal(sh(uzak, "log", "--oneline", "main").trim().split("\n").length, 3);
});

// AUT-001
test("AUT-001: plan ile worktree arasında gelen eşzamanlı yayın → plan YENİ main üzerinde baştan hesaplanır, eski plan uygulanmaz", async () => {
  const { a, b, w, pushB } = await yeniVakit();
  const m = M.manifestUret({ kind: "prayer", cwd: a });
  const gorulen = [];
  const r = await M.kurtar({ manifest: m, kaynakDizin: a, cwd: a, dogrula: async () => {}, dosyaDogrula: async () => {}, env: {},
    oncesi: async ({ deneme, plan }) => { gorulen.push([deneme, plan.karar]); if (deneme === 1) { w(b, "docs/v1/meta.json", { ilSayisi: 81, baska: "koşu" }); pushB("arada-meta"); } } });
  assert.deepEqual(gorulen, [[1, "uygula"]]);
  assert.equal(r.uygulandi, false); assert.equal(r.sebep, "iptal"); assert.equal(r.deneme, 2);
  sh(a, "fetch", "-q", "origin");
  assert.deepEqual(JSON.parse(anaOkuci(a).anaOku("docs/v1/meta.json")), { ilSayisi: 81, baska: "koşu" });
  assert.equal(anaOkuci(a).anaOku("docs/v1/vakitler/9146.json"), null);
});
test("AUT-001: plandan sonra kapsam DIŞI yayın gelirse plan yeniden hesaplanır ve yeni main üzerine uygulanır", async () => {
  const { a, b, w, pushB } = await yeniVakit();
  const m = M.manifestUret({ kind: "prayer", cwd: a });
  let sayi = 0;
  const r = await M.kurtar({ manifest: m, kaynakDizin: a, cwd: a, dogrula: async () => {}, dosyaDogrula: async () => {}, env: {}, oncesi: async () => { if (++sayi === 1) { w(b, "docs/v1/gunluk.json", { y: 2 }); pushB("kapsam-disi"); } } });
  assert.equal(r.uygulandi, true); assert.equal(r.deneme, 2);
  sh(a, "fetch", "-q", "origin"); assert.ok(anaOkuci(a).anaOku("docs/v1/gunluk.json"));
  assert.equal((await M.manifestDogrula(m, anaOkuci(a))).sorunVar, false);
});

// AUT-002 / AUT-009
test("AUT-002: kaynak dosya manifestle uyuşmuyorsa ya da manifest şeması bozuksa kurtarma yapılmaz", async () => {
  const { a, w, dosya, uzak } = await yeniVakit();
  const m = M.manifestUret({ kind: "prayer", cwd: a });
  const once = sh(uzak, "rev-parse", "main");
  w(a, "docs/v1/vakitler/9146.json", dosya("2026-12-13T00:00:00Z", { oynanmis: true }));
  await assert.rejects(M.kurtar({ manifest: m, kaynakDizin: a, cwd: a, dogrula: async () => {}, env: {} }), /kaynak bütünlüğü/);
  for (const boz of [{ ...m, surum: 9 }, { ...m, kind: "daily" }, { ...m, kind: "yurtdisi-vakit" }, { ...m, calisma: "" }, { ...m, tabanCommit: "xyz" }, { ...m, dosyalar: [{ ...m.dosyalar[0], yol: "docs/v1/vakitler/../../../x.json" }] },
    { ...m, dosyalar: [{ ...m.dosyalar[0], yol: "docs/v1/baska.json" }] }, { ...m, dosyalar: [{ ...m.dosyalar[0], sha256: "abc" }] }, { ...m, dosyalar: [m.dosyalar[0], m.dosyalar[0]] },
    { ...m, dosyalar: [{ ...m.dosyalar[1], id: 99 }] }]) assert.throws(() => M.manifestSemaDogrula(boz));
  assert.equal(sh(uzak, "rev-parse", "main"), once);
});
test("AUT-009: manifest kapsamı publish-data.sh kapsamıyla birebir (il/ilçe katalogları dahil)", () => {
  const sc = fs.readFileSync(path.join(KOK, "scripts/publish-data.sh"), "utf8");
  assert.deepEqual(Object.keys(M.KAPSAM), ["prayer"]);
  for (const kind of Object.keys(M.KAPSAM)) {
    const satir = new RegExp(`\\s${kind}\\) scope=\\(([^)]*)\\)`).exec(sc)[1].trim().split(/\s+/).sort();
    const k = M.KAPSAM[kind];
    assert.deepEqual([...k.dizinler, ...k.dosyalar].sort(), satir, `${kind} kapsamı ayrıştı`);
  }
  assert.ok(M.yolKapsamda("prayer", "docs/v1/ilceler/34.json") && M.yolKapsamda("prayer", "docs/v1/iller.json"));
  assert.ok(!M.yolKapsamda("prayer", "docs/v1/gunluk.json") && !M.yolKapsamda("prayer", "docs/v1/vakitler/../x.json") && !M.yolKapsamda("prayer", "/etc/passwd"));
});

// AUT-006
test("AUT-006: daha yeni guncelleme tek başına yetmez; tam doğrulamadan geçen main sürümü sorun sayılmaz, geçmeyen 'farklı' olur ve ezilmez", async () => {
  const { a, b, w, dosya, pushB } = await depo();
  w(a, "docs/v1/vakitler/9206.json", dosya("2026-12-13T00:00:00Z", { surum: "bizim" })); w(a, "docs/v1/meta.json", { ilSayisi: 81, k: 1 });
  const m = M.manifestUret({ kind: "prayer", cwd: a });
  w(b, "docs/v1/vakitler/9206.json", dosya("2026-12-14T00:00:00Z", { surum: "baskasi" })); pushB("yeni"); sh(a, "fetch", "-q", "origin");
  const gecen = await M.manifestDogrula(m, { ...anaOkuci(a), dosyaDogrula: async () => {} });
  assert.deepEqual(gecen.mainYeni, ["docs/v1/vakitler/9206.json"]);
  const gecmeyen = await M.manifestDogrula(m, { ...anaOkuci(a), dosyaDogrula: async () => { throw new Error("sözleşme 2 değil"); } });
  assert.deepEqual([gecmeyen.mainYeni, gecmeyen.farkli.includes("docs/v1/vakitler/9206.json"), gecmeyen.yeniSurumRed.length], [[], true, 1]);
  const varsayilan = await M.manifestDogrula(m, { ...anaOkuci(a), dosyaDogrula: undefined });
  assert.deepEqual(varsayilan.mainYeni, []);
  const plan = M.kurtarmaKarari(m, gecmeyen, shaOf(a));
  assert.equal(plan.karar, "iptal");
});

test("non-fast-forward yarışı ve bağlantı kesintisi: push reddedilirse hata, main'e dokunulmaz, worktree temiz", async () => {
  const { a, b, w, dir, pushB } = await yeniVakit();
  const m = M.manifestUret({ kind: "prayer", cwd: a });
  await assert.rejects(M.kurtar({ manifest: m, kaynakDizin: a, cwd: a, env: {}, dosyaDogrula: async () => {}, dogrula: async () => { w(b, "docs/v1/x.json", { y: 1 }); pushB("arada"); } }));
  assert.equal(sh(a, "worktree", "list").trim().split("\n").length, 1, "geçici worktree temizlenmeli");
  sh(a, "remote", "set-url", "origin", path.join(dir, "yok.git"));
  await assert.rejects(M.kurtar({ manifest: m, kaynakDizin: a, cwd: a, env: {}, dosyaDogrula: async () => {}, dogrula: async () => {} }));
});

// AUT-003
test("AUT-003: GitHub koruması tek yerde ve publish-data.sh ile aynı kuralları uygular (ayrışma testi)", async () => {
  const tabloOrtam = [
    ["geçerli", { GITHUB_ACTIONS: "true", GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: "schedule", GITHUB_RUN_ATTEMPT: "1" }, true, null],
    ["dispatch", { GITHUB_ACTIONS: "true", GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_RUN_ATTEMPT: "1" }, true, null],
    ["ref", { GITHUB_ACTIONS: "true", GITHUB_REF: "refs/heads/x", GITHUB_EVENT_NAME: "schedule", GITHUB_RUN_ATTEMPT: "1" }, false, /DATA_PUBLISH: invalid ref/],
    ["olay", { GITHUB_ACTIONS: "true", GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: "push", GITHUB_RUN_ATTEMPT: "1" }, false, /DATA_PUBLISH: invalid event/],
    ["rerun", { GITHUB_ACTIONS: "true", GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: "schedule", GITHUB_RUN_ATTEMPT: "2" }, true, null],
    ["invalid attempt", { GITHUB_ACTIONS: "true", GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: "schedule", GITHUB_RUN_ATTEMPT: "0" }, false, /DATA_PUBLISH: invalid run attempt/],
  ];
  const { a } = await depo();
  betikKur(a);
  const head = sh(a, "rev-parse", "HEAD").trim();
  for (const [ad, env, izin, beklenenHata] of tabloOrtam) {
    assert.equal(M.eylemKorumasi({ ...env, GITHUB_SHA: head }, { tabanCommit: head }) === null, izin, `node koruması: ${ad}`);
    const r = spawnSync("bash", [path.join(KOK, "scripts/publish-data.sh"), "prayer"], { cwd: a, env: { ...process.env, ...env, GITHUB_SHA: head }, encoding: "utf8" });
    assert.equal(r.error, undefined, `publish-data.sh çalıştırılamadı (${ad}): ${r.error?.code ?? r.error}`);
    if (izin) {
      assert.equal(r.status, 0, `publish-data.sh izin vermeliydi (${ad}): ${r.stderr}`);
      assert.match(r.stdout ?? "", /DATA_PUBLISH: no changes/);
    } else {
      assert.equal(r.status, 1, `publish-data.sh reddetmeliydi (${ad})`);
      assert.match(r.stderr ?? "", beklenenHata, `beklenen ret mesajı (${ad}): ${r.stderr}`);
    }
  }
  assert.equal(M.eylemKorumasi({ ...tabloOrtam[0][1], GITHUB_SHA: "b".repeat(40) }, { tabanCommit: head }), "event SHA mismatch");
});
test("AUT-003: yayın sonucu sınıflaması: yalnız teknik hata kurtarma yetkisi verir", () => {
  const S = M.yayinSonucuSinifla;
  assert.equal(S("success", ""), "basarili");
  assert.equal(S("failure", "DATA_PUBLISH: stale checkout; refusing to publish"), "guvenlik");
  assert.equal(S("failure", "DATA_PUBLISH: invalid ref"), "guvenlik");
  assert.equal(S("failure", "Error: unexpected staged path"), "guvenlik");
  assert.equal(S("failure", "Error: identity set changed"), "guvenlik");
  assert.equal(S("failure", "To github.com:x\n ! [rejected]        HEAD -> main (fetch first)\nerror: failed to push some refs"), "teknik");
  assert.equal(S("failure", "fatal: unable to access 'https://github.com/': Could not resolve host"), "teknik");
  assert.equal(S("failure", "bilinmeyen çıktı"), "belirsiz");
  assert.equal(S("cancelled", "x"), "belirsiz");
  assert.equal(S("failure", "DATA_PUBLISH: main advanced\nDATA_PUBLISH: stale checkout; refusing to publish\n ! [rejected]"), "guvenlik");
});
test("AUT-003: CLI — güvenlik/belirsiz sınıfında main'e hiçbir şey yazılmaz; teknik sınıfta deneme kaydedilir", async () => {
  for (const [sinif, beklenenYazim] of [["guvenlik", false], ["belirsiz", false], ["basarili", false], ["teknik", true]]) {
    const { a, uzak, dir } = await yeniVakit();
    const m = M.manifestUret({ kind: "prayer", cwd: a }); const mf = path.join(dir, "m.json"); fs.writeFileSync(mf, JSON.stringify(m));
    betikKur(a);
    const once = sh(uzak, "rev-parse", "main");
    execFileSync("node", [path.join(KOK, "scripts/resmi/yayin-manifest.mjs"), "kurtar", "prayer", mf], { cwd: a, env: { ...process.env, YAYIN_SONUCU_SINIFI: sinif, YAYIN_SONUC: path.join(dir, "s.json"), OLAY_DEFTERI: path.join(dir, "o.json") }, stdio: "ignore" });
    const sonuc = JSON.parse(fs.readFileSync(path.join(dir, "s.json"), "utf8"));
    assert.equal(sonuc.sorunVar, true);
    assert.equal(sonuc.denetim, sinif === "teknik" ? "basarisiz" : "tamam");
    assert.equal(sh(uzak, "rev-parse", "main"), once, `${sinif}: main değişmemeli (sahte veri kapıdan geçemez)`);
    assert.equal(fs.existsSync(path.join(dir, "o.json")), beklenenYazim, `${sinif}: kurtarma denemesi kaydı`);
  }
});

// AUT-005
test("AUT-005: kurtarma girişiminden ÖNCE kalıcı defter denetlenir; INSAN_KARARI, tekrar sınırı ve bozuk defter fail-closed; deneme önceden kaydedilir", async () => {
  const dir = await tmp(), f = path.join(dir, "o.json"); const z = T1;
  let r = await M.kurtarmaOnKontrol({ dosya: f, kind: "prayer", calisma: "1", zaman: z }); assert.equal(r.izin, true);
  assert.deepEqual(ok((await D.defterOku(f)).defter).kurtarmaDenemeleri, ["1"]);
  assert.equal((await M.kurtarmaOnKontrol({ dosya: f, kind: "prayer", calisma: "1", zaman: z })).izin, false);
  assert.equal((await M.kurtarmaOnKontrol({ dosya: f, kind: "prayer", calisma: "2", zaman: z })).izin, true);
  r = await M.kurtarmaOnKontrol({ dosya: f, kind: "prayer", calisma: "3", zaman: z });
  assert.equal(r.izin, false);
  assert.equal(ok((await D.defterOku(f)).defter).durum, O.DURUM.INSAN_KARARI);
  r = await M.kurtarmaOnKontrol({ dosya: f, kind: "prayer", calisma: "4", zaman: z }); assert.match(r.sebep, /INSAN_KARARI|tekrar-siniri/);
  fs.writeFileSync(f, "{bozuk"); assert.equal((await M.kurtarmaOnKontrol({ dosya: f, kind: "prayer", calisma: "5", zaman: z })).izin, false); assert.equal(fs.readFileSync(f, "utf8"), "{bozuk");
  assert.equal((await M.kurtarmaOnKontrol({ dosya: undefined, kind: "prayer", calisma: "5", zaman: z })).izin, false);
});

// AUT-007
test("AUT-007: manifest/doğrulama/kurtarma denetim hataları AÇIK olay açar, başarılı gibi raporlanmaz; sonraki temiz denetim kapatır", async () => {
  const dir = await tmp(), p = (n) => path.join(dir, n);
  const env = { OLAY_DEFTERI: p("o.json"), OLAY_KURULUM: p("k.json"), OLAY_ZAMAN: T1, YAYIN_KIND: "prayer", YAYIN_ADIMI: "success", MANIFEST_ADIMI: "success", GITHUB_RUN_ID: "11" };
  let r = await I.calistir(env);
  assert.match(r.markdown, /DENETLENEMEDİ/); assert.match(r.markdown, /insan müdahalesi gerekir: EVET/);
  assert.equal(Object.values((await D.defterOku(p("o.json"))).defter.olaylar).find((o) => o.aile === "DENETIM_BASARISIZLIGI").durum, O.DURUM.ACIK);
  fs.writeFileSync(p("d.json"), JSON.stringify({ denetim: "basarisiz", sebep: "manifest bozuk" })); fs.writeFileSync(p("s.json"), JSON.stringify({ denetim: "basarisiz", sebep: "x" }));
  r = await I.calistir({ ...env, YAYIN_DOGRULAMA: p("d.json"), YAYIN_DOGRULAMA_SON: p("s.json"), GITHUB_RUN_ID: "12" }); assert.match(r.markdown, /manifest bozuk/);
  r = await I.calistir({ ...env, MANIFEST_ADIMI: "failure", YAYIN_DOGRULAMA: p("d.json"), YAYIN_DOGRULAMA_SON: p("s.json"), GITHUB_RUN_ID: "13" }); assert.match(r.markdown, /manifest adımı failure/);
  const temiz = { denetim: "tamam", sorunVar: false, beklenen: 3, ok: 3, kayip: [], farkli: [], bozuk: [], mainYeni: [], metaSorunu: null };
  fs.writeFileSync(p("d.json"), JSON.stringify(temiz)); fs.writeFileSync(p("s.json"), JSON.stringify(temiz));
  r = await I.calistir({ ...env, YAYIN_DOGRULAMA: p("d.json"), YAYIN_DOGRULAMA_SON: p("s.json"), GITHUB_RUN_ID: "14", OLAY_ZAMAN: "2026-12-21T00:00:00.000Z" });
  assert.match(r.markdown, /temiz/); assert.equal(Object.values((await D.defterOku(p("o.json"))).defter.olaylar).find((o) => o.aile === "DENETIM_BASARISIZLIGI").durum, O.DURUM.COZULDU);
  r = await I.calistir({ ...env, YAYIN_ADIMI: "skipped", GITHUB_RUN_ID: "15" }); assert.doesNotMatch(r.markdown, /DENETLENEMEDİ/);
});

// ---- kurtarma tekrar sınırı ----
test("kurtarma tekrar sınırı: deneme kurtarmadan önce yazılır; sınırdan sonra sorun sürerse olay INSAN_KARARI; temiz doğrulama kanıtlı kapanış üretir", () => {
  const sorun = { sorunVar: true, kayip: ["docs/v1/vakitler/9206.json"], farkli: [], beklenen: 1, ok: 0, metaSorunu: null, bozuk: [], mainYeni: [] };
  const id = O.olayId("YAYIN_SIZINTISI", "prayer");
  let d = O.defterBos();
  const calis = (n) => { d = I.isle({ defter: d, yayinDogrulama: sorun, sonDogrulama: sorun, kind: "prayer", calisma: n, zaman: `2026-12-1${n}T00:00:00Z` }).defter; };
  const dene = (n) => { const r = O.kurtarmaDenemesi(d.olaylar[id], n); d = { ...d, olaylar: { ...d.olaylar, [id]: r.olay } }; return r.izin; };
  calis(1); assert.equal(dene("1"), true); assert.equal(dene("1"), false);
  calis(1); assert.deepEqual(d.olaylar[id].kurtarmaDenemeleri, ["1"]); assert.equal(d.olaylar[id].tekrar, 1);
  calis(2); assert.notEqual(d.olaylar[id].durum, O.DURUM.INSAN_KARARI); assert.equal(dene("2"), true);
  calis(3); assert.equal(d.olaylar[id].durum, O.DURUM.INSAN_KARARI);
  assert.equal(dene("3"), false);
  const temiz = I.isle({ defter: O.defterBos(), yayinDogrulama: sorun, sonDogrulama: { sorunVar: false, beklenen: 1, ok: 1 }, kind: "prayer", calisma: "9", zaman: T1 }).defter;
  assert.equal(temiz.olaylar[id].durum, O.DURUM.COZULDU); assert.equal(temiz.olaylar[id].cozum.kanit.tur, "YAYIN_MANIFEST_ESIT");
  const belirsiz = I.isle({ defter: O.defterBos(), yayinDogrulama: sorun, sonDogrulama: { denetim: "basarisiz", sorunVar: false }, kind: "prayer", calisma: "9", zaman: T1 }).defter;
  assert.notEqual(belirsiz.olaylar[id].durum, O.DURUM.COZULDU);
});

// ---- defter-dali.sh: eşzamanlı yazım ----
const kotaD = (gun, ay, extra = {}) => ({ surum: 1, gun, sayac: { gun: {}, ay, yil: {} }, ...extra });
test("defter-dali.sh: push yarışında olaylar.json birleşir, sayaç kaybolmaz ya da çoğalmaz", async () => {
  const dir = await tmp(), uzak = path.join(dir, "uzak.git"), repo = path.join(dir, "repo"), baska = path.join(dir, "baska");
  sh(dir, "init", "-q", "--bare", "-b", "main", uzak);
  sh(dir, "clone", "-q", uzak, repo); sh(repo, "config", "user.name", "t"); sh(repo, "config", "user.email", "t@t");
  betikKur(repo);
  sh(repo, "commit", "-q", "--allow-empty", "-m", "i"); sh(repo, "push", "-q", "origin", "HEAD:refs/heads/main");
  sh(repo, "checkout", "-q", "--orphan", "kota-defteri");
  const http = (n) => ({ surum: 1, gun: "2026-12-14", toplam: n, calismalar: [{ calisma: "1", istek: n }] });
  fs.writeFileSync(path.join(repo, "awqat.json"), JSON.stringify(http(1)));
  fs.writeFileSync(path.join(repo, "awqat-kota.json"), JSON.stringify(kotaD("2026-12-14", {})));
  sh(repo, "add", "awqat.json", "awqat-kota.json"); sh(repo, "commit", "-q", "-m", "d"); sh(repo, "push", "-q", "origin", "HEAD:refs/heads/kota-defteri"); sh(repo, "checkout", "-q", "main");
  const env = { ...process.env, GITHUB_WORKFLOW: "t", GITHUB_RUN_ID: "1" };
  const bash = (cwd, ...a) => execFileSync("bash", [path.join(KOK, "scripts/defter-dali.sh"), ...a], { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  bash(repo, "al");
  fs.writeFileSync(path.join(repo, ".defter/awqat.json"), JSON.stringify(http(2)));
  await D.defterYaz(path.join(repo, ".defter/olaylar.json"), O.gozlemIsle(O.defterBos(), [{ aile: "A", imza: "yerel", anahtar: "1", zaman: T0, konumlar: [1] }]));
  sh(dir, "clone", "-q", "-b", "kota-defteri", uzak, baska); sh(baska, "config", "user.name", "t"); sh(baska, "config", "user.email", "t@t");
  await D.defterYaz(path.join(baska, "olaylar.json"), O.gozlemIsle(O.defterBos(), [{ aile: "B", imza: "uzak", anahtar: "1", zaman: T0, konumlar: [2] }]));
  sh(baska, "add", "olaylar.json"); sh(baska, "commit", "-q", "-m", "baska"); sh(baska, "push", "-q", "origin", "HEAD:refs/heads/kota-defteri");
  bash(repo, "kaydet");
  sh(baska, "pull", "-q", "origin", "kota-defteri");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(baska, "awqat.json"), "utf8")), http(2));
  const son = await D.defterOku(path.join(baska, "olaylar.json"));
  assert.equal(son.durum, "ok"); assert.deepEqual(Object.values(son.defter.olaylar).map((o) => o.aile).sort(), ["A", "B"]);
  fs.writeFileSync(path.join(repo, ".defter/awqat.json"), '{"n":3}\n');
  await D.defterYaz(path.join(repo, ".defter/olaylar.json"), O.gozlemIsle(son.defter, [{ aile: "C", imza: "yerel2", anahtar: "1", zaman: T0, konumlar: [3] }]));
  fs.writeFileSync(path.join(baska, "awqat.json"), '{"n":99}\n'); sh(baska, "add", "-A"); sh(baska, "commit", "-q", "-m", "sayac"); sh(baska, "push", "-q", "origin", "HEAD:refs/heads/kota-defteri");
  assert.throws(() => bash(repo, "kaydet"), (e) => e.code === undefined && e.status === 1 && /kota-guvenilmez|birle|reddedildi/i.test(`${e.stdout ?? ""}\n${e.stderr ?? ""}`));
  sh(baska, "pull", "-q", "origin", "kota-defteri");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(baska, "awqat.json"), "utf8")), { n: 99 });
  assert.equal(Object.keys((await D.defterOku(path.join(baska, "olaylar.json"))).defter.olaylar).length, 3);
});

// ---- AUT-004: kota/HTTP sayaçları eşzamanlı yazımda kaybolmaz, çoğalmaz, sessizce atılmaz ----
test("AUT-004: awqat.json çalışma kimliğine göre kayıpsız birleşir; rezerv gerçekle değişir; toplam yeniden hesaplanır; idempotent", () => {
  const c = (calisma, istek, rezerv) => ({ calisma, uc: "DateRange", istek, zaman: T0, ...(rezerv ? { rezerv: true } : {}) });
  const base = { surum: 1, gun: "2026-12-13", toplam: 1, calismalar: [c("1", 1)] };
  const ours = { ...base, toplam: 11, calismalar: [c("1", 1), c("2", 10)] }, remote = { ...base, toplam: 6, calismalar: [c("1", 1), c("3", 5), c("2", 40, true)] };
  const m = B.awqatBirlestir(base, ours, remote);
  assert.deepEqual(m.calismalar.map((x) => [x.calisma, x.istek, !!x.rezerv]).sort(), [["1", 1, false], ["2", 10, false], ["3", 5, false]]);
  assert.equal(m.toplam, 16);
  assert.deepEqual(B.awqatBirlestir(base, m, m), m);
  assert.throws(() => B.awqatBirlestir(base, { surum: 2 }, remote));
});
test("AUT-004: kota sayacı remote + (ours − base) farkıyla birleşir (ne kayıp ne çift sayım); dönem değişimi ve gerileme reddi", () => {
  const base = kotaD("2026-12-13", { "S|1": 5, S: 5 }), ours = kotaD("2026-12-13", { "S|1": 8, S: 8 }), remote = kotaD("2026-12-13", { "S|1": 6, "S|2": 1, S: 7 });
  const m = B.kotaBirlestir(base, ours, remote);
  assert.deepEqual(m.sayac.ay, { "S|1": 9, "S|2": 1, S: 10 });
  assert.deepEqual(B.kotaBirlestir(ours, ours, ours).sayac, ours.sayac);
  assert.throws(() => B.kotaBirlestir(ours, base, remote), /geriledi/);
  const yeniGun = B.kotaBirlestir(base, { ...kotaD("2026-12-14", { "S|1": 6, S: 6 }), sayac: { gun: { S: 1 }, ay: { "S|1": 6, S: 6 }, yil: {} } }, remote);
  assert.equal(yeniGun.gun, "2026-12-14"); assert.deepEqual(yeniGun.sayac.gun, { S: 1 }); assert.deepEqual(yeniGun.sayac.ay, { "S|1": 7, "S|2": 1, S: 8 });
  assert.throws(() => B.kotaBirlestir(base, { surum: 1, gun: "x" }, remote));
});
test("AUT-004: birlestir() — dokunulmayan taraf, bilinmeyen dosya ve bozuk içerik", () => {
  assert.equal(B.birlestir("awqat.json", '{"a":1}', '{"a":2}', '{"a":1}'), '{"a":2}');
  assert.equal(B.birlestir("awqat.json", '{"a":1}', '{"a":1}', '{"a":3}'), '{"a":3}');
  assert.throws(() => B.birlestir("awqat.json", "{}", '{"surum":1,"gun":"2026-12-13","calismalar":[]}', "{bozuk"));
  assert.throws(() => B.birlestir("bilinmeyen.json", "1", "2", "3"));
});
test("AUT-004: güvenle birleştirilemezse kota-guvenilmez.json yazılır, adım kırmızı biter ve sonraki 'al' yeni istek göndermeden durur; kota dosyası ezilmez", async () => {
  const dir = await tmp(), uzak = path.join(dir, "uzak.git"), repo = path.join(dir, "repo"), baska = path.join(dir, "baska");
  sh(dir, "init", "-q", "--bare", "-b", "main", uzak);
  sh(dir, "clone", "-q", uzak, repo); sh(repo, "config", "user.name", "t"); sh(repo, "config", "user.email", "t@t");
  betikKur(repo);
  sh(repo, "commit", "-q", "--allow-empty", "-m", "i"); sh(repo, "push", "-q", "origin", "HEAD:refs/heads/main");
  sh(repo, "checkout", "-q", "--orphan", "kota-defteri");
  const gecerliAwqat = { surum: 1, gun: "2026-12-13", toplam: 0, calismalar: [] };
  fs.writeFileSync(path.join(repo, "awqat.json"), JSON.stringify(gecerliAwqat)); fs.writeFileSync(path.join(repo, "awqat-kota.json"), JSON.stringify(kotaD("2026-12-13", { S: 1 })));
  sh(repo, "add", "awqat.json", "awqat-kota.json"); sh(repo, "commit", "-q", "-m", "d"); sh(repo, "push", "-q", "origin", "HEAD:refs/heads/kota-defteri"); sh(repo, "checkout", "-q", "main");
  const env = { ...process.env, GITHUB_WORKFLOW: "t", GITHUB_RUN_ID: "1" };
  const bash = (cwd, ...a) => execFileSync("bash", [path.join(KOK, "scripts/defter-dali.sh"), ...a], { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  bash(repo, "al");
  fs.writeFileSync(path.join(repo, ".defter/awqat-kota.json"), JSON.stringify(kotaD("2026-12-13", { S: 4 })));
  sh(dir, "clone", "-q", "-b", "kota-defteri", uzak, baska); sh(baska, "config", "user.name", "t"); sh(baska, "config", "user.email", "t@t");
  fs.writeFileSync(path.join(baska, "awqat.json"), "{bozuk");
  fs.writeFileSync(path.join(baska, "awqat-kota.json"), JSON.stringify(kotaD("2026-12-13", { S: 2 })));
  sh(baska, "add", "-A"); sh(baska, "commit", "-q", "-m", "uzak"); sh(baska, "push", "-q", "origin", "HEAD:refs/heads/kota-defteri");
  fs.writeFileSync(path.join(repo, ".defter/awqat.json"), JSON.stringify({ ...gecerliAwqat, toplam: 3, calismalar: [{ calisma: "1", uc: "DateRange", istek: 3, zaman: T0 }] }));
  assert.throws(() => bash(repo, "kaydet"), (e) => e.code === undefined && e.status === 1 && /kota-guvenilmez|birle|reddedildi/i.test(`${e.stdout ?? ""}\n${e.stderr ?? ""}`));
  sh(baska, "pull", "-q", "origin", "kota-defteri");
  assert.ok(fs.existsSync(path.join(baska, "kota-guvenilmez.json")));
  assert.equal(fs.readFileSync(path.join(baska, "awqat.json"), "utf8"), "{bozuk");
  assert.equal(JSON.parse(fs.readFileSync(path.join(baska, "awqat-kota.json"), "utf8")).sayac.ay.S, 5);
  const repo2 = path.join(dir, "repo2"); sh(dir, "clone", "-q", uzak, repo2);
  let cikti = ""; try { bash(repo2, "al"); } catch (e) { cikti = `${e.stdout}${e.stderr}`; }
  assert.match(cikti, /kota-guvenilmez/);
});

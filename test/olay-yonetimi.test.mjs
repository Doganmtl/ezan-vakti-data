import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import * as O from "../scripts/resmi/olay-yonetimi.mjs";
import * as D from "../scripts/resmi/olay-defteri.mjs";
import * as I from "../scripts/resmi/olay-isle.mjs";
import * as M from "../scripts/resmi/yayin-manifest.mjs";
import { prosedurSec, PROSEDURLER } from "../scripts/resmi/cozum-prosedurleri.mjs";

const KOK = path.resolve(import.meta.dirname, "..");
const tohum = JSON.parse(fs.readFileSync(path.join(KOK, "config/karantina-sinif-tohumu.json"), "utf8"));
const tmp = () => fsp.mkdtemp(path.join(os.tmpdir(), "olay-test-"));
const sh = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const T0 = "2026-12-13T03:30:00.000Z", T1 = "2026-12-20T03:30:00.000Z";
const tutulanKayit = (ids = [9318, 9345]) => ({ surum: 1, olaylar: [], ilceler: Object.fromEntries(ids.map((id, i) => [id, { sonTespit: T0, sayi: 1, tarih: `2027-01-0${i + 2}`, vakit: 2, eski: "13:09", yeni: "13:10", azamiDakika: 1 }])) });
const kanit = (id, o = {}) => ({ id, sonuc: "esit", ilk: "2026-12-20", son: "2027-02-20", alindi: T1, calisma: "7", ...o });
const ok = (d) => Object.values(d.olaylar)[0];

// ---- Paket 1 temelleri ----
test("95 karantinanın tamamı sınıflanır; her kayıtta 8 alan ve yayinIzni=false", () => {
  const meta = JSON.parse(fs.readFileSync(path.join(KOK, "docs/v1/yurtdisi/vakit-meta.json"), "utf8").length ? fs.readFileSync(path.join(KOK, "docs/v1/yurtdisi/vakit-meta.json"), "utf8") : "{}");
  const d = O.karantinaDagilimi(meta.karantina, tohum, { bugun: "2026-12-13" });
  assert.equal(d.toplam, meta.karantina.length);
  for (const x of d.liste) {
    for (const a of ["kokNedenSinifi", "guven", "kanit", "onerilenCozum", "otomatikCozulebilir", "bagimlilik", "sonrakiDegerlendirme"]) assert.ok(x[a] !== undefined, a);
    assert.deepEqual(Object.keys(x.bagimlilik).sort(), ["diyanetKaynagi", "insanKarari", "mobilGelistirme"]);
    assert.equal(x.yayinIzni, false);
    assert.equal(x.vadesiGeldi, false);
  }
});

// ---- 8. Yanlış karantina sınıflandırması ----
test("düşük güvenli sınıflandırma kesin kök neden sayılmaz, otomatik çözüm seçmez, insan kararı ister", () => {
  const z = O.karantinaZengin({ id: 1, kod: "DOGRULAMA", sonrakiDeneme: "2027-01-01" }, null); // yalnız kod: düşük güven
  assert.equal(z.guven, "dusuk"); assert.equal(z.kokNedenKesin, false);
  assert.equal(z.otomatikCozulebilir, "hayir"); assert.equal(z.bagimlilik.insanKarari, true); assert.equal(z.yayinIzni, false);
  assert.equal(prosedurSec({ aile: "KARANTINA", imza: "COGRAFI_CAPA" }, { guven: z.guven, onkosullarTamam: true }).sebep, "dusuk-guven");
});
test("tanı kuralları ve bağımlılıkların ayrı izlenmesi", () => {
  assert.equal(O.karantinaZengin({ id: 1, kod: "DOGRULAMA", tani: { n: "kesin" } }).kokNedenSinifi, "GECE_YARISI_SOZLESMESI");
  assert.equal(O.karantinaZengin({ id: 1, kod: "DOGRULAMA", tani: { n: "kesin" } }).guven, "yuksek");
  assert.equal(O.karantinaZengin({ id: 1, kod: "TABAN", tani: { n: "yok", f: { d: -120 } } }).kokNedenSinifi, "SAAT_DILIMI");
  const gece = O.karantinaZengin({ id: 8584, kod: "GECE_YARISI" }, tohum), diy = O.karantinaZengin({ id: 12342, kod: "DOGRULAMA" }, { siniflar: { 12342: "DIYANET_KAYNAK" }, guven: { 12342: "orta" } });
  assert.deepEqual([gece.bagimlilik.mobilGelistirme, gece.bagimlilik.diyanetKaynagi], [true, false]);
  assert.deepEqual([diy.bagimlilik.mobilGelistirme, diy.bagimlilik.diyanetKaynagi, diy.bagimlilik.insanKarari], [false, true, false]);
  assert.equal(O.karantinaZengin({ id: 1, kod: "?" }).kokNedenSinifi, "BELIRSIZ");
});

// ---- 7/6. yeniden açılma ve yanlış kapanış ----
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

// ---- 5. kısmi doğrulama ----
test("kısmi doğrulama: kontrol edilmeyen, kapsam dışı, eski ve ortak-yok konum eşit kabul edilmez", () => {
  const k = tutulanKayit([9318, 9345, 9346, 9347]); // tarihler 2027-01-02..05
  const kanitlar = [kanit(9318), kanit(9345, { ilk: "2027-02-01", son: "2027-03-01" }) /* tarih kapsam dışı */, kanit(9346, { alindi: "2026-12-01T00:00:00Z" }) /* tespitten eski */, kanit(9347, { sonuc: "ortak-yok" })];
  const kap = O.esitlikKapanisi(k, kanitlar, T1);
  assert.deepEqual(kap.map((x) => x.konumlar[0]), [9318]);
  let d = O.gozlemIsle(O.defterBos(), O.monthlyTutulanGozlemleri(k));
  d = O.gozlemIsle(d, kap);
  assert.equal(ok(d).durum, O.DURUM.KONTROL_ALTINDA); assert.deepEqual(ok(d).cozulenKonumlar, [9318]);
  d = O.gozlemIsle(d, O.esitlikKapanisi(k, [kanit(9345), kanit(9346), kanit(9347)], T1));
  assert.equal(ok(d).durum, O.DURUM.COZULDU);
});

// ---- 1. eşzamanlı kayıt yazımı ----
test("birleştirme: değişmeli, birleşmeli, idempotent; tekrar toplanır; kapanış/yeniden açma son zamana göre", () => {
  const base = O.gozlemIsle(O.defterBos(), O.monthlyTutulanGozlemleri(tutulanKayit([9318, 9345])));
  const a = O.gozlemIsle(base, O.esitlikKapanisi(tutulanKayit([9318, 9345]), [kanit(9318)], T1));
  const k3 = { ilceler: { 9400: { sonTespit: "2026-12-14T03:00:00Z", sayi: 1, tarih: "2027-01-04", vakit: 2, eski: "13:09", yeni: "13:10", azamiDakika: 1 } } };
  const b = O.gozlemIsle(base, O.monthlyTutulanGozlemleri(k3));
  const ab = D.birlestir(a, b), ba = D.birlestir(b, a);
  assert.deepEqual(ab, ba);
  assert.deepEqual(D.birlestir(ab, ab), ab);
  assert.deepEqual(D.birlestir(D.birlestir(a, b), base), D.birlestir(a, D.birlestir(b, base)));
  assert.equal(ok(ab).tekrar, ok(base).tekrar + 1); // a yalnız kapanış ekledi, b bir tespit ekledi
  assert.deepEqual(ok(ab).cozulenKonumlar, [9318]);
  // kapanıştan SONRA yeniden görülen konum açık kalır (kapanışı kaybetmeden)
  const yeniden = O.gozlemIsle(base, [{ ...O.monthlyTutulanGozlemleri(tutulanKayit([9318]))[0], anahtar: "yeni", zaman: "2026-12-30T00:00:00Z" }]);
  assert.deepEqual(ok(D.birlestir(a, yeniden)).cozulenKonumlar, []);
});

// ---- 2. yarım kalan işlem, 3. bozuk defter, 13. şema ----
test("yarım kalan yazım (artık .tmp) mevcut defteri bozmaz; yazım atomik ve geri okumalı", async () => {
  const dir = await tmp(), f = path.join(dir, "olaylar.json");
  const d = O.gozlemIsle(O.defterBos(), O.monthlyTutulanGozlemleri(tutulanKayit()));
  await D.defterYaz(f, d);
  await fsp.writeFile(`${f}.99999.tmp`, '{"surum":2,"olaylar":{"yarim'); // çöken yazıcının bıraktığı kalıntı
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
  // eksik: kurulum kaydı var ama dosya yok → yeniden oluşturulmaz
  await fsp.rm(f); await fsp.writeFile(kur, "{}");
  const r = await I.calistir(env);
  assert.equal(r.durum, "eksik"); assert.equal(fs.existsSync(f), false);
  // ilk kurulum: kurulum kaydı yok → oluşturulur ve kurulum yazılır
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

// ---- 4. mükerrer workflow, 12. kota bulunamaması ----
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
  const r3 = await I.calistir({}); assert.equal(r3.atlandi, true); // defter yolu yoksa hiçbir şey yapmaz
  assert.ok(r2.ozet.olay >= 1);
});

// ---- Prosedür kütüphanesi ----
test("prosedür kütüphanesi: bilinmeyen kök neden için politika üretmez; onay/önkoşul/güven aranır", () => {
  assert.ok(PROSEDURLER.every((p) => p.id && p.yetki && p.onkosullar.length && p.dogrulama && p.tekrarSiniri && p.basarisizlik && typeof p.uygulanir === "function"));
  assert.equal(prosedurSec({ aile: "YENI_SORUN", imza: "x" }, { guven: "yuksek", onkosullarTamam: true }).sebep, "bilinmeyen-kok-neden");
  assert.equal(prosedurSec({ aile: "DAKIKA_SAPMASI", imza: "x" }, { guven: "orta", onkosullarTamam: false }).sebep, "onkosul-eksik");
  assert.equal(prosedurSec({ aile: "DAKIKA_SAPMASI", imza: "x" }, { guven: "orta", onkosullarTamam: true }).prosedur.id, "DAKIKA_ESITLIK_BEKLE");
  const gece = { aile: "KARANTINA", imza: "GECE_YARISI_SOZLESMESI" };
  assert.equal(prosedurSec(gece, { guven: "yuksek", onkosullarTamam: true }).sebep, "onay-gerekir"); // üretim şalteri onaysız seçilmez
  assert.equal(prosedurSec(gece, { guven: "yuksek", onkosullarTamam: true, onayVar: true }).sebep, "dogrulanmis-cozum-yok");
});

// ---- Yayın bütünlüğü + kurtarma: gerçek git depolarıyla ----
async function depo() {
  const dir = await tmp(), uzak = path.join(dir, "uzak.git"), a = path.join(dir, "kosu"), b = path.join(dir, "baska");
  sh(dir, "init", "-q", "--bare", "-b", "main", uzak);
  sh(dir, "clone", "-q", uzak, a);
  for (const c of [a]) { sh(c, "config", "user.name", "t"); sh(c, "config", "user.email", "t@t"); }
  const w = (c, y, icerik) => { fs.mkdirSync(path.dirname(path.join(c, y)), { recursive: true }); fs.writeFileSync(path.join(c, y), typeof icerik === "string" ? icerik : JSON.stringify(icerik)); };
  const dosya = (g, extra = {}) => ({ guncelleme: g, gecerlilik: { ilk: "2026-12-04", son: "2027-12-03" }, surum: "x", ...extra });
  w(a, "docs/v1/yurtdisi/vakitler/1.json", dosya("2026-12-05T00:00:00Z")); w(a, "docs/v1/yurtdisi/vakitler/2.json", dosya("2026-12-05T00:00:00Z"));
  w(a, "docs/v1/yurtdisi/vakit-meta.json", { hazir: 2 });
  sh(a, "add", "-A"); sh(a, "commit", "-q", "-m", "taban"); sh(a, "push", "-q", "origin", "HEAD:refs/heads/main");
  sh(dir, "clone", "-q", uzak, b); sh(b, "config", "user.name", "t"); sh(b, "config", "user.email", "t@t");
  return { dir, uzak, a, b, w, dosya };
}
const anaOkuci = (cwd) => ({ anaOku: (y) => { try { return execFileSync("git", ["show", `origin/main:${y}`], { cwd, stdio: ["ignore", "pipe", "ignore"] }); } catch { return null; } },
  anaListele: (d) => sh(cwd, "ls-tree", "-r", "--name-only", "origin/main", "--", d).split("\n").filter(Boolean) });

test("yayın kaybı: manifest main'deki eksik dosya ve meta tutarsızlığını bulur; temiz yayında sorun yok", async () => {
  const { a, w, dosya } = await depo();
  w(a, "docs/v1/yurtdisi/vakitler/3.json", dosya("2026-12-13T00:00:00Z")); w(a, "docs/v1/yurtdisi/vakit-meta.json", { hazir: 3, guncelleme: "2026-12-13T00:00:00Z" });
  const m = M.manifestUret({ kind: "yurtdisi-vakit", cwd: a, calisma: "9" });
  assert.deepEqual(m.dosyalar.map((f) => f.yol), ["docs/v1/yurtdisi/vakit-meta.json", "docs/v1/yurtdisi/vakitler/3.json"]);
  assert.equal(m.dosyalar[1].taban, null); assert.ok(m.dosyalar[0].taban);
  sh(a, "fetch", "-q", "origin");
  const d0 = M.manifestDogrula(m, anaOkuci(a));
  assert.equal(d0.sorunVar, true); assert.deepEqual(d0.kayip, ["docs/v1/yurtdisi/vakitler/3.json"]); assert.deepEqual(d0.farkli, ["docs/v1/yurtdisi/vakit-meta.json"]); // henüz yayınlanmadı
  sh(a, "add", "-A"); sh(a, "commit", "-q", "-m", "yayin"); sh(a, "push", "-q", "origin", "HEAD:refs/heads/main"); sh(a, "fetch", "-q", "origin");
  const d1 = M.manifestDogrula(m, anaOkuci(a));
  assert.deepEqual([d1.sorunVar, d1.ok.length], [false, 2]);
});

test("kısmi yayın + kurtarma: eksik dosya güncel main ÜZERİNE eklenir, başka yayın ezilmez, Diyanet isteği yok", async () => {
  const { a, b, w, dosya, uzak } = await depo();
  w(a, "docs/v1/yurtdisi/vakitler/3.json", dosya("2026-12-13T00:00:00Z")); w(a, "docs/v1/yurtdisi/vakitler/4.json", dosya("2026-12-13T00:00:00Z")); w(a, "docs/v1/yurtdisi/vakit-meta.json", { hazir: 4 });
  const m = M.manifestUret({ kind: "yurtdisi-vakit", cwd: a });
  // "Kısmi yayın": başka bir iş araya girdi (kapsam dışı dosya) ve yalnız 3.json yayınlandı, 4.json ve meta yok.
  w(b, "docs/v1/baska.json", { x: 1 }); w(b, "docs/v1/yurtdisi/vakitler/3.json", dosya("2026-12-13T00:00:00Z"));
  sh(b, "add", "-A"); sh(b, "commit", "-q", "-m", "kismi+baska"); sh(b, "push", "-q", "origin", "HEAD:refs/heads/main"); sh(a, "fetch", "-q", "origin");
  const d = M.manifestDogrula(m, anaOkuci(a));
  assert.deepEqual([...d.kayip].sort(), ["docs/v1/yurtdisi/vakit-meta.json", "docs/v1/yurtdisi/vakitler/4.json"].filter((y) => d.kayip.includes(y)));
  assert.ok(d.kayip.includes("docs/v1/yurtdisi/vakitler/4.json"));
  const sha = (y) => { const x = anaOkuci(a).anaOku(y); return x ? M.sha256(x) : null; };
  const plan = M.kurtarmaKarari(m, d, sha);
  assert.equal(plan.karar, "uygula");
  assert.deepEqual(plan.uygula.sort(), ["docs/v1/yurtdisi/vakit-meta.json", "docs/v1/yurtdisi/vakitler/4.json"]); // 3.json zaten bizim sürüm
  const r = await M.kurtarmaUygula({ manifest: m, plan, kaynakDizin: a, cwd: a, dogrula: async () => {} });
  assert.equal(r.uygulandi, true);
  sh(a, "fetch", "-q", "origin");
  const son = M.manifestDogrula(m, anaOkuci(a));
  assert.equal(son.sorunVar, false);
  assert.ok(anaOkuci(a).anaOku("docs/v1/baska.json"), "araya giren yayın korunmalı");
  assert.equal(sh(uzak, "log", "--oneline", "main").trim().split("\n").length, 3);
  // idempotent: ikinci kurtarma değişiklik üretmez
  const plan2 = M.kurtarmaKarari(m, son, sha);
  assert.equal(plan2.karar, "gerekmez");
});

test("kurtarma sırasında yeni yayın / stale checkout: main'de değişen dosya ASLA eski veriyle ezilmez (hepsi ya da hiçbiri)", async () => {
  const { a, b, w, dosya } = await depo();
  w(a, "docs/v1/yurtdisi/vakitler/1.json", dosya("2026-12-13T00:00:00Z", { surum: "bizim" })); w(a, "docs/v1/yurtdisi/vakit-meta.json", { hazir: 2, k: 1 });
  const m = M.manifestUret({ kind: "yurtdisi-vakit", cwd: a });
  // başka koşu aynı dosyayı (daha yeni ve farklı) yayınladı ve meta'yı değiştirdi
  w(b, "docs/v1/yurtdisi/vakitler/1.json", dosya("2026-12-14T00:00:00Z", { surum: "baskasi" })); w(b, "docs/v1/yurtdisi/vakit-meta.json", { hazir: 2, k: 2 });
  sh(b, "add", "-A"); sh(b, "commit", "-q", "-m", "yeni"); sh(b, "push", "-q", "origin", "HEAD:refs/heads/main"); sh(a, "fetch", "-q", "origin");
  const d = M.manifestDogrula(m, anaOkuci(a));
  assert.deepEqual(d.mainYeni, ["docs/v1/yurtdisi/vakitler/1.json"]); // main daha yeni sürüm: sorun değil
  const sha = (y) => { const x = anaOkuci(a).anaOku(y); return x ? M.sha256(x) : null; };
  const plan = M.kurtarmaKarari(m, d, sha);
  assert.equal(plan.karar, "iptal"); assert.deepEqual(plan.uygula, []);
  const once = sh(a, "rev-parse", "origin/main");
  const r = await M.kurtarmaUygula({ manifest: m, plan, kaynakDizin: a, cwd: a, dogrula: async () => {} });
  assert.equal(r.uygulandi, false);
  sh(a, "fetch", "-q", "origin"); assert.equal(sh(a, "rev-parse", "origin/main"), once);
});

test("non-fast-forward yarışı ve bağlantı kesintisi: push reddedilirse hata fırlar, main'e dokunulmaz, çalışma ağacı temiz kalır", async () => {
  const { a, b, w, dosya, dir } = await depo();
  w(a, "docs/v1/yurtdisi/vakitler/5.json", dosya("2026-12-13T00:00:00Z")); w(a, "docs/v1/yurtdisi/vakit-meta.json", { hazir: 3 });
  const m = M.manifestUret({ kind: "yurtdisi-vakit", cwd: a });
  const d = M.manifestDogrula(m, anaOkuci(a)), sha = (y) => { const x = anaOkuci(a).anaOku(y); return x ? M.sha256(x) : null; };
  const plan = M.kurtarmaKarari(m, d, sha); assert.equal(plan.karar, "uygula");
  // yarış: dogrula adımı sırasında başka biri push eder (kurtarma fetch'ten SONRA)
  await assert.rejects(M.kurtarmaUygula({ manifest: m, plan, kaynakDizin: a, cwd: a, dogrula: async () => { w(b, "docs/v1/x.json", { y: 1 }); sh(b, "add", "-A"); sh(b, "commit", "-q", "-m", "arada"); sh(b, "push", "-q", "origin", "HEAD:refs/heads/main"); } }));
  assert.equal(sh(a, "worktree", "list").trim().split("\n").length, 1, "geçici worktree temizlenmeli");
  // bağlantı kesintisi: uzak yok
  sh(a, "remote", "set-url", "origin", path.join(dir, "yok.git"));
  await assert.rejects(M.kurtarmaUygula({ manifest: m, plan, kaynakDizin: a, cwd: a, dogrula: async () => {} }));
});

test("GitHub koruması: yalnız main'deki özgün zamanlanmış koşu kurtarma yapabilir", () => {
  assert.equal(M.eylemKorumasi({}), null);
  const e = { GITHUB_ACTIONS: "true", GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: "schedule", GITHUB_RUN_ATTEMPT: "1" };
  assert.equal(M.eylemKorumasi(e), null);
  assert.ok(M.eylemKorumasi({ ...e, GITHUB_RUN_ATTEMPT: "2" })); assert.ok(M.eylemKorumasi({ ...e, GITHUB_REF: "refs/heads/x" })); assert.ok(M.eylemKorumasi({ ...e, GITHUB_EVENT_NAME: "push" }));
});

// ---- 11. kurtarma tekrar sınırı ----
test("kurtarma tekrar sınırı: aynı koşu iki kez sayılmaz; sınır sonrası olay INSAN_KARARI", () => {
  const sorun = { sorunVar: true, kayip: ["docs/v1/yurtdisi/vakitler/7.json"], farkli: [], beklenen: 1, ok: 0, metaSorunu: null, bozuk: [], mainYeni: [] };
  let d = O.defterBos(); const id = O.olayId("YAYIN_SIZINTISI", "yurtdisi-vakit");
  const calis = (n) => { d = I.isle({ defter: d, yayinDogrulama: sorun, sonDogrulama: sorun, kind: "yurtdisi-vakit", calisma: n, zaman: `2026-12-1${n}T00:00:00Z` }).defter; };
  calis(1); calis(1); assert.deepEqual(d.olaylar[id].kurtarmaDenemeleri, ["1"]); assert.equal(d.olaylar[id].tekrar, 1);
  calis(2); assert.notEqual(d.olaylar[id].durum, O.DURUM.INSAN_KARARI);
  calis(3); assert.equal(d.olaylar[id].durum, O.DURUM.INSAN_KARARI);
  // temiz ikinci doğrulama kanıtlı kapanış üretir
  const temiz = I.isle({ defter: O.gozlemIsle(O.defterBos(), []), yayinDogrulama: sorun, sonDogrulama: { sorunVar: false, beklenen: 1, ok: 1 }, kind: "yurtdisi-vakit", calisma: "9", zaman: T1 }).defter;
  assert.equal(temiz.olaylar[id].durum, O.DURUM.COZULDU); assert.equal(temiz.olaylar[id].cozum.kanit.tur, "YAYIN_MANIFEST_ESIT");
});

// ---- Karantina yaşam döngüsü ----
test("karantina olayı yalnız karantinadan çıkıp yayına girince kapanır", () => {
  const kar = [{ id: 5, kod: "TABAN", ilkRed: "2026-12-06", sonRed: "2026-12-06" }, { id: 6, kod: "TABAN", ilkRed: "2026-12-06", sonRed: "2026-12-06" }];
  let d = I.isle({ defter: O.defterBos(), karantina: kar, tohum: null, zaman: T0 }).defter;
  assert.equal(ok(d).durum, O.DURUM.KONTROL_ALTINDA);
  d = I.isle({ defter: d, karantina: [kar[1]], tohum: null, yayindaIdler: [], zaman: T1 }).defter;       // çıktı ama yayında yok: kapanmaz
  assert.deepEqual(ok(d).cozulenKonumlar, []);
  d = I.isle({ defter: d, karantina: [kar[1]], tohum: null, yayindaIdler: [5], zaman: T1 }).defter;      // yayında: 5 kapanır, 6 hâlâ karantinada
  assert.deepEqual(ok(d).cozulenKonumlar, [5]); assert.equal(ok(d).durum, O.DURUM.KONTROL_ALTINDA);
});

// ---- defter-dali.sh: eşzamanlı yazım ----
test("defter-dali.sh: push yarışında olaylar.json birleşir, sayaç kaybolmaz ya da çoğalmaz", async () => {
  const dir = await tmp(), uzak = path.join(dir, "uzak.git"), repo = path.join(dir, "repo"), baska = path.join(dir, "baska");
  sh(dir, "init", "-q", "--bare", "-b", "main", uzak);
  sh(dir, "clone", "-q", uzak, repo); sh(repo, "config", "user.name", "t"); sh(repo, "config", "user.email", "t@t");
  fs.symlinkSync(path.join(KOK, "scripts"), path.join(repo, "scripts"));
  sh(repo, "commit", "-q", "--allow-empty", "-m", "i"); sh(repo, "push", "-q", "origin", "HEAD:refs/heads/main");
  sh(repo, "checkout", "-q", "--orphan", "kota-defteri");
  for (const f of ["awqat.json", "awqat-kota.json"]) fs.writeFileSync(path.join(repo, f), '{"n":1}\n');
  sh(repo, "add", "awqat.json", "awqat-kota.json"); sh(repo, "commit", "-q", "-m", "d"); sh(repo, "push", "-q", "origin", "HEAD:refs/heads/kota-defteri"); sh(repo, "checkout", "-q", "main");
  const env = { ...process.env, GITHUB_WORKFLOW: "t", GITHUB_RUN_ID: "1" };
  const bash = (cwd, ...a) => execFileSync("bash", [path.join(KOK, "scripts/defter-dali.sh"), ...a], { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  bash(repo, "al");
  // bu koşu: sayaç + olay defteri yazar
  fs.writeFileSync(path.join(repo, ".defter/awqat.json"), '{"n":2}\n');
  await D.defterYaz(path.join(repo, ".defter/olaylar.json"), O.gozlemIsle(O.defterBos(), [{ aile: "A", imza: "yerel", anahtar: "1", zaman: T0, konumlar: [1] }]));
  // yarış: başka yazıcı yalnız olaylar.json'u (başka olay) uzağa yazar
  sh(dir, "clone", "-q", "-b", "kota-defteri", uzak, baska); sh(baska, "config", "user.name", "t"); sh(baska, "config", "user.email", "t@t");
  await D.defterYaz(path.join(baska, "olaylar.json"), O.gozlemIsle(O.defterBos(), [{ aile: "B", imza: "uzak", anahtar: "1", zaman: T0, konumlar: [2] }]));
  sh(baska, "add", "olaylar.json"); sh(baska, "commit", "-q", "-m", "baska"); sh(baska, "push", "-q", "origin", "HEAD:refs/heads/kota-defteri");
  bash(repo, "kaydet");
  sh(baska, "pull", "-q", "origin", "kota-defteri");
  assert.equal(fs.readFileSync(path.join(baska, "awqat.json"), "utf8"), '{"n":2}\n');
  const son = await D.defterOku(path.join(baska, "olaylar.json"));
  assert.equal(son.durum, "ok"); assert.deepEqual(Object.values(son.defter.olaylar).map((o) => o.aile).sort(), ["A", "B"]);
  // sayaç dosyası da yarışta değişirse: olay kaydedilir ama adım kırmızı (sayaç kaybı görünür)
  fs.writeFileSync(path.join(repo, ".defter/awqat.json"), '{"n":3}\n');
  await D.defterYaz(path.join(repo, ".defter/olaylar.json"), O.gozlemIsle(son.defter, [{ aile: "C", imza: "yerel2", anahtar: "1", zaman: T0, konumlar: [3] }]));
  fs.writeFileSync(path.join(baska, "awqat.json"), '{"n":99}\n'); sh(baska, "add", "-A"); sh(baska, "commit", "-q", "-m", "sayac"); sh(baska, "push", "-q", "origin", "HEAD:refs/heads/kota-defteri");
  assert.throws(() => bash(repo, "kaydet"));
  sh(baska, "pull", "-q", "origin", "kota-defteri");
  assert.equal(fs.readFileSync(path.join(baska, "awqat.json"), "utf8"), '{"n":99}\n'); // diğer yazıcının sayacı ezilmedi
  assert.equal(Object.keys((await D.defterOku(path.join(baska, "olaylar.json"))).defter.olaylar).length, 3);
});

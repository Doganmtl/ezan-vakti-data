import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { vakitAdresleri, anlamTutarliligi, eskiAdresKullanilabilir, anlamKimligi, tasimaCoz, capaFarklari, gecisDefteriDogrula, tasimaKayitlari, kimlikImzasi } from "../scripts/resmi/capa-gecis.mjs";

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

const G = tasima.gecisler[0];
const tamam = { yerelKatalogImza: tasima.katalogImza, dosyaVar: () => true };

test("gerçek katalog: imzalı seçim taşınır, tekrar çalıştırma ve yeni imza değiştirmez, adaş belirsiz kalır", () => {
  let tasinan = 0, belirsiz = 0;
  for (const k of tasima.kayitlar) {
    const adas = tasima.kayitlar.some((x) => x.eski === k.eski && x.ad === k.ad && x.yeni !== k.yeni);
    const r = tasimaCoz(tasima, { vakitIlceId: k.eski, ad: k.ad, katalogImza: G.onceki }, [], tamam);
    if (adas) { assert.equal(r.durum, "belirsiz"); assert.equal(r.vakitIlceId, k.eski); assert.deepEqual(r.uygulanan, []); belirsiz++; continue; }
    if (k.yeni === k.eski) { assert.equal(r.vakitIlceId, k.eski); continue; }
    assert.equal(r.vakitIlceId, k.yeni); assert.equal(r.durum, "uygulandi"); tasinan++;
    const r2 = tasimaCoz(tasima, { vakitIlceId: r.vakitIlceId, ad: k.ad, katalogImza: G.onceki }, r.uygulanan, tamam);
    assert.equal(r2.vakitIlceId, k.yeni); assert.equal(r2.durum, "ayni");
    const yeniSecim = tasimaCoz(tasima, { vakitIlceId: k.yeni, ad: k.ad, katalogImza: G.sonraki }, [], tamam);
    assert.equal(yeniSecim.vakitIlceId, k.yeni, "yeni katalogla yapılmış seçim kaymaz");
  }
  assert.equal(tasinan, 128); assert.equal(belirsiz, 2);
});

test("imzasız (eski sürüm) seçim: takas/zincirde belirsiz; yayından önce yapıldığı biliniyorsa taşınır", () => {
  const k = tasima.kayitlar.find((x) => x.takas && x.yeni !== x.eski && !tasima.kayitlar.some((y) => y.eski === x.eski && y.ad === x.ad && y.yeni !== x.yeni));
  const r = tasimaCoz(tasima, { vakitIlceId: k.eski, ad: k.ad }, [], tamam);
  assert.equal(r.durum, "belirsiz"); assert.equal(r.vakitIlceId, k.eski);
  const t2 = structuredClone(tasima); t2.gecisler[0].yayinTarihi = "2027-01-05T00:00:00Z";
  assert.equal(tasimaCoz(t2, { vakitIlceId: k.eski, ad: k.ad, secimZamani: "2026-12-01T00:00:00Z" }, [], tamam).vakitIlceId, k.yeni);
  assert.equal(tasimaCoz(t2, { vakitIlceId: k.eski, ad: k.ad, secimZamani: "2027-01-06T00:00:00Z" }, [], tamam).durum, "belirsiz");
});

test("yaşam döngüsü: katalog eski/eksik → katalog-bekliyor; hedef dosya yok → dosya-bekliyor; tasima yok → bekliyor; hiçbiri seçimi değiştirmez ya da uygulandı saymaz", () => {
  const k = tasima.kayitlar.find((x) => x.yeni !== x.eski && !tasima.kayitlar.some((y) => y.eski === x.eski && y.ad === x.ad && y.yeni !== x.yeni));
  const s = { vakitIlceId: k.eski, ad: k.ad, katalogImza: G.onceki };
  for (const [ctx, beklenen] of [[{ yerelKatalogImza: "eski-imza", dosyaVar: () => true }, "katalog-bekliyor"], [{ dosyaVar: () => true }, "katalog-bekliyor"],
    [{ yerelKatalogImza: tasima.katalogImza, dosyaVar: () => false }, "dosya-bekliyor"], [{ yerelKatalogImza: tasima.katalogImza }, "dosya-bekliyor"]]) {
    const r = tasimaCoz(tasima, s, [], ctx);
    assert.equal(r.durum, beklenen); assert.equal(r.vakitIlceId, k.eski); assert.deepEqual(r.uygulanan, []);
  }
  assert.equal(tasimaCoz(null, s, [], tamam).durum, "bekliyor");
  // yarıda kalan taşıma: uygulanan kalıcılaşmadıysa aynı girdi aynı sonucu verir (tekrar çalıştırma güvenli)
  assert.deepEqual(tasimaCoz(tasima, s, [], tamam), tasimaCoz(tasima, s, [], tamam));
});

test("zincir A→B→C, kimlik takası ve döngü", () => {
  const imza = { yerelKatalogImza: "k3", dosyaVar: () => true };
  const t = { katalogImza: "k3", gecisler: [{ id: "a", onceki: "k0", sonraki: "k1" }, { id: "b", onceki: "k1", sonraki: "k2" }, { id: "c", onceki: "k2", sonraki: "k3" }],
    kayitlar: [
      { g: 1, u: 1, ad: "Y", eski: 1, yeni: 2, gecis: "a" }, { g: 1, u: 1, ad: "Y", eski: 2, yeni: 3, gecis: "b" },
      { g: 2, u: 1, ad: "T", eski: 7, yeni: 8, gecis: "a" }, { g: 3, u: 1, ad: "T", eski: 8, yeni: 7, gecis: "b" }, { g: 4, u: 1, ad: "T", eski: 7, yeni: 8, gecis: "c" }] };
  const z = tasimaCoz(t, { vakitIlceId: 1, ad: "Y", katalogImza: "k0" }, [], imza);
  assert.deepEqual([z.vakitIlceId, z.durum, z.uygulanan], [3, "uygulandi", ["a", "b", "c"]]);
  assert.equal(tasimaCoz(t, { vakitIlceId: 2, ad: "Y", katalogImza: "k1" }, [], imza).vakitIlceId, 3, "k1 ile yapılan seçim (a uygulanmış) yalnız b'den itibaren etkilenir");
  assert.equal(tasimaCoz(t, { vakitIlceId: 2, ad: "Y", katalogImza: "k2" }, [], imza).vakitIlceId, 2);
  const d = tasimaCoz(t, { vakitIlceId: 7, ad: "T", katalogImza: "k0" }, [], imza);
  assert.deepEqual([d.vakitIlceId, d.durum], [8, "uygulandi"], "7→8→7→8: her geçiş en çok bir kez");
  assert.equal(tasimaCoz(t, { vakitIlceId: 7, ad: "T", katalogImza: "bilinmeyen" }, [], imza).durum, "belirsiz");
  assert.equal(tasimaCoz(t, { vakitIlceId: 5, ad: "Z", katalogImza: "k0" }, [], imza).durum, "ayni");
});

test("defter: ardışık değişiklik zinciri kurulmalı; kopuk zincir ve kendine dönüş yakalanır", () => {
  const taban2 = { 100: 1 }, capalar = [{ vakitIlceId: 100, geonameId: 3 }];
  const mk = (...d) => ({ gecisler: d.map((x, i) => ({ gecisId: `g${i}`, onay: { veren: "Dogan", tarih: "2026-12-13" }, degisiklikler: [x] })) });
  assert.deepEqual(gecisDefteriDogrula(mk({ vakitIlceId: 100, eskiGeonameId: 1, yeniGeonameId: 2 }, { vakitIlceId: 100, eskiGeonameId: 2, yeniGeonameId: 3 }), capalar, taban2), []);
  assert.match(gecisDefteriDogrula(mk({ vakitIlceId: 100, eskiGeonameId: 1, yeniGeonameId: 2 }, { vakitIlceId: 100, eskiGeonameId: 9, yeniGeonameId: 3 }), capalar, taban2).join("|"), /zincir kopuk/);
  assert.match(gecisDefteriDogrula(mk({ vakitIlceId: 100, eskiGeonameId: 1, yeniGeonameId: 1 }), [{ vakitIlceId: 100, geonameId: 1 }], taban2).join("|"), /kendine dönüyor/);
});

test("kimlik imzası: katalog meta imzası taşıma dosyasıyla aynı; değişen eşleme imzayı değiştirir", () => {
  assert.equal(meta.kimlikImzasi, tasima.katalogImza);
  assert.equal(tasima.gecisler.at(-1).sonraki, tasima.katalogImza);
  const a = new Map([["1:5", { ad: "A", vakitIlceId: 1 }]]), b = new Map([["1:5", { ad: "A", vakitIlceId: 2 }]]);
  assert.notEqual(kimlikImzasi(a), kimlikImzasi(b));
});

test("yerleşim kaybı taşıma üretimini durdurur", () => {
  const e = new Map([["1:5", { ad: "A", vakitIlceId: 1 }]]);
  assert.throws(() => tasimaKayitlari(e, new Map(), "deneme-1"), /yerleşim kaybı/);
});

test("anlam adresi: coğrafi anlamı değişen kimlikler (genel kural) yeni sürümlü adrese yazılır, eski adres ezilmez", () => {
  const ids = tasima.anlamlar.map((a) => a.vakitIlceId).sort();
  assert.deepEqual(ids, [12473, 12558, 13070]);
  for (const a of tasima.anlamlar) {
    assert.match(a.adres, new RegExp(`^yurtdisi/vakitler-anlam/${a.vakitIlceId}-[0-9a-f]{12}$`.replace("$", "\\.json$")));
    const yeniK = vakitAdresleri(tasima, a.vakitIlceId, { yerelKatalogImza: tasima.katalogImza });
    assert.equal(yeniK.yaz, a.adres); assert.equal(yeniK.oku, a.adres); assert.equal(yeniK.eskiyeDusme, false);
    const eskiK = vakitAdresleri(tasima, a.vakitIlceId, { yerelKatalogImza: "eski" });
    assert.equal(eskiK.oku, a.eskiAdres); assert.equal(eskiK.yaz, a.adres, "yayın hattı eski adrese yeni anlamı yazmaz");
    assert.equal(vakitAdresleri(tasima, a.vakitIlceId).oku, a.eskiAdres, "imzasız/eski istemci eski adresi okur");
  }
  assert.equal(vakitAdresleri(tasima, 15787, { yerelKatalogImza: tasima.katalogImza }).yaz, "yurtdisi/vakitler/15787.json", "anlamı değişmeyen kimlik aynı adreste (konum-yalniz)");
});

test("anlam tutarlılığı: katalog/taşıma imzası, adres biçimi, ezilmiş eski dosya yakalanır", () => {
  assert.deepEqual(anlamTutarliligi(tasima, { kimlikImzasi: meta.kimlikImzasi }), []);
  assert.match(anlamTutarliligi(tasima, { kimlikImzasi: "baska" }).join("|"), /katalog imzası uyuşmuyor/);
  const t = structuredClone(tasima); t.anlamlar[0].adres = "yurtdisi/vakitler/1.json";
  assert.match(anlamTutarliligi(t, { kimlikImzasi: meta.kimlikImzasi }).join("|"), /tutarsız/);
  const dondur = structuredClone(tasima); Object.assign(dondur.anlamlar[0], { eskiDurum: "dondurulur", eskiDosyaImza: "aaaa" });
  assert.match(anlamTutarliligi(dondur, { kimlikImzasi: meta.kimlikImzasi, dosyaImzasi: () => "bbbb" }).join("|"), /ezilmiş/);
  assert.deepEqual(anlamTutarliligi(dondur, { kimlikImzasi: meta.kimlikImzasi, dosyaImzasi: () => "aaaa" }), []);
});

test("donmuş eski adres güncelliğini yitirince kullanılmaz; anlam kimliği çapa yerleşimine bağlı", () => {
  assert.equal(eskiAdresKullanilabilir("2027-06-01", "2027-06-01"), true);
  assert.equal(eskiAdresKullanilabilir("2027-06-01", "2027-06-02"), false);
  assert.equal(eskiAdresKullanilabilir(null, "2027-01-01"), false);
  const c = { vakitIlceId: 1, geonameId: 2, countryId: 3, tz: "Europe/Paris" };
  assert.notEqual(anlamKimligi(c), anlamKimligi({ ...c, geonameId: 9 }), "aynı tz, farklı yerleşim = farklı anlam");
});

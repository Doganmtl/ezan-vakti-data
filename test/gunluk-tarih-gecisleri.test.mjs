import "./yardimci/ag-koruma.mjs";
// Günlük içerik yıl çakışması ve tarih geçişleri regresyon paketi (G01–G35 kapsama matrisi; tamamen çevrimdışı/mock).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { yilinGunu, gecerliIsoTarih, gecerliGunKaydi, gununIcerigi, metinBicimle, hutbeArsivi } from "../scripts/gunluk.mjs";
import { gunlukBirlestir } from "../scripts/v1-dogrulama.mjs";

const exec = promisify(execFile);
const parca = (ek = "Örnek geçerli metin en az on karakter.") => ({ m: ek, k: "Kaynak" });
const gunKaydi = (t, g) => ({ t, g, ayet: parca("Ayet metni geçerli uzunlukta."), hadis: parca("Hadis metni geçerli uzunlukta."), dua: parca("Dua metni geçerli uzunlukta.") });

async function sahteProxyIle(t, yanitFn, fn) {
  const srv = http.createServer((req, res) => {
    const r = yanitFn(req);
    res.writeHead(r.status ?? 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(r.body ?? {}));
  });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  t.after(() => new Promise((ok) => srv.close(ok)));
  return fn(`http://127.0.0.1:${srv.address().port}`);
}

test("G01–G15: yıl çakışması (2027-11-21), aynı yıl mükerrer, gelecek/bozuk kayıt, geçersiz tarih, yıl sonu ve artık yıl geçişleri", async () => {
  // G07 & G13: geçersiz tarih metinleri ve artık olmayan yılda 29 Şubat / 366. gün
  for (const kotu of ["invalid", "", "2026-02-29", "2026-02-31", "2026-13-01", "2026-12-32"]) {
    assert.equal(gecerliIsoTarih(kotu), false, kotu);
    assert.throws(() => yilinGunu(kotu), /Geçersiz takvim tarihi/, kotu);
    assert.equal(gecerliGunKaydi([], kotu), null, kotu);
  }
  // G08–G12: takvim ve artık yıl gün numaraları
  assert.equal(yilinGunu("2026-12-31"), 365);
  assert.equal(yilinGunu("2027-01-01"), 1);
  assert.equal(yilinGunu("2026-02-28"), 59);
  assert.equal(yilinGunu("2026-03-01"), 60);
  assert.equal(yilinGunu("2028-02-28"), 59);
  assert.equal(yilinGunu("2028-02-29"), 60);
  assert.equal(yilinGunu("2028-03-01"), 61);
  assert.equal(yilinGunu("2028-12-31"), 366);

  // G01–G06 & G10–G12: gununIcerigi bellek-içi fetch mock ile tam doğrulama
  const origFetch = globalThis.fetch;
  const origEmail = process.env.AWQAT_EMAIL;
  const origPass = process.env.AWQAT_PASSWORD;
  delete process.env.AWQAT_EMAIL;
  delete process.env.AWQAT_PASSWORD;
  const mockOk = (dayOfYear) => {
    globalThis.fetch = async () => ({
      ok: true,
      json: async () => ({ dayOfYear, items: ["ayet", "hadis", "dua"].map((contentTypeCode) => ({ contentTypeCode, title: "Örnek geçerli metin en az on karakter.", source: "Test" })) }),
    });
  };
  try {
    // G01: önceki kayıt yok
    mockOk(325);
    assert.equal((await gununIcerigi("2027-11-21", [])).g, 325);
    // G02: önceki yıl farklı gün numarası
    assert.equal((await gununIcerigi("2027-11-21", [gunKaydi("2026-11-20", 324)])).g, 325);
    // G03: önceki yıl AYNI gün numarası (2026-11-21 g=325 iken 2027-11-21 g=325 KABUL EDİLİR!)
    assert.equal((await gununIcerigi("2027-11-21", [gunKaydi("2026-11-21", 325)])).g, 325);
    // G10/G11 artık yıl: 2027-03-01 g=60 varken 2028-02-29 g=60 KABUL EDİLİR!
    mockOk(60);
    assert.equal((await gununIcerigi("2028-02-29", [gunKaydi("2027-03-01", 60)])).g, 60);
    // G12: artık yıl 366. gün kabul, normal yılda 366 reddedilir (G13)
    mockOk(366);
    assert.equal((await gununIcerigi("2028-12-31", [gunKaydi("2027-12-31", 365)])).g, 366);
    await assert.rejects(() => gununIcerigi("2026-12-31", []), /366\. gününü verdi, bugün 365/);
    // G04: aynı yıl aynı gün numarası ve AYNI tarih (yeniden çekim / zorla) → kabul
    mockOk(325);
    assert.equal((await gununIcerigi("2026-11-21", [gunKaydi("2026-11-21", 325)])).g, 325);
    // G05: aynı yıl aynı gün numarası ve FARKLI önceki tarih → RED!
    await assert.rejects(() => gununIcerigi("2026-11-21", [gunKaydi("2026-11-20", 325)]), /zaten önceki tarihte kayıtlı/);
    // G06: gelecek tarihli veya bozuk tarihli kayıt bugünü engellemez
    assert.equal((await gununIcerigi("2026-11-21", [gunKaydi("2026-12-30", 325), { t: "invalid", g: 325 }])).g, 325);
    // G14/G15: İstanbul gece yarısı ve UTC tarih farkı (2027-11-20 21:05 UTC = 2027-11-21 İstanbul)
    const istGun = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date("2027-11-20T21:05:00Z"));
    assert.equal(istGun, "2027-11-21");
    assert.equal(yilinGunu(istGun), 325);
  } finally {
    globalThis.fetch = origFetch;
    if (origEmail !== undefined) process.env.AWQAT_EMAIL = origEmail;
    if (origPass !== undefined) process.env.AWQAT_PASSWORD = origPass;
  }
});

test("G16–G20: 365, 366, 399, 400 ve 401 günlük arşiv geçişi + bozuk tarih koruması", () => {
  const uret = (baslangic, adet) => {
    const arr = [];
    const d = new Date(`${baslangic}T00:00:00Z`);
    for (let i = 0; i < adet; i++) {
      const t = d.toISOString().slice(0, 10);
      arr.push(gunKaydi(t, yilinGunu(t)));
      d.setUTCDate(d.getUTCDate() + 1);
    }
    return arr;
  };
  const a365 = uret("2026-11-21", 365);
  assert.equal(gunlukBirlestir(a365, gunKaydi("2027-11-21", 325)).length, 366);
  const a399 = uret("2026-11-21", 399);
  const a400 = gunlukBirlestir(a399, gunKaydi("2027-12-25", 359));
  assert.equal(a400.length, 400);
  assert.equal(a400[0].t, "2026-11-21");
  const a401 = gunlukBirlestir(a400, gunKaydi("2027-12-26", 360));
  assert.equal(a401.length, 400);
  assert.equal(a401[0].t, "2026-11-22", "400 sınırı en eski kaydı düşürür");
  assert.equal(a401.at(-1).t, "2027-12-26");
  // Bölüm 15: bozuk eski arşiv kayıtları sessizce silinmez, açık hata fırlatılır ve sağlam dosya korunur
  assert.throws(() => gunlukBirlestir([...a400, { t: "9999-99-99", g: 1 }], null), /geçersiz eski günlük kayıt tarihi/);
  assert.throws(() => gunlukBirlestir([...a400, { g: 2 }], null), /geçersiz eski günlük kayıt tarihi/);
  assert.throws(() => gunlukBirlestir("dizi-degil", null), /dizi değil/);
  assert.throws(() => gunlukBirlestir(a400, { t: "2026-02-31", g: 60 }), /geçersiz günlük kayıt tarihi/);
});

test("G21–G35: proxy/DailyContent kaynak geçişleri, eksik metin/tırnak, 0-kota koruması, Cuma hutbesi bağımsızlığı ve bozuk yayının ezilmemesi", async (t) => {
  // G27 & G29: eksik metin ve tırnak regresyonu
  assert.throws(() => metinBicimle("kısa", "ayet"), /eksik/);
  assert.equal(metinBicimle('""Örnek geçerli metin en az on karakter.""', "hadis"), "Örnek geçerli metin en az on karakter.");
  assert.equal(gecerliGunKaydi([{ ...gunKaydi("2026-11-21", 325), hadis: { m: 'Ona "Gel dedi ve gitti.', k: "K" } }], "2026-11-21"), null, "dengesiz tırnaklı kayıt 0-kota ile kilitlenmez");
  // Hutbe arşivi geçersiz tarihi ve bozuk mevcut hutbe arşivini sessizce silmek yerine reddeder (EK-08)
  assert.throws(() => hutbeArsivi([], [], "2026-02-31"), /Geçersiz hutbe arşivi tarihi/);
  assert.throws(() => hutbeArsivi("dizi-degil", [], "2026-12-21"), /dizi değil/);
  assert.throws(() => hutbeArsivi([{ tarih: "2026-02-31", baslik: "Bozuk" }], [], "2026-12-21"), /geçersiz kayıt/);
  assert.throws(() => hutbeArsivi([{ tarih: "2026-12-18", baslik: "" }], [], "2026-12-21"), /geçersiz kayıt/);

  // G21–G26, G28, G30–G35: izole alt süreçle uçtan uca gunluk.mjs doğrulaması
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gunluk-g21-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const out = path.join(dir, "v1");
  await fs.mkdir(out, { recursive: true });
  const gunlukDosya = path.join(out, "gunluk.json");
  await fs.writeFile(gunlukDosya, JSON.stringify({
    guncelleme: "2026-11-21T05:00:00Z",
    kaynak: { gunluk: "T.C. Diyanet İşleri Başkanlığı — diyanet.gov.tr (Günün Ayeti, Hadisi, Duası)", hutbe: "T.C. Diyanet İşleri Başkanlığı Din Hizmetleri Genel Müdürlüğü" },
    hutbe: { baslik: "Eski Hutbe", tarih: "2026-11-20", pdf: "https://dinhizmetleri.diyanet.gov.tr/Documents/eski.pdf", word: null, ses: null },
    hutbeler: [{ baslik: "Eski Hutbe", tarih: "2026-11-20", pdf: "https://dinhizmetleri.diyanet.gov.tr/Documents/eski.pdf", word: null, ses: null }],
    gunler: [gunKaydi("2026-11-21", 325)],
  }));

  await sahteProxyIle(t, (req) => {
    if (req.url === "/hutbe") return { body: [{ language: "tr", date: "2027-11-19", title: "Yeni Cuma Hutbesi", pdf_url: "https://dinhizmetleri.diyanet.gov.tr/Documents/yeni.pdf" }] };
    if (req.url === "/ok-325") return { body: { dayOfYear: 325, items: ["ayet", "hadis", "dua"].map((c) => ({ contentTypeCode: c, title: "Geçerli Türkçe metin 2027 yılı için.", source: "Test" })) } };
    if (req.url === "/null-day") return { body: { items: ["ayet", "hadis", "dua"].map((c) => ({ contentTypeCode: c, title: "DayOfYear eksik metin örneği.", source: "Test" })) } };
    if (req.url === "/wrong-day") return { body: { dayOfYear: 324, items: ["ayet", "hadis", "dua"].map((c) => ({ contentTypeCode: c, title: "Bayat gün metin örneği.", source: "Test" })) } };
    return { status: 503, body: {} };
  }, async (base) => {
    const ortak = { ...process.env, OUT_DIR: out, TODAY: "2027-11-21", GUNLUK_AR_URL: "", HUTBE_TEST_MODE: "1", HUTBE_URL: `${base}/hutbe`, RETRY_BASE_MS: "1", REQUEST_TIMEOUT_MS: "2000" };
    delete ortak.AWQAT_EMAIL; delete ortak.AWQAT_PASSWORD;

    // G24/G25/G26/G32/G35: günlük kaynak hatalı/yanlış gün/dayOfYear null → mevcut arşiv ezilmez, hutbe yine güncellenir, çıkış kodu 1
    for (const yol of ["/wrong-day", "/null-day", "/503"]) {
      const err = await exec(process.execPath, ["scripts/gunluk.mjs"], { env: { ...ortak, GUNLUK_URL: `${base}${yol}` } }).then(() => null, (e) => e);
      assert.equal(err?.code, 1, yol);
      const j = JSON.parse(await fs.readFile(gunlukDosya, "utf8"));
      assert.equal(j.gunler.length, 1);
      assert.equal(j.gunler[0].t, "2026-11-21");
      assert.equal(j.hutbe.tarih, "2027-11-19", "hutbe günlük hatadan bağımsız güncellenir");
    }

    // G03/G21/G33: 2027-11-21 (g=325) geçerli proxy + hutbe başarısız olsa bile günlük içerik kaydedilir ve önceki hutbe korunur
    await exec(process.execPath, ["scripts/gunluk.mjs"], { env: { ...ortak, GUNLUK_URL: `${base}/ok-325`, HUTBE_URL: `${base}/503` } });
    const j2 = JSON.parse(await fs.readFile(gunlukDosya, "utf8"));
    assert.deepEqual(j2.gunler.map((x) => [x.t, x.g]), [["2026-11-21", 325], ["2027-11-21", 325]]);
    assert.equal(j2.hutbe.tarih, "2027-11-19", "önceki geçerli hutbe korundu");

    // G30/G31/G34: aynı gün yeniden çalıştırma → 0 istek ile geçerli kayıt korunur
    const { stdout } = await exec(process.execPath, ["scripts/gunluk.mjs"], { env: { ...ortak, GUNLUK_URL: `${base}/503`, HUTBE_URL: `${base}/hutbe` } });
    assert.match(stdout, /zaten geçerli/);

    // Bölüm 18 ek doğrulamalar: geçersiz TODAY / boş TODAY canlı hutbe isteği atmadan reddedilir; bozuk/dizi gunluk.json ezilmez
    let hutbeHit = 0;
    await sahteProxyIle(t, (req) => {
      if (req.url === "/hutbe") { hutbeHit++; return { body: [] }; }
      if (req.url === "/Auth/Login") return { body: { success: true, data: { accessToken: "tok" } } };
      if (req.url === "/api/Quota/My?includeUnused=true") return { body: { success: true, data: { date: "2027-11-21T09:00:00+03:00", daily: [{ controllerName: "DailyContent", resultName: "GetDailyContent", period: "Daily", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] }], weekly: [], monthly: [], yearly: [] } } };
      if (req.url === "/api/DailyContent") return { body: { success: true, data: { dayOfYear: "bozuk", verse: "Geçerli ayet metni en az on karakter.", hadith: "Geçerli hadis metni en az on karakter.", pray: "Geçerli dua metni en az on karakter." } } };
      return { status: 503, body: {} };
    }, async (base2) => {
      for (const badToday of ["2026-02-31", ""]) {
        const eBad = await exec(process.execPath, ["scripts/gunluk.mjs"], { env: { ...ortak, TODAY: badToday, GUNLUK_URL: `${base2}/503`, HUTBE_URL: `${base2}/hutbe` } }).then(() => null, (e) => e);
        assert.equal(eBad?.code, 1, `bad TODAY=${badToday}`);
      }
      assert.equal(hutbeHit, 0, "geçersiz TODAY'de hutbe HTTP isteği gönderilmemeli");

      // Bozuk/geçersiz dayOfYear içeren DailyContent kabul edilmez (proxy 503 iken mevcut dosya ezilmez)
      const outDc = path.join(dir, "v1-dc");
      await fs.mkdir(outDc, { recursive: true });
      const dcFile = path.join(outDc, "gunluk.json");
      await fs.writeFile(dcFile, JSON.stringify({ guncelleme: "2026-11-21T05:00:00Z", gunler: [gunKaydi("2026-11-21", 325)] }));
      const eDc = await exec(process.execPath, ["scripts/gunluk.mjs"], {
        env: { ...ortak, OUT_DIR: outDc, TODAY: "2027-11-21", GUNLUK_URL: `${base2}/503`, HUTBE_URL: `${base2}/503`, AWQAT_BASE_URL: base2, AWQAT_EMAIL: "a@b.invalid", AWQAT_PASSWORD: "p" },
      }).then(() => null, (e) => e);
      assert.equal(eDc?.code, 1);
      assert.equal(JSON.parse(await fs.readFile(dcFile, "utf8")).gunler.length, 1);

      // Bozuk JSON, düz nesne olmayan ([]), geçersiz gunler öğesi, geçersiz g no veya bozuk hutbe arşivi içeren gunluk.json ezilmeden hata verir (EK-08)
      const hutbeKaynak = "T.C. Diyanet İşleri Başkanlığı Din Hizmetleri Genel Müdürlüğü";
      const bozukSenaryolar = [
        ["json-bozuk", "{bozuk"],
        ["dizi-kok", "[]"],
        ["gun-tarih-bozuk", JSON.stringify({ gunler: [{ t: "2026-12-20", g: 354 }, { t: "9999-99-99", g: 999 }] })],
        ["gun-no-bozuk", JSON.stringify({ gunler: [{ t: "2026-12-20", g: 400 }] })],
        ["hutbe-dizi-bozuk", JSON.stringify({ kaynak: { hutbe: hutbeKaynak }, hutbeler: "bozuk", gunler: [] })],
        ["hutbe-tarih-bozuk", JSON.stringify({ kaynak: { hutbe: hutbeKaynak }, hutbeler: [{ tarih: "2026-02-31", baslik: "Bozuk" }], gunler: [] })],
      ];
      for (const [ad, bozukIcerik] of bozukSenaryolar) {
        const outB = path.join(dir, `v1-bozuk-${ad}`);
        await fs.mkdir(outB, { recursive: true });
        const bf = path.join(outB, "gunluk.json");
        await fs.writeFile(bf, bozukIcerik);
        const eB = await exec(process.execPath, ["scripts/gunluk.mjs"], { env: { ...ortak, OUT_DIR: outB, GUNLUK_URL: `${base}/ok-325`, HUTBE_URL: `${base2}/503` } }).then(() => null, (e) => e);
        assert.equal(eB?.code, 1, ad);
        assert.equal(await fs.readFile(bf, "utf8"), bozukIcerik, `${ad}: bozuk dosya ezilmedi`);
      }
    });
  });
});

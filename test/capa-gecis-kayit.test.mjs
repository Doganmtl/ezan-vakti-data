// Konsolidasyon: gecisKaydet otomasyonu (katalog güncellemesi onaysız geçer, çapa değişimi onaysız geçmez), çok sürümlü anlam adresleri, anlam parmak izi.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gecisKaydet, anlamKimligi, anlamTutarliligi, vakitAdresleri, gecisDefteriDogrula } from "../scripts/resmi/capa-gecis.mjs";

const KOK = path.resolve(new URL("..", import.meta.url).pathname);
function depo() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "capa-kayit-"));
  fs.cpSync(path.join(KOK, "docs/v1/yurtdisi/resmi"), path.join(d, "docs/v1/yurtdisi/resmi"), { recursive: true });
  fs.mkdirSync(path.join(d, "config"));
  for (const f of ["capa-gecis.json", "capa-taban.json"]) fs.copyFileSync(path.join(KOK, "config", f), path.join(d, "config", f));
  const eski = fs.mkdtempSync(path.join(os.tmpdir(), "capa-eski-"));
  fs.cpSync(path.join(d, "docs/v1/yurtdisi/resmi"), eski, { recursive: true });
  return { d, eski, R: path.join(d, "docs/v1/yurtdisi/resmi") };
}
const oku = (y) => JSON.parse(fs.readFileSync(y, "utf8"));
const yaz = (y, v) => fs.writeFileSync(y, JSON.stringify(v) + "\n");
const yeniYerlesim = (R) => { const y = path.join(R, "sehirler/15.json"), l = oku(y); l.push({ ...l[0], id: 999000111, ad: "Yeniköy-Test" }); yaz(y, l); };

test("çapa değiştirmeyen katalog güncellemesi: onay/manuel kayıt gerekmez, imza zinciri otomatik; tekrar çalışma bozmaz", async () => {
  const { d, eski, R } = depo();
  yeniYerlesim(R);
  const defterOnce = fs.readFileSync(path.join(d, "config/capa-gecis.json"), "utf8");
  const r = await gecisKaydet({ repo: d, eskiDizin: eski });
  assert.equal(r.tur, "katalog"); assert.equal(r.anlamAdresi, 0);
  assert.equal(fs.readFileSync(path.join(d, "config/capa-gecis.json"), "utf8"), defterOnce, "çapa defteri değişmez (onay gerekmeyen geçiş)");
  const t = oku(path.join(R, "tasima.json")), m = oku(path.join(R, "meta.json"));
  assert.equal(t.katalogImza, m.kimlikImzasi); assert.equal(t.gecisler.at(-1).tur, "katalog");
  assert.deepEqual(anlamTutarliligi(t, { kimlikImzasi: m.kimlikImzasi }), []);
  const ikinci = await gecisKaydet({ repo: d, eskiDizin: R }); // yayındaki = yeni: değişim yok
  assert.equal(ikinci.degisimYok, true);
});

test("katalog değişmediyse hiçbir şey yazılmaz", async () => {
  const { d, R } = depo();
  const once = fs.readFileSync(path.join(R, "tasima.json"), "utf8");
  const r = await gecisKaydet({ repo: d, eskiDizin: R });
  assert.equal(r.degisimYok, true); assert.equal(fs.readFileSync(path.join(R, "tasima.json"), "utf8"), once);
});

test("çapa değişimi onaysız işlenmez; aynı tz/<250 km olsa da yeni anlam adresi; ikinci değişim zincirlenir, sürümler tarihsel adresine gider", async () => {
  const { d, eski, R } = depo();
  const mY = path.join(R, "meta.json"), m = oku(mY);
  const defter = oku(path.join(d, "config/capa-gecis.json"));
  const kullanilan = new Set(defter.gecisler.flatMap((g) => g.degisiklikler.map((x) => x.vakitIlceId)));
  const c = m.capalar.find((x) => !kullanilan.has(x.vakitIlceId));
  const eskiGeo = c.geonameId;
  c.geonameId = eskiGeo + 1; yaz(mY, m);
  await assert.rejects(() => gecisKaydet({ repo: d, eskiDizin: eski, gecisId: "test-capa-1" }), /onay/);
  const onay = { veren: "Dogan", tarih: "2026-12-13", kaynak: "test" };
  const r = await gecisKaydet({ repo: d, eskiDizin: eski, gecisId: "test-capa-1", onay });
  assert.equal(r.anlamAdresi, 1);
  let t = oku(path.join(R, "tasima.json"));
  const a1 = t.anlamlar.find((x) => x.vakitIlceId === c.vakitIlceId);
  assert.equal(a1.neden, "capa-yerlesimi"); assert.equal(a1.eskiAdres, `yurtdisi/vakitler/${c.vakitIlceId}.json`); assert.equal(a1.sira, 1);
  assert.deepEqual(gecisDefteriDogrula(oku(path.join(d, "config/capa-gecis.json")), oku(mY).capalar, oku(path.join(d, "config/capa-taban.json")), t), []);
  const eski2 = fs.mkdtempSync(path.join(os.tmpdir(), "capa-eski2-")); fs.cpSync(R, eski2, { recursive: true });
  const m2 = oku(mY); m2.capalar.find((x) => x.vakitIlceId === c.vakitIlceId).geonameId = eskiGeo + 2; yaz(mY, m2);
  await gecisKaydet({ repo: d, eskiDizin: eski2, gecisId: "test-capa-2", onay });
  t = oku(path.join(R, "tasima.json"));
  const [b1, b2] = t.anlamlar.filter((x) => x.vakitIlceId === c.vakitIlceId);
  assert.equal(b2.sira, 2); assert.equal(b2.eskiAdres, b1.adres); assert.notEqual(b1.adres, b2.adres);
  const [g1, g2] = t.gecisler.slice(-2);
  assert.equal(vakitAdresleri(t, c.vakitIlceId, { yerelKatalogImza: g1.onceki }).oku, `yurtdisi/vakitler/${c.vakitIlceId}.json`);
  assert.equal(vakitAdresleri(t, c.vakitIlceId, { yerelKatalogImza: g1.sonraki }).oku, b1.adres);
  assert.equal(vakitAdresleri(t, c.vakitIlceId, { yerelKatalogImza: g2.sonraki }).oku, b2.adres);
  assert.equal(vakitAdresleri(t, c.vakitIlceId, { yerelKatalogImza: g2.sonraki }).yaz, b2.adres);
  const bozuk = structuredClone(t); bozuk.anlamlar.find((x) => x.sira === 2 && x.vakitIlceId === c.vakitIlceId).eskiAdres = "yurtdisi/vakitler/1.json";
  assert.match(anlamTutarliligi(bozuk, { kimlikImzasi: oku(mY).kimlikImzasi }).join("|"), /zinciri kopuk/);
});

test("anlam parmak izi: koordinat, yerleşim, ülke, tz ve sürüm sırası ayrı ayrı değiştirir; deterministik", () => {
  const c = { vakitIlceId: 1, geonameId: 2, countryId: 3, tz: "Europe/Paris", lat: 48.1, lon: 2.3 };
  const h = anlamKimligi(c);
  assert.equal(h, anlamKimligi({ ...c }));
  for (const f of [{ geonameId: 9 }, { countryId: 4 }, { tz: "Europe/London" }, { lat: 49.1 }, { lon: 3.3 }]) assert.notEqual(anlamKimligi({ ...c, ...f }), h, JSON.stringify(f));
  assert.notEqual(anlamKimligi(c, 2), h);
});

test("ortak kapsam tablosu: anlam/ya adresleri tanınır, biçim dışı yol ve traversal reddedilir; kimlik yoldan doğru çıkar", async () => {
  const { yolKapsamda, yoldanId } = await import("../scripts/resmi/yayin-kapsam.mjs");
  const v = "yurtdisi-vakit";
  for (const y of ["docs/v1/yurtdisi/vakitler/12.json", "docs/v1/yurtdisi/vakitler-anlam/12473-b4db3404254e.json", "docs/v1/yurtdisi/vakitler-ya/12.json", "docs/v1/yurtdisi/vakit-meta.json"]) assert.ok(yolKapsamda(v, y), y);
  for (const y of ["docs/v1/yurtdisi/vakitler-anlam/12473.json", "docs/v1/yurtdisi/vakitler-anlam/12473-XYZ.json", "docs/v1/yurtdisi/resmi/tasima.json", "docs/v1/yurtdisi/resmi/meta.json", "docs/v1/yurtdisi/vakitler/../x.json", "docs/v1/yurtdisi/vakitler/a.json"]) assert.ok(!yolKapsamda(v, y), y);
  assert.equal(yoldanId("docs/v1/yurtdisi/vakitler-anlam/12473-b4db34042540.json"), 12473, "hex sonundaki rakamlar kimlik sanılmaz");
  assert.equal(yoldanId("docs/v1/yurtdisi/vakitler/12.json"), 12);
});

test("motor: anlamlı kimliğin dosyası anlam adresinden okunur/yazılır; eski adresteki dosya o kimlik için sayılmaz", async () => {
  const M = await import("../scripts/resmi/yurtdisi-vakit-motor.mjs");
  const t = oku(path.join(KOK, "docs/v1/yurtdisi/resmi/tasima.json"));
  const a = t.anlamlar[0];
  assert.equal(M.vakitDosyaYolu("docs/v1/yurtdisi", t, a.vakitIlceId), path.join("docs/v1/yurtdisi", a.adres.replace(/^yurtdisi\//, "")));
  assert.equal(M.vakitDosyaYolu("docs/v1/yurtdisi", t, 15787), path.join("docs/v1/yurtdisi", "vakitler/15787.json"));
  const d = await M.durumlariOku(path.join(KOK, "docs/v1/yurtdisi"), [{ vakitIlceId: a.vakitIlceId, tz: "Asia/Shanghai" }], { bugun: "2026-12-13", simdi: "2026-12-13T00:00:00Z" });
  assert.ok(["yok", "eksik"].includes(d.get(a.vakitIlceId).durum) || d.get(a.vakitIlceId).dosya == null, JSON.stringify(d.get(a.vakitIlceId)).slice(0, 120));
});

test("O5 (B): aynı girdili vadesi gelmiş karantina 7 günlük kontrollü örnekleme ile denenir; girdi değişirse/parmak izi yoksa/politika her-zaman ise normal vade", async () => {
  const M = await import("../scripts/resmi/yurtdisi-vakit-motor.mjs");
  const bugun = "2026-12-20";
  const hedefler = Array.from({ length: 12 }, (_, i) => ({ vakitIlceId: 100 + i, lat: 1, lon: 2, tz: "Europe/Paris" }));
  const durumlar = new Map(hedefler.map((h) => [h.vakitIlceId, { durum: "eksik" }]));
  const fp = (k, h) => M.girdiParmakIzi({ id: k.id, kod: k.kod, katalogImza: "K1", lat: h.lat, lon: h.lon, tz: h.tz });
  const kayit = (id, kod, girdi) => ({ id, kod, ilkRed: "2026-11-01", sonRed: "2026-11-02", deneme: 1, sonrakiDeneme: "2026-12-02", ...(girdi ? { girdi } : {}) });
  const kar = hedefler.map((h) => kayit(h.vakitIlceId, "GECE_YARISI", fp({ id: h.vakitIlceId, kod: "GECE_YARISI" }, h)));
  const orn = { politika: (k) => (k.kod === "DOGRULAMA" ? "her-zaman" : "yol-a-acik"), girdi: fp };
  const bu = M.adaylariSec(hedefler, durumlar, kar, bugun, orn).map((h) => h.vakitIlceId);
  assert.equal(bu.length, M.ORNEKLEME_BOYUT, "12 aynı girdili kayıttan yalnız örneklem denenir");
  assert.deepEqual(bu, M.adaylariSec(hedefler, durumlar, kar, bugun, orn).map((h) => h.vakitIlceId), "deterministik");
  const sonraki = M.adaylariSec(hedefler, durumlar, kar, "2026-12-27", orn).map((h) => h.vakitIlceId);
  assert.notDeepEqual(sonraki, bu, "ertesi 7 günlük dönemde farklı örneklem (rotasyon)");
  assert.equal(M.adaylariSec(hedefler, durumlar, kar, bugun).length, 12, "örnekleme verilmezse eski davranış");
  // girdi değişti → tümü aday (ör. katalog imzası değişti)
  const degisti = M.adaylariSec(hedefler, durumlar, kar, bugun, { ...orn, girdi: (k, h) => fp(k, h) + "x" }).length;
  assert.equal(degisti, 12);
  // parmak izi olmayan eski kayıtlar normal vadeyle aday; her-zaman politikası örneklenmez
  assert.equal(M.adaylariSec(hedefler, durumlar, hedefler.map((h) => kayit(h.vakitIlceId, "GECE_YARISI")), bugun, orn).length, 12);
  assert.equal(M.adaylariSec(hedefler, durumlar, hedefler.map((h) => kayit(h.vakitIlceId, "DOGRULAMA", fp({ id: h.vakitIlceId, kod: "DOGRULAMA" }, h))), bugun, orn).length, 12);
  // vadesi gelmemiş kayıt hiçbir koşulda aday olmaz
  assert.equal(M.adaylariSec(hedefler, durumlar, kar.map((k) => ({ ...k, sonrakiDeneme: "2027-01-01" })), bugun, orn).length, 0);
  // karantina kaydı: parmak izi biçimi doğrulanır
  assert.throws(() => M.karantinaDogrula([{ ...kar[0], girdi: "zz" }]));
  assert.equal(M.karantinayaAl(null, { id: 5, kod: "GECE_YARISI", bugun, girdi: "0123456789abcdef" }).girdi, "0123456789abcdef");
});

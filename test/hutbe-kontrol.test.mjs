import "./yardimci/ag-koruma.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {
  hutbeCalismaKarari,
  gecerliYayimliHutbeVarMi,
  resmiBayramIlkGunu,
  CUMA_ANA_CRON,
  CUMA_TEKRAR_CRON,
  CUMA_SAATLIK_CRONLAR,
  arananHutbeGunu,
} from "../scripts/hutbe-kontrol.mjs";

const HUTBE_KAYNAK = "T.C. Diyanet İşleri Başkanlığı Din Hizmetleri Genel Müdürlüğü";
const diniGunler = JSON.parse(await fs.readFile("docs/v1/dini-gunler.json", "utf8"));

const ornekGunluk = (hutbeler, kaynak = { hutbe: HUTBE_KAYNAK }) => ({
  guncelleme: "2026-12-25T02:01:00.000Z",
  kaynak,
  hutbe: hutbeler[0] ?? null,
  hutbeler,
  gunler: [],
});

const cumaKaydi = (tarih, extra = {}) => ({
  baslik: "Söz Sorumluluğu",
  tarih,
  pdf: `https://dinhizmetleri.diyanet.gov.tr/Documents/Hutbe-${tarih}.pdf`,
  word: null,
  ses: null,
  ...extra,
});

const bayramKaydi = (tarih, baslik = "Ramazan Bayramı", extra = {}) => ({
  baslik,
  tarih,
  pdf: `https://dinhizmetleri.diyanet.gov.tr/Documents/Bayram-${tarih}.pdf`,
  word: null,
  ses: null,
  ...extra,
});

test("Cuma 05:00 TSİ ana kontrolü her zaman çalışır, 09:00 geçerli hutbe varsa erken çıkar", () => {
  const gecerli = ornekGunluk([cumaKaydi("2026-12-25")]);
  const r05 = hutbeCalismaKarari({ olay: "schedule", schedule: CUMA_ANA_CRON, simdi: "2026-12-25T02:00:00Z", gunlukVeri: gecerli, diniGunler });
  assert.equal(r05.calistir, true);

  const r09 = hutbeCalismaKarari({ olay: "schedule", schedule: CUMA_TEKRAR_CRON, simdi: "2026-12-25T06:00:00Z", gunlukVeri: gecerli, diniGunler });
  assert.equal(r09.calistir, false);
});

test("Cuma 09:00 eksik, eski tarihli, sahte bağlantılı, kaynaksız veya bozuk gunluk.json'da yeniden dener", () => {
  const eskiTarih = ornekGunluk([cumaKaydi("2026-12-18")]);
  assert.equal(hutbeCalismaKarari({ olay: "schedule", schedule: CUMA_TEKRAR_CRON, simdi: "2026-12-25T06:00:00Z", gunlukVeri: eskiTarih, diniGunler }).calistir, true);

  const sahteLink = ornekGunluk([cumaKaydi("2026-12-25", { pdf: "https://example.invalid/x.pdf", word: null })]);
  assert.equal(gecerliYayimliHutbeVarMi(sahteLink, "2026-12-25", "cuma"), false);
  assert.equal(hutbeCalismaKarari({ olay: "schedule", schedule: CUMA_TEKRAR_CRON, simdi: "2026-12-25T06:00:00Z", gunlukVeri: sahteLink, diniGunler }).calistir, true);

  const kaynaksiz = ornekGunluk([cumaKaydi("2026-12-25")], { hutbe: "Bilinmeyen" });
  assert.equal(hutbeCalismaKarari({ olay: "schedule", schedule: CUMA_TEKRAR_CRON, simdi: "2026-12-25T06:00:00Z", gunlukVeri: kaynaksiz, diniGunler }).calistir, true);

  const bozuk = null;
  assert.equal(hutbeCalismaKarari({ olay: "schedule", schedule: CUMA_TEKRAR_CRON, simdi: "2026-12-25T06:00:00Z", gunlukVeri: bozuk, diniGunler }).calistir, true);
});

test("Cuma ve Bayram aynı güne denk gelirse (2026-03-20) 09:00 ikisini de arar", () => {
  assert.ok(resmiBayramIlkGunu(diniGunler, "2026-03-20"));
  const yalnizCuma = ornekGunluk([cumaKaydi("2026-03-20")]);
  assert.equal(hutbeCalismaKarari({ olay: "schedule", schedule: CUMA_TEKRAR_CRON, simdi: "2026-03-20T06:00:00Z", gunlukVeri: yalnizCuma, diniGunler }).calistir, true);

  const ikisiDeVar = ornekGunluk([bayramKaydi("2026-03-20"), cumaKaydi("2026-03-20")]);
  assert.equal(hutbeCalismaKarari({ olay: "schedule", schedule: CUMA_TEKRAR_CRON, simdi: "2026-03-20T06:00:00Z", gunlukVeri: ikisiDeVar, diniGunler }).calistir, false);
});

test("Cuma dışı 2027 Ramazan ve Kurban Bayramı 1. Günleri 05:00'te çalışır, 09:00'da geçerliyse erken çıkar", () => {
  // 2027-03-09 Salı (Ramazan Bayramı 1. Gün)
  assert.equal(hutbeCalismaKarari({ olay: "schedule", schedule: "0 2 9 3 *", simdi: "2027-03-09T02:00:00Z", gunlukVeri: ornekGunluk([]), diniGunler }).calistir, true);
  assert.equal(hutbeCalismaKarari({ olay: "schedule", schedule: "0 6 9 3 *", simdi: "2027-03-09T06:00:00Z", gunlukVeri: ornekGunluk([]), diniGunler }).calistir, true);
  assert.equal(hutbeCalismaKarari({ olay: "schedule", schedule: "0 6 9 3 *", simdi: "2027-03-09T06:00:00Z", gunlukVeri: ornekGunluk([bayramKaydi("2027-03-09")]), diniGunler }).calistir, false);

  // 2027-05-16 Pazar (Kurban Bayramı 1. Gün)
  assert.equal(hutbeCalismaKarari({ olay: "schedule", schedule: "0 2 16 5 *", simdi: "2027-05-16T02:00:00Z", gunlukVeri: ornekGunluk([]), diniGunler }).calistir, true);
  assert.equal(hutbeCalismaKarari({ olay: "schedule", schedule: "0 6 16 5 *", simdi: "2027-05-16T06:00:00Z", gunlukVeri: ornekGunluk([bayramKaydi("2027-05-16", "Kurban Bayramı")]), diniGunler }).calistir, false);
});

test("2027 sonrası süresi dolmuş bayram cronu dış istek atmadan erken çıkar ve bakım uyarısı üretir", () => {
  const r2028 = hutbeCalismaKarari({ olay: "schedule", schedule: "0 2 9 3 *", simdi: "2028-03-09T02:00:00Z", gunlukVeri: ornekGunluk([]), diniGunler });
  assert.equal(r2028.calistir, false);
  assert.match(r2028.uyari ?? "", /2027-12-31/);
});

test("workflow_dispatch her zaman çalışır", () => {
  const gecerli = ornekGunluk([cumaKaydi("2026-12-25")]);
  assert.equal(hutbeCalismaKarari({ olay: "workflow_dispatch", schedule: "", simdi: "2026-12-25T06:00:00Z", gunlukVeri: gecerli, diniGunler }).calistir, true);
});

test("Türkçe ekli Bayramın/Bayramlaşma sözcükleri ve başlığında Bayram geçen normal Cuma hutbesi yanlış tetikleme yapmaz", () => {
  const cumaBayramli = ornekGunluk([cumaKaydi("2026-12-25", { baslik: "Bayramın Sevinci ve Kardeşlik" })]);
  assert.equal(gecerliYayimliHutbeVarMi(cumaBayramli, "2026-12-25", "cuma"), true);
  assert.equal(gecerliYayimliHutbeVarMi(cumaBayramli, "2026-12-25", "bayram"), false);
  const r09 = hutbeCalismaKarari({ olay: "schedule", schedule: CUMA_TEKRAR_CRON, simdi: "2026-12-25T06:00:00Z", gunlukVeri: cumaBayramli, diniGunler });
  assert.equal(r09.calistir, false);
});

test("Perşembe akşamı saatlik deneme yarınki Cuma'nın hutbesini arar; yayımlanınca erken çıkar", () => {
  assert.equal(arananHutbeGunu("2026-12-31"), "2027-01-01"); // Perşembe → Cuma (yıl geçişi)
  assert.equal(arananHutbeGunu("2027-01-01"), "2027-01-01"); // Cuma → aynı gün
  const gecenHafta = ornekGunluk([cumaKaydi("2026-12-25")]);
  const yeni = ornekGunluk([cumaKaydi("2027-01-01"), cumaKaydi("2026-12-25")]);
  for (const schedule of CUMA_SAATLIK_CRONLAR) {
    // 18:00 TSİ, gecikmeyle 23:30 TSİ, gece yarısından sonra 00:30 TSİ ve Cuma öğleden sonra başlayan koşular
    for (const simdi of ["2026-12-31T15:00:00Z", "2026-12-31T20:30:00Z", "2026-12-31T21:30:00Z", "2027-01-01T12:00:00Z"]) {
      const karar = (gunlukVeri) => hutbeCalismaKarari({ olay: "schedule", schedule, simdi, gunlukVeri, diniGunler });
      assert.equal(karar(gecenHafta).calistir, true, `${schedule} ${simdi}`);
      assert.match(karar(gecenHafta).neden, /^2027-01-01 /);
      assert.equal(karar(yeni).calistir, false, `${schedule} ${simdi}`);
      assert.equal(karar(null).calistir, true);
    }
  }
});

test("Cuma'ya denk gelen Bayram 1. Gün (2026-03-20) için Perşembe akşamı iki hutbe aranır", () => {
  const karar = (gunlukVeri) => hutbeCalismaKarari({ olay: "schedule", schedule: "0 15-23 * * 4", simdi: "2026-03-19T16:00:00Z", gunlukVeri, diniGunler });
  assert.equal(karar(ornekGunluk([cumaKaydi("2026-03-20")])).calistir, true);
  assert.equal(karar(ornekGunluk([bayramKaydi("2026-03-20"), cumaKaydi("2026-03-20")])).calistir, false);
});

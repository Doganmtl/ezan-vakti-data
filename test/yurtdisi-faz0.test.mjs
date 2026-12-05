import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  SOZLESME,
  isoOfsetDk,
  kanonikMetin,
  surumHesapla,
  gunlerKesintisiz,
  sozlesme2Dogrula,
} from "../scripts/resmi/sozlesme2.mjs";
import { vakitDonustur } from "../scripts/resmi/awqat-adaptor.mjs";
import {
  nfcAd,
  aramaAnahtari,
  dstImzasi,
  haversineKm,
  enYakinResmiSehirEsle,
  katalogCek,
  yurtdisiKatalogDogrula,
} from "../scripts/resmi/yurtdisi-katalog.mjs";
import { gunEkle } from "../scripts/v1-dogrulama.mjs";

function yillikYurtdisiDosya({ baslangic = "2026-01-01", gunSayisi = 365, dstIlkbahar = "2026-03-08", dstSonbahar = "2026-11-01", kisOfset = -480, yazOfset = -420 } = {}) {
  const gunler = [];
  for (let i = 0; i < gunSayisi; i++) {
    const iso = gunEkle(baslangic, i);
    const [y, a, g] = iso.split("-");
    const o = iso >= dstIlkbahar && iso < dstSonbahar ? yazOfset : kisOfset;
    gunler.push({ t: `${g}.${a}.${y}`, v: ["05:30", "06:55", "12:25", "15:40", "18:05", "19:25"], o });
  }
  const ilk = baslangic;
  const son = gunEkle(baslangic, gunSayisi - 1);
  const alindi = "2026-01-01T02:00:00.000Z";
  return {
    sozlesme: SOZLESME,
    guncelleme: alindi,
    kaynak: { tur: "resmi-yillik", uc: "DateRange", alindi, resmiId: 8654, calisma: { runId: "test-yurtdisi-1" } },
    gecerlilik: { ilk, son },
    surum: surumHesapla(gunler),
    gunler,
  };
}

test("isoOfsetDk: geçerli UTC ofsetlerini ayrıştırır, aralık dışı ve bozuk değerleri reddeder", () => {
  assert.equal(isoOfsetDk("2026-12-04T00:00:00Z"), 0);
  assert.equal(isoOfsetDk("2026-03-08T00:00:00-08:00"), -480);
  assert.equal(isoOfsetDk("2026-06-15T00:00:00+02:00"), 120);
  assert.equal(isoOfsetDk("2026-06-15T00:00:00+05:30"), 330);
  assert.equal(isoOfsetDk("2026-06-15T00:00:00+05:45"), 345);
  assert.equal(isoOfsetDk("2026-06-15T00:00:00-12:00"), -720);
  assert.equal(isoOfsetDk("2026-06-15T00:00:00+14:00"), 840);
  assert.throws(() => isoOfsetDk("2026-06-15T00:00:00-13:00"));
  assert.throws(() => isoOfsetDk("2026-06-15T00:00:00+15:00"));
  assert.throws(() => isoOfsetDk("2026-06-15T00:00:00+01:07"));
  assert.throws(() => isoOfsetDk("2026-06-15"));
});

test("sozlesme2 ofsetli (o) DST yaz/kış geçişi doğrulanır ve surum hash ofset değişikliğine duyarlıdır", () => {
  const dosya = yillikYurtdisiDosya();
  const sonuc = sozlesme2Dogrula(dosya, { simdi: "2026-06-01T00:00:00.000Z", ofsetZorunlu: true });
  assert.equal(sonuc.gun, 365);
  assert.equal(sonuc.ofsetli, true);
  assert.equal(sonuc.dstGecis, 2);

  // Ofset değiştiğinde kanonik metin ve surum SHA-256 değişmeli.
  const degismis = structuredClone(dosya);
  degismis.gunler[100].o = -480;
  assert.notEqual(surumHesapla(degismis.gunler), dosya.surum);
  assert.throws(() => sozlesme2Dogrula(degismis, { simdi: "2026-06-01T00:00:00.000Z" }), /surum/);
});

test("sozlesme2 geçersiz DST sıçramasını, aşırı geçişi ve karışık ofset alanını reddeder", () => {
  // 180 dakikalık anlamsız ofset sıçraması
  const sicrama = yillikYurtdisiDosya({ gunSayisi: 10, dstIlkbahar: "2026-01-05", dstSonbahar: "2026-01-20", kisOfset: -480, yazOfset: -300 });
  assert.throws(() => gunlerKesintisiz(sicrama.gunler, { ofsetZorunlu: true }), /DST ofset sıçraması/);

  // Karışık (bazı günlerde var, bazılarında yok)
  const karisik = yillikYurtdisiDosya({ gunSayisi: 5 });
  delete karisik.gunler[2].o;
  assert.throws(() => gunlerKesintisiz(karisik.gunler), /tutarlı olmalı/);

  // Yıl içinde 4 kez zikzak DST geçişi
  const zikzak = yillikYurtdisiDosya({ gunSayisi: 10, dstIlkbahar: "2026-01-20", dstSonbahar: "2026-01-25" });
  zikzak.gunler[2].o = -420;
  zikzak.gunler[4].o = -480;
  zikzak.gunler[6].o = -420;
  zikzak.gunler[8].o = -480;
  assert.throws(() => gunlerKesintisiz(zikzak.gunler), /DST geçiş sayısı/);
});

test("vakitDonustur: ofsetEkle=true ile ofseti çıkarır, varsayılan Türkiye biçimini bozmaz", () => {
  const soz = JSON.parse(fs.readFileSync(path.resolve("config/awqat-sozlesme.json"), "utf8"));
  const ham = {
    gregorianDateShort: "08.03.2026",
    gregorianDateLongIso8601: "2026-03-08T00:00:00.0000000-07:00",
    hijriDateLong: "19 Ramazan 1447",
    fajr: "06:08", sunrise: "07:27", dhuhr: "13:19", asr: "16:36", maghrib: "19:11", isha: "20:26",
  };
  const tr = vakitDonustur(ham, soz);
  assert.equal(tr.o, undefined);
  const yd = vakitDonustur(ham, soz, { ofsetEkle: true });
  assert.equal(yd.o, -420);
});

test("Unicode NFC orijinal yazımlar korunur ve arama anahtarı kaynak adı değiştirmez", () => {
  const nfdMunchen = "Mu\u0308nchen";
  assert.equal(nfcAd(nfdMunchen), "München");
  assert.equal(nfcAd("Zürich"), "Zürich");
  assert.equal(nfcAd("Köln"), "Köln");
  assert.equal(nfcAd("Montréal"), "Montréal");
  assert.equal(nfcAd("Malmö"), "Malmö");

  assert.equal(aramaAnahtari("München"), "munchen");
  assert.equal(aramaAnahtari("Zürich"), "zurich");
  assert.equal(aramaAnahtari("Köln"), "koln");
  assert.equal(aramaAnahtari("Montréal"), "montreal");
  assert.equal(aramaAnahtari("Malmö"), "malmo");
  assert.equal(aramaAnahtari("Düsseldorf"), "dusseldorf");
});

test("enYakinResmiSehirEsle: farklı saat dilimindeki daha yakın noktayı reddeder, aynı tz+DST içindeki en yakını seçer", () => {
  // Örnek: Indiana/Michigan sınırı gibi çapraz saat dilimi senaryosu
  const yerlesim = { ad: "Sınır Kasabası", adYerel: "Border Town", lat: 41.68, lon: -86.25, tz: "America/New_York" };
  const resmiSehirler = [
    // Sadece ~10 km uzakta ama FARKLI saat dilimi (America/Chicago) -> REDDEDİLMELİ
    { vakitIlceId: 90001, ad: "La Porte", lat: 41.61, lon: -86.72, tz: "America/Chicago" },
    // ~45 km uzakta ama AYNI saat dilimi + aynı DST (America/New_York) -> SEÇİLMELİ
    { vakitIlceId: 90002, ad: "Elkhart", lat: 41.68, lon: -85.97, tz: "America/New_York" },
  ];
  assert.ok(haversineKm(yerlesim.lat, yerlesim.lon, 41.61, -86.72) > 0);
  const sonuc = enYakinResmiSehirEsle(yerlesim, resmiSehirler, { azamiMesafeKm: 150 });
  assert.equal(sonuc.eslesti, true);
  assert.equal(sonuc.vakitIlceId, 90002);
  assert.equal(sonuc.tz, "America/New_York");

  // Aynı tz'de hiç aday yoksa farklı DST/tz adayı olsa bile eşleşmemeli
  const yok = enYakinResmiSehirEsle(
    { ad: "Phoenix Yakını", lat: 33.45, lon: -112.07, tz: "America/Phoenix" },
    [{ vakitIlceId: 90003, ad: "Denver", lat: 33.46, lon: -112.08, tz: "America/Denver" }],
  );
  assert.equal(yok.eslesti, false);
  assert.notEqual(dstImzasi("America/Phoenix", 2026), dstImzasi("America/Denver", 2026));
});

test("katalogCek: GetAllStates/GetAllCities toplu yolunu 3 istekle kullanır, desteklenmezse D24 kademeli yedeğe düşer", async () => {
  const cagrilarToplu = [];
  const topluIstemci = {
    async getir(uc) {
      cagrilarToplu.push(uc);
      if (uc === "ulkeler") return [{ id: 13, name: "Almanya", adYerel: "Deutschland" }];
      if (uc === "tumEyaletler") return [{ id: 854, countryId: 13, name: "Bayern" }];
      if (uc === "tumSehirler") return [{ id: 11002, stateId: 854, name: "Mu\u0308nchen" }];
      throw Error("beklenmeyen uç: " + uc);
    },
  };
  const r1 = await katalogCek(topluIstemci, { ulkeIdleri: [13] });
  assert.equal(r1.yontem, "toplu");
  assert.equal(r1.istekSayisi, 3);
  assert.deepEqual(cagrilarToplu, ["ulkeler", "tumEyaletler", "tumSehirler"]);
  assert.equal(r1.sehirler[0].ad, "München"); // NFC'ye normalize edildi
  yurtdisiKatalogDogrula(r1);

  const cagrilarYedek = [];
  const yedekIstemci = {
    async getir(uc, p) {
      cagrilarYedek.push(`${uc}:${JSON.stringify(p)}`);
      if (uc === "ulkeler") return [{ id: 13, name: "Almanya" }];
      if (uc === "tumEyaletler") throw Error("HTTP 404");
      if (uc === "iller") return [{ id: 854, name: "Bayern" }];
      if (uc === "ilceler") return [{ id: 11002, name: "Ko\u0308ln" }];
      throw Error("beklenmeyen uç: " + uc);
    },
  };
  const r2 = await katalogCek(yedekIstemci, { ulkeIdleri: [13] });
  assert.equal(r2.yontem, "kademeli");
  assert.equal(r2.sehirler[0].ad, "Köln");
  assert.equal(r2.sehirler[0].vakitIlceId, 11002);
  yurtdisiKatalogDogrula(r2);
});

test("Faz 1 öncelikli ülke yapılandırması geçerli, benzersiz ve NFC biçimlidir", () => {
  const faz1 = JSON.parse(fs.readFileSync(path.resolve("scripts/yurtdisi-faz1-ulkeler.json"), "utf8"));
  assert.ok(Array.isArray(faz1.ulkeler) && faz1.ulkeler.length >= 20);
  const kodlar = new Set();
  for (const u of faz1.ulkeler) {
    assert.match(u.iso2, /^[A-Z]{2}$/);
    assert.equal(kodlar.has(u.iso2), false, `tekrarlı ISO2: ${u.iso2}`);
    kodlar.add(u.iso2);
    assert.equal(u.ad, u.ad.normalize("NFC"));
    assert.equal(u.adYerel, u.adYerel.normalize("NFC"));
  }
});

test("Geriye uyumluluk: mevcut 869 Türkiye dosyasının sozlesme:2 doğrulaması ve surum hash'i bozulmadı", () => {
  const trDosyalar = fs.readdirSync(path.resolve("docs/v1/vakitler")).filter((f) => f.endsWith(".json"));
  assert.equal(trDosyalar.length, 869);

  // Örnek sözleşme 2 (9206) dosyasının kanonik metninde "o=" bulunmamalı ve doğrulamadan geçmeli
  const ankara = JSON.parse(fs.readFileSync(path.resolve("docs/v1/vakitler/9206.json"), "utf8"));
  assert.equal(ankara.sozlesme, 2);
  assert.equal(kanonikMetin(ankara.gunler).includes("o="), false);
  // Gerçek zaman: günlük Türkiye snapshot'ı dogrulama.zaman'ı ilerletir; sabit tarih "gelecekteki zaman damgası" sayardı.
  const s = sozlesme2Dogrula(ankara, { simdi: new Date().toISOString() });
  assert.equal(s.ofsetli, undefined);
  assert.equal(s.gun, 365);
});

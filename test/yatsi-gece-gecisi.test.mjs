// Yol A (Dogan 12 Ara 2026): yatsı gece yarısını aşarsa ertesi gün sayılır; veri formatı değişmez. Ana şalter KAPALI.
// Ağ yok. Şalter ortam değişkeniyle yalnız bu testlerde açılır.
import test from "node:test";
import assert from "node:assert/strict";
import * as O from "../scripts/resmi/yurtdisi-ofset.mjs";
import * as S from "../scripts/resmi/sozlesme2.mjs";
import { vakitDonustur } from "../scripts/resmi/awqat-adaptor.mjs";
import { gunEkle, isoTarih } from "../scripts/v1-dogrulama.mjs";
import fs from "node:fs/promises";

const SOZ = JSON.parse(await fs.readFile("config/awqat-sozlesme.json", "utf8"));
const ES = { lat: 43.26, lon: -2.93, tz: "Europe/Madrid" }; // Bilbao tipi: Diyanet kış tabanı +60, yazın +60 kaydırma
const kisa = (iso) => iso.split("-").reverse().join(".");
const acik = (f) => { const o = process.env.YATSI_GECE_GECISI; process.env.YATSI_GECE_GECISI = "1"; try { return f(); } finally { o === undefined ? delete process.env.YATSI_GECE_GECISI : (process.env.YATSI_GECE_GECISI = o); } };
/** Ham (kış tabanı +60) bir gün: yatsı verilen dakikada. */
function hamGun(iso, yatsiDk, { aksam = "20:40" } = {}) {
  const ogle = Math.round(O.gunesOglesiUtcDk(iso, ES.lon) + 5 + 60);
  return { t: kisa(iso), v: ["05:30", "07:30", O.saatDk(ogle), "17:00", aksam, O.saatDk(yatsiDk)] };
}
const seri = (ilk, n, yatsi) => Array.from({ length: n }, (_, i) => hamGun(gunEkle(ilk, i), yatsi(i)));

test("şalter KAPALI (YATSI_GECE_GECISI=0): kaydırma yok; ham yatsı 23:04 aynen kalır, yatsı<akşam (gece geçişi) kanıtı olmayan dosya sıra kapısında reddedilir", () => {
  assert.equal(S.YATSI_GECE_GECISI_ETKIN, true);
  const eski = process.env.YATSI_GECE_GECISI; process.env.YATSI_GECE_GECISI = "0";
  try {
  assert.equal(S.geceGecisiEtkin(), false);
  assert.equal(O.ofsetDuzelt(seri("2027-06-21", 1, () => 23 * 60 + 4), ES, isoTarih).gunler[0].v[5], "23:04"); // +60 uygulanmaz; 00:04 yapılmaz
  assert.throws(() => S.gunlerKesintisiz([{ t: "21.06.2027", v: ["03:00", "05:00", "13:00", "17:00", "21:00", "00:04"] }]), /vakit sırası/);
  assert.throws(() => vakitDonustur({ gregorianDateShort: "21.06.2027", fajr: "03:00", sunrise: "05:00", dhuhr: "13:00", asr: "17:00", maghrib: "21:00", isha: "00:04", gregorianDateLongIso8601: "2027-06-21T00:00:00.0000000+03:00" }, SOZ, { ofsetEkle: true }), /sıralı değil/);
  } finally { if (eski === undefined) delete process.env.YATSI_GECE_GECISI; else process.env.YATSI_GECE_GECISI = eski; }
});

test("İspanya bulgusu: Awqat'ın verdiği yatsı (23:02..23:07) AYNEN kalır; yerel saate çevirmek için kendimiz +60 eklemeyiz (siteyle uyuşmazsa karantina)", () => {
  acik(() => {
    const gunler = seri("2027-06-18", 6, (i) => 23 * 60 + 2 + i); // 23:02..23:07 ham
    const { gunler: d } = O.ofsetDuzelt(gunler, ES, isoTarih);
    assert.deepEqual(d.map((x) => x.v[5]), ["23:02", "23:03", "23:04", "23:05", "23:06", "23:07"]);
    assert.ok(d.every((x) => x.o === 120 && x.v[4] === "20:40")); // hiçbir vakit değişmedi; o = günün gerçek (IANA) ofseti (Haziran, Madrid)
    S.gunlerKesintisiz(d, { ofsetZorunlu: true }); // sunucu doğrulayıcısı kabul eder
  });
});

test("açıkken: sınır geçişi (23:55 → 00:05), kış tarafı normal günler ve süreklilik kabul; 03:00 üstü ve akşam<15:00 reddedilir", () => {
  acik(() => {
    const d = O.ofsetDuzelt(seri("2027-06-01", 6, (i) => 23 * 60 + 50 + i * 4 - (i > 2 ? 1440 : 0)), ES, isoTarih).gunler; // Awqat'ın kendi yazdığı 23:50 … 00:10 (kaydırma yok)
    assert.deepEqual(d.map((x) => x.v[5]), ["23:50", "23:54", "23:58", "00:02", "00:06", "00:10"]);
    S.gunlerKesintisiz(d, { ofsetZorunlu: true });
    assert.equal(S.yatsiErtesiGun(["03:00", "05:00", "13:00", "17:00", "21:00", "03:00"]), false); // 03:00 üst sınır dışı
    assert.equal(S.yatsiErtesiGun(["03:00", "05:00", "13:00", "17:00", "21:00", "02:59"]), true);
    assert.equal(S.yatsiErtesiGun(["03:00", "05:00", "13:00", "14:00", "14:30", "00:10"]), false); // akşam öğleden önce/erken
    assert.equal(S.yatsiErtesiGun(["03:00", "05:00", "13:00", "21:00", "17:00", "00:10"]), false); // ilk 5 vakit sırasız = bozuk
  });
});

test("gerçek bozuk veri ayrılır: rastgele sıra ihlali, süreksiz tek gün ve gece yarısı sonrası dışı sıra ihlali reddedilir", () => {
  acik(() => {
    // Rastgele sıra ihlali: ikindi akşamdan sonra.
    assert.throws(() => S.gunlerKesintisiz([{ t: "21.06.2027", v: ["03:00", "05:00", "13:00", "21:30", "21:00", "22:30"] }]), /vakit sırası/);
    // Yatsı < akşam ama 03:00'dan büyük (gece yarısı sonrası "ilk saatler" değil).
    assert.throws(() => S.gunlerKesintisiz([{ t: "21.06.2027", v: ["03:00", "05:00", "13:00", "17:00", "21:00", "20:30"] }]), /vakit sırası/);
    // Süreksiz: komşular 22:00, tek gün 00:04 → günden güne sıçrama.
    const g = seri("2027-06-01", 5, (i) => (i === 2 ? 4 : 21 * 60 + 0));
    assert.throws(() => O.ofsetDuzelt(g, ES, isoTarih), (e) => e.kod === "GECE_YARISI" && /süreksiz/.test(e.message));
  });
});

test("ham kaynak yatsıyı gece yarısı sonrası yazıyorsa ('00:20' ya da '24:20') açıkken kabul, formatı ertesi güne taşınır; saat değiştirilmez", () => {
  acik(() => {
    const ham = (isha) => ({ gregorianDateShort: "21.06.2027", fajr: "02:10", sunrise: "04:50", dhuhr: "13:10", asr: "17:20", maghrib: "21:40", isha, gregorianDateLongIso8601: "2027-06-21T00:00:00.0000000+03:00" });
    assert.equal(vakitDonustur(ham("00:20"), SOZ).v[5], "00:20");
    assert.equal(vakitDonustur(ham("24:20"), SOZ).v[5], "00:20"); // yalnız yazım: aynı an
    assert.throws(() => vakitDonustur(ham("05:20"), SOZ), /sıralı değil/); // gece yarısı sonrası değil
    assert.throws(() => vakitDonustur({ ...ham("00:20"), fajr: "24:10" }, SOZ), /geçersiz saat/); // 24:MM yalnız yatsı için
    // Ham 00:20 + kaydırma 0: ofsetDuzelt yatsıyı aynen korur (ertesi gün, 00:20).
    const g = O.ofsetDuzelt([{ t: "21.06.2027", v: ["02:10", "04:50", O.saatDk(Math.round(O.gunesOglesiUtcDk("2027-06-21", ES.lon) + 65 + 60)), "17:20", "21:40", "00:20"] }], ES, isoTarih);
    assert.equal(g.gunler[0].v[5], "00:20");
  });
});

test("MOBİL UYUM KANITI: yayındaki okuyucu (eskiOkuyucuKabul) yatsı<akşam günü içeren dosyayı reddeder → şalter bu yüzden KAPALI", () => {
  // TRT gece yarısından önce, hemen sonra ve UTC tarihi henüz değişmemişken.
  for (const [simdi, bugun, yarin] of [
    ["2026-12-13T20:59:59.000Z", "2026-12-13", "2026-12-14"],
    ["2026-12-13T21:00:00.000Z", "2026-12-14", "2026-12-15"],
    ["2026-12-13T22:55:29.000Z", "2026-12-14", "2026-12-15"],
    ["2026-12-14T00:00:00.000Z", "2026-12-14", "2026-12-15"],
  ]) {
    const dosya = (yatsi, tarihler = [bugun, yarin]) => ({ guncelleme: simdi, gunler: tarihler.map((d) => ({ t: kisa(d), v: ["03:00", "05:00", "13:00", "17:00", "21:00", yatsi] })) });
    assert.equal(S.eskiOkuyucuKabul(dosya("22:30"), simdi), true, simdi);
    assert.equal(S.eskiOkuyucuKabul(dosya("00:04"), simdi), false, simdi);
    const utc = simdi.slice(0, 10);
    if (utc !== bugun) assert.equal(S.eskiOkuyucuKabul(dosya("22:30", [utc, gunEkle(utc, 1)]), simdi), false, simdi);
  }
});

test("gunlerDogrula: Yol A günü yalnız siraliFn verilirse (yurt dışı vakitler-ya yolu) kabul edilir; varsayılan kesin artan sıra (yayındaki mobil okuyucu kuralı) korunur; yayinDosyasiUret Yol A günlü dosyayı üretir", async () => {
  const { gunlerDogrula } = await import("../scripts/v1-dogrulama.mjs");
  const bugun = "2027-06-10";
  const eski = process.env.YATSI_GECE_GECISI; process.env.YATSI_GECE_GECISI = "1";
  try {
    const gunler = Array.from({ length: 15 }, (_, i) => ({ t: kisa(gunEkle(bugun, i)), v: ["03:00", "05:30", "14:00", "18:30", "21:40", "00:10"], o: 120 }));
    assert.throws(() => gunlerDogrula(gunler, bugun, 14), /vakit sırası/, "varsayılan: kesin artan");
    assert.doesNotThrow(() => gunlerDogrula(gunler, bugun, 14, { siraliFn: S.sirali }));
    const bozuk = gunler.map((g, i) => (i === 3 ? { ...g, v: ["03:00", "05:30", "14:00", "18:30", "21:40", "17:00"] } : g)); // kanıt kümesi dışı (yatsı<akşam ama gece değil)
    assert.throws(() => gunlerDogrula(bozuk, bugun, 14, { siraliFn: S.sirali }), /vakit sırası/);
    const M = await import("../scripts/resmi/yurtdisi-vakit-motor.mjs");
    const dosya = M.yayinDosyasiUret({ resmiId: 8574, gunler, alindi: "2027-06-10T10:00:00.000Z", calisma: { runId: "t", commit: null }, bugun, ofsetIzi: null });
    assert.equal(dosya.dosya.gunler.length, 15);
  } finally { if (eski === undefined) delete process.env.YATSI_GECE_GECISI; else process.env.YATSI_GECE_GECISI = eski; }
});

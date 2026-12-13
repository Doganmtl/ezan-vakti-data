// Yol A ortak test vektörleri: sunucu, Android ve iOS AYNI dosyayı kullanır (test/vektorler/yatsi-gece-gecisi.json).
// Kaynak gerçeği: sunucudaki kural (sozlesme2.mjs `yatsiErtesiGun`/`sirali`) ve IANA saat dilimi veritabanı (Intl). Saf, çevrimdışı.
// Anlık hesap kuralı (mobil bu kurala uyar): yatsı ertesi güne geçmişse epoch = hedef yerin saat diliminde ERTESİ TAKVİM GÜNÜ hh:mm yerel
// duvar saati; DST boşluğuna (var olmayan saat) denk gelirse boşluk kadar ileri, çakışmaya denk gelirse ilk (yaz saati) ofset.
// Gün ofseti `o` ile HESAPLANMAZ (geçiş gecesi 00:00–03:00 arasında gün öğle ofsetinden farklı olabilir).
import { yatsiErtesiGun, sirali } from "./sozlesme2.mjs";

const bicim = new Map();
const fmt = (tz) => { let f = bicim.get(tz); if (!f) { f = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" }); bicim.set(tz, f); } return f; };
export function ofsetDk(tz, utcMs) {
  const s = fmt(tz).formatToParts(new Date(utcMs)).find((p) => p.type === "timeZoneName").value;
  const m = /^GMT(?:([+-])(\d{1,2}):(\d{2}))?$/.exec(s);
  return m && m[1] ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}
/** Yerel duvar saati (UTC gibi verilen ms) → gerçek anlık (UTC ms); boşluk: ileri, çakışma: ilk ofset (java.time ZonedDateTime.ofLocal anlamı). */
export function yerelAnlik(tz, yerelMs) {
  const once = ofsetDk(tz, yerelMs - 86_400_000), sonra = ofsetDk(tz, yerelMs + 86_400_000);
  const adaylar = [...new Set([once, sonra])].map((o) => yerelMs - o * 60_000).filter((u, i, a) => ofsetDk(tz, u) === [...new Set([once, sonra])][i]);
  if (adaylar.length === 1) return adaylar[0];
  if (adaylar.length === 2) return Math.min(...adaylar); // çakışma: önceki anlık (yaz saati ofseti)
  return yerelMs - once * 60_000; // boşluk: geçişten önceki ofsetle yorumla = boşluk kadar ileri
}
const gunMs = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const gunEkle = (iso, n) => new Date(gunMs(iso) + n * 86_400_000).toISOString().slice(0, 10);
const dk = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

/** Bir günün 6 vaktinin anlıkları (UTC ms). Yatsı ertesi güneyse (Yol A) ertesi takvim günü hh:mm; diğerleri o gün. */
export function gunAnliklari(tz, iso, v) {
  const ertesi = yatsiErtesiGun(v);
  return v.map((s, i) => yerelAnlik(tz, gunMs(i === 5 && ertesi ? gunEkle(iso, 1) : iso) + dk(s) * 60_000));
}

const KURAL = [
  ["05:30,07:30,13:00,16:30,21:20,00:04", "kabul", "İspanya yaz: yatsı gece yarısından sonra"],
  ["05:30,07:30,13:00,16:30,21:20,02:59", "kabul", "üst sınır 02:59"],
  ["05:30,07:30,13:00,16:30,21:20,23:55", "kabul", "gece yarısından önce (eski kural)"],
  ["05:30,07:30,13:00,16:30,21:20,03:00", "ret", "03:00 ve üstü yatsı<akşam kabul edilmez"],
  ["05:30,07:30,13:00,14:00,14:30,00:10", "ret", "akşam 15:00'ten önce"],
  ["05:30,07:30,13:00,21:00,17:00,00:10", "ret", "ilk 5 vakit sırasız"],
  ["05:30,07:30,13:00,16:30,21:20,20:00", "ret", "yatsı<akşam ama gece yarısı sonrası değil"],
  ["05:30,07:30,12:00,11:00,21:20,22:00", "ret", "yatsı dışı vakit ihlali"],
];
const GUNLER = [
  ["Europe/Madrid", "2027-06-21", "05:30,07:30,13:00,16:30,21:20,00:04"],
  ["Europe/Madrid", "2027-03-27", "05:30,07:30,13:00,16:30,21:20,00:04"], // ertesi gün 28 Mart 02:00'de ileri; 00:04 hâlâ +1
  ["Europe/Madrid", "2027-10-30", "05:30,07:30,13:00,16:30,21:20,00:04"], // ertesi gün 31 Ekim 03:00'te geri; 00:04 hâlâ +2
  ["Europe/Madrid", "2027-10-31", "05:30,07:30,13:00,16:30,21:20,00:10"], // gün içinde ofset +60
  ["Europe/Madrid", "2027-12-31", "05:30,07:30,13:00,16:30,21:20,02:30"], // yıl geçişi (yapay vektör)
  ["Europe/Madrid", "2028-02-28", "05:30,07:30,13:00,16:30,21:20,00:20"], // artık yıl: 29 Şubat 00:20
  ["Europe/Madrid", "2027-04-30", "05:30,07:30,13:00,16:30,21:20,00:15"], // ay sonu
  ["America/Havana", "2027-03-13", "05:30,07:30,13:00,16:30,21:20,00:04"], // DST gece 00:00'da: 00:04 var olmayan saat → ileri
  ["America/Santiago", "2027-09-04", "05:30,07:30,13:00,16:30,21:20,00:04"], // DST gece 24:00'te ileri
  ["Asia/Beirut", "2027-03-27", "05:30,07:30,13:00,16:30,21:20,00:04"], // DST gece 00:00'da
  ["America/New_York", "2027-11-06", "05:30,07:30,13:00,16:30,21:20,00:30"], // geri alım 7 Kasım 02:00
  ["Australia/Sydney", "2027-10-02", "05:30,07:30,13:00,16:30,21:20,00:30"], // ileri alım 3 Ekim 02:00
  ["America/Phoenix", "2027-06-21", "05:30,07:30,13:00,16:30,21:20,00:30"], // DST yok
  ["Europe/Istanbul", "2027-06-21", "05:30,07:30,13:00,16:30,21:20,22:30"], // Türkiye: yatsı normal
];
export function vektorUret() {
  return {
    surum: 1,
    aciklama: "Yol A ortak vektörler. kural: v (6 vakit) kabul/ret. anlik: yerel takvim günü + tz → 6 vaktin UTC ms anlığı; yatsı ertesi güneyse ertesi takvim günü duvar saati, boşluk ileri/çakışma ilk ofset.",
    kural: KURAL.map(([v, beklenen, not]) => ({ v: v.split(","), beklenen, not, uretilen: sirali(v.split(","), true) ? "kabul" : "ret" })),
    anlik: GUNLER.map(([tz, gun, v]) => ({ tz, gun, v: v.split(","), ertesiYatsi: yatsiErtesiGun(v.split(",")), utcMs: gunAnliklari(tz, gun, v.split(",")) })),
  };
}

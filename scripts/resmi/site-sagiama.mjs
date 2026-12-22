// D30 (yeniden düzenleme, Doğan 14 Aralık 2026) — Diyanet sitesi YALNIZCA API UYUŞMAZLIK HAKEMİDİR.
//
// KURAL: Diyanet Awqat Salah API tek namaz vakti veri kaynağıdır. API'den alınan eksiksiz ve teknik
// doğrulamalardan geçen veriler doğrudan (0 site isteğiyle) yayımlanır. Diyanet internet sitesinden ASLA
// veri üretilmez; site yalnız API servisleri (DateRange / Monthly / Daily) arasında aynı şehir, tarih ve
// namaz vakti için fark tespit edildiğinde hangi gerçek API değerinin seçileceğine hakemlik eder.
// Sitedeki değer doğrudan dosyaya, kayda, günlüğe ya da rapora YAZILMAZ (D11). Hiçbir API değeri eşleşmezse
// yeni vakit üretilmez; geçerli mevcut veri korunur ve uyuşmazlık kaydedilir.
// Bu modül ağ erişimini yalnız `siteKapisiKur` içindeki enjekte edilebilir fetchFn ile yapar; test ve kuru çalıştırma ağsızdır.
import fs from "node:fs/promises";
import path from "node:path";
import { AZAMI_DUZELTME, surumHesapla } from "./sozlesme2.mjs";

export const SITE = Object.freeze({
  taban: "https://namazvakitleri.diyanet.gov.tr/tr-TR",
  aralikMs: 800,          // ardışık iki sayfa isteği arası en az bekleme (makul hız)
  zamanAsimiMs: 20_000,
  deneme: 2,              // sayfa başına en çok deneme
  kesiciEsik: 8,          // art arda bu kadar genel erişim hatasından sonra çalışmada siteye istek atılmaz
  sayfaSiniri: 800,       // bir çalışmada en çok sayfa isteği (önbellek isabetleri sayılmaz)
});

export class SagiamaHatasi extends Error {
  constructor(kod, mesaj) { super(mesaj); this.kod = kod; }
}

const AYLAR = { ocak: 1, subat: 2, mart: 3, nisan: 4, mayis: 5, haziran: 6, temmuz: 7, agustos: 8, eylul: 9, ekim: 10, kasim: 11, aralik: 12 };
const sadelestir = (s) => s.toLocaleLowerCase("tr").replace(/ı/g, "i").replace(/ş/g, "s").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ö/g, "o").replace(/ç/g, "c");
const cozEntity = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&");
const dkSaat = (s) => { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

/**
 * Site sayfası (HTML) → Map("YYYY-MM-DD" → [6 vakit, dakika]). Yalnız sağlama için bellekte tutulur.
 * Biçim değişirse (satır yok/çok az, geçersiz saat) SagiamaHatasi("SITE_BICIM"): sağlama yapılamaz, dosya karantinada bekler.
 */
export function siteAyristir(html) {
  if (typeof html !== "string" || html.length < 1000) throw new SagiamaHatasi("SITE_BICIM", "site sayfası boş ya da çok kısa");
  const tablo = new Map();
  for (const tr of html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
    const td = [...tr[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((m) => cozEntity(m[1]).trim());
    if (td.length !== 8) continue;
    const t = /^(\d{1,2})\s+(\S+)\s+(\d{4})/.exec(td[0]);
    const ay = t ? AYLAR[sadelestir(t[2])] : null;
    if (!ay) continue;
    const v = td.slice(2).map(dkSaat);
    if (v.some((x) => x === null)) throw new SagiamaHatasi("SITE_BICIM", "site satırında geçersiz saat biçimi");
    tablo.set(`${t[3]}-${String(ay).padStart(2, "0")}-${String(Number(t[1])).padStart(2, "0")}`, v);
  }
  if (tablo.size < 300) throw new SagiamaHatasi("SITE_BICIM", `site tablosu beklenenden küçük (${tablo.size} gün)`);
  return tablo;
}

/** Site sayfasının adresi (slug önemsiz; kimlik belirleyici). */
export const siteAdresi = (id, taban = SITE.taban) => `${taban}/${Number(id)}/x-icin-namaz-vakti`;

/**
 * Hız sınırlı, önbellekli site okuyucusu. oku(id) → { tablo, zaman, adres } ya da SagiamaHatasi (SITE_ERISIM | SITE_BICIM | SITE_SINIR).
 * Aynı çalışmada aynı kimlik bir kez istenir. Site saatleri YALNIZ bellekte tutulur (çalışma bitince silinir); diske/depoya/önbelleğe yazılmaz.
 */
export function siteKapisiKur({ fetchFn = globalThis.fetch, taban = SITE.taban, simdi = () => Date.now(), bekle = (ms) => new Promise((r) => setTimeout(r, ms)), ayar = {}, ...fazla } = {}) {
  const bilinmeyen = Object.keys(fazla);
  if (bilinmeyen.length) throw new SagiamaHatasi("SECENEK", "siteKapisiKur bilinmeyen seçenek: " + bilinmeyen.join(", "));
  if (typeof fetchFn !== "function") throw new SagiamaHatasi("SECENEK", "fetchFn fonksiyon olmalı");
  if (process.env.NODE_TEST_CONTEXT && fetchFn === globalThis.fetch && !/^http:\/\/(127\.0\.0\.1|\[::1\]|localhost)(:\d+)?(\/|$)/.test(String(taban ?? ""))) {
    throw new SagiamaHatasi("TEST_AG_KORUMA", `test ortamında gerçek fetch yalnız loopback site tabanı ile kullanılabilir (${taban})`);
  }
  const a = { ...SITE, ...ayar };
  const bellek = new Map();
  let sonIstek = 0, istek = 0, isabet = 0, hata = 0, ardisikGenel = 0;
  async function sayfa(id) {
    let son;
    for (let d = 1; d <= a.deneme; d++) {
      if (istek >= a.sayfaSiniri) throw new SagiamaHatasi("SITE_SINIR", `bir çalışmada en çok ${a.sayfaSiniri} site sayfası okunur`);
      const gecen = simdi() - sonIstek;
      if (gecen < a.aralikMs) await bekle(a.aralikMs - gecen);
      sonIstek = simdi(); istek++;
      try {
        const r = await fetchFn(siteAdresi(id, taban), { signal: AbortSignal.timeout(a.zamanAsimiMs), headers: { accept: "text/html" } });
        if (!r.ok) throw Object.assign(new SagiamaHatasi("SITE_ERISIM", `site HTTP ${r.status}`), { sayfaYok: r.status >= 400 && r.status < 500 });
        return await r.text();
      } catch (e) {
        son = e instanceof SagiamaHatasi ? e : new SagiamaHatasi("SITE_ERISIM", `site okunamadı: ${e?.name ?? "hata"}`);
        if (d < a.deneme) await bekle(a.aralikMs * 2);
      }
    }
    throw son;
  }
  return {
    istatistik: () => ({ istek, onbellekIsabet: isabet, hata }),
    async oku(id) {
      const k = Number(id);
      if (bellek.has(k)) { isabet++; return bellek.get(k); }
      // Kesici: site genelinde art arda a.kesiciEsik ağ/5xx/zaman aşımı hatası → çalışmanın kalanında istek atılmaz (uzun zaman aşımı döngüsü olmasın).
      // Tek sayfaya özgü 4xx (sayfa yok) ve biçim hataları sayacı ARTIRMAZ: bir yerin sorunu diğer yerlerin yayınını durdurmaz.
      if (ardisikGenel >= a.kesiciEsik) throw new SagiamaHatasi("SITE_ERISIM", "site erişim kesicisi: bu çalışmada site yanıt vermedi");
      let sonuc;
      try {
        {
          const html = await sayfa(k);
          const tablo = siteAyristir(html);
          sonuc = { tablo, zaman: new Date(simdi()).toISOString(), adres: siteAdresi(k, taban) };
        }
      } catch (e) { hata++; if (e instanceof SagiamaHatasi && e.kod === "SITE_ERISIM" && !e.sayfaYok) ardisikGenel++; throw e; }
      ardisikGenel = 0;
      bellek.set(k, sonuc);
      return sonuc;
    },
  };
}

const isoGun = (t) => { const [d, m, y] = t.split("."); return `${y}-${m}-${d}`; };
const gunDk = (g) => g.v.map(dkSaat);

/**
 * Salt okunur sayısal karşılaştırma yardımcısı (denetim/test için; normal yayın kapısı değildir).
 * Dönüş: { toplam, karsilastirilan, farkli, kapsamDisi } — saat değeri içermez (D11).
 */
export function tamDogrula(gunler, tablo) {
  let karsilastirilan = 0, farkli = 0, kapsamDisi = 0;
  for (const g of gunler) {
    const s = tablo.get(isoGun(g.t));
    if (!s) { kapsamDisi++; continue; }
    karsilastirilan++;
    if (gunDk(g).some((x, i) => x !== s[i])) farkli++;
  }
  return { toplam: gunler.length, karsilastirilan, farkli, kapsamDisi };
}

/**
 * Monthly ↔ yayındaki (DateRange) uyuşmazlığında HÜCRE bazında hakem: sitede hangi API değeri görünüyorsa o seçilir.
 * Uyuşmayan hücre yoksa site tablosuna bakılmaz.
 * eski/yeni: aynı tarihleri içeren gün listeleri (eski = yayındaki, yeni = Monthly). Dönüş: { gunler (yeni liste), degisti (Monthly'den alınan hücre),
 * korundu (yayındakini koruyan hücre), cozulemeyen: [{tarih, vakit}] (sitede iki değerden hiçbiri yok ya da site günü yok) }.
 */
export function gunHakemi(eskiGunler, yeniGunler, tablo) {
  const yeniHarita = new Map(yeniGunler.map((g) => [g.t, g]));
  let degisti = 0, korundu = 0; const cozulemeyen = [];
  const gunler = eskiGunler.map((g) => {
    const y = yeniHarita.get(g.t);
    if (!y || y.v.join() === g.v.join()) return g;
    const s = tablo.get(isoGun(g.t));
    const v = g.v.map((x, i) => {
      if (x === y.v[i]) return x;
      const sv = s?.[i];
      if (sv === dkSaat(x)) { korundu++; return x; }
      if (sv === dkSaat(y.v[i])) { degisti++; return y.v[i]; }
      cozulemeyen.push({ tarih: isoGun(g.t), vakit: i });
      return x;
    });
    return { ...g, v };
  });
  return { gunler, degisti, korundu, cozulemeyen };
}

/** Sitedeki değerle uyuşmayan günlerin ISO tarih listesini döndürür (saat değeri içermez). */
export function farkliTarihler(gunler, tablo) {
  const liste = [];
  for (const g of gunler) {
    const iso = isoGun(g.t);
    const s = tablo.get(iso);
    if (!s) continue;
    if (gunDk(g).some((x, i) => x !== s[i])) liste.push(iso);
  }
  return liste;
}

/**
 * Çoklu API adayı hakemi (DateRange / Monthly / Daily): YALNIZCA API adaylarının farklı değer döndürdüğü
 * hücrelerde Diyanet sitesine bakar ve gerçek Awqat API adayları içinden siteyle birebir eşleşen değeri seçer.
 * API uçları birbiriyle uyuşuyorsa siteye bakılmaz; site değeri asla doğrudan vakit kaynağı olarak yazılmaz.
 * adaylar: [{ uc: "Monthly"|"Daily"|..., gunler: Map("YYYY-MM-DD" → {t,v,...}) }].
 */
export function cokluGunHakemi(eskiGunler, adaylar, tablo) {
  let degisti = 0, korundu = 0;
  const cozulemeyen = [], secilenUclar = {};
  const gunler = eskiGunler.map((g) => {
    const iso = isoGun(g.t);
    const diger = adaylar.map((a) => ({ uc: a.uc, gun: a.gunler.get(iso) })).filter((x) => x.gun);
    if (!diger.length) return g;
    const s = tablo?.get(iso);
    const v = g.v.map((x, i) => {
      const tumu = [{ uc: "taban", saat: x }, ...diger.map((d) => ({ uc: d.uc, saat: d.gun.v[i] }))];
      const tekil = new Set(tumu.map((a) => a.saat));
      if (tekil.size === 1) return x; // API uçları uyuşuyor: site kontrolü yapılmaz (D30 14 Ara 2026)
      const sv = s?.[i];
      if (sv === undefined) {
        cozulemeyen.push({ tarih: iso, vakit: i });
        return x;
      }
      if (sv === dkSaat(x)) { korundu++; return x; }
      const uyan = diger.find((d) => dkSaat(d.gun.v[i]) === sv);
      if (uyan) {
        degisti++;
        secilenUclar[uyan.uc] = (secilenUclar[uyan.uc] ?? 0) + 1;
        return uyan.gun.v[i];
      }
      cozulemeyen.push({ tarih: iso, vakit: i });
      return x;
    });
    return { ...g, v };
  });
  return { gunler, degisti, korundu, cozulemeyen, secilenUclar };
}

/**
 * Türkiye Monthly yolu: aylik-dogrulama.karsilastir() sonucu "degisti" ise (Monthly ↔ yayındaki farkı) her hücreyi sitede görünen API değerine göre çözer.
 * Opsiyonel dailyGunler verilirse (yalnız gerçek Daily API yanıtından) üçlü hakemlik [yayındaki, Monthly, Daily] yapılır.
 * Çözülemeyen hücre varsa sonuç DEĞİŞMEZ (D28 yayındakini korur). Hepsi çözülürse sonuc "hakemli".
 */
export function monthlyHakemi(k, eski, tablo, { alindi, calisma, dailyGunler = null }) {
  if (k.sonuc !== "degisti") return k;
  const r = dailyGunler && dailyGunler.length
    ? cokluGunHakemi(eski.gunler, [
        { uc: "Monthly", gunler: new Map(k.dosya.gunler.map((g) => [isoGun(g.t), g])) },
        { uc: "Daily", gunler: new Map(dailyGunler.map((g) => [isoGun(g.t), g])) },
      ], tablo)
    : gunHakemi(eski.gunler, k.dosya.gunler, tablo);
  const hakem = { degisti: r.degisti, korundu: r.korundu, cozulemeyen: r.cozulemeyen.length, ...(r.cozulemeyen.length ? { cozulemeyenTarihler: [...new Set(r.cozulemeyen.map((c) => c.tarih))] } : {}), ...(r.secilenUclar ? { secilenUclar: r.secilenUclar } : {}) };
  if (r.cozulemeyen.length) return { ...k, hakem };
  const dogrulama = (sonuc) => ({ zaman: alindi, uc: "Monthly", ilk: k.ortak.ilk, son: k.ortak.son, gun: k.ortak.gun, sonuc, calisma });
  if (r.degisti === 0) return { sonuc: "hakemli", ortak: k.ortak, farklar: [], azamiDakika: 0, hakem, dosya: { ...eski, dogrulama: dogrulama("esit") } };
  const etkilenen = new Set(r.gunler.filter((g, i) => g.v.join() !== eski.gunler[i].v.join()).map((g) => g.t)).size;
  const duzeltmeUc = r.secilenUclar?.Daily && !r.secilenUclar?.Monthly ? "Daily" : "Monthly";
  const duzeltmeler = [...(eski.duzeltmeler ?? []), { zaman: alindi, uc: duzeltmeUc, ilk: k.ortak.ilk, son: k.ortak.son, gun: etkilenen, calisma }].slice(-AZAMI_DUZELTME);
  const yeni = { ...eski, guncelleme: alindi, gunler: r.gunler, duzeltmeler, surum: surumHesapla(r.gunler), dogrulama: dogrulama("duzeltildi") };
  return { sonuc: "hakemli", ortak: k.ortak, farklar: [], azamiDakika: 0, hakem, dosya: yeni, eskiSurum: eski.surum, yeniSurum: yeni.surum };
}

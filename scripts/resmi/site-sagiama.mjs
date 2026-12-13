// D30 — Diyanet sitesi SAĞLAMA kapısı (Dogan, 13 Ara 2026). Saf mantık + küçük, hız sınırlı, önbellekli site okuyucusu.
//
// KURAL: Namaz vakti verisi YALNIZ Diyanet API'sinden (Awqat) gelir. Diyanet sitesinden ASLA veri alınmaz; site yalnız SAĞLAMA aracıdır.
// Site, hangi API değerinin yayınlanacağına karar verir (ör. Monthly mi DateRange mi, ofsetli mi ham mı). Sitedeki değer dosyaya,
// kayda, günlüğe ya da rapora YAZILMAZ (D11: yalnız türetilmiş sayılar: gün sayısı, eşleşen aday, en büyük sapma dk).
// Hiçbir aday eşleşmezse dosya yayına girmez (karantina/bekleme). Site okunamazsa sağlanamayan dosya karantinada bekler; yayın durmaz.
// Bu modül ağ erişimini yalnız `siteKapisiKur` içindeki enjekte edilebilir fetchFn ile yapar; test ve kuru çalıştırma ağsızdır.
import fs from "node:fs/promises";
import path from "node:path";
import { AZAMI_DUZELTME, surumHesapla } from "./sozlesme2.mjs";

export const SITE = Object.freeze({
  taban: "https://namazvakitleri.diyanet.gov.tr/tr-TR",
  aralikMs: 800,          // ardışık iki sayfa isteği arası en az bekleme (makul hız)
  zamanAsimiMs: 20_000,
  deneme: 2,              // sayfa başına en çok deneme
  sayfaSiniri: 800,       // bir çalışmada en çok sayfa isteği (önbellek isabetleri sayılmaz)
  onbellekSaat: 20,       // diskte önbellek ömrü
  enAzTamGun: 7,          // aynı yıldan en az bu kadar gün karşılaştırılmadan sağlama geçerli sayılmaz
  enCokTamGun: 60,
  caprazTolDk: 20,        // yıllar arası (aynı takvim günü) karşılaştırmada tolerans; adaylar ≥60 dk ayrıdır
  caprazOrnek: 12,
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
 * Aynı çalışmada aynı kimlik bir kez istenir. onbellekDizini verilirse ham tablo (yalnız ayrıştırılmış sayılar) diskte onbellekSaat boyunca tutulur;
 * onbellek yayın kapsamı dışındadır (Actions cache/yerel) ve sağlama dışında hiçbir şeye veri sağlamaz.
 */
export function siteKapisiKur({ fetchFn = globalThis.fetch, taban = SITE.taban, onbellekDizini = null, simdi = () => Date.now(), bekle = (ms) => new Promise((r) => setTimeout(r, ms)), ayar = {} } = {}) {
  const a = { ...SITE, ...ayar };
  const bellek = new Map();
  let sonIstek = 0, istek = 0, isabet = 0, hata = 0;
  async function sayfa(id) {
    let son;
    for (let d = 1; d <= a.deneme; d++) {
      if (istek >= a.sayfaSiniri) throw new SagiamaHatasi("SITE_SINIR", `bir çalışmada en çok ${a.sayfaSiniri} site sayfası okunur`);
      const gecen = simdi() - sonIstek;
      if (gecen < a.aralikMs) await bekle(a.aralikMs - gecen);
      sonIstek = simdi(); istek++;
      try {
        const r = await fetchFn(siteAdresi(id, taban), { signal: AbortSignal.timeout(a.zamanAsimiMs), headers: { accept: "text/html" } });
        if (!r.ok) throw new SagiamaHatasi("SITE_ERISIM", `site HTTP ${r.status}`);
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
      let sonuc;
      try {
        if (onbellekDizini) {
          try {
            const d = JSON.parse(await fs.readFile(path.join(onbellekDizini, `${k}.json`), "utf8"));
            if (Date.parse(d.zaman) > simdi() - a.onbellekSaat * 3_600_000 && Array.isArray(d.satirlar)) { sonuc = { tablo: new Map(d.satirlar), zaman: d.zaman, adres: siteAdresi(k, taban) }; isabet++; }
          } catch { /* onbellek yok/bozuk: siteden oku */ }
        }
        if (!sonuc) {
          const html = await sayfa(k);
          const tablo = siteAyristir(html);
          sonuc = { tablo, zaman: new Date(simdi()).toISOString(), adres: siteAdresi(k, taban) };
          if (onbellekDizini) { try { await fs.mkdir(onbellekDizini, { recursive: true }); await fs.writeFile(path.join(onbellekDizini, `${k}.json`), JSON.stringify({ zaman: sonuc.zaman, satirlar: [...tablo] })); } catch { /* onbellek yazılamadı: önemsiz */ } }
        }
      } catch (e) { hata++; throw e; }
      bellek.set(k, sonuc);
      return sonuc;
    },
  };
}

const isoGun = (t) => { const [d, m, y] = t.split("."); return `${y}-${m}-${d}`; };
const gunDk = (g) => g.v.map(dkSaat);

/** Aynı yıl/aynı tarih karşılaştırması (tam eşitlik). Dönüş: { karsilastirilan, farkli, azami } — saat değeri içermez. */
export function tamKarsilastir(gunler, tablo, { enCok = SITE.enCokTamGun } = {}) {
  let karsilastirilan = 0, farkli = 0, azami = 0;
  for (const g of gunler) {
    if (karsilastirilan >= enCok) break;
    const s = tablo.get(isoGun(g.t));
    if (!s) continue;
    karsilastirilan++;
    const d = Math.max(...gunDk(g).map((x, i) => Math.abs(x - s[i])));
    if (d > 0) farkli++;
    azami = Math.max(azami, d);
  }
  return { karsilastirilan, farkli, azami };
}

/** Yıllar arası: aynı takvim gününün site satırı (dosya yılından farklı bir yıl). karsilastirilabilir(isoDosya, isoSite) false ise gün atlanır. */
function caprazSatir(tablo, iso, karsilastirilabilir) {
  const md = iso.slice(5);
  if (md === "02-29") return null;
  for (const y of new Set([...tablo.keys()].map((k) => k.slice(0, 4)))) {
    const s = `${y}-${md}`;
    if (s !== iso && tablo.has(s) && (!karsilastirilabilir || karsilastirilabilir(iso, s))) return tablo.get(s);
  }
  return null;
}

/**
 * Aday dosya içeriklerinden hangisinin sitede görünen değerlerle eşleştiğine karar verir.
 * adaylar: [{ ad, gunler: [{t:"DD.MM.YYYY", v:[6 saat]}] }] (öncelik sırasıyla). tablo: siteAyristir çıktısı.
 * 1) TAM: dosya günlerinden sitede AYNI tarihi bulunanlar birebir eşit olmalı (≥ enAzTamGun gün).
 * 2) Birden fazla aday tam eşleşirse (pencerede aynı değerler) adayların farklı olduğu günlerde yıllar arası kıyas (tolerans caprazTolDk).
 * Dönüş: { sonuc: "eslesti"|"eslesmedi"|"saglanamadi", aday?, tam: {...}, capraz?: {...} } — hiçbir saat değeri içermez.
 */
export function adayKarar(adaylar, tablo, { karsilastirilabilir = null, enAz = SITE.enAzTamGun, caprazTol = SITE.caprazTolDk, ornek = SITE.caprazOrnek } = {}) {
  const tam = adaylar.map((c) => ({ ad: c.ad, ...tamKarsilastir(c.gunler, tablo) }));
  if (tam.every((t) => t.karsilastirilan < enAz)) return { sonuc: "saglanamadi", sebep: "site ile yeterli ortak gün yok", tam };
  const uygun = adaylar.filter((c, i) => tam[i].karsilastirilan >= enAz && tam[i].farkli === 0);
  if (uygun.length === 0) return { sonuc: "eslesmedi", sebep: "hiçbir aday sitedeki değerlerle eşleşmedi", tam };
  if (uygun.length === 1) return { sonuc: "eslesti", aday: uygun[0].ad, tam };
  // Birden fazla aday pencerede aynı: adayların birbirinden farklı olduğu günlerde yıllar arası kıyas.
  const ref = uygun[0].gunler, fark = [];
  for (let i = 0; i < ref.length; i++) if (uygun.some((c) => c.gunler[i].v.join() !== ref[i].v.join())) fark.push(i);
  if (!fark.length) return { sonuc: "eslesti", aday: uygun[0].ad, tam, capraz: { gun: 0, sebep: "adaylar aynı" } };
  const adim = Math.max(1, Math.floor(fark.length / ornek)), secilen = [];
  for (let i = 0; i < fark.length && secilen.length < ornek; i += adim) {
    const g = ref[fark[i]], s = caprazSatir(tablo, isoGun(g.t), karsilastirilabilir);
    if (s) secilen.push({ idx: fark[i], s });
  }
  if (secilen.length < 3) return { sonuc: "saglanamadi", sebep: "yıllar arası kıyas için karşılaştırılabilir gün yok", tam };
  const capraz = uygun.map((c) => ({ ad: c.ad, azami: Math.max(...secilen.map(({ idx, s }) => Math.max(...gunDk(c.gunler[idx]).map((x, j) => Math.abs(x - s[j]))))) }));
  const iyi = capraz.filter((c) => c.azami <= caprazTol);
  if (iyi.length === 1) return { sonuc: "eslesti", aday: iyi[0].ad, tam, capraz: { gun: secilen.length, adaylar: capraz } };
  return { sonuc: iyi.length === 0 ? "eslesmedi" : "eslesti", ...(iyi.length ? { aday: iyi[0].ad } : { sebep: "yıllar arası kıyasta hiçbir aday eşleşmedi" }), tam, capraz: { gun: secilen.length, adaylar: capraz } };
}

/**
 * Monthly ↔ yayındaki (DateRange) uyuşmazlığında HÜCRE bazında hakem: sitede hangi API değeri görünüyorsa o seçilir.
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

/** Kayda/günlüğe yazılabilir sağlama özeti (D11: saat değeri yok). */
export function sagiamaOzeti(karar, zaman) {
  const t = karar.tam?.find((x) => x.ad === karar.aday) ?? karar.tam?.[0] ?? {};
  return { kaynak: "diyanet-site", zaman, sonuc: karar.sonuc, ...(karar.aday ? { aday: karar.aday } : {}), tamGun: t.karsilastirilan ?? 0, tamFark: t.farkli ?? 0, azamiDk: t.azami ?? 0, ...(karar.capraz ? { capraz: karar.capraz.gun } : {}) };
}

/**
 * Dosya kapısı (c): dosyanın günlerinden sitede AYNI tarihi bulunanlar birebir eşit olmalı ve en az enAzTamGun gün karşılaştırılmalı.
 * Uyuşmazlık → SagiamaHatasi("SAGLAMA"); ortak gün yetersiz → SagiamaHatasi("SITE_KAPSAM"). Dönüş: { karsilastirilan, farkli, azami } (saat değeri yok).
 */
export function dosyaKapisi(gunler, tablo) {
  const t = tamKarsilastir(gunler, tablo);
  if (t.karsilastirilan < SITE.enAzTamGun) throw new SagiamaHatasi("SITE_KAPSAM", `site ile yeterli ortak gün yok (${t.karsilastirilan} < ${SITE.enAzTamGun})`);
  if (t.farkli > 0) throw new SagiamaHatasi("SAGLAMA", `site sağlaması: ${t.farkli}/${t.karsilastirilan} gün sitedeki değerle uyuşmuyor (en büyük ${t.azami} dk); dosya yayınlanmadı`);
  return t;
}

/**
 * Türkiye Monthly yolu: aylik-dogrulama.karsilastir() sonucu "degisti" ise (Monthly ↔ yayındaki farkı) her hücreyi sitede görünen API değerine göre çözer.
 * Çözülemeyen hücre varsa sonuç DEĞİŞMEZ (D28 yayındakini korur). Hepsi çözülürse sonuc "hakemli": yayındaki değerler sitedekiyle uyumluysa dosya aynen
 * (dogrulama esit), değilse yalnız site tarafından doğrulanan Monthly hücreleri alınmış yeni sürüm (duzeltildi). Dönüş sonucuna hakem özeti (sayılar) eklenir.
 */
export function monthlyHakemi(k, eski, tablo, { alindi, calisma }) {
  if (k.sonuc !== "degisti") return k;
  const r = gunHakemi(eski.gunler, k.dosya.gunler, tablo);
  const hakem = { degisti: r.degisti, korundu: r.korundu, cozulemeyen: r.cozulemeyen.length };
  if (r.cozulemeyen.length) return { ...k, hakem };
  const dogrulama = (sonuc) => ({ zaman: alindi, uc: "Monthly", ilk: k.ortak.ilk, son: k.ortak.son, gun: k.ortak.gun, sonuc, calisma });
  if (r.degisti === 0) return { sonuc: "hakemli", ortak: k.ortak, farklar: [], azamiDakika: 0, hakem, dosya: { ...eski, dogrulama: dogrulama("esit") } };
  const etkilenen = new Set(r.gunler.filter((g, i) => g.v.join() !== eski.gunler[i].v.join()).map((g) => g.t)).size;
  const duzeltmeler = [...(eski.duzeltmeler ?? []), { zaman: alindi, uc: "Monthly", ilk: k.ortak.ilk, son: k.ortak.son, gun: etkilenen, calisma }].slice(-AZAMI_DUZELTME);
  const yeni = { ...eski, guncelleme: alindi, gunler: r.gunler, duzeltmeler, surum: surumHesapla(r.gunler), dogrulama: dogrulama("duzeltildi") };
  return { sonuc: "hakemli", ortak: k.ortak, farklar: [], azamiDakika: 0, hakem, dosya: yeni, eskiSurum: eski.surum, yeniSurum: yeni.surum };
}

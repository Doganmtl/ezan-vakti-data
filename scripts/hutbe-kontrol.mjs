// Hutbe çalışma kontrolü (ağ isteği yok): Perşembe 18:00 – Cuma 09:00 TSİ saatlik koşullu denemeleri, Cuma 05:00 TSİ ana kontrolünü,
// resmî dini-gunler.json kaynaklı Bayram 1. Gün tetiklemelerini ve manuel
// workflow_dispatch çalışmalarını yönetir. Geçerli hutbe zaten yayımlıysa erken çıkar (0 dış istek).
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const HUTBE_ORIGIN = "https://dinhizmetleri.diyanet.gov.tr";
const HUTBE_KAYNAK = "T.C. Diyanet İşleri Başkanlığı Din Hizmetleri Genel Müdürlüğü";

export const CUMA_ANA_CRON = "0 2 * * 5";      // Her Cuma 05:00 TSİ (02:00 UTC)
export const CUMA_TEKRAR_CRON = "0 6 * * 5";   // Her Cuma 09:00 TSİ (06:00 UTC — koşullu yeniden deneme)
// Perşembe 18:00 – Cuma 08:00 TSİ saatlik koşullu denemeler (05:00 ana kontrol ve 09:00 yeniden deneme ayrı satırdadır).
export const CUMA_SAATLIK_CRONLAR = new Set(["0 15-23 * * 4", "0 0,1,3-5 * * 5"]);
export const BAYRAM_ANA_CRONLAR = new Set(["0 2 9 3 *", "0 2 16 5 *"]);
export const BAYRAM_TEKRAR_CRONLAR = new Set(["0 6 9 3 *", "0 6 16 5 *"]);

export const istanbulGunu = (iso) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(iso));

/** Aranan hutbe tarihi: koşunun gerçekten başladığı İstanbul günü Perşembe ise yarınki Cuma, değilse o gün (geciken koşu da doğru günü arar). */
export function arananHutbeGunu(bugun) {
  const d = new Date(`${bugun}T00:00:00Z`);
  if (d.getUTCDay() === 4) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function resmiHutbeLinkiMi(raw) {
  if (typeof raw !== "string" || !/^https:\/\//i.test(raw)) return false;
  try {
    const u = new URL(raw);
    return u.origin === HUTBE_ORIGIN && !u.username && !u.password;
  } catch {
    return false;
  }
}

const BAYRAM_BASLIK_RE = /(?<![\p{L}\p{N}])(?:(?:ramazan|kurban)\s+)?bayram(?:ı|i)?(?![\p{L}\p{N}])/iu;

export function hutbeTuruBelirle(baslik) {
  return BAYRAM_BASLIK_RE.test(String(baslik ?? "")) ? "bayram" : "cuma";
}

/**
 * Yayındaki gunluk.json içinde verilen tarih için geçerli resmî hutbe kayıtlarını döndürür.
 * Yalnızca önceki koşunun başarılı görünmesi değil, resmî kaynak adı, tarih eşleşmesi, dolu başlık ve
 * doğrulanmış Diyanet pdf/word bağlantısı aranır.
 */
export function gecerliYayimliHutbeler(gunlukVeri, tarih) {
  if (!gunlukVeri || typeof gunlukVeri !== "object" || Array.isArray(gunlukVeri)) return [];
  if (gunlukVeri.kaynak?.hutbe !== HUTBE_KAYNAK) return [];
  const liste = Array.isArray(gunlukVeri.hutbeler) && gunlukVeri.hutbeler.length > 0
    ? gunlukVeri.hutbeler
    : (gunlukVeri.hutbe ? [gunlukVeri.hutbe] : []);
  const gorulen = new Set();
  return liste.filter((h) => {
    if (!h || typeof h !== "object" || Array.isArray(h)) return false;
    if (h.tarih !== tarih) return false;
    if (typeof h.baslik !== "string" || !h.baslik.trim()) return false;
    if (!resmiHutbeLinkiMi(h.pdf) && !resmiHutbeLinkiMi(h.word)) return false;
    const anahtar = `${h.baslik.trim().toLocaleLowerCase("tr-TR")}|${h.pdf ?? ""}|${h.word ?? ""}`;
    if (gorulen.has(anahtar)) return false;
    gorulen.add(anahtar);
    return true;
  });
}

export function gecerliYayimliHutbeVarMi(gunlukVeri, tarih, beklenenTur = null) {
  const eslesen = gecerliYayimliHutbeler(gunlukVeri, tarih);
  if (!beklenenTur) return eslesen.length > 0;
  return eslesen.some((h) => hutbeTuruBelirle(h.baslik) === beklenenTur);
}

/** Resmî dini-gunler.json içinde verilen tarih Ramazan/Kurban Bayramı 1. Günü mü? */
export function resmiBayramIlkGunu(diniGunler, tarih) {
  const gunler = Array.isArray(diniGunler?.gunler) ? diniGunler.gunler : [];
  return gunler.find((g) =>
    g && g.tarih === tarih
    && g.tur === "bayram"
    && typeof g.ad === "string"
    && /Bayram[ıi]\s+1\.\s*Gün/i.test(g.ad)
  ) ?? null;
}

/**
 * Saf karar: { calistir: boolean, neden: string, uyari?: string }
 */
export function hutbeCalismaKarari({
  olay,
  schedule = "",
  simdi = new Date().toISOString(),
  gunlukVeri = null,
  diniGunler = null,
}) {
  const bugun = istanbulGunu(simdi);
  const son = typeof diniGunler?.gecerliOlduguSon === "string" ? diniGunler.gecerliOlduguSon : null;
  const takvimSuresiDoldu = Boolean(son && bugun > son);
  const uyari = takvimSuresiDoldu
    ? `dini-gunler.json takvim geçerliliği (${son}) sona erdi; bayram cron ve resmî takvim güncellenmeli`
    : null;

  if (olay !== "schedule") {
    return { calistir: true, neden: `manuel/diğer olay (${olay || "yerel"})`, ...(uyari ? { uyari } : {}) };
  }

  const bayram = resmiBayramIlkGunu(diniGunler, bugun);

  // 1) Cuma 05:00 TSİ ana kontrolü: her zaman resmî Diyanet kaynağını denetler (değişiklik yoksa gunluk.mjs yazmaz).
  if (schedule === CUMA_ANA_CRON) {
    return {
      calistir: true,
      neden: bayram ? `Cuma + ${bayram.ad} 05:00 TSİ ana kontrolü (${bugun})` : `Cuma 05:00 TSİ ana kontrolü (${bugun})`,
      ...(uyari ? { uyari } : {}),
    };
  }

  // 2) Cuma 09:00 TSİ koşullu yeniden deneme:
  // Normal Cuma'da bugüne ait geçerli resmî hutbe varsa (başlığında "Bayram" geçse bile) erken çıkar;
  // aynı gün Bayram 1. Gün ise iki ayrı geçerli hutbenin (Cuma + Bayram) ikisinin de yayımlanmış olmasını arar.
  if (schedule === CUMA_TEKRAR_CRON) {
    const bugunun = gecerliYayimliHutbeler(gunlukVeri, bugun);
    const tamam = bayram ? bugunun.length >= 2 : bugunun.length >= 1;
    if (tamam) {
      return {
        calistir: false,
        neden: bayram
          ? `${bugun} Cuma ve ${bayram.ad} hutbeleri zaten geçerli (${bugunun.length} kayıt); 09:00 yeniden deneme atlandı`
          : `${bugun} Cuma hutbesi zaten geçerli; 09:00 yeniden deneme atlandı`,
        ...(uyari ? { uyari } : {}),
      };
    }
    return {
      calistir: true,
      neden: bayram
        ? `${bugun} Cuma + ${bayram.ad} için 2 geçerli hutbe henüz tamamlanmadı (mevcut: ${bugunun.length}); 09:00 yeniden deneme çalışıyor`
        : `${bugun} Cuma hutbesi henüz yok/geçersiz; 09:00 yeniden deneme çalışıyor`,
      ...(uyari ? { uyari } : {}),
    };
  }

  // 2b) Perşembe 18:00 – Cuma 08:00 TSİ saatlik denemeler: aranan Cuma'nın geçerli hutbesi yayımlanana kadar çalışır, sonra erken çıkar.
  if (CUMA_SAATLIK_CRONLAR.has(schedule)) {
    const hedef = arananHutbeGunu(bugun);
    const hedefBayram = resmiBayramIlkGunu(diniGunler, hedef);
    const gereken = hedefBayram ? 2 : 1;
    const mevcut = gecerliYayimliHutbeler(gunlukVeri, hedef).length;
    const calistir = mevcut < gereken;
    return {
      calistir,
      neden: `${hedef} ${hedefBayram ? `Cuma + ${hedefBayram.ad}` : "Cuma"} hutbesi ${calistir ? "henüz yok/eksik; saatlik deneme çalışıyor" : "zaten geçerli; saatlik deneme atlandı"} (${mevcut}/${gereken})`,
      ...(uyari ? { uyari } : {}),
    };
  }

  // 3) Bayram 05:00 TSİ ana kontrolü (Cuma dışı bayram 1. günü): yalnız resmî dini-gunler.json doğruluyorsa çalışır.
  if (BAYRAM_ANA_CRONLAR.has(schedule)) {
    if (!bayram) {
      return {
        calistir: false,
        neden: `${bugun} resmî dini-gunler.json içinde Bayram 1. Gün değil; bayram cron atlandı (0 dış istek)`,
        uyari: uyari ?? `Bayram cron tarihi (${bugun}) resmî dini-gunler.json ile eşleşmiyor; yıllık takvim bakımını kontrol edin`,
      };
    }
    return {
      calistir: true,
      neden: `${bayram.ad} (${bugun}) 05:00 TSİ ana kontrolü`,
      ...(uyari ? { uyari } : {}),
    };
  }

  // 4) Bayram 09:00 TSİ koşullu yeniden deneme: resmî bayram günüyse ve bugüne ait geçerli resmî hutbe yoksa çalışır.
  if (BAYRAM_TEKRAR_CRONLAR.has(schedule)) {
    if (!bayram) {
      return {
        calistir: false,
        neden: `${bugun} resmî dini-gunler.json içinde Bayram 1. Gün değil; bayram 09:00 yeniden deneme atlandı`,
        uyari: uyari ?? `Bayram cron tarihi (${bugun}) resmî dini-gunler.json ile eşleşmiyor; yıllık takvim bakımını kontrol edin`,
      };
    }
    if (gecerliYayimliHutbeler(gunlukVeri, bugun).length >= 1) {
      return {
        calistir: false,
        neden: `${bugun} ${bayram.ad} hutbesi zaten geçerli; 09:00 yeniden deneme atlandı`,
        ...(uyari ? { uyari } : {}),
      };
    }
    return {
      calistir: true,
      neden: `${bugun} ${bayram.ad} hutbesi henüz yok/geçersiz; 09:00 yeniden deneme çalışıyor`,
      ...(uyari ? { uyari } : {}),
    };
  }

  // Bilinmeyen/elle eklenmiş schedule: fail-open (güvenlik kontrolleri sonraki adımlarda).
  return { calistir: true, neden: `bilinmeyen schedule (${schedule}); güvenli çalışma`, ...(uyari ? { uyari } : {}) };
}

function ana() {
  let gunlukVeri = null;
  let diniGunler = null;
  try { gunlukVeri = JSON.parse(fs.readFileSync(process.env.GUNLUK_DOSYA ?? "docs/v1/gunluk.json", "utf8")); } catch { /* fail-open */ }
  try { diniGunler = JSON.parse(fs.readFileSync(process.env.DINI_GUNLER_DOSYA ?? "docs/v1/dini-gunler.json", "utf8")); } catch { /* fail-open */ }
  const k = hutbeCalismaKarari({
    olay: process.env.GITHUB_EVENT_NAME ?? "",
    schedule: process.env.GITHUB_EVENT_SCHEDULE ?? "",
    gunlukVeri,
    diniGunler,
  });
  if (k.uyari) console.log(`::warning::${k.uyari}`);
  console.log(`HUTBE_KONTROL calistir=${k.calistir} (${k.neden})`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `calistir=${k.calistir}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) ana();

// Günlük ayet, hadis ve dua için resmî Diyanet kaynaklarından doğrulanmış Arapça metin ayrıştırıcısı.
// Kural (D18): Ezberden veya çeviriden Arapça üretilmez; kaynakta doğrulanmış Arapça yoksa ya da
// erişim/ayrıştırma hatası olursa Türkçe metin korunur ve `ar` alanı boş bırakılır (fail-safe).

const ARAPCA_HARF = /[\u0621-\u064A]/;
const HTML_ETIKET = /<[^>]+>/g;
// Diyanet özel mushaf (PUA), durak/secde/hizib süsleme işaretleri, yön kontrol karakterleri ve ayet sonu rakamları.
const OZEL_MUSHAF_ISARET = /[\uE000-\uF8FF\u06D6-\u06ED\u06DD\u06DE\u06E9\uFD3E\uFD3F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const AYET_NUMARASI = /[\u0660-\u0669\u06F0-\u06F9]+/g;

function htmlVarlikCoz(s) {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

/**
 * Diyanet özel mushaf / PUA karakterlerini ve HTML artıklarını standart Unicode Arapça'ya temizler.
 * Gerçek Arapça harf içermiyorsa `null` döner.
 */
export function mushafArapcaTemizle(metin) {
  if (typeof metin !== "string") return null;
  const temiz = htmlVarlikCoz(metin)
    .replace(HTML_ETIKET, " ")
    .replace(OZEL_MUSHAF_ISARET, "")
    .replace(AYET_NUMARASI, " ")
    .replace(/\(\s*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!temiz || !ARAPCA_HARF.test(temiz)) return null;
  return temiz;
}

/**
 * Diyanet günlük ayet kaynağından sure ve ayet aralığını ayrıştırır.
 * Örnekler: "(Şu'arâ, 42/29)" → { sure: 42, baslangic: 29, bitis: 29 }
 *           "(Saffât, 37/39-42)" → { sure: 37, baslangic: 39, bitis: 42 }
 */
export function ayetReferansiCoz(kaynak) {
  if (typeof kaynak !== "string" || !kaynak.trim()) return null;
  const m = kaynak.match(/(\d{1,3})\s*\/\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?/);
  if (!m) return null;
  const sure = Number(m[1]);
  const baslangic = Number(m[2]);
  const bitis = m[3] ? Number(m[3]) : baslangic;
  if (!Number.isInteger(sure) || sure < 1 || sure > 114) return null;
  if (!Number.isInteger(baslangic) || baslangic < 1 || baslangic > 286) return null;
  if (!Number.isInteger(bitis) || bitis < baslangic || bitis > 286 || bitis - baslangic > 20) return null;
  return { sure, baslangic, bitis };
}

function ayetMetniAl(kayit) {
  if (!kayit || typeof kayit !== "object") return null;
  for (const k of ["arabicText", "arapca", "textAr", "arabic", "text", "ayetMetni", "ayahText"]) {
    const t = mushafArapcaTemizle(kayit[k]);
    if (t) return t;
  }
  return null;
}

function ayetNoAl(kayit) {
  for (const k of ["ayahNumber", "ayetNo", "verseNumber", "ayah", "ayet", "number", "no"]) {
    const n = Number(kayit?.[k]);
    if (Number.isInteger(n) && n > 0) return n;
  }
  return null;
}

/**
 * kuran.diyanet.gov.tr JSON yanıtından istenen ayet aralığının tamamını ayıklar.
 * İstenen aralıktaki ayetlerden biri bile eksikse yarım ayet üretmemek için `null` döner.
 */
export function kuranYanitindanArapca(veri, ref) {
  if (!veri || !ref) return null;
  const liste = Array.isArray(veri)
    ? veri
    : Array.isArray(veri.data)
      ? veri.data
      : Array.isArray(veri.ayahs)
        ? veri.ayahs
        : Array.isArray(veri.verses)
          ? veri.verses
          : Array.isArray(veri.items)
            ? veri.items
            : null;

  if (liste) {
    const byNo = new Map();
    for (const oge of liste) {
      const no = ayetNoAl(oge);
      const metin = ayetMetniAl(oge);
      if (no && metin) byNo.set(no, metin);
    }
    const parcalar = [];
    for (let a = ref.baslangic; a <= ref.bitis; a++) {
      const m = byNo.get(a);
      if (!m) return null;
      parcalar.push(m);
    }
    return parcalar.join(" ");
  }

  // Tek ayetlik nesne yanıtı
  if (ref.baslangic === ref.bitis) {
    const no = ayetNoAl(veri.data ?? veri);
    if (no && no !== ref.baslangic) return null;
    return ayetMetniAl(veri.data ?? veri);
  }
  return null;
}

/**
 * Günlük ayetin kaynak bilgisinden (ör. "(Şu'arâ, 42/29)") isteğe bağlı Kuran servisi üzerinden
 * ayetin Arapçasını fail-safe biçimde çeker. Diyanet WAF engeli nedeniyle `KURAN_BASE_URL`
 * (veya `kuranBaseUrl`) açıkça verilmedikçe ağ isteği atmadan doğrudan `null` döner.
 */
export async function ayetArapcaGetir(kaynak, { kuranBaseUrl, fetchImpl = fetch, timeoutMs = 15_000, ua = "ezan-vakti-data" } = {}) {
  const ref = ayetReferansiCoz(kaynak);
  if (!ref) return null;
  const taban = (kuranBaseUrl ?? process.env.KURAN_BASE_URL ?? "").trim().replace(/\/+$/, "");
  if (!taban || taban === "kapali") return null;

  const url = `${taban}/mushaf/qurandm/GetAyahs?surahId=${ref.sure}&startAyah=${ref.baslangic}&endAyah=${ref.bitis}`;
  try {
    const r = await fetchImpl(url, {
      headers: { "User-Agent": ua, Accept: "application/json" },
      signal: AbortSignal.timeout(Number(process.env.REQUEST_TIMEOUT_MS ?? timeoutMs)),
      redirect: "error",
    });
    if (!r.ok) return null;
    const j = await r.json();
    return kuranYanitindanArapca(j, ref);
  } catch {
    return null;
  }
}

const KOD_ALANLARI = {
  ayet: {
    duz: ["verseArabic", "verseAr", "ayetArabic", "ayetAr", "verseTextAr", "ayetArapca", "ayatArabic", "ayahArabic"],
    nesne: ["verse", "ayet"],
  },
  hadis: {
    duz: ["hadithArabic", "hadithAr", "hadisArabic", "hadisAr", "hadithTextAr", "hadisArapca"],
    nesne: ["hadith", "hadis"],
  },
  dua: {
    duz: ["duaArabic", "duaAr", "prayerArabic", "prayerAr", "prayArabic", "prayAr", "duaTextAr", "duaArapca", "prayerTextAr", "prayTextAr"],
    nesne: ["dua", "prayer", "pray"],
  },
};

const OGE_ARAPCA_ALANLARI = ["arabic", "arabicText", "arapca", "titleAr", "contentAr", "textAr", "ar"];

function nesnedenArapca(nesne) {
  if (!nesne || typeof nesne !== "object") return null;
  for (const alan of OGE_ARAPCA_ALANLARI) {
    const t = mushafArapcaTemizle(nesne[alan]);
    if (t) return t;
  }
  return null;
}

/**
 * Diyanet `daily-content` veya resmî Awqat `GET /api/DailyContent` yanıtında doğrulanmış Arapça alan
 * varsa bunu temizleyip döndürür; yoksa `null` döner (asla uydurma/çeviri Arapça üretmez).
 */
export function dogrulanmisArapcaCikar(oge, kod, anaYanit = null, ekArapcaYanit = null) {
  // 1) Aynı öğenin içinde doğrudan Arapça alan
  const dogrudan = nesnedenArapca(oge);
  if (dogrudan) return dogrudan;

  const kural = KOD_ALANLARI[kod];
  const kaynaklar = [anaYanit, anaYanit?.data, ekArapcaYanit, ekArapcaYanit?.data].filter((x) => x && typeof x === "object");

  // 2) Awqat DailyContent düz ya da iç içe alanları (ör. hadithArabic, dua.arabic)
  if (kural) {
    for (const k of kaynaklar) {
      for (const alan of kural.duz) {
        const t = mushafArapcaTemizle(k[alan]);
        if (t) return t;
      }
      for (const alt of kural.nesne) {
        const t = nesnedenArapca(k[alt]) ?? mushafArapcaTemizle(k[alt]);
        if (t) return t;
      }
    }
  }

  // 3) Ayrı Arapça daily-content yanıtı (`items[]`, aynı günün kaydı olmalı)
  if (ekArapcaYanit && Array.isArray(ekArapcaYanit.items)) {
    const anaGun = Number(anaYanit?.dayOfYear) || null;
    const arGun = Number(ekArapcaYanit?.dayOfYear) || null;
    if (anaGun && arGun && Math.abs(anaGun - arGun) > 0) return null;
    const arOge = ekArapcaYanit.items.find((x) => x?.contentTypeCode === kod);
    if (arOge) {
      const t = nesnedenArapca(arOge) ?? mushafArapcaTemizle(arOge.title);
      if (t) return t;
    }
  }

  return null;
}

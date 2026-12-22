// Günlük ayet, hadis ve dua için resmî Diyanet kaynaklarından doğrulanmış Arapça metin ayrıştırıcısı.
// Kural (D18): Ezberden veya çeviriden Arapça üretilmez; kaynakta doğrulanmış Arapça yoksa ya da
// erişim/ayrıştırma hatası olursa Türkçe metin korunur ve `ar` alanı boş bırakılır (fail-safe).

import { disTirnakSoy } from "./resmi/tirnak-duzenle.mjs";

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
export async function ayetArapcaGetir(kaynak, { kuranBaseUrl, fetchImpl = fetch, timeoutMs = 15_000, ua = "ezan-vakti-data", ...fazla } = {}) {
  const bilinmeyen = Object.keys(fazla);
  if (bilinmeyen.length) throw new Error("ayetArapcaGetir bilinmeyen seçenek: " + bilinmeyen.join(", "));
  if (typeof fetchImpl !== "function") throw new Error("fetchImpl fonksiyon olmalı");
  const ref = ayetReferansiCoz(kaynak);
  if (!ref) return null;
  const taban = (kuranBaseUrl ?? process.env.KURAN_BASE_URL ?? "").trim().replace(/\/+$/, "");
  if (!taban || taban === "kapali") return null;
  if (process.env.NODE_TEST_CONTEXT && fetchImpl === globalThis.fetch && !/^http:\/\/(127\.0\.0\.1|\[::1\]|localhost)(:\d+)?(\/|$)/.test(taban)) {
    throw new Error(`test ortamında gerçek fetch yalnız loopback KURAN_BASE_URL ile kullanılabilir (${taban})`);
  }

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
    trMetin: ["verse", "ayet"],
    kaynak: ["verseSource", "ayetSource"],
  },
  hadis: {
    duz: ["hadithArabic", "hadithAr", "hadisArabic", "hadisAr", "hadithTextAr", "hadisArapca"],
    nesne: ["hadith", "hadis"],
    trMetin: ["hadith", "hadis"],
    kaynak: ["hadithSource", "hadisSource"],
  },
  dua: {
    duz: ["duaArabic", "duaAr", "prayerArabic", "prayerAr", "prayArabic", "prayAr", "duaTextAr", "duaArapca", "prayerTextAr", "prayTextAr"],
    nesne: ["dua", "prayer", "pray"],
    trMetin: ["pray", "prayer", "dua"],
    kaynak: ["praySource", "prayerSource", "duaSource"],
  },
};

const OGE_ARAPCA_ALANLARI = ["arabic", "arabicText", "arapca", "titleAr", "contentAr", "textAr", "ar"];
const OGE_TR_ALANLARI = ["titleTr", "turkish", "turkce", "textTr", "text", "metin", "content", "title"];
const OGE_KAYNAK_ALANLARI = ["source", "kaynak", "reference", "ref"];

function duzNesneMi(x) {
  return Boolean(x && typeof x === "object" && !Array.isArray(x));
}

function normTrMetin(s) {
  if (typeof s !== "string") return "";
  const t = disTirnakSoy(s.replace(/\s+/g, " ").trim());
  if (!t || ARAPCA_HARF.test(t)) return "";
  return t;
}

function normKaynakMetin(s) {
  if (typeof s !== "string") return "";
  return s
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function ayetRefEsitMi(a, b) {
  const ra = ayetReferansiCoz(a);
  const rb = ayetReferansiCoz(b);
  if (!ra || !rb) return null; // en az birinde sayısal sure/ayet yok
  return ra.sure === rb.sure && ra.baslangic === rb.baslangic && ra.bitis === rb.bitis;
}

function guvenilirKimlik(nesne) {
  if (!duzNesneMi(nesne)) return null;
  for (const alan of ["contentId", "id"]) {
    const v = nesne[alan];
    if (typeof v === "number" && Number.isSafeInteger(v) && v > 0) return String(v);
    if (typeof v === "string") {
      const s = v.trim();
      if (s && !/^0+$/.test(s)) return s;
    }
  }
  return null;
}

function nesnedenArapca(nesne) {
  if (!duzNesneMi(nesne)) return null;
  for (const alan of OGE_ARAPCA_ALANLARI) {
    const t = mushafArapcaTemizle(nesne[alan]);
    if (t) return t;
  }
  return null;
}

function gunTamSayi(ham) {
  if (typeof ham === "number") return Number.isSafeInteger(ham) && ham >= 1 && ham <= 366 ? ham : null;
  if (typeof ham === "string" && /^\d+$/.test(ham.trim())) {
    const n = Number(ham.trim());
    return Number.isSafeInteger(n) && n >= 1 && n <= 366 ? n : null;
  }
  return null;
}

/**
 * ROACH-08-C: Üst nesne ve `data` alt nesnesindeki `dayOfYear` alanlarının tamamını doğrular.
 * Bir katmandaki geçersiz veya çelişkili gün bilgisi diğer katmandaki doğru günle maskelenemez.
 */
export function gunNumarasiDogrula(nesne) {
  if (!duzNesneMi(nesne)) return { gecerli: false, varMi: false, gun: null, katman: null, sebep: "nesne-degil" };
  const ustVar = Object.hasOwn(nesne, "dayOfYear") && nesne.dayOfYear !== undefined;
  const altNesne = duzNesneMi(nesne.data) ? nesne.data : null;
  const altVar = Boolean(altNesne && Object.hasOwn(altNesne, "dayOfYear") && altNesne.dayOfYear !== undefined);
  if (!ustVar && !altVar) return { gecerli: false, varMi: false, gun: null, katman: null, sebep: "eksik" };
  const ustGun = ustVar ? gunTamSayi(nesne.dayOfYear) : null;
  const altGun = altVar ? gunTamSayi(altNesne.dayOfYear) : null;
  if ((ustVar && ustGun === null) || (altVar && altGun === null)) {
    return { gecerli: false, varMi: true, gun: null, katman: null, sebep: "gecersiz" };
  }
  if (ustVar && altVar && ustGun !== altGun) {
    return { gecerli: false, varMi: true, gun: null, katman: null, sebep: "celiskili" };
  }
  return {
    gecerli: true,
    varMi: true,
    gun: ustVar ? ustGun : altGun,
    katman: ustVar && altVar ? "ikisi" : ustVar ? "ust" : "alt",
    sebep: null,
  };
}

function yanitAlanlarindanArapca(kaynak, kural) {
  if (!duzNesneMi(kaynak)) return null;
  for (const alan of kural.duz) {
    const t = mushafArapcaTemizle(kaynak[alan]);
    if (t) return t;
  }
  for (const alt of kural.nesne) {
    const t = nesnedenArapca(kaynak[alt]) ?? mushafArapcaTemizle(kaynak[alt]);
    if (t) return t;
  }
  return null;
}

function katmandanBilgiCikar(kaynak, kod, kural) {
  if (!duzNesneMi(kaynak)) return { ar: null, tr: "", kaynak: "", id: null };
  let ar = kural ? yanitAlanlarindanArapca(kaynak, kural) : null;
  let tr = "";
  let kaynakMetin = "";
  let id = guvenilirKimlik(kaynak);

  if (kural) {
    for (const a of kural.trMetin) {
      const v = kaynak[a];
      if (typeof v === "string") {
        const n = normTrMetin(v);
        if (n) { tr = n; break; }
      } else if (duzNesneMi(v)) {
        for (const alt of OGE_TR_ALANLARI) {
          const n = normTrMetin(v[alt]);
          if (n) { tr = n; break; }
        }
        if (!kaynakMetin) {
          for (const ka of OGE_KAYNAK_ALANLARI) {
            const kn = normKaynakMetin(v[ka]);
            if (kn) { kaynakMetin = kn; break; }
          }
        }
        if (!id) id = guvenilirKimlik(v);
        if (tr) break;
      }
    }
    if (!kaynakMetin) {
      for (const ka of kural.kaynak) {
        const kn = normKaynakMetin(kaynak[ka]);
        if (kn) { kaynakMetin = kn; break; }
      }
    }
  }

  if (Array.isArray(kaynak.items)) {
    const arOge = kaynak.items.find((x) => duzNesneMi(x) && x.contentTypeCode === kod);
    if (arOge) {
      const ogeAr = nesnedenArapca(arOge) ?? mushafArapcaTemizle(arOge.title);
      if (ogeAr && ar && ogeAr !== ar) return { celiskili: true };
      if (!ar && ogeAr) ar = ogeAr;
      for (const ta of OGE_TR_ALANLARI) {
        const n = normTrMetin(arOge[ta]);
        if (n) {
          if (tr && tr !== n) return { celiskili: true };
          tr = n;
          break;
        }
      }
      for (const ka of OGE_KAYNAK_ALANLARI) {
        const kn = normKaynakMetin(arOge[ka]);
        if (kn) {
          if (kaynakMetin && kaynakMetin !== kn) return { celiskili: true };
          kaynakMetin = kn;
          break;
        }
      }
      const ogeId = guvenilirKimlik(arOge);
      if (ogeId) {
        if (id && id !== ogeId) return { celiskili: true };
        id = ogeId;
      }
    }
  }
  return { ar, tr, kaynak: kaynakMetin, id };
}

function anaBilgiCikar(oge, kod, kural, anaYanit) {
  let tr = "";
  let kaynak = "";
  let id = guvenilirKimlik(oge);
  if (duzNesneMi(oge)) {
    for (const ta of OGE_TR_ALANLARI) {
      const n = normTrMetin(oge[ta]);
      if (n) { tr = n; break; }
    }
    for (const ka of OGE_KAYNAK_ALANLARI) {
      const kn = normKaynakMetin(oge[ka]);
      if (kn) { kaynak = kn; break; }
    }
  }
  for (const k of [anaYanit, anaYanit?.data]) {
    const b = katmandanBilgiCikar(k, kod, kural);
    if (!tr && b.tr) tr = b.tr;
    if (!kaynak && b.kaynak) kaynak = b.kaynak;
    if (!id && b.id) id = b.id;
  }
  return { tr, kaynak, id };
}

/**
 * Diyanet `daily-content` veya resmî Awqat `GET /api/DailyContent` yanıtında doğrulanmış Arapça alan
 * varsa bunu temizleyip döndürür; yoksa `null` döner (asla uydurma/çeviri Arapça üretmez).
 * ROACH-08-A/B/C:
 * - Üst nesne ve `data` alt nesnesindeki tüm `dayOfYear` değerleri tutarlı (1..366) olmalı; katman bağlamı korunur.
 * - Ayrı ek Arapça yanıtı için yalnızca aynı `dayOfYear` yeterli değildir: açık Türkçe/kaynak/referans/kimlik
 *   çelişkisi varsa reddedilir ve en az bir pozitif eşleşme kanıtı (Türkçe metin, kaynak/ayet referansı veya kimlik) gerekir.
 */
export function dogrulanmisArapcaCikar(oge, kod, anaYanit = null, ekArapcaYanit = null) {
  const kural = KOD_ALANLARI[kod];
  if (!kural) return null;

  // Ana yanıtta açıkça verilmiş bozuk veya katmanlar arası çelişkili dayOfYear varsa bu yanıta güvenilmez.
  const anaGunKontrol = duzNesneMi(anaYanit) ? gunNumarasiDogrula(anaYanit) : { gecerli: false, varMi: false, gun: null };
  if (anaGunKontrol.varMi && !anaGunKontrol.gecerli) return null;

  // 1) Aynı öğenin içinde doğrudan Arapça alan
  const dogrudan = nesnedenArapca(oge);
  if (dogrudan) return dogrudan;

  // 2) Ana yanıtın kendi içindeki düz veya iç içe Arapça alanlar (aynı doğrulanmış kaynak)
  if (duzNesneMi(anaYanit)) {
    const ustAr = yanitAlanlarindanArapca(anaYanit, kural);
    const altAr = yanitAlanlarindanArapca(anaYanit.data, kural);
    if (ustAr && altAr && ustAr !== altAr) return null;
    if (anaGunKontrol.katman === "alt" && ustAr && !altAr) return null;
    const kendiAr = altAr ?? ustAr;
    if (kendiAr) return kendiAr;
  }

  // 3) Ayrı ek Arapça yanıtı: katman-tutarlı dayOfYear + çelişkisizlik + pozitif içerik/referans/kimlik eşleşmesi zorunlu
  if (duzNesneMi(ekArapcaYanit)) {
    if (!anaGunKontrol.gecerli) return null;
    const ekGunKontrol = gunNumarasiDogrula(ekArapcaYanit);
    if (!ekGunKontrol.gecerli || ekGunKontrol.gun !== anaGunKontrol.gun) return null;

    // Katman bağlamı (ROACH-08-C): gün bilgisi yalnız `data` içindeyse yalnızca `data` katmanı okunur.
    const ustBilgi = ekGunKontrol.katman === "alt" ? { ar: null, tr: "", kaynak: "", id: null } : katmandanBilgiCikar(ekArapcaYanit, kod, kural);
    const altBilgi = duzNesneMi(ekArapcaYanit.data) ? katmandanBilgiCikar(ekArapcaYanit.data, kod, kural) : { ar: null, tr: "", kaynak: "", id: null };
    if (ustBilgi.celiskili || altBilgi.celiskili) return null;
    if (ustBilgi.ar && altBilgi.ar && ustBilgi.ar !== altBilgi.ar) return null;
    if (ustBilgi.tr && altBilgi.tr && ustBilgi.tr !== altBilgi.tr) return null;
    if (ustBilgi.kaynak && altBilgi.kaynak && ustBilgi.kaynak !== altBilgi.kaynak) return null;
    if (ustBilgi.id && altBilgi.id && ustBilgi.id !== altBilgi.id) return null;

    const ekAr = altBilgi.ar ?? ustBilgi.ar;
    if (!ekAr) return null;
    const ekTr = altBilgi.tr || ustBilgi.tr;
    const ekKaynak = altBilgi.kaynak || ustBilgi.kaynak;
    const ekId = altBilgi.id ?? ustBilgi.id;

    const ana = anaBilgiCikar(oge, kod, kural, anaYanit);

    // Çelişki kontrolleri (ROACH-08-A & ROACH-08-B)
    if (ana.tr && ekTr && ana.tr !== ekTr) return null;
    if (ana.id && ekId && ana.id !== ekId) return null;
    let kaynakEslesir = false;
    if (ana.kaynak && ekKaynak) {
      if (kod === "ayet") {
        const refEsit = ayetRefEsitMi(ana.kaynak, ekKaynak);
        if (refEsit === false) return null;
        if (refEsit === true) kaynakEslesir = true;
        else if (ana.kaynak !== ekKaynak) return null;
        else kaynakEslesir = true;
      } else {
        if (ana.kaynak !== ekKaynak) return null;
        kaynakEslesir = true;
      }
    }

    // Pozitif eşleşme kanıtı (eksik bilgi veya yalnızca aynı dayOfYear eşleşme kanıtı sayılmaz)
    const trEslesir = Boolean(ana.tr && ekTr && ana.tr === ekTr);
    const idEslesir = Boolean(ana.id && ekId && ana.id === ekId);
    if (!trEslesir && !kaynakEslesir && !idEslesir) return null;

    return ekAr;
  }

  return null;
}

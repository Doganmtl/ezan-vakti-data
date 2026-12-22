// Kota durumu tablosu (saf; D23). Üç kaynağı AYRI gösterir:
//  API    — GET /api/Quota/My yanıtının bildirdiği (benefit, totalUsed, totalExceeded, lines, yenilenme alanı varsa)
//  BELGE  — resmî dokümantasyon kuralları (R1 DateRange yer/ay 10; R2 hizmet+parametre 10)
//  DEFTER — kendi kota defterimizin saydığı (gün/ay/yıl × hizmet, hizmet|parametre)
// API'nin vermediği bilgi tahmin edilmez: "API bildirmiyor". Satır (lines) alanları belgelenmediği için genel okunur:
// yol biçimli metin → hizmet; parametre adına benzeyen alan → parametre; bütün sayısal alanlar ayrı listelenir.
import { kotaOku, kuralSiniri, guvenlikPayi, hizmetDurumu, parametreGuvenliKalan, DONEMLER, DEFTER_DONEMI, DATERANGE, PARAMETRESIZ_HIZMETLER } from "./kota.mjs";

const GIZLI = /token|auth|pass|sifre|email|mail|user|kullanici|secret/i;
const PARAM_ANAHTAR = /param|city|state|country|place|location|yer|key|value|arg|id$/i;
const YENILENME = /reset|renew|next|expire|yenilen|period(start|end)|start|end/i;
const kisa = (v) => (typeof v === "string" && /^[\w/.{}:+ -]{1,60}$/.test(v) && !v.includes("@") ? v : undefined);
const yolHizmet = (v) => (typeof v === "string" ? v.match(/\/?api\/([A-Za-z]+\/[A-Za-z]+)/)?.[1] ?? null : null);

/** Bir satırı (lines[i]) genel olarak çözer. */
export function satirCoz(s) {
  const o = { hizmet: null, parametre: null, sayilar: {}, yenilenme: {}, diger: {} };
  for (const [k, v] of Object.entries(s ?? {})) {
    if (GIZLI.test(k)) continue;
    const h = yolHizmet(v);
    if (h && !o.hizmet) { o.hizmet = h; const p = String(v).match(/\/api\/[A-Za-z]+\/[A-Za-z]+\/([^/?\s]+)/)?.[1]; if (p && !o.parametre) o.parametre = p; continue; }
    if (YENILENME.test(k) && (typeof v === "number" || kisa(v))) { o.yenilenme[k] = v; continue; }
    if (PARAM_ANAHTAR.test(k) && !/used|count|total|limit|benefit|remain|kalan/i.test(k) && (kisa(v) !== undefined || typeof v === "number") && o.parametre === null) { o.parametre = String(v); continue; }
    if (typeof v === "number") { o.sayilar[k] = v; continue; }
    if (kisa(v) !== undefined) o.diger[k] = v;
  }
  return o;
}

/**
 * Satırlar: [{ kaynak: "API"|"BELGE"|"DEFTER", donem, hizmet, parametre, sinir, kullanilan, kalan, asim, yenilenme, not }]
 */
export function kotaTablosu(kota, { kotaDefteri = null, kural, bugun, simdi } = {}) {
  const satirlar = [];
  const k = kotaOku(kota);
  if (!k) satirlar.push({ kaynak: "API", not: "Quota/My yanıtı okunamadı (biçim beklenmedik)" });
  else if (bugun && k.tarihGunu !== bugun) satirlar.push({ kaynak: "API", not: `Quota/My tarih uyuşmazlığı (${k.tarihGunu} != ${bugun}); izin verilmez` });
  const ters = Object.fromEntries(Object.entries(kural?.hizmetEslemesi ?? {}).filter(([a]) => !a.startsWith("_")).flatMap(([url, e]) => [[e.kota, url], ...(e.kotaParametresiz ? [[e.kotaParametresiz, `${url} (parametresiz)`]] : [])]));
  const projeTavani = kural && bugun ? kuralSiniri(kural, bugun) : null;
  const acikBul = (donem, anahtar) => {
    const ad = DEFTER_DONEMI[donem];
    if (!ad) return 0;
    const a = kotaDefteri?.acik ?? {};
    const g = a.gun?.[anahtar] ?? 0;
    if (donem === "daily") return g;
    if (donem === "monthly") return Math.max(a.ay?.[anahtar] ?? 0, g);
    if (donem === "yearly") return Math.max(a.yil?.[anahtar] ?? 0, a.ay?.[anahtar] ?? 0, g);
    return 0;
  };
  // ROACH-03: Raporlama, üretim karar motorunu (hizmetDurumu + parametreGuvenliKalan) doğrudan paylaşır; paralel motor yoktur.
  const durumOnbellek = new Map();
  const durumGetir = (gercekHizmet, parametreli) => {
    if (!kural || !bugun || !gercekHizmet) return null;
    const anahtar = `${gercekHizmet}|${parametreli ? 1 : 0}`;
    if (!durumOnbellek.has(anahtar)) {
      durumOnbellek.set(anahtar, hizmetDurumu(kota, { hizmet: gercekHizmet, kotaDefteri, kural, bugun, parametreli, simdi }));
    }
    return durumOnbellek.get(anahtar);
  };
  for (const donem of DONEMLER) {
    const gruplar = (k?.gruplar ?? []).filter((x) => x.donem === donem);
    if (k && !gruplar.length) satirlar.push({ kaynak: "API", donem, not: "liste boş (bu dönemde listelenen hizmet yok)" });
    for (const g of gruplar) {
      const yenilenme = g.donemBas || g.donemSon ? { bas: g.donemBas, son: g.donemSon } : "API bildirmiyor";
      const urlAd = g.hizmet && ters[g.hizmet] ? ters[g.hizmet] : null;
      const gercekHizmet = urlAd ? urlAd.replace(/ \(parametresiz\)$/, "") : null;
      const parametreli = urlAd ? (!urlAd.endsWith(" (parametresiz)") && !PARAMETRESIZ_HIZMETLER.has(gercekHizmet)) : true;
      const url = urlAd ? ` (${urlAd})` : "";
      const haftalikBelirsiz = donem === "weekly";
      const hizmetBelirsiz = g.hizmet === null || !gercekHizmet;
      const tavan = !haftalikBelirsiz && !hizmetBelirsiz && kural && bugun
        ? (gercekHizmet === DATERANGE && donem === "monthly" ? kural.dateRangeYerAylik : projeTavani)
        : null;
      const etkinSinir = tavan !== null ? Math.min(g.limit, tavan) : null;
      const pay = etkinSinir !== null ? guvenlikPayi(etkinSinir) : null;
      const durum = !haftalikBelirsiz && !hizmetBelirsiz ? durumGetir(gercekHizmet, parametreli) : null;
      const grupParametresizHesap = !haftalikBelirsiz && !hizmetBelirsiz && !parametreli && durum
        ? parametreGuvenliKalan({ durum, hizmet: gercekHizmet, parametre: "", kotaDefteri, kural, simdi })
        : null;
      const grupAcikRez = !parametreli && gercekHizmet ? acikBul(donem, gercekHizmet) : 0;
      const grupNot = haftalikBelirsiz
        ? `weekly doğrulanmadı (fail-closed, güvenli hak=0); ${g.parametreler.length} parametre satırı`
        : hizmetBelirsiz
          ? `hizmet eşlenemedi (fail-closed, güvenli hak=0); ${g.parametreler.length} parametre satırı`
          : grupParametresizHesap
            ? (grupParametresizHesap.durumKodu === "belirsiz"
                ? `belirsiz/izin yok (güvenli kalan 0: ${grupParametresizHesap.sebep}); sunucu ${g.limit}, proje tavanı ${tavan}`
                : `sunucu ${g.limit}, proje tavanı ${tavan}, etkin ${etkinSinir}, D14 pay ${pay}, açık rez ${grupAcikRez}, güvenli kalan ${grupParametresizHesap.guvenliKalan}${grupParametresizHesap.guvenliKalan === 0 ? " (hak tükendi)" : ""}`)
            : durum && !durum.izin
              ? `belirsiz/izin yok (güvenli hak=0: ${durum.sebep}); ${g.parametreler.length} parametre satırı`
              : `sunucu ${g.limit}, proje tavanı ${tavan ?? "—"}, etkin ${etkinSinir ?? "—"}, D14 pay ${pay ?? "—"}; ${g.parametreler.length} parametre satırı`;
      satirlar.push({
        kaynak: "API", donem, hizmet: (g.hizmet ?? "eşlenemedi") + url, parametre: "(grup toplamı)",
        sinir: g.limit,
        ...(tavan !== null ? { projeTavani: tavan, etkinSinir, pay } : {}),
        ...(grupParametresizHesap ? { acikRezervasyon: grupAcikRez, guvenliKalan: grupParametresizHesap.guvenliKalan, guvenliDurum: grupParametresizHesap.durumKodu } : {}),
        kullanilan: g.kullanilan, kalan: null, asim: g.asildi ? "var" : 0, yenilenme, not: grupNot,
      });
      for (const p of g.parametreler) {
        const defterAnahtar = gercekHizmet ? `${gercekHizmet}|${p.deger}` : null;
        const acikRez = defterAnahtar ? acikBul(donem, defterAnahtar) : 0;
        let guvenliKalan = null;
        let guvenliDurum = null;
        let retSebep = null;
        if (haftalikBelirsiz || hizmetBelirsiz) {
          guvenliKalan = 0;
          guvenliDurum = "belirsiz";
        } else if (durum) {
          const pk = parametreGuvenliKalan({ durum, hizmet: gercekHizmet, parametre: p.deger, kotaDefteri, kural, simdi });
          guvenliKalan = pk.guvenliKalan;
          guvenliDurum = pk.durumKodu;
          retSebep = pk.sebep ?? null;
        }
        const paramNot = haftalikBelirsiz
          ? `weekly doğrulanmadı (fail-closed, açık rez ${acikRez}, güvenli kalan 0)`
          : hizmetBelirsiz
            ? `hizmet eşlenemedi (fail-closed, açık rez ${acikRez}, güvenli kalan 0)`
            : guvenliDurum === "belirsiz"
              ? `belirsiz/izin yok (açık rez ${acikRez}, güvenli kalan 0: ${retSebep ?? "doğrulanamadı"})`
              : guvenliKalan !== null
                ? `etkin ${etkinSinir}, D14 pay ${pay}, açık rez ${acikRez}, güvenli kalan ${guvenliKalan}${guvenliKalan === 0 ? " (hak tükendi)" : ""}`
                : null;
        satirlar.push({
          kaynak: "API", donem, hizmet: (g.hizmet ?? "eşlenemedi") + url, parametre: p.ad ? `${p.ad}:${p.deger}` : p.deger,
          sinir: g.limit,
          ...(tavan !== null ? { projeTavani: tavan, etkinSinir, pay } : {}),
          ...(guvenliKalan !== null ? { acikRezervasyon: acikRez, guvenliKalan, guvenliDurum } : {}),
          kullanilan: p.kullanilan, kalan: p.kalan, asim: p.asim, yenilenme,
          ...(paramNot !== null ? { not: paramNot } : {}),
        });
      }
    }
  }
  if (kural && bugun) {
    const g = projeTavani;
    satirlar.push({ kaynak: "BELGE", donem: "her dönem", hizmet: "her hizmet", parametre: "her parametre", sinir: g, not: `D24: doğrulanmış günlük/aylık/yıllık dönemlerde proje tavanı ${g} (sunucu daha düşükse düşük olan; tüm hizmetler günlük varsayılmaz)` });
    satirlar.push({ kaynak: "BELGE", donem: "monthly", hizmet: "PrayerTime/DateRange", parametre: "her yer", sinir: kural.dateRangeYerAylik, not: "D24 R1: yer bazında aylık 10 (Quota/My + kota defteriyle birlikte uygulanır)" });
  }
  if (kotaDefteri) {
    for (const [donem, ad] of [["daily", "gun"], ["monthly", "ay"], ["yearly", "yil"]]) {
      const s = kotaDefteri.sayac[ad];
      const ac = kotaDefteri.acik?.[ad] ?? {};
      const anahtarlar = [...new Set([...Object.keys(s), ...Object.keys(ac)])].sort();
      if (!anahtarlar.length) satirlar.push({ kaynak: "DEFTER", donem, not: "kayıt yok" });
      for (const a of anahtarlar) {
        const [hizmet, parametre] = a.split("|");
        const acikRez = ac[a] ?? 0;
        satirlar.push({
          kaynak: "DEFTER", donem, hizmet, parametre: parametre ?? "(hizmet toplamı)",
          kullanilan: s[a] ?? 0, ...(acikRez > 0 ? { acikRezervasyon: acikRez, not: `açık rezervasyon: ${acikRez}` } : {}),
        });
      }
    }
  }
  return satirlar;
}

const hucre = (v) => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v)).replace(/\|/g, "\\|");
/** Markdown tablo (GITHUB_STEP_SUMMARY ve log için). Uzun listelerde DEFTER parametre satırları özetlenir. */
export function kotaTablosuMd(satirlar, { azamiDefterSatiri = 40 } = {}) {
  const b = ["| Kaynak | Dönem | Hizmet | Parametre | Sınır | Kullanılan | Kalan | Aşım | Yenilenme | Not |", "|---|---|---|---|---|---|---|---|---|---|"];
  let defter = 0, atlanan = 0;
  for (const s of satirlar) {
    if (s.kaynak === "DEFTER" && s.parametre && s.parametre !== "(hizmet toplamı)" && ++defter > azamiDefterSatiri) { atlanan++; continue; }
    b.push(`| ${[s.kaynak, s.donem, s.hizmet, s.parametre, s.sinir, s.kullanilan, s.kalan, s.asim, s.yenilenme, s.not].map(hucre).join(" | ")} |`);
  }
  if (atlanan) b.push(`| DEFTER | | | +${atlanan} parametre satırı daha | | | | | | özet kısaltıldı |`);
  return b.join("\n");
}

/**
 * Son kota durumu anlık görüntüsü (D23): kalıcı defter dalına `kota-durum.json` ve `kota-durum.md` yazar. Ek istek yoktur:
 * API değerleri çalışmanın kendi Quota/My okumasıdır (okuma anı `okumaZamani`); DEFTER değerleri çalışma sonrasıdır.
 * kota okunmadıysa (null) yazılmaz; önceki görüntü korunur.
 */
export async function kotaDurumuYaz(dizin, { kota, okumaZamani, kotaDefteri, kural, bugun, kaynak, simdi }) {
  const okunan = kota ? kotaOku(kota) : null;
  if (!dizin || !okunan) return null;
  if (bugun && okunan.tarihGunu !== bugun) return null;
  const fs = await import("node:fs/promises"), path = await import("node:path");
  const tablo = kotaTablosu(kota, { kotaDefteri, kural, bugun, simdi: simdi ?? okumaZamani });
  const ust = { surum: 1, okumaZamani, gun: bugun, kaynak, not: "API = Quota/My'nin okuma anındaki bildirimi · BELGE = resmî dokümantasyon · DEFTER = çalışma sonrası kendi sayımımız" };
  await fs.mkdir(dizin, { recursive: true });
  await fs.writeFile(path.join(dizin, "kota-durum.json"), JSON.stringify({ ...ust, tablo }, null, 1) + "\n");
  await fs.writeFile(path.join(dizin, "kota-durum.md"), `# Diyanet kota durumu\n\n- Okuma: ${okumaZamani} (İstanbul günü ${bugun})\n- Kaynak: ${kaynak}\n- ${ust.not}\n\n${kotaTablosuMd(tablo)}\n`);
  return ust;
}

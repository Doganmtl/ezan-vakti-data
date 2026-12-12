// Yayın uyumluluğu (K06'dan uyarlandı; sözleşme 3 çıkarıldı, Yol A ve zaman/konum anlam ayrımı eklendi). Kesintisiz yayın ve önbellek güvenliği. Saf, çevrimdışı. Amaç: (1) sözleşme 2 kullanan mevcut uygulamalar çalışmaya devam eder;
// (2) eski katalog taşıyan bir cihaz, farklı coğrafi anlam kazanmış bir Diyanet dosyasına YÖNLENDİRİLMEZ; (3) katalog, vakit dosyası ve
// önbellek sürümlerinin birbirleriyle uyumu doğrulanır; (4) mevcut kullanılabilir veri erişimini kaybettiren toplu değişiklik reddedilir.
//
// Temel fikir — "coğrafi anlam parmak izi" (anlam): bir Diyanet kimliğinin katalogdaki coğrafi anlamının (konum çapası, tz, DST imzası)
// SHA-256 özeti. Vakit dosyası üretildiği andaki anlamı taşır. Anlam değişirse dosya AYNI adreste yayınlanamaz: yeni anlam yeni adrese
// (`vakitler3/{id}-{anlam12}.json`) gider; eski adres eski anlamıyla kalır, eski katalog onu kullanmaya devam eder.
import { createHash } from "node:crypto";

export const MANIFEST_SURUM = 1;
const sha = (s) => "sha256:" + createHash("sha256").update(s, "utf8").digest("hex");
const yuv = (x) => (Number.isFinite(x) ? x.toFixed(3) : "na");
export class YayinHatasi extends Error { constructor(kod, m, ayrinti = null) { super(m); this.kod = kod; this.ayrinti = ayrinti; } }

/** Bir Diyanet kimliğinin coğrafi anlam parmak izi. Girdi: katalog çapası { vakitIlceId, lat, lon, tz, dst, geonameId? }. */
export function cografiAnlam(c) {
  if (!Number.isSafeInteger(c?.vakitIlceId) || c.vakitIlceId <= 0) throw new YayinHatasi("KIMLIK", "vakitIlceId geçersiz");
  if (!c.tz || !Number.isFinite(c.lat) || !Number.isFinite(c.lon)) throw new YayinHatasi("ANLAM", `çapa eksik (${c.vakitIlceId})`);
  return sha(`v1|${c.vakitIlceId}|${yuv(c.lat)}|${yuv(c.lon)}|${c.tz}|${c.dst ?? ""}|${c.geonameId ?? ""}`);
}
/** Katalog sürümü: tüm çapa anlamlarının sıralı özeti (herhangi bir kimliğin anlamı değişirse değişir). */
export function katalogSurumu(capalar) {
  const satir = [...capalar].map((c) => `${c.vakitIlceId} ${cografiAnlam(c)}`).sort((a, b) => Number(a.split(" ")[0]) - Number(b.split(" ")[0]));
  const ids = satir.map((s) => s.split(" ")[0]);
  if (new Set(ids).size !== ids.length) throw new YayinHatasi("KATALOG", "katalogda tekrarlanan Diyanet kimliği");
  return sha(satir.join("\n"));
}
export const anlamHaritasi = (capalar) => new Map(capalar.map((c) => [c.vakitIlceId, cografiAnlam(c)]));

/**
 * Zaman anlamı: yalnız vakit saatlerini (ofset `o`, DST) etkileyen kısım (tz + DST imzası). Konum (lat/lon/geonameId) değişir ama zaman
 * anlamı aynı kalırsa vakit dosyasının içeriği eski ve yeni katalog için AYNI ve güvenlidir (yalnız kataloğun yerleşim→kimlik eşlemesi değişir).
 */
export const zamanAnlami = (c) => sha(`z1|${c.vakitIlceId}|${c.tz}|${c.dst ?? ""}`);
/** Çapa değişiminin yayın sınıfı: "ayni" | "konum-yalniz" (adres aynı kalır, yeni katalog sürümü yeter) | "zaman-anlami" (yeni adres zorunlu). */
export function capaDegisimSinifi(eski, yeni) {
  if (cografiAnlam(eski) === cografiAnlam(yeni)) return "ayni";
  return zamanAnlami(eski) === zamanAnlami(yeni) ? "konum-yalniz" : "zaman-anlami";
}

/** Yol A (yatsı gece geçişi) dosyası: eski okuyucular böyle bir günü içeren dosyayı komple reddeder; bu dosyalar eski adrese YAZILMAZ. */
export const YOL_A_ADRES_ONEKI = "vakitler-ya";
export function yolAGunuVarMi(gunler, yatsiErtesiGun) { return gunler.some((g) => yatsiErtesiGun(g.v)); }

/**
 * Dosya adresi. Zaman anlamı değişmediyse (konum-yalniz dahil) ve dosyada Yol A günü yoksa mevcut adres; zaman anlamı değiştiyse anlama bağlı yeni adres;
 * Yol A günü varsa `vakitler-ya/{id}.json` (yalnız yeni uygulamalar okur; eski adres bu kimlik için eski durumunu korur).
 */
export function dosyaYolu({ id, anlam, yayindaAnlam = null, zamanDegisti = false, yolA = false }) {
  if (yolA) return `${YOL_A_ADRES_ONEKI}/${id}.json`;
  if (yayindaAnlam === null || yayindaAnlam === anlam || !zamanDegisti) return `vakitler/${id}.json`;
  return `vakitler-anlam/${id}-${anlam.slice(7, 19)}.json`; // eski adres eski anlamla kalır
}

/** Sürümlü manifest. dosyalar: Map/obj id → { surum (vakit içerik sürümü), anlam, sozlesme, yol }. */
export function manifestUret({ katalogSurum, dosyalar, uretim }) {
  const d = {};
  for (const [id, x] of [...(dosyalar instanceof Map ? dosyalar : Object.entries(dosyalar))].sort((a, b) => Number(a[0]) - Number(b[0]))) d[id] = { surum: x.surum, anlam: x.anlam, sozlesme: x.sozlesme, yol: x.yol };
  const govde = { manifestSurum: MANIFEST_SURUM, katalogSurum, uretim, dosyalar: d };
  return { ...govde, ozet: sha(JSON.stringify({ ...govde, uretim: undefined })) };
}

/**
 * İstemcinin bir vakit dosyasını KULLANIP KULLANAMAYACAĞI (istemci tarafı kuralın referans modeli; Ocak 2027 mobil işi M-04 buna uyar).
 *  istemci: { sozlesme: 2|3, katalogAnlam: Map(id→anlam) (önbellekteki katalog), katalogSurum }
 *  dosya: { id, sozlesme, surum, anlam }  (anlam: dosyanın üretildiği coğrafi anlam)
 *  manifest: güncel manifest (varsa)
 * Dönüş: { kabul, neden }. Reddedilen dosyada istemci eldeki geçerli önbellek verisini kullanmaya devam eder (erişim kaybı yok).
 */
export function istemciDosyaKabulu({ istemci, dosya, manifest = null }) {
  const r = (kabul, neden) => ({ kabul, neden });
  if (dosya.sozlesme > istemci.sozlesme) return r(false, "SOZLESME_DESTEKLENMIYOR");
  const k = istemci.katalogAnlam.get(dosya.id);
  if (k === undefined) return r(false, "KIMLIK_ISTEMCI_KATALOGUNDA_YOK");
  const kz = istemci.katalogZaman?.get(dosya.id);
  if (kz !== undefined && dosya.zaman !== undefined ? kz !== dosya.zaman : k !== dosya.anlam) return r(false, "FARKLI_COGRAFI_ANLAM"); // eski katalog ↔ yeni anlam: yönlendirme yok
  if (manifest) {
    const m = manifest.dosyalar?.[dosya.id];
    if (!m) return r(false, "MANIFESTTE_YOK");
    if (m.anlam !== dosya.anlam) return r(false, "MANIFEST_ANLAM_UYUSMUYOR");
    if (m.surum !== dosya.surum) return r(false, "ESKI_VEYA_ILERI_DOSYA"); // CDN/önbellek gecikmesi: manifest ile dosya sürümü eşit olmalı
  }
  return r(true, "TAMAM");
}

/**
 * Yayın güvenliği (sunucu tarafı, yayın öncesi). eski/yeni: { katalog: capalar[], dosyalar: Map(id → {anlam, sozlesme, yol, surum}), yerlesimler?: Map(yerlesimKimligi → vakitIlceId) }
 * Reddedilen durumlar (YayinHatasi, ayrıntıda liste):
 *  - AYNI_ADRES_FARKLI_ANLAM: yayında olan bir adres aynen kalıp anlamı değişiyor (eski istemci yanlış konuma yönlenir)
 *  - ERISIM_KAYBI: eskiden vakit dosyasına erişebilen bir yerleşim/kimlik yeni yayında dosyasız kalıyor ya da eski adres siliniyor
 *  - SOZLESME2_GERI: sözleşme 2 dosyası yerine yalnız sözleşme 3 bırakılıyor (eski istemciler kaybolur)
 *  - EKSIK_BAGIMLILIK: katalog/manifest, yayında olmayan bir dosyaya işaret ediyor
 */
export function yayinGuvenligiDogrula({ eski, yeni }) {
  const ihlal = { AYNI_ADRES_FARKLI_ANLAM: [], ERISIM_KAYBI: [], SOZLESME2_GERI: [], EKSIK_BAGIMLILIK: [] };
  const yeniAdresler = new Map([...yeni.dosyalar].map(([id, d]) => [d.yol, { id, ...d }]));
  for (const [id, d] of eski.dosyalar) {
    const y = yeniAdresler.get(d.yol);
    if (!y) { ihlal.ERISIM_KAYBI.push({ id, yol: d.yol, neden: "eski adres kaldırıldı" }); continue; }
    if ((d.zaman ?? d.anlam) !== (y.zaman ?? y.anlam)) ihlal.AYNI_ADRES_FARKLI_ANLAM.push({ id, yol: d.yol }); // konum-yalniz değişim aynı adreste güvenlidir (zaman anlamı aynı)
    if (d.sozlesme === 2 && y.sozlesme > 2) ihlal.SOZLESME2_GERI.push({ id, yol: d.yol });
  }
  if (eski.yerlesimler && yeni.yerlesimler) {
    const yeniAdres = (vid) => yeni.dosyalar.has(vid) || [...yeni.dosyalar.values()].some((d) => d.id === vid);
    for (const [yerlesim, vid] of eski.yerlesimler) {
      if (!eski.dosyalar.has(vid)) continue; // eskiden de erişimi yoktu
      const yv = yeni.yerlesimler.get(yerlesim);
      if (yv === undefined) ihlal.ERISIM_KAYBI.push({ yerlesim, neden: "yerleşim katalogdan çıkarıldı (D26: kapsam daraltılamaz)" });
      else if (!yeni.dosyalar.has(yv)) ihlal.ERISIM_KAYBI.push({ yerlesim, vakitIlceId: yv, neden: "yeni eşleşmede vakit dosyası yok" });
    }
  }
  const katalogIds = new Set(yeni.katalog.map((c) => c.vakitIlceId));
  for (const [id, d] of yeni.dosyalar) if (!d.yol || !d.surum || !katalogIds.has(id)) ihlal.EKSIK_BAGIMLILIK.push({ id });
  const hata = Object.entries(ihlal).filter(([, v]) => v.length);
  if (hata.length) throw new YayinHatasi(hata[0][0], `yayın güvenliği ihlali: ${hata.map(([k, v]) => `${k}=${v.length}`).join(", ")}`, Object.fromEntries(hata));
  return { tamam: true, kontrol: ["adres-anlam", "erisim", "sozlesme2", "bagimlilik"] };
}

/**
 * Anlamı değişen kimlikler için güvenli geçiş planı. Dönüş: [{ id, eskiYol, yeniYol, eskiAnlam, yeniAnlam, adim:[...] }].
 * Adımlar: 1) yeni anlam yeni adreste üretilir/doğrulanır 2) yeni katalog+manifest yayınlanır 3) eski adres eski katalog kullanımı bitene kadar kalır
 * (çevrimdışı önbellek ömrü ≥ 14 gün + mağaza güncelleme süresi) 4) eski adres yalnız kullanıcı onayıyla ve telemetri/süre sonrası emekliye alınır.
 */
export function anlamGecisPlani({ eskiCapalar, yeniCapalar, yayindaYollar = new Map() }) {
  const e = anlamHaritasi(eskiCapalar), y = anlamHaritasi(yeniCapalar), plan = [];
  const eskiById = new Map(eskiCapalar.map((c) => [c.vakitIlceId, c])), yeniById = new Map(yeniCapalar.map((c) => [c.vakitIlceId, c]));
  for (const [id, yeniAnlam] of y) {
    const eskiAnlam = e.get(id);
    if (eskiAnlam === undefined || eskiAnlam === yeniAnlam) continue;
    const sinif = capaDegisimSinifi(eskiById.get(id), yeniById.get(id));
    const zamanDegisti = sinif === "zaman-anlami";
    plan.push({ id, sinif, eskiAnlam, yeniAnlam, eskiYol: yayindaYollar.get(id) ?? `vakitler/${id}.json`, yeniYol: dosyaYolu({ id, anlam: yeniAnlam, yayindaAnlam: eskiAnlam, zamanDegisti }),
      adim: zamanDegisti ? ["yeni adreste üret ve doğrula", "yeni katalog + manifest yayınla", "eski adresi eski katalog kullanımı bitene kadar koru", "eski adresi yalnız onayla emekliye al"]
        : ["vakit dosyası aynı adreste kalır (tz/DST aynı)", "yeni katalog sürümü yayınla; eski katalog eski eşlemesiyle aynı dosyayı kullanmaya devam eder"] });
  }
  return plan.sort((a, b) => a.id - b.id);
}

/** Katalog→dosya bütünlüğü: katalogdaki her kimlik için (varsa) manifest kaydı, dosya ve anlam tutarlı mı. Eksik dosya hata değildir (bekleyen). */
export function katalogDosyaTutarliligi({ capalar, dosyalar }) {
  const a = anlamHaritasi(capalar), bozuk = [];
  for (const [id, d] of dosyalar) { if (!a.has(id)) bozuk.push({ id, neden: "dosyanın kimliği katalogda yok" }); else if (a.get(id) !== d.anlam) bozuk.push({ id, neden: "dosya anlamı katalogla uyuşmuyor" }); }
  return { tutarli: bozuk.length === 0, bozuk };
}

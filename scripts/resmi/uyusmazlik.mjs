// Monthly ↔ DateRange uyuşmazlıklarının makine okunur kaydı, kalıcı olay defteri ve kontrollü otomatik iyileştirme
// kararı (D25). Karar mantığı ve durum makinesi saf; ağ yoktur: Diyanet istekleri yalnız `kaynak` arayüzü üzerinden yapılır
// (üretimde guncelle.mjs içindeki resmî kaynak, testlerde sahte kaynak).
//
// Bu modül D12 sistematik fark eşiğini DEĞİŞTİRMEZ: eşik dışı durum normal yayını durdurur. Otomatik iyileştirme, durdurulan
// çalışma içinde ayrı ve sınırlı bir kurtarma işlemidir; başarısızsa canlı veriye hiçbir şey yazılmaz.
//
// Olay defteri: `kota-defteri` dalındaki uyusmazlik.json (D23 ile aynı dal; yazan iş akışları aynı concurrency grubunda sırayla).
// Durumlar: DETECTED, PENDING_QUOTA, RECOVERY_IN_PROGRESS, VERIFIED, PUBLISHED, RECOVERY_FAILED, MANUAL_REVIEW_REQUIRED.
// Başarısız ya da yarım kalan deneme yeni bir normal çalışmada SIFIRLANMAZ; aynı uyuşmazlık için en çok 1 otomatik deneme vardır.
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export const DURUMLAR = Object.freeze(["DETECTED", "PENDING_QUOTA", "RECOVERY_IN_PROGRESS", "VERIFIED", "PUBLISHED", "RECOVERY_FAILED", "MANUAL_REVIEW_REQUIRED", "SUPERSEDED"]);
export const VAKIT_ADLARI = Object.freeze(["İmsak", "Güneş", "Öğle", "İkindi", "Akşam", "Yatsı"]);
/** İlk üretim sürümünün otomatik iyileştirme uygunluk sınırları (kod sabiti; ortamdan değiştirilemez). */
export const ESIK = Object.freeze({ azamiIlce: 2, ilceBasinaFark: 1, azamiDakika: 1, azamiDeneme: 1, azamiOlay: 500, azamiGecmis: 20 });
const SON_DURUMLAR = new Set(["PUBLISHED", "RECOVERY_FAILED", "MANUAL_REVIEW_REQUIRED"]);
const GECISLER = Object.freeze({
  DETECTED: ["PENDING_QUOTA", "RECOVERY_IN_PROGRESS", "MANUAL_REVIEW_REQUIRED"],
  PENDING_QUOTA: ["PENDING_QUOTA", "RECOVERY_IN_PROGRESS", "MANUAL_REVIEW_REQUIRED", "SUPERSEDED"],
  // SUPERSEDED: bekleyen olay sonraki çalışmada kendiliğinden eşitlendi ya da başka olaya devredildi (otomatik işlem gerekmedi); yeniden oluşursa açılabilir.
  SUPERSEDED: ["PENDING_QUOTA", "RECOVERY_IN_PROGRESS", "MANUAL_REVIEW_REQUIRED"],
  RECOVERY_IN_PROGRESS: ["VERIFIED", "RECOVERY_FAILED", "PENDING_QUOTA"],
  VERIFIED: ["PUBLISHED", "RECOVERY_FAILED", "MANUAL_REVIEW_REQUIRED"],
  PUBLISHED: [], RECOVERY_FAILED: [], MANUAL_REVIEW_REQUIRED: [],
});
const sha = (m) => createHash("sha256").update(m).digest("hex");
/** Kalıcı tekrar engeli: çözülmüş (PUBLISHED) uyuşmazlıkların anahtar özetleri; olay budansa bile silinmez. */
export const anahtarOzeti = (a) => sha(a).slice(0, 16);
export const farkAnahtari = (id, f) => `${id}|${f.tarih}|${f.vakit}|${f.eski}>${f.yeni}`;

/**
 * Yapılandırılmış uyuşmazlık kaydı (konsol metni ayrıştırılmaz). karsilastirmalar: aylik-dogrulama.karsilastir() sonuçları + { id }.
 * Eski değer = yayındaki DateRange kaynaklı yıllık dosya, yeni değer = Monthly yanıtı.
 */
export function kayitOlustur({ karsilastirmalar, adlar = new Map(), kontrolEdilen, calisma, zaman }) {
  const ilceler = karsilastirmalar.filter((k) => k.sonuc === "degisti").map((k) => ({
    id: k.id, il: adlar.get(k.id)?.il ?? null, ilce: adlar.get(k.id)?.ilce ?? null,
    farklar: k.farklar.map((f) => ({ tarih: f.tarih, vakit: f.vakit, vakitAdi: VAKIT_ADLARI[f.vakit] ?? null, eski: f.eski, yeni: f.yeni, dakika: f.dakika })),
  })).sort((a, b) => a.id - b.id);
  const anahtarlar = ilceler.flatMap((i) => i.farklar.map((f) => farkAnahtari(i.id, f))).sort();
  return {
    uyusmazlikId: anahtarlar.length ? "U-" + sha(anahtarlar.join("\n")).slice(0, 16) : null,
    ilceler, etkilenenIlce: ilceler.length, kontrolEdilenIlce: kontrolEdilen, anahtarlar,
    kaynaklar: { eski: "DateRange (yıllık dosya)", yeni: "Monthly" }, runId: String(calisma?.runId ?? "yerel"), tespitZamani: zaman,
  };
}

/**
 * Otomatik iyileştirme uygunluğu (B bölümü). Kota/HTTP bütçesi ayrıca kaynak.kurtarmaHazir() ile denetlenir;
 * şema/kimlik/bütünlük hataları zaten karsilastir()/guncelle.mjs tarafında çalışmayı durdurur (buraya ulaşmaz).
 * Dönüş: { uygun, kod, sebep }.
 */
export function uygunluk(kayit, defter = { olaylar: [] }) {
  const il = kayit.ilceler;
  if (!il.length) return { uygun: false, kod: "UYUSMAZLIK_YOK", sebep: "uyuşmazlık yok" };
  if (il.length > ESIK.azamiIlce) return { uygun: false, kod: "COK_ILCE", sebep: `${il.length} ilçede uyuşmazlık (sistematik; sınır ${ESIK.azamiIlce})` };
  const cokFark = il.filter((i) => i.farklar.length !== ESIK.ilceBasinaFark);
  if (cokFark.length) return { uygun: false, kod: "COK_VAKIT", sebep: `ilçe ${cokFark.map((i) => i.id).join(",")}: ${ESIK.ilceBasinaFark} vakitten fazla fark` };
  const buyuk = il.filter((i) => i.farklar.some((f) => !(f.dakika >= 1) || f.dakika > ESIK.azamiDakika));
  if (buyuk.length) return { uygun: false, kod: "BUYUK_FARK", sebep: `ilçe ${buyuk.map((i) => i.id).join(",")}: fark ${ESIK.azamiDakika} dakikadan büyük` };
  const kume = new Set(kayit.anahtarlar);
  const kalici = new Set(defter.kalici ?? []);
  const cozulmus = kayit.anahtarlar.find((a) => kalici.has(anahtarOzeti(a)));
  if (cozulmus) return { uygun: false, kod: "COZULMUS_TEKRAR", sebep: "daha önce çözülmüş uyuşmazlık yeniden oluştu (kalıcı kayıt); otomatik işlem yok, insan incelemesi" };
  for (const o of defter.olaylar) {
    if (!o.anahtarlar.some((a) => kume.has(a))) continue;
    if (o.durum === "PUBLISHED") return { uygun: false, kod: "COZULMUS_TEKRAR", sebep: `çözülmüş olay (${o.id}) yeniden oluştu; otomatik işlem yok, insan incelemesi` };
    if (o.deneme >= ESIK.azamiDeneme) return { uygun: false, kod: "TEKRAR_BASARISIZ", sebep: `aynı uyuşmazlık için ${o.id} olayında otomatik deneme zaten yapıldı (${o.durum}); yeniden deneme yok` };
    if (o.id === kayit.uyusmazlikId && SON_DURUMLAR.has(o.durum)) return { uygun: false, kod: "TEKRAR_BASARISIZ", sebep: `olay ${o.id} sonuçlanmış (${o.durum})` };
  }
  return { uygun: true, kod: "UYGUN", sebep: "otomatik iyileştirme uygun" };
}

// ---------- Olay defteri ----------

export const defterBos = () => ({ surum: 1, olaylar: [], kalici: [] });
const ZAMAN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
function defterGecerli(d) {
  if (d?.surum !== 1 || !Array.isArray(d.olaylar)) return false;
  if (d.kalici !== undefined && !(Array.isArray(d.kalici) && d.kalici.every((x) => typeof x === "string"))) return false;
  const ids = new Set();
  return d.olaylar.every((o) => typeof o?.id === "string" && !ids.has(o.id) && ids.add(o.id) && DURUMLAR.includes(o.durum) && Number.isSafeInteger(o.deneme) && o.deneme >= 0
    && Array.isArray(o.anahtarlar) && o.anahtarlar.every((a) => typeof a === "string") && Array.isArray(o.ilceler) && Array.isArray(o.gecmis)
    && ZAMAN.test(o.ilkTespit ?? "") && ZAMAN.test(o.sonTespit ?? "") && o.apiHaklari && Number.isSafeInteger(o.apiHaklari.dateRange) && Number.isSafeInteger(o.apiHaklari.monthly));
}

/**
 * Dönüş: { devre } (yol yok), { yok, defter } (dosya yok), { bozuk } (okunamadı/biçim/kayıp) ya da { defter }.
 * kurulum: { kayitli } — kota defterindeki (D23, fail-closed) kurulum kaydı. Defter dosyası YOKSA ve kurulum daha önce
 * kaydedilmişse defter sonradan kaybolmuştur: fail-closed (geçmiş denemeler bilinemez); kayıt yoksa ilk kurulumdur.
 */
export async function defterOku(dosya, { kurulum = { kayitli: false } } = {}) {
  if (!dosya) return { devre: true };
  let ham;
  try { ham = await fs.readFile(dosya, "utf8"); }
  catch (e) {
    if (e.code !== "ENOENT") return { bozuk: true, sebep: "okunamadı" };
    return kurulum.kayitli ? { bozuk: true, sebep: "defter dosyası kayıp (kurulum kaydı var; geçmiş denemeler bilinemiyor)" } : { yok: true, defter: defterBos() };
  }
  try {
    const d = JSON.parse(ham);
    if (!defterGecerli(d)) return { bozuk: true, sebep: "biçim" };
    // Eski biçim/yarım budanmış defter: PUBLISHED olayların özetleri kalıcı listeye taşınır.
    const kalici = new Set(d.kalici ?? []);
    for (const o of d.olaylar) if (o.durum === "PUBLISHED") for (const a of o.anahtarlar) kalici.add(anahtarOzeti(a));
    return { defter: { ...d, kalici: [...kalici].sort() } };
  } catch { return { bozuk: true, sebep: "JSON" }; }
}

export async function defterYaz(dosya, defter) {
  // Çözülmüş olaylar sınırı aşarsa en eskiden budanır (açık/başarısız olaylar budanmaz); budanan olayın anahtar özetleri
  // `kalici` listesinde KALIR: aynı çözülmüş uyuşmazlık budamadan sonra da otomatik API tüketemez.
  let olaylar = defter.olaylar;
  const kalici = new Set(defter.kalici ?? []);
  for (const o of olaylar) if (o.durum === "PUBLISHED") for (const a of o.anahtarlar) kalici.add(anahtarOzeti(a));
  if (olaylar.length > ESIK.azamiOlay) {
    const fazla = olaylar.length - ESIK.azamiOlay;
    const at = new Set(olaylar.filter((o) => o.durum === "PUBLISHED").sort((a, b) => (a.sonTespit < b.sonTespit ? -1 : 1)).slice(0, fazla).map((o) => o.id));
    olaylar = olaylar.filter((o) => !at.has(o.id));
  }
  await fs.mkdir(path.dirname(dosya), { recursive: true });
  const tmp = `${dosya}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify({ surum: 1, olaylar, kalici: [...kalici].sort() }, null, 1) + "\n");
  await fs.rename(tmp, dosya);
}

const degistir = (defter, id, f) => ({ ...defter, olaylar: defter.olaylar.map((o) => (o.id === id ? f(o) : o)) });

/** Olayı ekler ya da yeniden tespit sayacını artırır; durum değişmez (kontrolsüz yeniden deneme yok). */
export function olayKaydet(defter, kayit, { zaman, calisma }) {
  const var_ = defter.olaylar.find((o) => o.id === kayit.uyusmazlikId);
  const run = String(calisma);
  if (var_) {
    const d = degistir(defter, var_.id, (o) => ({ ...o, sonTespit: zaman, tespitSayisi: (o.tespitSayisi ?? 1) + 1, calisma: o.calisma.includes(run) ? o.calisma : [...o.calisma, run].slice(-ESIK.azamiGecmis) }));
    return { defter: d, olay: d.olaylar.find((o) => o.id === var_.id), yeni: false };
  }
  const olay = {
    id: kayit.uyusmazlikId, ilkTespit: zaman, sonTespit: zaman, tespitSayisi: 1, durum: "DETECTED", deneme: 0,
    ilceler: kayit.ilceler.map((i) => ({ id: i.id, il: i.il, ilce: i.ilce, farklar: i.farklar })), anahtarlar: kayit.anahtarlar,
    apiHaklari: { dateRange: 0, monthly: 0 }, dogrulama: null, yayin: null, calisma: [run], commit: [], sebep: null,
    gecmis: [{ zaman, durum: "DETECTED", calisma: run }],
  };
  return { defter: { ...defter, olaylar: [...defter.olaylar, olay] }, olay, yeni: true };
}

/** Durum geçişi; geçersiz geçiş hata fırlatır (son durumlardan çıkış yok). alanlar: deneme, apiHaklari, dogrulama, yayin, sebep, commit. */
export function durumGec(defter, id, durum, { zaman, calisma, ...alan } = {}) {
  const o = defter.olaylar.find((x) => x.id === id);
  if (!o) throw Error("olay yok: " + id);
  if (!DURUMLAR.includes(durum)) throw Error("geçersiz durum: " + durum);
  if (o.durum !== durum && !GECISLER[o.durum].includes(durum)) throw Error(`geçersiz durum geçişi: ${o.durum} → ${durum}`);
  return degistir(defter, id, (x) => ({ ...x, ...alan, durum, sonTespit: x.sonTespit,
    commit: alan.commit ? [...new Set([...x.commit, ...[].concat(alan.commit)])].slice(-ESIK.azamiGecmis) : x.commit,
    gecmis: x.durum === durum ? x.gecmis : [...x.gecmis, { zaman, durum, calisma: String(calisma ?? "yerel"), ...(alan.sebep ? { sebep: alan.sebep } : {}) }].slice(-ESIK.azamiGecmis) }));
}

/** Önceki çalışmadan kalan RECOVERY_IN_PROGRESS olayları: API hakları tüketilmiş sayılır, olay RECOVERY_FAILED olur (yeniden deneme yok). */
export function yarimlariKapat(defter, { zaman, calisma }) {
  let d = defter;
  for (const o of defter.olaylar.filter((x) => x.durum === "RECOVERY_IN_PROGRESS"))
    d = durumGec(d, o.id, "RECOVERY_FAILED", { zaman, calisma, sebep: "yarım kalan otomatik iyileştirme (çalışma kesildi; haklar tüketilmiş sayıldı)" });
  return d;
}

const idler0 = (k) => k.ilceler.length;
export const ozetBos = (kontrolEdilen = 0) => ({ durum: "NONE", olayId: null, ilceler: [], kontrolEdilenIlce: kontrolEdilen, uyusmazlikIlce: 0, otomatikIyilestirilen: 0, bekleyen: 0, basarisiz: 0,
  ekApi: { dateRange: 0, monthly: 0, toplam: 0 }, nihaiDogrulama: "yok", yayin: "yok", sebep: null });

/**
 * Otomatik iyileştirme orkestrasyonu (C, D bölümleri). kaynak arayüzü:
 *   kurtarmaHazir(idler)       → { tamam, sebep }   kota kapıları (DateRange parametre, Monthly parametre) + HTTP bütçesi; istek göndermez
 *   kurtarmaOncedenYaz(idler)  → rezervasyonu kalıcı dala yazar (başarısızsa fırlatır; istek gönderilmedi)
 *   kurtar(adaylar, ctx)       → [{ id, sonuc: "esit"|"devam"|"kapsam-disi", dosya, tur, karsilastirma }] ; yalnız bellekte hazırlar
 *   apiSayilari()              → bu çalışmadaki { dateRange, monthly } toplam istek sayıları
 * Dönüş: { sonuc: "BASARILI"|"BEKLEYEN"|"BASARISIZ"|"INSAN", ozet, yenilenen: Map(id → { dosya, tur, karsilastirma }) }.
 * Hiçbir koşulda tekrar deneme döngüsü yoktur: her olay için en çok ESIK.azamiDeneme (1) kez kurtar() çağrılır.
 */
export async function otomatikIyilestir({ kayit, defterYolu, kaynak, adaylar, ctx, zaman = new Date().toISOString(), calisma = "yerel", kontrolEdilen = 0, kurulum = { kayitli: false, kaydet: () => {} } }) {
  const ozet = { ...ozetBos(kontrolEdilen), olayId: kayit.uyusmazlikId, ilceler: kayit.ilceler.map((i) => i.id), uyusmazlikIlce: kayit.ilceler.length };
  const bitir = (sonuc, durum, sebep, ek = {}) => ({ sonuc, ozet: { ...ozet, durum, sebep, ...ek }, yenilenen: new Map() });
  const okundu = await defterOku(defterYolu, { kurulum });
  if (okundu.devre) return bitir("INSAN", "MANUAL_REVIEW_REQUIRED", "olay defteri tanımlı değil; otomatik iyileştirme yok");
  if (okundu.bozuk) return bitir("INSAN", "MANUAL_REVIEW_REQUIRED", `olay defteri okunamadı (${okundu.sebep}); fail-closed, istek yok`);
  if (okundu.yok) kurulum.kaydet(zaman); // ilk kurulum: kayıt kota defterine (D23) yazılır; sonradan kayıp fail-closed olur
  let defter = yarimlariKapat(okundu.defter, { zaman, calisma });
  const kaydet = async () => defterYaz(defterYolu, defter);
  ({ defter } = olayKaydet(defter, kayit, { zaman, calisma }));
  const id = kayit.uyusmazlikId;
  const u = uygunluk(kayit, defter);
  if (!u.uygun) {
    let durum = defter.olaylar.find((o) => o.id === id).durum;
    if (!SON_DURUMLAR.has(durum)) { defter = durumGec(defter, id, "MANUAL_REVIEW_REQUIRED", { zaman, calisma, sebep: u.sebep }); durum = "MANUAL_REVIEW_REQUIRED"; }
    await kaydet();
    if (durum === "RECOVERY_FAILED") return bitir("BASARISIZ", "AUTO_RECOVERY_FAILED", u.sebep, { basarisiz: idler0(kayit) });
    return bitir("INSAN", "MANUAL_REVIEW_REQUIRED", u.sebep);
  }
  const idler = kayit.ilceler.map((i) => i.id);
  const hazir = await kaynak.kurtarmaHazir(idler);
  if (!hazir.tamam) {
    defter = durumGec(defter, id, "PENDING_QUOTA", { zaman, calisma, sebep: hazir.sebep });
    await kaydet();
    return bitir("BEKLEYEN", "AUTO_RECOVERY_PENDING_QUOTA", hazir.sebep, { bekleyen: idler.length });
  }
  // Önceden yazma: IN_PROGRESS + deneme sayacı + kota rezervasyonu istekten ÖNCE kalıcı dala gider (yarıda kesilirse tüketilmiş sayılır).
  defter = durumGec(defter, id, "RECOVERY_IN_PROGRESS", { zaman, calisma, deneme: defter.olaylar.find((o) => o.id === id).deneme + 1, sebep: null });
  await kaydet();
  try { await kaynak.kurtarmaOncedenYaz(idler); }
  catch (e) {
    defter = durumGec(defter, id, "PENDING_QUOTA", { zaman, calisma, deneme: defter.olaylar.find((o) => o.id === id).deneme - 1, sebep: `rezervasyon kaydedilemedi: ${e.message}` });
    await kaydet();
    return bitir("BEKLEYEN", "AUTO_RECOVERY_PENDING_QUOTA", `rezervasyon kaydedilemedi; istek gönderilmedi (${e.message})`, { bekleyen: idler.length });
  }
  const once = await kaynak.apiSayilari();
  const delta = async () => { const s = await kaynak.apiSayilari(); const d = { dateRange: s.dateRange - once.dateRange, monthly: s.monthly - once.monthly }; return { ...d, toplam: d.dateRange + d.monthly }; };
  const basarisiz = async (sebep) => {
    const ek = await delta();
    const o = defter.olaylar.find((x) => x.id === id);
    defter = durumGec(defter, id, "RECOVERY_FAILED", { zaman, calisma, sebep, dogrulama: "devam-ediyor-ya-da-yapilamadi", apiHaklari: { dateRange: o.apiHaklari.dateRange + ek.dateRange, monthly: o.apiHaklari.monthly + ek.monthly } });
    await kaydet();
    return bitir("BASARISIZ", "AUTO_RECOVERY_FAILED", sebep, { basarisiz: idler.length, ekApi: ek, nihaiDogrulama: "basarisiz" });
  };
  let sonuclar;
  try { sonuclar = await kaynak.kurtar(adaylar, ctx); }
  catch (e) { return basarisiz(`kurtarma hatası: ${e.kod ? e.kod + ": " : ""}${e.message}`); }
  const kotu = sonuclar.filter((r) => r.sonuc !== "esit");
  if (kotu.length || sonuclar.length !== idler.length) return basarisiz(kotu.length ? `Monthly doğrulaması geçmedi: ${kotu.map((r) => `${r.id} ${r.sonuc}`).join(", ")}` : "kurtarma sonucu eksik");
  const ek = await delta();
  const o = defter.olaylar.find((x) => x.id === id);
  defter = durumGec(defter, id, "VERIFIED", { zaman, calisma, dogrulama: "esit", sebep: null, apiHaklari: { dateRange: o.apiHaklari.dateRange + ek.dateRange, monthly: o.apiHaklari.monthly + ek.monthly } });
  await kaydet();
  return { sonuc: "BASARILI", ozet: { ...ozet, durum: "AUTO_RECOVERY_VERIFIED", otomatikIyilestirilen: idler.length, ekApi: ek, nihaiDogrulama: "esit", yayin: "hazir" },
    yenilenen: new Map(sonuclar.map((r) => [r.id, { dosya: r.dosya, tur: r.tur, karsilastirma: r.karsilastirma }])) };
}

/**
 * Yayın sonrası kapanış (E): VERIFIED olayları, yayın adımının sonucuna göre PUBLISHED ya da RECOVERY_FAILED yapılır.
 * yayinSonucu: "success" | diğer; commit: yayın commit'i (yayın yapılmadıysa GITHUB_SHA ile aynı → kanıtsız, insan incelemesi).
 */
export function yayinKapat(defter, { yayinSonucu, commit, oncekiCommit, zaman, calisma }) {
  let d = defter;
  const sonuc = { yayinlanan: [], basarisiz: [] };
  for (const o of defter.olaylar.filter((x) => x.durum === "VERIFIED" && x.calisma.includes(String(calisma)))) {
    if (yayinSonucu === "success" && commit && commit !== oncekiCommit) { d = durumGec(d, o.id, "PUBLISHED", { zaman, calisma, yayin: "yayinlandi", commit }); sonuc.yayinlanan.push(o.id); }
    else if (yayinSonucu === "success") { d = durumGec(d, o.id, "MANUAL_REVIEW_REQUIRED", { zaman, calisma, yayin: "kanitlanamadi", sebep: "yayın adımı başarılı ama yeni commit yok" }); sonuc.basarisiz.push(o.id); }
    else { d = durumGec(d, o.id, "RECOVERY_FAILED", { zaman, calisma, yayin: "engellendi", sebep: "yayın doğrulayıcısı/yayın adımı başarısız; canlı veri korundu" }); sonuc.basarisiz.push(o.id); }
  }
  return { defter: d, ...sonuc };
}

// ---------- Bekleyen (PENDING_QUOTA) olayların sonraki çalışmalarda ele alınması ----------

/** PENDING_QUOTA olaylarının ilçe kimlikleri: sonraki Monthly çalışmasında dilime ÖNCELİKLİ alınır (sırayı beklemez). */
export const bekleyenIlceler = (defter) => new Set(defter.olaylar.filter((o) => o.durum === "PENDING_QUOTA").flatMap((o) => o.ilceler.map((i) => i.id)));

/**
 * Bekleyen olayları bu çalışmanın Monthly karşılaştırmalarıyla uzlaştırır; hiçbiri sessizce unutulmaz:
 *  - uyuşmazlık tarihi geçmişte kaldı ya da Monthly ortak kapsamının dışında → MANUAL_REVIEW_REQUIRED (insan incelemesi)
 *  - bu çalışmadaki aktif olayın (aktifId) kümesine devredildi ya da tüm ilçeler kapsamda ve eşit → SUPERSEDED
 *  - henüz karşılaştırılmadı → PENDING_QUOTA kalır (raporda bekleyen)
 * karsilastirmalar: { id, sonuc, ortak } listesi. aktifKayit: bu çalışmanın uyuşmazlık kaydı (varsa).
 */
export function bekleyenleriUzlastir(defter, { karsilastirmalar, bugun, zaman, calisma, aktifKayit = null }) {
  let d = defter; const degisen = [];
  const k = new Map(karsilastirmalar.map((x) => [x.id, x]));
  const aktif = new Set(aktifKayit?.anahtarlar ?? []);
  for (const o of defter.olaylar.filter((x) => x.durum === "PENDING_QUOTA" && x.id !== aktifKayit?.uyusmazlikId)) {
    const ids = o.ilceler.map((i) => i.id), tarihler = o.ilceler.flatMap((i) => i.farklar.map((f) => f.tarih));
    const gec = (durum, sebep) => { d = durumGec(d, o.id, durum, { zaman, calisma, sebep }); degisen.push({ id: o.id, durum, sebep }); };
    if (tarihler.every((t) => t < bugun)) { gec("MANUAL_REVIEW_REQUIRED", "uyuşmazlık tarihi geçti (Monthly kapsamı dışında); insan incelemesi"); continue; }
    const kapsamDisi = ids.filter((id) => { const c = k.get(id); return c && (c.sonuc === "ortak-yok" || (c.ortak && o.ilceler.find((i) => i.id === id).farklar.some((f) => f.tarih < c.ortak.ilk || f.tarih > c.ortak.son))); });
    if (kapsamDisi.length) { gec("MANUAL_REVIEW_REQUIRED", `uyuşmazlık tarihi Monthly kapsamı dışında (ilçe ${kapsamDisi.join(",")}); insan incelemesi`); continue; }
    if (o.anahtarlar.some((a) => aktif.has(a))) { gec("SUPERSEDED", `uyuşmazlık ${aktifKayit.uyusmazlikId} olayına devredildi`); continue; }
    if (ids.every((id) => k.get(id)?.sonuc === "esit")) gec("SUPERSEDED", "Monthly artık eşit (tüm ilçeler kapsamda); otomatik işlem gerekmedi");
  }
  return { defter: d, degisen, bekleyenIlce: bekleyenIlceler(d).size };
}

/**
 * Güvenli yayın politikası (D25, §5): D12 sınırı aşılmasa bile 1 dakikadan büyük fark ya da bir ilçede birden fazla vakit/tarih
 * farkı OTOMATİK yayınlanmaz (Monthly değerleriyle sessiz düzeltme yok): insan incelemesi. Dönüş: null | { sebep }.
 */
export function guvenliYayinIhlali(kayit) {
  const kotu = kayit.ilceler.filter((i) => i.farklar.length !== ESIK.ilceBasinaFark || i.farklar.some((f) => !(f.dakika >= 1) || f.dakika > ESIK.azamiDakika));
  return kotu.length ? { sebep: `ilçe ${kotu.map((i) => i.id).join(",")}: ${ESIK.azamiDakika} dakikadan büyük fark ya da birden fazla vakit/tarih farkı (otomatik yayın yok)` } : null;
}

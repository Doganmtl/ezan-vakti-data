// Doğrulanmış çözüm prosedürü kütüphanesi. Yeni prosedür = bu diziye bir kayıt eklemek (kod değişikliği ve test gerektirir; sistem kendi başına
// prosedür/güvenlik politikası ÜRETMEZ). Bir prosedür yalnız: (1) olay kümesi koşullarına uyuyorsa, (2) kök neden güveni yeterliyse,
// (3) önkoşulların hepsi sağlanıyorsa, (4) bu olay için daha önce doğrulanmış bir çözüm kaydı varsa ya da prosedür "ilkKullanim: true" ise seçilir.
// yetki: "rapor" (yalnız yazar) | "mevcut-yol" (mevcut yayın/doğrulama hattı) | "hazirlik" (öneri dosyası) | "onay" (açık onay şart; sistem uygulamaz).
import { olayId } from "./olay-yonetimi.mjs";

export const PROSEDURLER = Object.freeze([
  { id: "DAKIKA_ESITLIK_BEKLE", ad: "Dakika sapması: sonraki Monthly eşitliğini bekle", yetki: "mevcut-yol", ilkKullanim: true,
    uygulanir: (o) => o.aile === "DAKIKA_SAPMASI", azamiGuven: "orta",
    onkosullar: ["D28 tutulan yayın verisi değişmeden duruyor", "ek DateRange isteği yok"],
    dogrulama: "esitlikKapanisi: sonuc=esit, karşılaştırma penceresi tutulan tarihi kapsar, kanıt son tespitten sonra alınmış",
    tekrarSiniri: { ilceBasinaTespit: 3, sonuc: "İNCELE (koşu yine durmaz); olay KONTROL_ALTINDA kalır" }, basarisizlik: "olay KONTROL_ALTINDA kalır; kapanış üretilmez" },
  { id: "YAYIN_MANIFEST_KURTAR", ad: "Yayın kaybı: güncel main üstüne manifest dosyalarını ekle", yetki: "mevcut-yol", ilkKullanim: true,
    uygulanir: (o) => o.aile === "YAYIN_SIZINTISI", azamiGuven: "yuksek",
    onkosullar: ["Diyanet isteği gerekmez", "main'deki dosya koşu tabanından değişmemiş", "yalnız GitHub'da main'deki özgün schedule/dispatch koşusu", "yayin-dogrula geçer"],
    dogrulama: "ikinci manifest doğrulaması temiz (SHA, kapsam, meta)", tekrarSiniri: { koşuBasina: 1, olayBasina: 2, sonuc: "INSAN_KARARI" },
    basarisizlik: "main çakışırsa eski veriyle EZİLMEZ; hedefler yenilenmemiş kalır ve sonraki zamanlanmış koşu alır; sınır sonrası INSAN_KARARI" },
  { id: "KARANTINA_YOL_A_YENIDEN", ad: "Gece yarısı karantinası: Yol A açılınca yeniden değerlendir", yetki: "onay", ilkKullanim: false,
    uygulanir: (o) => o.aile === "KARANTINA" && o.imza === "GECE_YARISI_SOZLESMESI", azamiGuven: "orta",
    onkosullar: ["Android+iOS mobil yayın tamam", "şalter açma onayı Dogan'dan"], dogrulama: "kapı Yol A ile yeniden geçer ve yayin-dogrula temiz",
    tekrarSiniri: { konumBasina: 1, sonuc: "INSAN_KARARI" }, basarisizlik: "karantinada kalır" },
  { id: "KARANTINA_CAPA_HAZIRLIK", ad: "Çapa uyuşmazlığı: aday seç, toplu onaya hazırla", yetki: "hazirlik", ilkKullanim: true,
    uygulanir: (o) => o.aile === "KARANTINA" && o.imza === "COGRAFI_CAPA", azamiGuven: "orta",
    onkosullar: ["D26 kuralları (aynı ülke, IANA, DST, 250 km) sağlanır", "belirsiz aday zorla yayınlanmaz"], dogrulama: "çevrimdışı çapa-etki testi",
    tekrarSiniri: { haftada: 1, sonuc: "öneri dosyası yenilenir" }, basarisizlik: "karantinada kalır; uygulama yalnız onayla" },
]);

const GUVEN = { yok: 0, dusuk: 1, orta: 2, yuksek: 3 };

/**
 * Seçim (saf). baglam: { guven: 'yok|dusuk|orta|yuksek', onkosullarTamam: bool, defter }. Dönüş: { prosedur, sebep }.
 * Belirsiz/yeni kök neden (hiçbir prosedür uymuyor), düşük güven ya da önkoşul eksikliği → prosedür YOK ve güvenlik politikası üretilmez.
 */
export function prosedurSec(olay, baglam = {}) {
  const uyan = PROSEDURLER.filter((p) => p.uygulanir(olay));
  if (!uyan.length) return { prosedur: null, sebep: "bilinmeyen-kok-neden" };
  const p = uyan[0];
  if ((GUVEN[baglam.guven ?? "yok"] ?? 0) < GUVEN.orta) return { prosedur: null, sebep: "dusuk-guven" };
  if (!baglam.onkosullarTamam) return { prosedur: null, sebep: "onkosul-eksik" };
  if (p.yetki === "onay" && !baglam.onayVar) return { prosedur: null, sebep: "onay-gerekir" };
  const gecmis = baglam.defter?.olaylar?.[olayId(olay.aile, olay.imza)]?.cozum;
  if (!p.ilkKullanim && !(gecmis?.dogrulandi && gecmis.tur)) return { prosedur: null, sebep: "dogrulanmis-cozum-yok" };
  return { prosedur: p, sebep: "uygun" };
}

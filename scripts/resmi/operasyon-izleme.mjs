// Operasyonel İzleme, Hata Yönetimi ve Gerçek Sıfır-Yayın Tespiti (Türkiye kapsamı).
// - Mevcut olaylar.json v2 şemasını ve AUT-003 (yayinSonucuSinifla) politikasını DEĞİŞTİRMEZ.
// - Normal sıfır yayın (güncelleme gerekmemesi / 0 aday) ile gerçek sıfır yayın hatası (yayın/Pages/manifest
//   başarısızlığı veya çekilen verinin tamamının reddedilmesi) kesin biçimde ayrılır.

export const KATEGORI = Object.freeze({
  OTOMATIK_COZUM: "otomatik-cozum",
  GECICI_BEKLEME: "gecici-bekleme",
  PASIF_TAKIP: "pasif-takip",
  YALNIZCA_RAPORLANAN: "yalnizca-raporlanan-insan-onayi",
});

/** Bölüm 17.2: 7 kesin davranış sınıfı. */
export const DAVRANIS_SINIFLARI = Object.freeze({
  OTOMATIK_COZULDU: "Otomatik çözüldü",
  GUVENLI_YENIDEN_DENENECEK: "Güvenli biçimde yeniden denenecek",
  SONRAKI_MEVCUT_KOSUDA_DEVAM: "Sonraki mevcut koşuda devam edilecek",
  MEVCUT_KURALLARLA_BEKLETILDI: "Mevcut kurallar kapsamında bekletildi",
  INSAN_KARARI_GEREKIYOR: "İnsan kararı gerekiyor",
  YALNIZCA_TESPIT_VE_RAPORLAMA: "Yalnızca tespit ve raporlama yapıldı",
  DOGRULANAMADI: "Doğrulanamadı",
});

/**
 * 12 temel operasyonel durum sınıflandırması (14 Aralık 2026 D30 ile uyumlu; keyfî karantina eşiği kaldırıldı).
 * Mevcut çağırıcılarla geriye dönük uyumluluk korunur.
 */
export const OPERASYON_DURUMLARI = Object.freeze({
  API_DAKIKA_FARKI: {
    kod: "API_DAKIKA_FARKI",
    kategori: KATEGORI.OTOMATIK_COZUM,
    davranisSinifi: DAVRANIS_SINIFLARI.OTOMATIK_COZULDU,
    otomatikCozulur: true,
    aciklama: "Diyanet sitesi hakemiyle eşleşen gerçek API (DateRange/Monthly/Daily) değeri otomatik seçilir.",
  },
  API_SAAT_FARKI: {
    kod: "API_SAAT_FARKI",
    kategori: KATEGORI.OTOMATIK_COZUM,
    davranisSinifi: DAVRANIS_SINIFLARI.OTOMATIK_COZULDU,
    otomatikCozulur: true,
    aciklama: "Diyanet sitesi hakemiyle eşleşen gerçek API değeri otomatik seçilir; kaydırma veya saat üretimi yapılmaz.",
  },
  SITE_ERISIM_HATASI: {
    kod: "SITE_ERISIM_HATASI",
    kategori: KATEGORI.GECICI_BEKLEME,
    davranisSinifi: DAVRANIS_SINIFLARI.MEVCUT_KURALLARLA_BEKLETILDI,
    otomatikCozulur: false,
    aciklama: "14 Ara 2026 D30: Normal API akışında siteye istek atılmaz; site erişim hatası yalnız gerçek API uyuşmazlığında hakem kararını bekletir ve geçerli mevcut D28 verisini korur.",
  },
  SITE_KAPSAM_KISA: {
    kod: "SITE_KAPSAM_KISA",
    kategori: KATEGORI.OTOMATIK_COZUM,
    davranisSinifi: DAVRANIS_SINIFLARI.OTOMATIK_COZULDU,
    otomatikCozulur: true,
    aciklama: "14 Ara 2026 D30: Site tarih kapsamı normal API çekimini veya yayını ASLA engellemez; yalnızca gerçek API uyuşmazlığında ilgili tarih sitede yoksa uyuşmazlık çözülmemiş sayılır.",
  },
  API_KOTA_YETERSIZLIGI: {
    kod: "API_KOTA_YETERSIZLIGI",
    kategori: KATEGORI.GECICI_BEKLEME,
    davranisSinifi: DAVRANIS_SINIFLARI.MEVCUT_KURALLARLA_BEKLETILDI,
    otomatikCozulur: false,
    aciklama: "D24 kota/parametre sınırı dolduğunda yeni istek durdurulur veya ilçe atlanır; kısmi geçerli dosyalar korunur.",
  },
  YAYIN_CAKISMASI_STALE: {
    kod: "YAYIN_CAKISMASI_STALE",
    kategori: KATEGORI.GECICI_BEKLEME,
    davranisSinifi: DAVRANIS_SINIFLARI.SONRAKI_MEVCUT_KOSUDA_DEVAM,
    otomatikCozulur: false,
    aciklama: "AUT-003 stale checkout engeli korunur; kalıcı ara saklama (veri-bekleyen) etkin olduğunda doğrulanmış dosya sonraki mevcut koşuda 0 API isteğiyle kurtarılır.",
  },
  RUNNER_KESINTISI: {
    kod: "RUNNER_KESINTISI",
    kategori: KATEGORI.YALNIZCA_RAPORLANAN,
    davranisSinifi: DAVRANIS_SINIFLARI.SONRAKI_MEVCUT_KOSUDA_DEVAM,
    otomatikCozulur: false,
    aciklama: "Önceden yazılan D24 kota rezervasyonu korunur; kalıcı ara kayda girmiş dosyalar sonraki mevcut koşuda 0 API isteğiyle kurtarılır, push öncesi bellek içi tampon kaybolabilir.",
  },
  GECIKEN_VEYA_IPTAL_KOSU: {
    kod: "GECIKEN_VEYA_IPTAL_KOSU",
    kategori: KATEGORI.YALNIZCA_RAPORLANAN,
    davranisSinifi: DAVRANIS_SINIFLARI.SONRAKI_MEVCUT_KOSUDA_DEVAM,
    otomatikCozulur: false,
    aciklama: "GitHub Actions concurrency/zamanlama nedeniyle geciken, iptal edilen veya hiç oluşmayan koşular gözlem boşluğu metriğiyle görünür kılınır; sonraki mevcut zamanlanmış koşuda devam edilir.",
  },
  NORMAL_SIFIR_YAYIN: {
    kod: "NORMAL_SIFIR_YAYIN",
    kategori: KATEGORI.OTOMATIK_COZUM,
    davranisSinifi: DAVRANIS_SINIFLARI.OTOMATIK_COZULDU,
    otomatikCozulur: true,
    aciklama: "Güncelleme gerektiren aday bulunmadığı veya mevcut veriler zaten taze/eşit olduğu için 0 dosya yayımlanması normaldir; hata sayılmaz.",
  },
  ACTIONS_YESIL_OPERASYON_BASARISIZ: {
    kod: "ACTIONS_YESIL_OPERASYON_BASARISIZ",
    kategori: KATEGORI.YALNIZCA_RAPORLANAN,
    davranisSinifi: DAVRANIS_SINIFLARI.YALNIZCA_TESPIT_VE_RAPORLAMA,
    otomatikCozulur: false,
    aciklama: "GitHub Actions adımı yeşil (exit 0) görünse bile gerçek yayın/Pages/manifest hatası veya çekilen tüm verilerin reddi operasyonel başarısızlık olarak raporlanır (keyfî sayı eşiği yok).",
  },
  VERI_2027_KAPSAMI_IZLEME: {
    kod: "VERI_2027_KAPSAMI_IZLEME",
    kategori: KATEGORI.PASIF_TAKIP,
    davranisSinifi: DAVRANIS_SINIFLARI.OTOMATIK_COZULDU,
    otomatikCozulur: true,
    aciklama: "Normal API yanıtlarından 0 ek kotayla 2027 kapsamı ve gözlem boşluğu izlenir; küresel hazır ilan edilmez.",
  },
});

/**
 * Bölüm 17.1 (24 senaryo) → Bölüm 17.2 (7 davranış sınıfı) deterministik eşleme tablosu.
 * Log yazmakla yetinen veya hiç oluşmamış runner senaryolarında `otomatikKurtarmaGerceklestiMi` kesinlikle `false`'tur.
 */
export const OPERASYON_SENARYOLARI_24 = Object.freeze({
  1: Object.freeze({ no: 1, kod: "GECICI_AG_HATASI", ad: "Geçici ağ hatası", davranisSinifi: DAVRANIS_SINIFLARI.GUVENLI_YENIDEN_DENENECEK, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "Yok; istemci 5xx/zaman aşımında 1 güvenli tekrar yapar, kota sayılır." }),
  2: Object.freeze({ no: 2, kod: "API_BAGLANTI_HATASI", ad: "API bağlantı hatası", davranisSinifi: DAVRANIS_SINIFLARI.MEVCUT_KURALLARLA_BEKLETILDI, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "Yok; mevcut geçerli dosyalar korunur, geçici HTTP geri çekilme uygulanır." }),
  3: Object.freeze({ no: 3, kod: "API_KOTA_YETERSIZLIGI", ad: "API kota yetersizliği", davranisSinifi: DAVRANIS_SINIFLARI.MEVCUT_KURALLARLA_BEKLETILDI, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "Yok; D24 sınırı korunur, yeni istek atılmaz, sonraki dönemde devam edilir." }),
  4: Object.freeze({ no: 4, kod: "KOTA_DEFTERI_GUVENLIK_HATASI", ad: "Kota defteri güvenlik hatası", davranisSinifi: DAVRANIS_SINIFLARI.INSAN_KARARI_GEREKIYOR, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "Fail-closed: kota-guvenilmez.json veya bozuk defterde 0 API isteği atılır; insan incelemesi gerekir." }),
  5: Object.freeze({ no: 5, kod: "API_YANITI_EKSIKLIGI", ad: "API yanıtı eksikliği", davranisSinifi: DAVRANIS_SINIFLARI.MEVCUT_KURALLARLA_BEKLETILDI, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "Yok; eksik/365 gün dışı yanıt reddedilir, mevcut geçerli veri korunur." }),
  6: Object.freeze({ no: 6, kod: "GERCEK_VAKIT_UYUSMAZLIGI", ad: "Gerçek vakit uyuşmazlığı", davranisSinifi: DAVRANIS_SINIFLARI.OTOMATIK_COZULDU, otomatikKurtarmaGerceklestiMi: true, aut003Etkisi: "Yok; Diyanet sitesi hakemiyle eşleşen gerçek API değeri seçilir. Hiçbiri eşleşmezse/site erişilemezse D28 koruması veya insan kararı uygulanır." }),
  7: Object.freeze({ no: 7, kod: "YANLIS_CITY_ID_YANITI", ad: "Yanlış cityId yanıtı", davranisSinifi: DAVRANIS_SINIFLARI.MEVCUT_KURALLARLA_BEKLETILDI, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "Yok; adaptör/hakem/ara-saklama KIMLIK_UYUSMAZLIGI ile reddeder, veri yazılmaz." }),
  8: Object.freeze({ no: 8, kod: "GECERSIZ_VERI_SEMASI", ad: "Geçersiz veri şeması", davranisSinifi: DAVRANIS_SINIFLARI.MEVCUT_KURALLARLA_BEKLETILDI, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "Yok; allowlist şema ve sozlesme2Dogrula reddeder, mevcut geçerli veri korunur." }),
  9: Object.freeze({ no: 9, kod: "D31_GECERSIZ_DOSYA_SURUMU", ad: "D31 geçersiz dosya sürümü", davranisSinifi: DAVRANIS_SINIFLARI.MEVCUT_KURALLARLA_BEKLETILDI, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "D31 geçersiz imzası hem ara saklamada hem kurtarmada hem yayında engellenir." }),
  10: Object.freeze({ no: 10, kod: "YAYIN_CAKISMASI", ad: "Yayın çakışması", davranisSinifi: DAVRANIS_SINIFLARI.SONRAKI_MEVCUT_KOSUDA_DEVAM, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "Force-push yasak; veri-bekleyen dalındaki kayıt korunur ve sonraki mevcut koşuda 0 API isteğiyle yayımlanır." }),
  11: Object.freeze({ no: 11, kod: "STALE_CHECKOUT", ad: "Stale checkout", davranisSinifi: DAVRANIS_SINIFLARI.SONRAKI_MEVCUT_KOSUDA_DEVAM, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "AUT-003 stale checkout'u güvenlik sınıfında durdurur (devre dışı bırakılmaz); ara saklanan veri yeni temiz checkout'ta 0 API ile kurtarılır." }),
  12: Object.freeze({ no: 12, kod: "RUNNER_KESINTISI", ad: "Runner kesintisi", davranisSinifi: DAVRANIS_SINIFLARI.SONRAKI_MEVCUT_KOSUDA_DEVAM, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "Önden yazılan D24 kota korunur; kalıcı ara kayıttaki dosyalar sonraki koşuda 0 API ile kurtarılır." }),
  13: Object.freeze({ no: 13, kod: "ARA_KAYIT_ONCESI_KESINTI", ad: "Ara kayıt öncesi kesinti", davranisSinifi: DAVRANIS_SINIFLARI.YALNIZCA_TESPIT_VE_RAPORLAMA, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "Push tamamlanmadan bellek içi dosyalar kaybolur; sahte kurtarma yapılmaz, kayıp penceresi dürüstçe raporlanır." }),
  14: Object.freeze({ no: 14, kod: "ARA_KAYIT_SONRASI_KESINTI", ad: "Ara kayıt sonrası kesinti", davranisSinifi: DAVRANIS_SINIFLARI.SONRAKI_MEVCUT_KOSUDA_DEVAM, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "Kalıcı push'lanmış dosyalar veri-bekleyen dalında güvendedir; sonraki mevcut koşuda 0 API ile yayımlanır." }),
  15: Object.freeze({ no: 15, kod: "GIT_PUSH_SONRASI_KESINTI", ad: "Git push sonrası kesinti", davranisSinifi: DAVRANIS_SINIFLARI.SONRAKI_MEVCUT_KOSUDA_DEVAM, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "Dosya main'de zaten yayındadır; sonraki koşu tekrar push etmez, Pages doğrulamasıyla kaydı kapatır." }),
  16: Object.freeze({ no: 16, kod: "PAGES_DOGRULAMASI_ONCESI_KESINTI", ad: "Pages doğrulaması öncesi kesinti", davranisSinifi: DAVRANIS_SINIFLARI.SONRAKI_MEVCUT_KOSUDA_DEVAM, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "yayin_commitlendi kaydı 72s TTL ile körlemesine silinmez; sonraki koşuda Pages doğrulanıp kapatılır." }),
  17: Object.freeze({ no: 17, kod: "GITHUB_ACTIONS_GECIKMESI", ad: "GitHub Actions gecikmesi", davranisSinifi: DAVRANIS_SINIFLARI.SONRAKI_MEVCUT_KOSUDA_DEVAM, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "Gözlem boşluğu metriğiyle izlenir; Monthly yakalama cron'u mevcut kurala göre günde en çok 1 çalışmayı korur." }),
  18: Object.freeze({ no: 18, kod: "IPTAL_EDILMIS_KOSU", ad: "İptal edilmiş koşu", davranisSinifi: DAVRANIS_SINIFLARI.SONRAKI_MEVCUT_KOSUDA_DEVAM, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "AUT-003 cancel-in-progress:false korunur; iptal edilen iş sonraki mevcut zamanlanmış koşuda devam eder." }),
  19: Object.freeze({ no: 19, kod: "HIC_OLUSTURULMAMIS_KOSU", ad: "Hiç oluşturulmamış koşu", davranisSinifi: DAVRANIS_SINIFLARI.YALNIZCA_TESPIT_VE_RAPORLAMA, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "Hiç oluşmamış GitHub runner kendi kendini kurtaramaz; yalnız sonraki koşudaki gözlem boşluğuyla tespit edilir." }),
  20: Object.freeze({ no: 20, kod: "GITHUB_PAGES_DAGITIM_HATASI", ad: "GitHub Pages dağıtım hatası", davranisSinifi: DAVRANIS_SINIFLARI.GUVENLI_YENIDEN_DENENECEK, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "Kayıt tamamlandi yapılmaz ve payload korunur; sonraki koşuda 6 bileşenli Pages doğrulaması yeniden denenir." }),
  21: Object.freeze({ no: 21, kod: "GERCEK_OPERASYONEL_BASARISIZLIK", ad: "Gerçek operasyonel başarısızlık", davranisSinifi: DAVRANIS_SINIFLARI.YALNIZCA_TESPIT_VE_RAPORLAMA, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "Actions yeşil görünse bile gerçek yayın/Pages/manifest/red başarısızlığı raporlanır." }),
  22: Object.freeze({ no: 22, kod: "NORMAL_SIFIR_YAYIN", ad: "Güncelleme gerekmemesi nedeniyle normal sıfır yayın", davranisSinifi: DAVRANIS_SINIFLARI.OTOMATIK_COZULDU, otomatikKurtarmaGerceklestiMi: true, aut003Etkisi: "Hata değildir; aday yokluğu veya taze verilerin eşitliği normal başarı olarak işlenir." }),
  23: Object.freeze({ no: 23, kod: "BOZUK_ARA_SAKLAMA_KAYDI", ad: "Bozuk ara saklama kaydı", davranisSinifi: DAVRANIS_SINIFLARI.INSAN_KARARI_GEREKIYOR, otomatikKurtarmaGerceklestiMi: false, aut003Etkisi: "Fail-closed (BOZUK_DIZIN / IMZA_UYUSMAZLIGI); sessiz sıfırlama yapılmaz, bozuk veri üretime taşınmaz." }),
  24: Object.freeze({ no: 24, kod: "DAHA_YENI_URETIM_DOSYASI_CAKISMASI", ad: "Daha yeni üretim dosyasıyla çakışan kurtarma kaydı", davranisSinifi: DAVRANIS_SINIFLARI.OTOMATIK_COZULDU, otomatikKurtarmaGerceklestiMi: true, aut003Etkisi: "main'deki daha yeni geçerli dosya korunur (URETIM_DAHA_YENI); eski kayıt üzerine yazılmaz." }),
});

const SENARYO_KOD_HARITASI = Object.freeze(
  Object.fromEntries(Object.values(OPERASYON_SENARYOLARI_24).map((s) => [s.kod, s]))
);

/** Bölüm 17.1 senaryosunu numara (1..24) veya kod ile değerlendirir; bağlama göre dinamik istisnaları da işler. */
export function senaryoDegerlendir(noVeyaKod, baglam = {}) {
  const temel = typeof noVeyaKod === "number"
    ? OPERASYON_SENARYOLARI_24[noVeyaKod]
    : (SENARYO_KOD_HARITASI[String(noVeyaKod)] ?? OPERASYON_SENARYOLARI_24[Number(noVeyaKod)]);
  if (!temel) {
    return {
      no: null,
      kod: String(noVeyaKod ?? "BILINMEYEN"),
      davranisSinifi: DAVRANIS_SINIFLARI.DOGRULANAMADI,
      otomatikKurtarmaGerceklestiMi: false,
      aciklama: "Tanımsız senaryo; doğrulanamadı.",
    };
  }
  // Senaryo 6: API uyuşmazlığında hiçbir aday siteyle eşleşmediyse veya geçerli dosyasız hedefte site erişilemediyse
  if (temel.no === 6 && baglam.hakemCozuldu === false) {
    if (baglam.mevcutGecerliDosyaVar === false) {
      return { ...temel, davranisSinifi: DAVRANIS_SINIFLARI.INSAN_KARARI_GEREKIYOR, otomatikKurtarmaGerceklestiMi: false };
    }
    return { ...temel, davranisSinifi: DAVRANIS_SINIFLARI.MEVCUT_KURALLARLA_BEKLETILDI, otomatikKurtarmaGerceklestiMi: false };
  }
  // Senaryo 10/11/12/14: Ara saklama etkin değilse veri korunamaz → yalnızca tespit/raporlama
  if ((temel.no === 10 || temel.no === 11 || temel.no === 12 || temel.no === 14) && baglam.araSaklamaEtkin === false) {
    return { ...temel, davranisSinifi: DAVRANIS_SINIFLARI.YALNIZCA_TESPIT_VE_RAPORLAMA, otomatikKurtarmaGerceklestiMi: false };
  }
  return { ...temel };
}

/**
 * Seçilen, çekilen, doğrulanan, yayımlanan, reddedilen ve kota atlanan sayaçlarını ayırır.
 * Normal sıfır yayın ile gerçek sıfır yayın hatası kesin biçimde ayrılır.
 */
export function operasyonSayaclari({
  secilen = 0,
  cekilen = 0,
  dogrulanan = 0,
  yayimlanan = 0,
  reddedilen = 0,
  kotaAtlanan = 0,
  actionsSonuc = "success",
  yayinHatasi = false,
  pagesHatasi = false,
  manifestSorunVar = false,
  erkenCikis = false,
} = {}) {
  const altyapiYayinHatasi = Boolean(yayinHatasi || pagesHatasi || manifestSorunVar);
  const gercekSifirYayinHatasi = altyapiYayinHatasi || (yayimlanan === 0 && (reddedilen > 0 || (cekilen > 0 && dogrulanan === 0)));
  const normalSifirYayin = !altyapiYayinHatasi && yayimlanan === 0 && !gercekSifirYayinHatasi &&
    (secilen === 0 || erkenCikis || reddedilen === 0);
  const actionsYesilOperasyonBasarisiz = actionsSonuc === "success" && gercekSifirYayinHatasi;
  return {
    secilen,
    cekilen,
    dogrulanan,
    yayimlanan,
    reddedilen,
    kotaAtlanan,
    actionsSonuc,
    normalSifirYayin,
    gercekSifirYayinHatasi,
    actionsYesilOperasyonBasarisiz,
  };
}

/** Olay/gözlem girdisini deterministik operasyonel duruma sınıflar (keyfî sayı eşiği yok). */
export function durumSinifla(girdi = {}) {
  if (girdi.actionsYesilOperasyonBasarisiz || girdi.gercekSifirYayinHatasi) {
    return OPERASYON_DURUMLARI.ACTIONS_YESIL_OPERASYON_BASARISIZ;
  }
  if (girdi.normalSifirYayin) {
    return OPERASYON_DURUMLARI.NORMAL_SIFIR_YAYIN;
  }
  switch (girdi.tur) {
    case "dakika-farki": return OPERASYON_DURUMLARI.API_DAKIKA_FARKI;
    case "saat-farki": return OPERASYON_DURUMLARI.API_SAAT_FARKI;
    case "site-erisim": return OPERASYON_DURUMLARI.SITE_ERISIM_HATASI;
    case "site-kapsam-kisa": return OPERASYON_DURUMLARI.SITE_KAPSAM_KISA;
    case "kota-yetersiz": return OPERASYON_DURUMLARI.API_KOTA_YETERSIZLIGI;
    case "yayin-cakismasi": return OPERASYON_DURUMLARI.YAYIN_CAKISMASI_STALE;
    case "runner-kesintisi": return OPERASYON_DURUMLARI.RUNNER_KESINTISI;
    case "geciken-veya-iptal": return OPERASYON_DURUMLARI.GECIKEN_VEYA_IPTAL_KOSU;
    case "normal-sifir-yayin": return OPERASYON_DURUMLARI.NORMAL_SIFIR_YAYIN;
    case "yesil-basarisiz": return OPERASYON_DURUMLARI.ACTIONS_YESIL_OPERASYON_BASARISIZ;
    case "kapsam-2027": return OPERASYON_DURUMLARI.VERI_2027_KAPSAMI_IZLEME;
    default: return null;
  }
}

/** Olay özeti sonuna eklenebilecek salt okunur operasyonel izleme ve 2027 kapsam özeti (Markdown). */
export function operasyonOzetMarkdown({ sayaclar = null, kapsam2027 = null } = {}) {
  const satir = [];
  if (sayaclar) {
    satir.push("### Operasyonel İzleme Özeti", "");
    satir.push(`- Seçilen: ${sayaclar.secilen} | Çekilen: ${sayaclar.cekilen} | Doğrulanan: ${sayaclar.dogrulanan} | Yayımlanan: ${sayaclar.yayimlanan} | Reddedilen: ${sayaclar.reddedilen} | Kota atlanan: ${sayaclar.kotaAtlanan}`);
    if (sayaclar.actionsYesilOperasyonBasarisiz) {
      satir.push("- **UYARI (`ACTIONS_YESIL_OPERASYON_BASARISIZ`)**: Koşu yeşil bitti ancak gerçek operasyonel başarısızlık (yayın/Pages/manifest hatası veya reddedilen çekim) tespit edildi.");
    } else if (sayaclar.normalSifirYayin) {
      satir.push("- Durum (`NORMAL_SIFIR_YAYIN`): Güncelleme gerektiren yeni veri olmadığı için 0 dosya yayımlandı (hata değil).");
    }
    satir.push("");
  }
  if (kapsam2027) {
    satir.push("### Pasif 2027 Kapsam İzleme (0 Ek API Kotası)", "");
    satir.push(`- Son gözlem tarihi: ${kapsam2027.sonGozlemTarihi ?? "yok"} | Son gözlem zamanı: ${kapsam2027.sonGozlemZamani ?? "yok"} | Bugün gözlem var mı: ${kapsam2027.bugunGozlemVar ? "evet" : "hayır"} | Kontrol boşluğu: ${kapsam2027.kontrolBosluguGun ?? "bilinmiyor"} gün (${kapsam2027.gozlemBulunmayanSureSaat ?? "bilinmiyor"} saat)`);
    satir.push(`- İzlenen şehir: ${kapsam2027.izlenenSehir} | 2027 görülen şehir: ${kapsam2027.yil2027GorulenSehir} | En ileri tarih: ${kapsam2027.enIleriSon ?? "yok"} | Kapsam durumu: ${kapsam2027.kapsamDurumu ?? "bilinmiyor"} | Küresel hazır ilanı: hayır`);
    satir.push("");
  }
  return satir.join("\n");
}

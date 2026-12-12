// D28 (revize, Dogan 12 Aralık 2026 23:02): Monthly ↔ DateRange uyuşmazlığında yayındaki veriyi koru, koşuyu durdurma. Saf mantık +
// küçük kalıcı kayıt; ağ yok.
//
// Kural: uyuşmazlığın BÜYÜKLÜĞÜ ve SAYISI ne olursa olsun (1 dk de, 40 dk da; tek vakit de, çok vakit/tarih de; bir ilçe de, çok ilçe de)
// o ilçenin mevcut geçerli yayınlanmış dosyası olduğu gibi korunur: Monthly değerleri yayındakinin üzerine yazılmaz, uyuşmazlık için
// ek DateRange isteği yapılmaz, diğer ilçelerin işlemi engellenmez. Fark kalıcı kayda, günlüğe ve Actions özetine yazılır. DateRange
// normal 365/130 yenileme stratejisiyle sürer. Bozuk/geçersiz/süresi dolmuş veri için mevcut güvenlik mekanizmaları (şema, kimlik,
// bütünlük, D06 kullanılabilirlik, yayın doğrulayıcısı) DEĞİŞMEDİ: bunlar uyuşmazlık değil doğrulama hatasıdır ve koşuyu durdurur.
//
// Kalıcı kayıt: `kota-defteri` dalında monthly-tutulan.json (yayın kapsamı dışı). Kayıp/bozuk olması güvenlik riski değildir (yalnız
// bekleme süresi ve geçmiş kaybolur): boş kayıtla devam edilir.
import fs from "node:fs/promises";

export const TUTMA = Object.freeze({ beklemeGun: 7, azamiOlay: 300, azamiOzetSatir: 60 });

/** karsilastirmalar: aylik-dogrulama.karsilastir() sonuçları + { id }. Dönüş: tutulacak (uyuşmazlık bulunan) ilçe kayıtları; büyüklük/sayı sınırı yok. */
export function tutulacaklar(karsilastirmalar) {
  return karsilastirmalar
    .filter((k) => k.sonuc === "degisti" && k.farklar.length > 0)
    .map((k) => ({ id: k.id, tarih: k.farklar[0].tarih, vakit: k.farklar[0].vakit, eski: k.farklar[0].eski, yeni: k.farklar[0].yeni, farkSayisi: k.farklar.length, azamiDakika: k.azamiDakika }))
    .sort((a, b) => a.id - b.id);
}

export const kayitBos = () => ({ surum: 1, ilceler: {}, olaylar: [] });

export async function kayitOku(dosya) {
  if (!dosya) return kayitBos();
  try {
    const d = JSON.parse(await fs.readFile(dosya, "utf8"));
    if (d?.surum !== 1 || typeof d.ilceler !== "object" || !Array.isArray(d.olaylar)) return kayitBos();
    return d;
  } catch { return kayitBos(); }
}

/** Yeni tutmaları kayda ekler (ilçe başına son durum + sınırlı olay geçmişi). Saf: yeni nesne döner. */
export function kayitaEkle(kayit, tutulanlar, { zaman, calisma }) {
  const ilceler = { ...kayit.ilceler };
  for (const t of tutulanlar) {
    const o = ilceler[t.id];
    ilceler[t.id] = { ilkTespit: o?.ilkTespit ?? zaman, sonTespit: zaman, sayi: (o?.sayi ?? 0) + 1, tarih: t.tarih, vakit: t.vakit, eski: t.eski, yeni: t.yeni, farkSayisi: t.farkSayisi, azamiDakika: t.azamiDakika };
  }
  const olaylar = [...kayit.olaylar, ...tutulanlar.map((t) => ({ zaman, calisma: String(calisma), ilce: t.id, tarih: t.tarih, vakit: t.vakit, eski: t.eski, yeni: t.yeni, farkSayisi: t.farkSayisi, azamiDakika: t.azamiDakika }))].slice(-TUTMA.azamiOlay);
  return { surum: 1, ilceler, olaylar };
}

/** Son `beklemeGun` günde tutulmuş ilçeler: sıradaki Monthly dilimlerinde bu süre boyunca yeniden seçilmez (aynı ilçe dilimi tıkamasın). */
export function beklemedekiler(kayit, simdi) {
  const sinir = Date.parse(simdi) - TUTMA.beklemeGun * 86_400_000;
  return new Set(Object.entries(kayit.ilceler).filter(([, v]) => Date.parse(v.sonTespit) > sinir).map(([id]) => Number(id)));
}

export async function kayitYaz(dosya, kayit) {
  if (!dosya) return;
  await fs.writeFile(dosya, JSON.stringify(kayit, null, 1) + "\n");
}

const VAKIT = ["İmsak", "Güneş", "Öğle", "İkindi", "Akşam", "Yatsı"];
/** Actions özeti (Markdown). */
export function ozetMetni(ozet) {
  if (!ozet?.tutulan?.length) return "";
  const n = TUTMA.azamiOzetSatir;
  const satirlar = ozet.tutulan.slice(0, n).map((t) => `| ${t.id} | ${t.tarih} | ${VAKIT[t.vakit] ?? t.vakit} | ${t.eski} | ${t.yeni} | ${t.farkSayisi ?? 1} | ${t.azamiDakika ?? "?"} |`);
  return ["### Monthly–DateRange uyuşmazlığı: yayındaki veri korundu (D28)", "", `${ozet.tutulan.length} ilçede uyuşmazlık; bu ilçelerin yayındaki dosyası değişmedi, ek istek yapılmadı, koşu durmadı.` + (ozet.tutulan.length > n ? ` (ilk ${n} satır gösterilir; tamamı kota-defteri/monthly-tutulan.json)` : ""), "",
    "| İlçe | İlk fark tarihi | Vakit | Yayındaki | Monthly | Fark sayısı | En büyük fark (dk) |", "|---|---|---|---|---|---|---|", ...satirlar, ""].join("\n");
}

if (import.meta.url === `file://${process.argv[1]}` && process.env.TUTULAN_OZET) {
  try { const m = ozetMetni(JSON.parse(await fs.readFile(process.env.TUTULAN_OZET, "utf8"))); if (m) process.stdout.write(m + "\n"); } catch { /* özet yok */ }
}

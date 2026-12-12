// D28 — Monthly ↔ DateRange 1 dakikalık fark: yayındaki veriyi koru, koşuyu durdurma. Saf mantık + küçük kalıcı kayıt; ağ yok.
//
// Kural (Dogan kararı, 12 Aralık 2026): bir ilçede TEK vakitte ve en çok 1 dakika fark varsa o ilçenin mevcut yayınlanmış dosyası
// olduğu gibi korunur (Monthly değerleriyle düzeltme uygulanmaz, ek DateRange isteği yapılmaz). Diğer ilçeler normal yayınlanır.
// Fark kalıcı kayda ve Actions özetine yazılır. Daha büyük fark, birden çok vakit ya da tarih farkı bu kuralın DIŞINDADIR:
// D12 sistematik fark durdurması ve güvenli yayın politikası aynen geçerlidir. İlçe sayısı sınırı ve ilçeye özel istisna yoktur.
//
// Kalıcı kayıt: `kota-defteri` dalında monthly-tutulan.json (yayın kapsamı dışı; veri dosyalarına karışmaz). Kayıp/bozuk olması
// güvenlik riski değildir (yalnız bekleme süresi ve geçmiş kaybolur): boş kayıtla devam edilir.
import fs from "node:fs/promises";

export const TUTMA = Object.freeze({ azamiDakika: 1, vakitSayisi: 1, beklemeGun: 7, azamiOlay: 300 });

/** karsilastirmalar: aylik-dogrulama.karsilastir() sonuçları + { id }. Dönüş: tutulacak ilçe kayıtları. */
export function tutulacaklar(karsilastirmalar) {
  return karsilastirmalar
    .filter((k) => k.sonuc === "degisti" && k.farklar.length === TUTMA.vakitSayisi && k.farklar.every((f) => f.dakika >= 1 && f.dakika <= TUTMA.azamiDakika))
    .map((k) => ({ id: k.id, tarih: k.farklar[0].tarih, vakit: k.farklar[0].vakit, eski: k.farklar[0].eski, yeni: k.farklar[0].yeni }))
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
    ilceler[t.id] = { ilkTespit: o?.ilkTespit ?? zaman, sonTespit: zaman, sayi: (o?.sayi ?? 0) + 1, tarih: t.tarih, vakit: t.vakit, eski: t.eski, yeni: t.yeni };
  }
  const olaylar = [...kayit.olaylar, ...tutulanlar.map((t) => ({ zaman, calisma: String(calisma), ilce: t.id, tarih: t.tarih, vakit: t.vakit, eski: t.eski, yeni: t.yeni }))].slice(-TUTMA.azamiOlay);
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
  const satirlar = ozet.tutulan.map((t) => `| ${t.id} | ${t.tarih} | ${VAKIT[t.vakit] ?? t.vakit} | ${t.eski} | ${t.yeni} |`);
  return ["### Monthly 1 dk fark: yayındaki veri korundu (D28)", "", `${ozet.tutulan.length} ilçede tek vakitte 1 dakikalık fark; bu ilçelerin yayındaki dosyası değişmedi, koşu durmadı.`, "",
    "| İlçe | Tarih | Vakit | Yayındaki | Monthly |", "|---|---|---|---|---|", ...satirlar, ""].join("\n");
}

if (import.meta.url === `file://${process.argv[1]}` && process.env.TUTULAN_OZET) {
  try { const m = ozetMetni(JSON.parse(await fs.readFile(process.env.TUTULAN_OZET, "utf8"))); if (m) process.stdout.write(m + "\n"); } catch { /* özet yok */ }
}

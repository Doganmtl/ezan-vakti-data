// Geçersiz kılma sinyali (sözleşme v1, mobil taslağıyla hizalı): sunucudaki / mobil önbellekteki BELİRLİ dosya sürümlerinin kullanılmaması için. Saat değeri içermez.
// Dosya: docs/v1/gecersiz.json (GitHub Pages: /v1/gecersiz.json)
//   { "surum": 1, "seri": 1, "guncelleme": ISO,
//     "kayitlar": [ { "kapsam": "yurtdisi" | "turkiye", "vakitIlceId": 12059, "sha256": "<64 hex>" | null, "guncelleme": ISO | null, "anlam": "<anlam12>"? , "neden": "SITE_UYUSMAZ" | "D29_DONUSUM" } ] }
// Monotonluk: `seri` her değişiklikte 1 artar; liste YALNIZ EKLENİR (kayıt silinmez/gevşetilmez). İstemci en yüksek seriyi saklar, daha düşük seriyi (eski/önbellekten gelen kopya) YOK SAYAR.
// Kimlik çakışması: `kapsam` zorunludur; Türkiye ilçe kimliği (vakitler/) ile yurt dışı vakitIlceId (yurtdisi/vakitler/) AYRI uzaylardır, kayıt yalnız kendi kapsamındaki dosyaya uygulanır.
// Her okumada kontrol: geçersizlik indirme anında değil HER dosya okumasında (alarm kurarken, widget/ekran çizerken, önbellekten yüklerken) uygulanır; önbelleğe geri yazılan eski dosya yeniden etkinleşmez.
// İstemci kuralı (bir kayıt, yalnız kapsam + vakitIlceId (+ varsa anlam) eşleşen dosyaya uygulanır; dosyanın `surum` alanı "sha256:<hex>" biçimindedir):
//   - sha256 doluysa: dosya.surum hex'i buna eşitse dosya GEÇERSİZ (başka sürüm etkilenmez).
//   - sha256 null ve guncelleme doluysa: dosya.guncelleme < kayıt.guncelleme ise GEÇERSİZ (o andan önceki her sürüm).
//   - ikisi de null kayıt geçersizdir (sözleşme ihlali; yok sayılır ve doğrulayıcı reddeder).
// Geçersiz dosya YOK sayılır: önbellek silinir, alarm/bildirim kurulmaz, geri sayım gösterilmez, yeni geçerli sürüm gelene kadar "veri güncelleniyor".
// Liste yalnızca KANITLANMIŞ hatalı sürümleri içerir (Diyanet sitesiyle aynı tarihte uyuşmayan gün). `anlam` isteğe bağlıdır: anlam adresli dosyalar için (vakitler-anlam/{id}-{anlam12}).
export const GECERSIZ_SURUM = 1;
export const KAPSAMLAR = Object.freeze(["yurtdisi", "turkiye"]);
export const NEDENLER = Object.freeze(["SITE_UYUSMAZ", "D29_DONUSUM"]);
const HEX_RE = /^[0-9a-f]{64}$/, ANLAM_RE = /^[0-9a-f]{12}$/;
const hex = (surum) => String(surum ?? "").replace(/^sha256:/, "");

/** Türkiye inceleme adayı (Dogan 13 Ara 19:31): 1 dk fark TEK BAŞINA asla neden değil (D28). Sistematik: >1 dk farklı gün sayısı >= 7 VE >= kapsamın %10'u (birlikte);
 *  ciddi: en az bir gün >= 60 dk fark (7 gün beklenmez). Geçersizlik yalnız incelenen dosyanın sha256'sını kapsar; toplu onay olmadan kayıt yazılmaz. */
export const TR_ESIK = Object.freeze({ gun: 7, oran: 0.10, ciddiDk: 60 });
export function turkiyeAdayMi(d) {
  const buyuk = d.buyuk ?? 0, kapsam = d.kapsam ?? 0;
  return (d.ciddi ?? 0) > 0 || (buyuk >= TR_ESIK.gun && kapsam > 0 && buyuk >= TR_ESIK.oran * kapsam);
}

/**
 * denetim: yayin-denetim.mjs satırları ({id, yayinFarkli, kapsam, hamEsit}); surumler: Map(id → dosya.surum). Kanıt: sitede bulunan günlerden en az biri yayındaki
 * değerle birebir uyuşmuyor (yayinFarkli > 0). Kapsam dışı günler hatalı SAYILMAZ (kanıt yok).
 */
export function gecersizListesi(denetim, surumler, { guncelleme, alan = "yurtdisi" }) {
  if (!KAPSAMLAR.includes(alan)) throw Error("gecersiz.alan");
  const kayitlar = [];
  for (const d of [...denetim].sort((a, b) => a.id - b.id)) {
    if (alan === "turkiye" ? !turkiyeAdayMi(d) : !(d.yayinFarkli > 0)) continue;
    const s = surumler.get(d.id);
    if (!s) continue;
    // Türkiye: Awqat saati dönüştürülmez (D29), yalnız yayındaki değer sitedeki aynı gün/vakitle uyuşmuyorsa kanıtlı hatadır (SITE_UYUSMAZ).
    const neden = alan === "yurtdisi" && d.hamEsit === d.kapsam ? "D29_DONUSUM" : "SITE_UYUSMAZ";
    kayitlar.push({ kapsam: alan, vakitIlceId: d.id, sha256: hex(s), guncelleme: null, neden });
  }
  return gecersizDogrula({ surum: GECERSIZ_SURUM, seri: 1, guncelleme, kayitlar });
}

export function gecersizDogrula(g) {
  if (g?.surum !== GECERSIZ_SURUM) throw Error("gecersiz.surum");
  if (Number.isNaN(Date.parse(g.guncelleme))) throw Error("gecersiz.guncelleme");
  if (!Number.isSafeInteger(g.seri) || g.seri < 1) throw Error("gecersiz.seri");
  if (!Array.isArray(g.kayitlar)) throw Error("gecersiz.kayitlar");
  const gorulen = new Set();
  for (const k of g.kayitlar) {
    if (!KAPSAMLAR.includes(k.kapsam)) throw Error(`gecersiz.kapsam (${k.vakitIlceId})`);
    if (!Number.isSafeInteger(k.vakitIlceId) || k.vakitIlceId <= 0) throw Error("gecersiz.vakitIlceId");
    const anahtar = `${k.kapsam}|${k.vakitIlceId}|${k.anlam ?? ""}|${k.sha256 ?? ""}|${k.guncelleme ?? ""}`;
    if (gorulen.has(anahtar)) throw Error(`gecersiz: tekrar eden kayıt (${k.vakitIlceId})`);
    gorulen.add(anahtar);
    if (k.sha256 === null && k.guncelleme === null) throw Error(`gecersiz: sha256 ve guncelleme birlikte null olamaz (${k.vakitIlceId})`);
    if (k.sha256 !== null && !HEX_RE.test(k.sha256)) throw Error(`gecersiz.sha256 (${k.vakitIlceId})`);
    if (k.guncelleme !== null && Number.isNaN(Date.parse(k.guncelleme))) throw Error(`gecersiz.guncelleme (${k.vakitIlceId})`);
    if (k.anlam !== undefined && !ANLAM_RE.test(k.anlam)) throw Error(`gecersiz.anlam (${k.vakitIlceId})`);
    if (k.neden !== undefined && !NEDENLER.includes(k.neden)) throw Error(`gecersiz.neden (${k.vakitIlceId})`);
  }
  if (/"\d\d:\d\d"/.test(JSON.stringify(g))) throw Error("gecersiz: saat değeri içeremez (D11)");
  return g;
}

/** Ortak karar (sunucu ve istemci aynı kuralı uygular): bu dosya geçersiz mi? dosya: { surum, guncelleme }. */
export function dosyaGecersizMi(g, vakitIlceId, dosya, anlam, kapsam = "yurtdisi") {
  return (g?.kayitlar ?? []).some((k) => k.kapsam === kapsam && k.vakitIlceId === vakitIlceId && (k.anlam === undefined || k.anlam === anlam)
    && ((k.sha256 !== null && k.sha256 === hex(dosya.surum)) || (k.sha256 === null && k.guncelleme !== null && Date.parse(dosya.guncelleme) < Date.parse(k.guncelleme))));
}

const kayitAnahtari = (k) => JSON.stringify([k.kapsam, k.vakitIlceId, k.anlam ?? null, k.sha256, k.guncelleme]);

/**
 * Yeni liste önceki yayınlanan listenin YALNIZ genişlemesi olmalı: seri azalamaz; önceki her kayıt aynen durur; kayıt eklendiyse seri artar,
 * eklenmediyse seri ve kayıtlar aynı kalır. Eski sürümle ezme / kayıt silme yayını durdurur.
 */
export function gecersizGecisDogrula(onceki, yeni) {
  gecersizDogrula(yeni);
  if (!onceki) return yeni;
  gecersizDogrula(onceki);
  if (yeni.seri < onceki.seri) throw Error(`gecersiz: seri geriye gidemez (${yeni.seri} < ${onceki.seri})`);
  const yeniKumesi = new Set(yeni.kayitlar.map(kayitAnahtari));
  for (const k of onceki.kayitlar) if (!yeniKumesi.has(kayitAnahtari(k))) throw Error(`gecersiz: önceki kayıt silinemez (${k.kapsam}/${k.vakitIlceId})`);
  const eklendi = yeni.kayitlar.length > onceki.kayitlar.length;
  if (eklendi && yeni.seri <= onceki.seri) throw Error("gecersiz: kayıt eklendi, seri artmadı");
  if (!eklendi && yeni.seri !== onceki.seri) throw Error("gecersiz: kayıt değişmedi, seri artmamalı");
  return yeni;
}

/** Önceki listeye kanıtlı yeni kayıtları ekler (yalnız ekleme); değişiklik yoksa önceki aynen döner. */
export function gecersizBirlestir(onceki, yeniKayitlar, { guncelleme }) {
  const taban = onceki ?? { surum: GECERSIZ_SURUM, seri: 0, guncelleme, kayitlar: [] };
  const var_ = new Set(taban.kayitlar.map(kayitAnahtari));
  const eklenecek = yeniKayitlar.filter((k) => !var_.has(kayitAnahtari({ guncelleme: null, ...k })));
  if (eklenecek.length === 0 && onceki) return onceki;
  const kayitlar = [...taban.kayitlar, ...eklenecek].sort((a, b) => (a.kapsam === b.kapsam ? a.vakitIlceId - b.vakitIlceId : a.kapsam < b.kapsam ? -1 : 1));
  return gecersizGecisDogrula(onceki, { surum: GECERSIZ_SURUM, seri: taban.seri + 1, guncelleme, kayitlar });
}

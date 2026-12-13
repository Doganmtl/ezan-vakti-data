// Geçersiz kılma sinyali (sözleşme v1, mobil taslağıyla hizalı): sunucudaki / mobil önbellekteki BELİRLİ dosya sürümlerinin kullanılmaması için. Saat değeri içermez.
// Dosya: docs/v1/gecersiz.json (GitHub Pages: /v1/gecersiz.json)
//   { "surum": 1, "guncelleme": ISO,
//     "kayitlar": [ { "vakitIlceId": 12059, "sha256": "<64 hex>" | null, "guncelleme": ISO | null, "anlam": "<anlam12>"? , "neden": "SITE_UYUSMAZ" | "D29_DONUSUM" } ] }
// İstemci kuralı (bir kayıt, yalnız vakitIlceId (+ varsa anlam) eşleşen dosyaya uygulanır; dosyanın `surum` alanı "sha256:<hex>" biçimindedir):
//   - sha256 doluysa: dosya.surum hex'i buna eşitse dosya GEÇERSİZ (başka sürüm etkilenmez).
//   - sha256 null ve guncelleme doluysa: dosya.guncelleme < kayıt.guncelleme ise GEÇERSİZ (o andan önceki her sürüm).
//   - ikisi de null kayıt geçersizdir (sözleşme ihlali; yok sayılır ve doğrulayıcı reddeder).
// Geçersiz dosya YOK sayılır: önbellek silinir, alarm/bildirim kurulmaz, geri sayım gösterilmez, yeni geçerli sürüm gelene kadar "veri güncelleniyor".
// Liste yalnızca KANITLANMIŞ hatalı sürümleri içerir (Diyanet sitesiyle aynı tarihte uyuşmayan gün). `anlam` isteğe bağlıdır: anlam adresli dosyalar için (vakitler-anlam/{id}-{anlam12}).
export const GECERSIZ_SURUM = 1;
export const NEDENLER = Object.freeze(["SITE_UYUSMAZ", "D29_DONUSUM"]);
const HEX_RE = /^[0-9a-f]{64}$/, ANLAM_RE = /^[0-9a-f]{12}$/;
const hex = (surum) => String(surum ?? "").replace(/^sha256:/, "");

/**
 * denetim: yayin-denetim.mjs satırları ({id, yayinFarkli, kapsam, hamEsit}); surumler: Map(id → dosya.surum). Kanıt: sitede bulunan günlerden en az biri yayındaki
 * değerle birebir uyuşmuyor (yayinFarkli > 0). Kapsam dışı günler hatalı SAYILMAZ (kanıt yok).
 */
export function gecersizListesi(denetim, surumler, { guncelleme }) {
  const kayitlar = [];
  for (const d of [...denetim].sort((a, b) => a.id - b.id)) {
    if (!(d.yayinFarkli > 0)) continue;
    const s = surumler.get(d.id);
    if (!s) continue;
    kayitlar.push({ vakitIlceId: d.id, sha256: hex(s), guncelleme: null, neden: d.hamEsit === d.kapsam ? "D29_DONUSUM" : "SITE_UYUSMAZ" });
  }
  return gecersizDogrula({ surum: GECERSIZ_SURUM, guncelleme, kayitlar });
}

export function gecersizDogrula(g) {
  if (g?.surum !== GECERSIZ_SURUM) throw Error("gecersiz.surum");
  if (Number.isNaN(Date.parse(g.guncelleme))) throw Error("gecersiz.guncelleme");
  if (!Array.isArray(g.kayitlar)) throw Error("gecersiz.kayitlar");
  const gorulen = new Set();
  for (const k of g.kayitlar) {
    if (!Number.isSafeInteger(k.vakitIlceId) || k.vakitIlceId <= 0) throw Error("gecersiz.vakitIlceId");
    const anahtar = `${k.vakitIlceId}|${k.anlam ?? ""}|${k.sha256 ?? ""}|${k.guncelleme ?? ""}`;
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
export function dosyaGecersizMi(g, vakitIlceId, dosya, anlam) {
  return (g?.kayitlar ?? []).some((k) => k.vakitIlceId === vakitIlceId && (k.anlam === undefined || k.anlam === anlam)
    && ((k.sha256 !== null && k.sha256 === hex(dosya.surum)) || (k.sha256 === null && k.guncelleme !== null && Date.parse(dosya.guncelleme) < Date.parse(k.guncelleme))));
}

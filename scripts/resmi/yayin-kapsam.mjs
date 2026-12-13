// Yayın kapsamı: TEK kural tablosu (bağımlılıksız). yayin-dogrula.mjs, yayin-manifest.mjs ve kurtarma bunu kullanır; publish-data.sh scope satırlarıyla parity testi vardır.
export const KAPSAM = Object.freeze({
  // dizinler/dosyalar: git kapsamı (publish-data.sh scope ile birebir, parity testi); desenler: izin verilen TEK yol biçimleri (yayın doğrulayıcı ile ortak).
  prayer: { dizinler: ["docs/v1/ilceler", "docs/v1/vakitler"], dosyalar: ["docs/v1/iller.json", "docs/v1/meta.json"], vakitDizini: "docs/v1/vakitler", meta: "docs/v1/meta.json",
    desenler: [/^docs\/v1\/iller\.json$/, /^docs\/v1\/meta\.json$/, /^docs\/v1\/(?:ilceler|vakitler)\/[0-9]+\.json$/] },
  // Yurt dışı vakit: eski adres (vakitler), anlam adresi (vakitler-anlam/{id}-{anlam12}) ve gece yarısı geçişli seri (vakitler-ya; şalter kapalıyken doğrulayıcı reddeder).
  // tasima.json/katalog (docs/v1/yurtdisi/resmi) yayın hattının DEĞİL, gözden geçirilmiş PR'ın konusudur: kapsam dışı; doğrulayıcı onu HEAD'den okur.
  "yurtdisi-vakit": { dizinler: ["docs/v1/yurtdisi/vakitler", "docs/v1/yurtdisi/vakitler-anlam", "docs/v1/yurtdisi/vakitler-ya"], dosyalar: ["docs/v1/yurtdisi/vakit-meta.json"],
    vakitDizini: "docs/v1/yurtdisi/vakitler", vakitDizinleri: ["docs/v1/yurtdisi/vakitler", "docs/v1/yurtdisi/vakitler-anlam", "docs/v1/yurtdisi/vakitler-ya"], meta: "docs/v1/yurtdisi/vakit-meta.json",
    desenler: [/^docs\/v1\/yurtdisi\/vakit-meta\.json$/, /^docs\/v1\/yurtdisi\/vakitler\/[0-9]+\.json$/, /^docs\/v1\/yurtdisi\/vakitler-anlam\/[0-9]+-[0-9a-f]{12}\.json$/, /^docs\/v1\/yurtdisi\/vakitler-ya\/[0-9]+\.json$/] },
});
/** Yol kapsamda mı (traversal/mutlak yol yok, yalnız tanımlı desenler). Yayın doğrulayıcı (yayin-dogrula.mjs) aynı fonksiyonu kullanır. */
export function yolKapsamda(kind, yol) {
  const k = KAPSAM[kind];
  if (!k || typeof yol !== "string" || yol.includes("..") || yol.startsWith("/") || yol.includes("\\") || yol.includes("//")) return false;
  return k.desenler.some((d) => d.test(yol));
}
/** Yoldan vakit kimliği: `vakitler/12.json`, `vakitler-anlam/12-abcdef012345.json`, `vakitler-ya/12.json`. */
export const yoldanId = (yol) => { const m = /\/(\d+)(?:-[0-9a-f]{12})?\.json$/.exec(yol); return m ? Number(m[1]) : null; };

// Yayın kapsamı: TEK kural tablosu (bağımlılıksız). yayin-dogrula.mjs, yayin-manifest.mjs ve kurtarma bunu kullanır; publish-data.sh scope satırlarıyla parity testi vardır.
export const KAPSAM = Object.freeze({
  // dizinler/dosyalar: git kapsamı (publish-data.sh scope ile birebir, parity testi); desenler: izin verilen TEK yol biçimleri (yayın doğrulayıcı ile ortak).
  prayer: { dizinler: ["docs/v1/ilceler", "docs/v1/vakitler"], dosyalar: ["docs/v1/iller.json", "docs/v1/meta.json"], vakitDizini: "docs/v1/vakitler", meta: "docs/v1/meta.json",
    desenler: [/^docs\/v1\/iller\.json$/, /^docs\/v1\/meta\.json$/, /^docs\/v1\/(?:ilceler|vakitler)\/[0-9]+\.json$/] },
});
/** Yol kapsamda mı (traversal/mutlak yol yok, yalnız tanımlı desenler). Yayın doğrulayıcı (yayin-dogrula.mjs) aynı fonksiyonu kullanır. */
export function yolKapsamda(kind, yol) {
  const k = KAPSAM[kind];
  if (!k || typeof yol !== "string" || yol.includes("..") || yol.startsWith("/") || yol.includes("\\") || yol.includes("//")) return false;
  return k.desenler.some((d) => d.test(yol));
}
/** Yoldan ilçe vakit kimliği: `vakitler/9206.json`. */
export const yoldanId = (yol) => { const m = /\/(\d+)\.json$/.exec(yol); return m ? Number(m[1]) : null; };

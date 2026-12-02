import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const privacy = readFileSync(new URL("../docs/gizlilik.html", import.meta.url), "utf8");
const terms = readFileSync(new URL("../docs/kullanim-kosullari.html", import.meta.url), "utf8");
const v1 = readFileSync(new URL("../docs/gizlilik-v1.html", import.meta.url), "utf8");
const v2 = readFileSync(new URL("../docs/gizlilik-v2.html", import.meta.url), "utf8");
const sha = (s) => createHash("sha256").update(s.replace(/\r\n/g, "\n")).digest("hex");
const privacyIds = ["ozet", "amac", "sorumlu", "ilkeler", "islenen", "toplanmayan", "amaclar", "konum", "dini", "takip", "cihaz", "yedek", "android", "ios", "bildirim", "widget", "diyanet", "internet", "ucuncu", "reklam", "geribildirim", "guvenlik", "sure", "silme", "aktarim", "cocuk", "kvkk", "gdpr", "basvuru", "degisiklik", "iletisim", "degerlendirme", "paylasim", "kosullar"];
const termsIds = ["kapsam", "bagimsiz", "hizmetler", "kaynaklar", "vakit-kible", "bildirimler", "dini-icerik", "fikri-haklar", "telif", "acik-kaynak", "fontlar", "gorseller", "sesler", "kullanici", "sureklilik", "sorumluluk", "tuketici", "gizlilik", "iletisim", "surum", "ek-a", "ek-b", "ek-c", "ek-d", "ek-e"];
function validatePage(page, ids, version) {
  assert.match(page, /<html lang="tr">/);
  assert.match(page, /<meta charset="utf-8">/);
  assert.ok(page.includes(`Sürüm ${version}`));
  assert.match(page, /Yürürlük tarihi: Henüz belirlenmedi/);
  assert.match(page, /henüz yürürlüğe alınmamıştır/);
  assert.match(page, /name="robots" content="noindex, nofollow"/);
  assert.doesNotMatch(page, /<span id="yururluk">\d/);
  assert.deepEqual([...page.matchAll(/<h2 id="([^"]+)"/g)].map(m => m[1]), ids);
  const allIds = [...page.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(allIds.length, new Set(allIds).size);
  for (const [, target] of page.matchAll(/href="#([^"]+)"/g)) assert.ok(allIds.includes(target), target);
  for (const id of ids.filter(x => x !== "ozet")) assert.ok(page.includes(`href="#${id}"`), `TOC ${id}`);
  assert.match(page, /doganmutlu\.apps@outlook\.com/);
  assert.doesNotMatch(page, /<script|<iframe|<img|<link[^>]+stylesheet|fonts\.googleapis|google-analytics|gtag\(|document\.cookie/i);
  assert.doesNotMatch(page, /\bFAIL\b|\bBLOCKED\b|Issue #|IP-0\d|commit SHA|CI koşusu/);
  assert.doesNotMatch(page, /\[YAYIN TARİHİ\]|\[\.\.\.\]|\[…\]/);
}
function validateArchives(a, b) {
  assert.equal(sha(a), "eaa6047dd92e6c25d873d1d600158b7aaecbcaac1a6e8f3af99eb311fd4d3ceb");
  assert.equal(sha(b), "c29e9ebfbd5c7cdeb3fa8d70e0351092c57a2f5093cbb675c489c5abad70f97c");
  assert.match(a, /Arşiv: Bu, 19 Kasım 2026 tarihli 1\.0 sürümüdür/);
  assert.match(a, /noindex/); assert.match(b, /noindex/);
  assert.match(b, /Sürüm 2\.0\.0/);
  assert.match(b, /Yürürlük tarihi: <span id="yururluk">28 Kasım 2026<\/span>/);
  assert.equal([...b.matchAll(/<h2 id="(?!ozet)/g)].length, 30);
}
const licenseHashes = ["7fb46adff9025f553b882b84ce593c37008d1e83019e4fdd6b21f8c800d0c485", "d369de7ecb5a921b3906ffa45056d702ac4cae287d8fa314b5be895c653eea80", "3aa9fff0f6c0314a768a31f3a05ebf1a4df67c85e6d47ab8cf51872c0e98577a", "6c6aff7bc8eeda7d1aaa51b1384b63289a9fa372f41d0cc7b14f76ebc56c7567", "42cc25f25d19e4b623c3de540f8aa673f7040c6f47353e495468bc8e2796d745"];
function decode(s) { return s.replace(/&#32;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&"); }
function validateLicenses(page) {
  const blocks = [...page.matchAll(/<pre>([\s\S]*?)<\/pre>/g)].map(m => decode(m[1]).trim());
  assert.equal(blocks.length, 5);
  assert.deepEqual(blocks.map(sha), licenseHashes);
}

test("gizlilik 2.1.0 taslağı: önceki 30 bölüm, üç yeni bölüm, özet ve sıkı metadata", () => validatePage(privacy, privacyIds, "2.1.0"));
test("koşullar 1.0.0 taslağı: 20 bölüm ve beş tam lisans eki", () => { validatePage(terms, termsIds, "1.0.0"); validateLicenses(terms); });
test("v1 ve v2 arşivleri içerik hash'leriyle korunur", () => { validateArchives(v1, v2); assert.match(privacy, /href="gizlilik-v1\.html"/); assert.match(privacy, /href="gizlilik-v2\.html"/); });
test("iki belge arasındaki yerel çapraz bağlantılar ve bölüm hedefleri çözülür", () => {
  const pages = new Map([["gizlilik.html", privacy], ["kullanim-kosullari.html", terms], ["gizlilik-v1.html", v1], ["gizlilik-v2.html", v2]]);
  for (const page of [privacy, terms]) for (const [, file, hash] of page.matchAll(/href="([a-z0-9-]+\.html)(?:#([^"]+))?"/g)) {
    assert.ok(pages.has(file), file); if (hash) assert.ok(pages.get(file).includes(`id="${hash}"`), `${file}#${hash}`);
  }
  assert.match(privacy, /href="kullanim-kosullari\.html/); assert.match(terms, /href="gizlilik\.html"/);
});
test("veri eşleştirmesi, rıza ayrımı ve yedek/silme sınırları korunur", () => {
  const match = privacy.match(/<h2 id="amaclar">([\s\S]*?)<h2 id="konum">/)[1];
  assert.equal([...match.matchAll(/<h3>/g)].length, 11);
  for (const label of ["Amaç:", "Toplama/işleme yöntemi:", "Hukuki şart:", "Alıcı kategorileri:"]) assert.equal(match.split(label).length - 1, 11, label);
  for (const s of ["KVKK m.6/3", "GDPR m.9/2", "işletim sistemi", "otomatik olarak silmez", "12 ay", "30 gün", "üç ayda bir"]) assert.ok(privacy.includes(s), s);
});
test("negatif: kayıp bölüm, bozuk anchor, takip kodu ve erken yürürlük reddedilir", () => {
  for (const bad of [privacy.replace('id="silme"', 'id="silme-eksik"'), privacy.replace('href="#konum"', 'href="#yok"'), privacy+'<script>tracking()</script>', privacy.replaceAll('Yürürlük tarihi: Henüz belirlenmedi', 'Yürürlük tarihi: 2 Aralık 2026')]) assert.throws(() => validatePage(bad, privacyIds, "2.1.0"));
});
test("negatif: lisans metninden tek kelime veya arşivden tek karakter kaybı yakalanır", () => {
  assert.throws(() => validateLicenses(terms.replace("TERMS AND CONDITIONS", "TERMS CONDITIONS")));
  assert.throws(() => validateArchives(v1+'x', v2));
  assert.throws(() => validateArchives(v1, v2.replace('28 Kasım 2026', '29 Kasım 2026')));
});

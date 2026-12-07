import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));

const privacy = readFileSync(new URL("../docs/gizlilik.html", import.meta.url), "utf8");
const terms = readFileSync(new URL("../docs/kullanim-kosullari.html", import.meta.url), "utf8");
const v21 = readFileSync(new URL("../docs/gizlilik-v2-1.html", import.meta.url), "utf8");
const termsV10 = readFileSync(new URL("../docs/kullanim-kosullari-v1-0.html", import.meta.url), "utf8");

const sha = (s) => createHash("sha256").update(s.replace(/\r\n/g, "\n")).digest("hex");
const privacyIds = ["ozet", "amac", "sorumlu", "ilkeler", "islenen", "toplanmayan", "amaclar", "konum", "dini", "takip", "cihaz", "yedek", "android", "ios", "bildirim", "widget", "diyanet", "internet", "ucuncu", "reklam", "geribildirim", "guvenlik", "sure", "silme", "aktarim", "cocuk", "kvkk", "gdpr", "basvuru", "degisiklik", "iletisim", "degerlendirme", "paylasim", "kosullar"];
const termsIds = ["kapsam", "bagimsiz", "hizmetler", "kaynaklar", "vakit-kible", "bildirimler", "dini-icerik", "fikri-haklar", "telif", "acik-kaynak", "fontlar", "gorseller", "sesler", "kullanici", "sureklilik", "sorumluluk", "tuketici", "gizlilik", "iletisim", "surum", "ek-a", "ek-b", "ek-c", "ek-d", "ek-e"];
const licenseHashes = ["7fb46adff9025f553b882b84ce593c37008d1e83019e4fdd6b21f8c800d0c485", "d369de7ecb5a921b3906ffa45056d702ac4cae287d8fa314b5be895c653eea80", "3aa9fff0f6c0314a768a31f3a05ebf1a4df67c85e6d47ab8cf51872c0e98577a", "6c6aff7bc8eeda7d1aaa51b1384b63289a9fa372f41d0cc7b14f76ebc56c7567", "42cc25f25d19e4b623c3de540f8aa673f7040c6f47353e495468bc8e2796d745"];

function decode(s) {
  return s.replace(/&#32;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
}

function stripPre(html) {
  return html.replace(/<pre>[\s\S]*?<\/pre>/g, "");
}

const approvedOwnerHttpsUrls = new Set([
  "https://doganmtl.github.io/ezan-vakti-data/kullanim-kosullari.html#kaynaklar",
  "https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement",
  "https://policies.google.com/privacy?hl=tr",
  "https://www.apple.com/tr/legal/privacy/",
  "https://privacy.microsoft.com/tr-tr/privacystatement",
]);
const forbiddenLegacyMirror = new RegExp("e" + "mushaf", "i");

function validatePublishedPage(page, ids, version) {
  assert.match(page, /<html lang="tr">/);
  assert.match(page, /<meta charset="utf-8">/);
  assert.ok(page.includes(`Sürüm ${version}`));
  assert.match(page, /Durum: <strong>Yürürlükte<\/strong>/);
  assert.match(page, /Hazırlanma tarihi: 7 Aralık 2026/);
  assert.match(page, /Yürürlük tarihi: <span id="yururluk">8 Aralık 2026<\/span>/);
  assert.doesNotMatch(page, /Durum: <strong>Yayın adayı<\/strong>/);
  assert.doesNotMatch(page, /name="robots" content="noindex, nofollow"/);
  assert.deepEqual([...page.matchAll(/<h2 id="([^"]+)"/g)].map(m => m[1]), ids);
  const allIds = [...page.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(allIds.length, new Set(allIds).size);
  for (const [, target] of page.matchAll(/href="#([^"]+)"/g)) assert.ok(allIds.includes(target), target);
  for (const id of ids.filter(x => x !== "ozet")) assert.ok(page.includes(`href="#${id}"`), `TOC ${id}`);
  assert.match(page, /doganmutlu\.apps@outlook\.com/);
  assert.doesNotMatch(page, /<script|<iframe|<img|<link[^>]+stylesheet|fonts\.googleapis|google-analytics|gtag\(|document\.cookie/i);
  assert.doesNotMatch(page, /\bFAIL\b|\bBLOCKED\b|Issue #|IP-0\d|commit SHA|CI koşusu|Development Freeze|FEEDBACK_ACCEPT_ENABLED/);
  assert.doesNotMatch(page, /\[YAYIN TARİHİ\]|\[\.\.\.\]|\[…\]/);

  // Yalnız iç çapa, mailto, yerel belge veya proje sahibinin onaylı 5 HTTPS bağlantısına izin verilir
  for (const [, href] of page.matchAll(/href="([^"]+)"/g)) {
    assert.ok(
      href.startsWith("#") ||
        href === "mailto:doganmutlu.apps@outlook.com" ||
        /^[a-z0-9-]+\.html(?:#[a-z0-9-]+)?$/i.test(href) ||
        approvedOwnerHttpsUrls.has(href),
      `Yasaklı harici href: ${href}`
    );
  }
  // Kanonik <pre> lisans metinleri dışında onaysız http/https URL'si veya yasaklı teknik kimlik bulunamaz
  const prose = stripPre(page);
  for (const u of prose.match(/https?:\/\/[^\s"'<>)]+/gi) || []) {
    assert.ok(approvedOwnerHttpsUrls.has(u), `Onaysız harici URL: ${u}`);
  }
  assert.doesNotMatch(prose, forbiddenLegacyMirror);
  assert.doesNotMatch(
    prose,
    /workers\.dev|ezan-vakti-feedback|Time Travel|\bHMAC\b|\bCron\b|SharedPreferences|UserDefaults|ACCESS_COARSE_LOCATION|Fused Location|Ayet ve Hadis Kütüphanesi/i
  );
}

function validateLicenses(page) {
  const blocks = [...page.matchAll(/<pre>([\s\S]*?)<\/pre>/g)].map(m => decode(m[1]).trim());
  assert.equal(blocks.length, 5);
  assert.deepEqual(blocks.map(sha), licenseHashes);
}

function validateArchives(c, d) {
  assert.match(c, /noindex/);
  assert.match(c, /Arşiv: Bu sayfa 2 Aralık 2026 tarihli 2\.1\.0 metnini korur/);
  assert.match(c, /Sürüm 2\.1\.0/);
  assert.deepEqual([...c.matchAll(/<h2 id="([^"]+)"/g)].map(m => m[1]), privacyIds);
  assert.doesNotMatch(c, forbiddenLegacyMirror);

  assert.match(d, /noindex/);
  assert.match(d, /Arşiv: Bu sayfa 2 Aralık 2026 tarihli 1\.0\.0 metnini korur/);
  assert.match(d, /Sürüm 1\.0\.0/);
  assert.deepEqual([...d.matchAll(/<h2 id="([^"]+)"/g)].map(m => m[1]), termsIds);
  assert.doesNotMatch(d, forbiddenLegacyMirror);
  validateLicenses(d);
}

test("gizlilik 2.2.0 yürürlükte: 34 bölüm, yalnız onaylı bağlantılar ve yürürlük üstbilgisi", () =>
  validatePublishedPage(privacy, privacyIds, "2.2.0"));

test("koşullar 1.1.0 yürürlükte: Kullanıcı Sözleşmesi ve Kullanım Koşulları, 25 bölüm ve beş tam lisans eki", () => {
  validatePublishedPage(terms, termsIds, "1.1.0");
  assert.match(terms, /<h1>Ezan Vakti – İmsakiye ve Kıble Kullanıcı Sözleşmesi ve Kullanım Koşulları<\/h1>/);
  const nav = terms.match(/<nav[\s\S]*?<\/nav>/)[0];
  assert.doesNotMatch(nav, /<a href="#[^"]+">\d+\.\s/, "İçindekiler çift numaralandırma içeremez");
  assert.match(terms, /kullanıcıya henüz sunulmayan özel Ramazan modu/);
  validateLicenses(terms);
});

test("v2.1 ve koşullar v1.0 arşivleri temiz korunur; kaldırılan v1/v2 dosyaları kamuya açık dizinde yoktur", () => {
  validateArchives(v21, termsV10);
  assert.match(privacy, /href="gizlilik-v2-1\.html"/);
  assert.doesNotMatch(privacy, /gizlilik-v1\.html|gizlilik-v2\.html/);
  assert.match(terms, /href="kullanim-kosullari-v1-0\.html"/);
  const docsHtml = readdirSync(path.join(repoRoot, "docs")).filter((f) => f.endsWith(".html"));
  assert.ok(!docsHtml.includes("gizlilik-v1.html") && !docsHtml.includes("gizlilik-v2.html"));
  for (const f of docsHtml) {
    assert.doesNotMatch(readFileSync(path.join(repoRoot, "docs", f), "utf8"), forbiddenLegacyMirror, f);
  }
});

test("iki belge arasındaki yerel çapraz bağlantılar ve bölüm hedefleri çözülür", () => {
  const pages = new Map([
    ["gizlilik.html", privacy],
    ["kullanim-kosullari.html", terms],
    ["gizlilik-v2-1.html", v21],
    ["kullanim-kosullari-v1-0.html", termsV10],
  ]);
  for (const page of [privacy, terms]) {
    for (const [, file, hash] of page.matchAll(/href="([a-z0-9-]+\.html)(?:#([^"]+))?"/g)) {
      assert.ok(pages.has(file), file);
      if (hash) assert.ok(pages.get(file).includes(`id="${hash}"`), `${file}#${hash}`);
    }
  }
  assert.match(privacy, /href="kullanim-kosullari\.html/);
  assert.match(terms, /href="gizlilik\.html"/);
});

test("Madde 6 alt başlıkları, proje sahibinin onaylı 11 hukuki düzeltmesi ve geri bildirim kuralları korunur", () => {
  const match = privacy.match(/<h2 id="amaclar">([\s\S]*?)<h2 id="konum">/)[1];
  assert.equal([...match.matchAll(/<h3>/g)].length, 11);
  for (const label of ["Amaç:", "Toplama/işleme yöntemi:", "Hukuki şart:", "Alıcı kategorileri:"]) {
    assert.equal(match.split(label).length - 1, 11, label);
  }
  for (const s of [
    "Namaz, kaza namazı, oruç, tesbihat, zikir ve favori kayıtları kullanıcının cihazındaki yerel uygulama depolama alanında saklanır.",
    "Uygulama içi satın alma ve üyelik planlamalarındaki değişikliklerin hakları uygulamanın geliştiricisine aittir.",
    "GitHub Pages veya Diyanet API: kendiniz açarsanız dış site işletmecisi.",
    "Mobil uygulama Awqat Salah API’sine doğrudan bağlanmaz. Türkiye için statik depo önceliklidir; yedek hizmet bulunmamaktadır.",
    "doganmtl.github.io: Türkiye vakitleri, il/ilçe listeleri, günlük içerik, dinî günler ve uzaktan içerik ayarları.",
    "Cloudflare üzerinden doğrudan Geliştiriciye iletilir.",
    "Gönderim işlemi başarıyla tamamlandığında kullanıcıya bir referans numarası sunulur.",
    "talep kapandıktan veya son esaslı yanıttan sonra en çok 12 ay tutulur.",
    "otomatik olarak silmez",
    "tek başına yurt dışına aktarım hukuki dayanağı veya açık rıza beyanı teşkil etmez",
  ]) {
    assert.ok(privacy.includes(s), s);
  }
  assert.doesNotMatch(privacy, /\b18\s*ay|12\/18|kimliksiz/i);
  assert.doesNotMatch(terms, /\b18\s*ay|12\/18|kimliksiz/i);
  assert.doesNotMatch(privacy, forbiddenLegacyMirror);
  assert.doesNotMatch(terms, forbiddenLegacyMirror);
  for (const s of [
    "Namaz vakitlerinin esas kaynağı T.C. Diyanet İşleri Başkanlığıdır.",
    "Kaynak metin, çeviri ve açıklamalar üçüncü parti kaynaklara aittir.",
    "Uygulamada kullanılan görseller, ilgili kaynakların serbest lisans dağıtıcıları/sahiplerine aittir.",
    "Ezan bildirimlerinde ücretsiz dağıtım, paylaşım ve kullanım sağlayan üçüncü parti tarafların sunmuş olduğu Ezan sesi kullanılmıştır.",
    "Uygulama içi geri bildirim hizmeti, kimlik bilgisi gerektirmeyen ve üçüncü taraf teknik altyapılar aracılığıyla sunulan isteğe bağlı bir iletişim kanalıdır.",
    "Tarafların uygulanabilir mevzuattan doğan hak ve yükümlülükleri saklıdır.",
  ]) {
    assert.ok(terms.includes(s), s);
  }
});

test("negatif: kayıp bölüm, bozuk anchor, takip kodu, sızan harici URL ve yayın adayı sızıntısı reddedilir", () => {
  for (const bad of [
    privacy.replace('id="silme"', 'id="silme-eksik"'),
    privacy.replace('href="#konum"', 'href="#yok"'),
    privacy + "<script>tracking()</script>",
    privacy.replace("Durum: <strong>Yürürlükte</strong>", "Durum: <strong>Yayın adayı</strong>"),
    privacy.replace("mailto:doganmutlu.apps@outlook.com", "https://example.com/ dis-baglanti"),
  ]) {
    assert.throws(() => validatePublishedPage(bad, privacyIds, "2.2.0"));
  }
});

test("negatif: lisans metninden tek kelime veya arşiv sürüm numarası bozulması yakalanır", () => {
  assert.throws(() => validateLicenses(terms.replace("TERMS AND CONDITIONS", "TERMS CONDITIONS")));
  assert.throws(() => validateArchives(v21.replaceAll("Sürüm 2.1.0", "Sürüm 2.9.0"), termsV10));
});

function walkFiles(dir, acc = []) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === ".git" || ent.name === "node_modules") continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(full, acc);
    else acc.push(full);
  }
  return acc;
}

test("iç hukuki uyum raporu veya altyapı hesap kimlikleri kamuya açık depoya ve Pages docs dizinine dahil edilemez", () => {
  const allFiles = walkFiles(repoRoot);
  for (const fp of allFiles) {
    const rel = path.relative(repoRoot, fp).replace(/\\/g, "/");
    assert.doesNotMatch(rel, /ic[-_]hukuk|uyum-ve-dogrulama/i, `İç hukuk raporu kamuya açık depoda bulunamaz: ${rel}`);
    if (rel.startsWith("docs/")) {
      assert.doesNotMatch(rel, /^docs\/hukuk\/|hukuki|denetim/i, `Pages docs/ dizininde iç hukuk dosyası bulunamaz: ${rel}`);
      if (/\.(html|md|txt)$/i.test(rel)) {
        const txt = readFileSync(fp, "utf8");
        assert.doesNotMatch(txt, /96e6ec6c82fb450d59c839d9d45b3f77|df5992ec-4fa0-4f55-b1f6-a0f863810632/i, `Pages dosyasında iç hesap/DB kimliği: ${rel}`);
      }
    }
  }
});

function enforcePagesMainPublishGate(pages, env) {
  const targetsMain = env.GITHUB_REF === "refs/heads/main" || env.GITHUB_BASE_REF === "main";
  if (!targetsMain) return;
  for (const [name, html] of pages) {
    if (/Yayın adayı|Yayın onayıyla belirlenecektir|noindex,\s*nofollow/i.test(html)) {
      throw new Error(`${name}: HTML noindex/nofollow erişim engeli değildir; kesin yürürlük onayı tamamlanmamış 'Yayın adayı' belgesi main (GitHub Pages) dalına birleştirilemez.`);
    }
  }
}

test("erken yayın kapısı: Yayın adayı metni main (GitHub Pages) hedefinde reddedilir; yürürlükteki belgeler geçer", () => {
  const pair = [["gizlilik.html", privacy], ["kullanim-kosullari.html", terms]];
  enforcePagesMainPublishGate(pair, { GITHUB_BASE_REF: "main" });
  enforcePagesMainPublishGate(pair, { GITHUB_REF: "refs/heads/main" });
  const draftPair = [["gizlilik.html", privacy.replace("Yürürlükte", "Yayın adayı")]];
  assert.throws(() => enforcePagesMainPublishGate(draftPair, { GITHUB_BASE_REF: "main" }), /GitHub Pages/);
  enforcePagesMainPublishGate(pair, process.env);
});

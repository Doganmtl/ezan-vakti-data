import "./yardimci/ag-koruma.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  ayetArapcaGetir,
  ayetReferansiCoz,
  dogrulanmisArapcaCikar,
  kuranYanitindanArapca,
  mushafArapcaTemizle,
} from "../scripts/gunluk-arapca.mjs";
import { hizmetParametre } from "../scripts/resmi/kota.mjs";

const exec = promisify(execFile);

test("ayetReferansiCoz: single verse, verse range and non-verse sources", () => {
  assert.deepEqual(ayetReferansiCoz("(Şu'arâ, 42/29)"), { sure: 42, baslangic: 29, bitis: 29 });
  assert.deepEqual(ayetReferansiCoz("(Saffât, 37/39-42)"), { sure: 37, baslangic: 39, bitis: 42 });
  assert.deepEqual(ayetReferansiCoz("(Bakara, 2 / 255)"), { sure: 2, baslangic: 255, bitis: 255 });
  assert.deepEqual(ayetReferansiCoz("(Şu'arâ, 26/181–183)"), { sure: 26, baslangic: 181, bitis: 183 });
  assert.equal(ayetReferansiCoz("(Elmalılı Hamdi Yazır)"), null);
  assert.equal(ayetReferansiCoz(""), null);
  assert.equal(ayetReferansiCoz("(Geçersiz, 115/1)"), null);
  assert.equal(ayetReferansiCoz("(Ters, 2/10-5)"), null);
});

test("mushafArapcaTemizle: cleans Diyanet PUA/mushaf marks and rejects non-Arabic", () => {
  const ham = "<span>\uE012اَللّٰهُ لَا اِلٰهَ اِلَّا هُوَ\u06DD\u0662\u0665\u0665&nbsp;\uF001</span>";
  assert.equal(mushafArapcaTemizle(ham), "اَللّٰهُ لَا اِلٰهَ اِلَّا هُوَ");
  assert.equal(mushafArapcaTemizle("Yalnız Türkçe metin"), null);
  assert.equal(mushafArapcaTemizle("   "), null);
});

test("kuranYanitindanArapca: merges full verse range and fails safe on missing verse", () => {
  const ref = { sure: 37, baslangic: 39, bitis: 40 };
  const ok = kuranYanitindanArapca(
    {
      data: [
        { ayahNumber: 39, arabicText: "وَمَا تُجْزَوْنَ إِلَّا مَا كُنْتُمْ تَعْمَلُونَ\uE005" },
        { ayahNumber: 40, arabicText: "إِلَّا عِبَادَ اللَّهِ الْمُخْلَصِينَ\u06DD" },
      ],
    },
    ref
  );
  assert.equal(ok, "وَمَا تُجْزَوْنَ إِلَّا مَا كُنْتُمْ تَعْمَلُونَ إِلَّا عِبَادَ اللَّهِ الْمُخْلَصِينَ");

  // 40. ayet eksikse yarım Arapça üretilmez
  assert.equal(
    kuranYanitindanArapca({ data: [{ ayahNumber: 39, arabicText: "وَمَا تُجْزَوْنَ" }] }, ref),
    null
  );
});

test("dogrulanmisArapcaCikar: supports direct fields, Awqat DailyContent fields and matched AR payload", () => {
  assert.equal(
    dogrulanmisArapcaCikar({ contentTypeCode: "hadis", title: "Türkçe", arabicText: "إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ" }, "hadis"),
    "إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ"
  );
  assert.equal(
    dogrulanmisArapcaCikar(
      { contentTypeCode: "dua", title: "Türkçe" },
      "dua",
      { data: { prayerArabic: "اللَّهُمَّ إِنِّى أَعُوذُ بِكَ" } }
    ),
    "اللَّهُمَّ إِنِّى أَعُوذُ بِكَ"
  );
  assert.equal(
    dogrulanmisArapcaCikar(
      { contentTypeCode: "hadis", title: "Türkçe", source: "(Müslim, İman, 95)" },
      "hadis",
      { dayOfYear: 333 },
      { dayOfYear: 333, items: [{ contentTypeCode: "hadis", source: "(Müslim, İman, 95)", title: "الدِّينُ النَّصِيحَةُ" }] }
    ),
    "الدِّينُ النَّصِيحَةُ"
  );
  // Gün uyuşmuyorsa ayrı Arapça yanıt kullanılmaz
  assert.equal(
    dogrulanmisArapcaCikar(
      { contentTypeCode: "hadis", title: "Türkçe" },
      "hadis",
      { dayOfYear: 333 },
      { dayOfYear: 332, items: [{ contentTypeCode: "hadis", title: "الدِّينُ النَّصِيحَةُ" }] }
    ),
    null
  );
  // Arapça alan yoksa uydurulmaz
  assert.equal(dogrulanmisArapcaCikar({ contentTypeCode: "dua", title: "Türkçe dua" }, "dua"), null);
});

test("gunluk.mjs loopback: fills verified Ayet/Hadis/Dua Arabic and fails safe when Kuran/AR endpoints fail", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gunluk-ar-test-"));
  let kuranHata = false;
  let arHata = false;

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    res.setHeader("Content-Type", "application/json");
    if (u.pathname === "/daily") {
      return res.end(
        JSON.stringify({
          dayOfYear: 333,
          items: [
            { contentTypeCode: "ayet", title: "Gökleri, yeri ve bu ikisi içinde yaydığı canlıları yaratması...", source: "(Şu'arâ, 42/29)" },
            { contentTypeCode: "hadis", title: "Küçüklerimize merhamet etmeyen, büyüklerimize saygı göstermeyen bizden değildir.", source: "(Tirmizî, Birr, 15)" },
            { contentTypeCode: "dua", title: "Allah'ım! Faydalı ilim, helâl rızık ve makbul amel istiyorum.", source: "(İbn Mâce)" },
          ],
        })
      );
    }
    if (u.pathname === "/daily-ar") {
      if (arHata) {
        res.writeHead(503);
        return res.end();
      }
      return res.end(
        JSON.stringify({
          dayOfYear: 333,
          items: [
            { contentTypeCode: "hadis", source: "(Tirmizî, Birr, 15)", title: "لَيْسَ مِنَّا مَنْ لَمْ يَرْحَمْ صَغِيرَنَا" },
            { contentTypeCode: "dua", source: "(İbn Mâce)", title: "اللَّهُمَّ إِنِّى أَسْأَلُكَ عِلْمًا نَافِعًا" },
          ],
        })
      );
    }
    if (u.pathname === "/mushaf/qurandm/GetAyahs") {
      if (kuranHata) {
        res.writeHead(500);
        return res.end();
      }
      assert.equal(u.searchParams.get("surahId"), "42");
      assert.equal(u.searchParams.get("startAyah"), "29");
      assert.equal(u.searchParams.get("endAyah"), "29");
      return res.end(
        JSON.stringify({
          data: [{ ayahNumber: 29, arabicText: "وَمِنْ آيَاتِهِ خَلْقُ السَّمٰوَاتِ وَالْأَرْضِ\uE010\u06DD" }],
        })
      );
    }
    if (u.pathname === "/hutbe") {
      return res.end(JSON.stringify([{ language: "tr", date: "2026-11-27", title: "Örnek Hutbe" }]));
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((ok) => server.close(ok));
    await fs.rm(dir, { recursive: true, force: true });
  });

  const base = "http://127.0.0.1:" + server.address().port;

  // 1) Tüm kaynaklar aktif → ayet (kuran.diyanet), hadis ve dua (daily-ar) Arapçaları gelir
  await exec(process.execPath, ["scripts/gunluk.mjs"], {
    env: {
      ...process.env,
      OUT_DIR: dir,
      TODAY: "2026-11-29",
      GUNLUK_URL: base + "/daily",
      GUNLUK_AR_URL: base + "/daily-ar",
      KURAN_BASE_URL: base,
      HUTBE_TEST_MODE: "1", HUTBE_URL: base + "/hutbe",
      RETRY_BASE_MS: "1",
      REQUEST_TIMEOUT_MS: "1000",
    },
  });
  const okJson = JSON.parse(await fs.readFile(path.join(dir, "gunluk.json"), "utf8"));
  assert.equal(okJson.gunler.length, 1);
  assert.equal(okJson.gunler[0].ayet.ar, "وَمِنْ آيَاتِهِ خَلْقُ السَّمٰوَاتِ وَالْأَرْضِ");
  assert.equal(okJson.gunler[0].hadis.ar, "لَيْسَ مِنَّا مَنْ لَمْ يَرْحَمْ صَغِيرَنَا");
  assert.equal(okJson.gunler[0].dua.ar, "اللَّهُمَّ إِنِّى أَسْأَلُكَ عِلْمًا نَافِعًا");

  // 2) Kuran ve AR uçları hata verirse fail-safe: Türkçe metin korunur, `ar` alanı yazılmaz (aynı günün kaydı geçerli olduğundan zorla yeniden çekilir)
  kuranHata = true;
  arHata = true;
  await exec(process.execPath, ["scripts/gunluk.mjs"], {
    env: {
      ...process.env,
      OUT_DIR: dir,
      TODAY: "2026-11-29",
      GUNLUK_URL: base + "/daily",
      GUNLUK_AR_URL: base + "/daily-ar",
      KURAN_BASE_URL: base,
      HUTBE_TEST_MODE: "1", HUTBE_URL: base + "/hutbe",
      RETRY_BASE_MS: "1",
      REQUEST_TIMEOUT_MS: "1000",
      GUNLUK_ZORLA: "1", // aynı gün yeniden çekim (0 kota koruması varsayılan olarak atlar)
    },
  });
  const failSafeJson = JSON.parse(await fs.readFile(path.join(dir, "gunluk.json"), "utf8"));
  assert.equal(failSafeJson.gunler[0].ayet.m, "Gökleri, yeri ve bu ikisi içinde yaydığı canlıları yaratması...");
  assert.equal("ar" in failSafeJson.gunler[0].ayet, false);
  assert.equal("ar" in failSafeJson.gunler[0].hadis, false);
  assert.equal("ar" in failSafeJson.gunler[0].dua, false);

  // Doğrudan yardımcı da fail-safe null döner
  assert.equal(await ayetArapcaGetir("(Şu'arâ, 42/29)", { kuranBaseUrl: base }), null);
});

test("WAF cleanup: ayetArapcaGetir makes zero network calls when KURAN_BASE_URL is unset", async () => {
  const eski = process.env.KURAN_BASE_URL;
  delete process.env.KURAN_BASE_URL;
  let cagri = 0;
  try {
    const sonuc = await ayetArapcaGetir("(Şu'arâ, 42/29)", {
      fetchImpl: async () => {
        cagri++;
        throw new Error("beklenmeyen ağ isteği");
      },
    });
    assert.equal(sonuc, null);
    assert.equal(cagri, 0);
  } finally {
    if (eski !== undefined) process.env.KURAN_BASE_URL = eski;
  }
});

test("hizmetParametre tracks GET /api/DailyContent without counting Quota/My or Auth", () => {
  assert.deepEqual(hizmetParametre("GET /api/DailyContent"), { hizmet: "DailyContent", parametre: "" });
  assert.equal(hizmetParametre("GET /api/Quota/My?includeUnused=true"), null);
  assert.equal(hizmetParametre("GET /api/Quota/My"), null);
  assert.equal(hizmetParametre("POST /Auth/Login"), null);
});

test("gunluk.mjs official DailyContent loopback: Arabic fields, Turkish-only, secret redaction, and quota fail-closed", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gunluk-awqat-test-"));
  const hits = [];
  let dailyPayload = {
    dayOfYear: 333,
    verseSource: "(Şu'arâ, 42/29)",
    verseArabic: "وَمِنْ آيَاتِهِ خَلْقُ السَّمٰوَاتِ وَالْأَرْضِ",
    hadithSource: "(Tirmizî, Birr, 15)",
    hadithArabic: "لَيْسَ مِنَّا مَنْ لَمْ يَرْحَمْ صَغِيرَنَا",
    prayerSource: "(İbn Mâce)",
    prayerArabic: "اللَّهُمَّ إِنِّى أَسْأَلُكَ عِلْمًا نَافِعًا",
  };
  let quotaAsim = false;

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    res.setHeader("Content-Type", "application/json");
    if (u.pathname === "/daily") {
      return res.end(
        JSON.stringify({
          dayOfYear: 333,
          items: [
            { contentTypeCode: "ayet", title: "Gökleri, yeri ve bu ikisi içinde yaydığı canlıları yaratması...", source: "(Şu'arâ, 42/29)" },
            { contentTypeCode: "hadis", title: "Küçüklerimize merhamet etmeyen, büyüklerimize saygı göstermeyen bizden değildir.", source: "(Tirmizî, Birr, 15)" },
            { contentTypeCode: "dua", title: "Allah'ım! Faydalı ilim, helâl rızık ve makbul amel istiyorum.", source: "(İbn Mâce)" },
          ],
        })
      );
    }
    if (u.pathname === "/hutbe") {
      return res.end(JSON.stringify([{ language: "tr", date: "2026-11-27", title: "Örnek Hutbe" }]));
    }
    hits.push(req.url);
    const ok = (data) => res.end(JSON.stringify({ success: true, data }));
    if (req.url === "/Auth/Login") {
      return ok({ accessToken: "AT-gizli-token-123", refreshToken: "RT-gizli-token-456" });
    }
    if (req.url === "/api/Quota/My?includeUnused=true") {
      return ok({
        date: "2026-11-29T03:07:00+03:00",
        role: "Developer",
        daily: [
          {
            controllerName: "DailyContent",
            resultName: "Get",
            period: "Daily",
            benefit: 10,
            totalUsed: 0,
            totalExceeded: quotaAsim ? 1 : 0,
            lines: [],
          },
        ],
        weekly: [],
        monthly: [],
        yearly: [],
      });
    }
    if (req.url === "/api/DailyContent") {
      return ok(dailyPayload);
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((ok) => server.close(ok));
    await fs.rm(dir, { recursive: true, force: true });
  });

  const base = "http://127.0.0.1:" + server.address().port;
  const gizliYok = (stdout, stderr) => {
    for (const g of ["gizli@ornek.invalid", "pw-gizli-sifre", "AT-gizli-token-123", "RT-gizli-token-456"]) {
      assert.ok(!stdout.includes(g) && !stderr.includes(g), `çıktıda gizli değer sızdı: ${g}`);
    }
  };
  const calistir = async (alt, ek = {}) => {
    const outDir = path.join(dir, alt);
    const env = {
      ...process.env,
      OUT_DIR: outDir,
      TODAY: "2026-11-29",
      GUNLUK_URL: base + "/daily",
      HUTBE_TEST_MODE: "1", HUTBE_URL: base + "/hutbe",
      AWQAT_BASE_URL: base,
      AWQAT_EMAIL: "gizli@ornek.invalid",
      AWQAT_PASSWORD: "pw-gizli-sifre",
      RESMI_TOPLAM_ISTEK_SINIRI: "3",
      GUNLUK_ISTEK_TAVANI: "yok",
      AWQAT_DEFTER: path.join(outDir, "defter", "awqat.json"),
      AWQAT_KOTA_DEFTERI: path.join(outDir, "defter", "awqat-kota.json"),
      RETRY_BASE_MS: "1",
      REQUEST_TIMEOUT_MS: "2000",
      ...ek,
    };
    delete env.KURAN_BASE_URL;
    delete env.GUNLUK_AR_URL;
    const res = await exec(process.execPath, ["scripts/gunluk.mjs"], { env });
    gizliYok(res.stdout, res.stderr);
    const gunluk = JSON.parse(await fs.readFile(path.join(outDir, "gunluk.json"), "utf8"));
    return { ...res, outDir, gunluk };
  };

  // 1) Doğrulanmış Arapça alanları gelen DailyContent: tam 3 HTTP, ar alanları dolu, defterler güncellenir
  hits.length = 0;
  const r1 = await calistir("ar-var");
  assert.deepEqual(hits, ["/Auth/Login", "/api/Quota/My?includeUnused=true", "/api/DailyContent"]);
  assert.equal(r1.gunluk.gunler[0].ayet.ar, "وَمِنْ آيَاتِهِ خَلْقُ السَّمٰوَاتِ وَالْأَرْضِ");
  assert.equal(r1.gunluk.gunler[0].hadis.ar, "لَيْسَ مِنَّا مَنْ لَمْ يَرْحَمْ صَغِيرَنَا");
  assert.equal(r1.gunluk.gunler[0].dua.ar, "اللَّهُمَّ إِنِّى أَسْأَلُكَ عِلْمًا نَافِعًا");
  const yapiSatir = r1.stdout.split("\n").find((l) => l.startsWith("DAILYCONTENT_YAPI "));
  assert.ok(yapiSatir, "DAILYCONTENT_YAPI logu bekleniyordu");
  const yapiRapor = JSON.parse(yapiSatir.slice("DAILYCONTENT_YAPI ".length));
  assert.equal(yapiRapor.istek, 3);
  assert.deepEqual(yapiRapor.arapcaAlanlari.sort(), ["hadithArabic", "prayerArabic", "verseArabic"]);
  const opDefter = JSON.parse(await fs.readFile(path.join(r1.outDir, "defter", "awqat.json"), "utf8"));
  assert.equal(opDefter.toplam, 3);
  const kotaDefter = JSON.parse(await fs.readFile(path.join(r1.outDir, "defter", "awqat-kota.json"), "utf8"));
  assert.equal(kotaDefter.sayac.gun.DailyContent, 1);
  assert.equal(kotaDefter.sayac.gun["DailyContent|"], 1);
  const kotaDurum = JSON.parse(await fs.readFile(path.join(r1.outDir, "defter", "kota-durum.json"), "utf8"));
  assert.match(kotaDurum.kaynak, /DailyContent/);

  // 2) Yalnız Türkçe dönen DailyContent: ar yazılmaz, Türkçe korunur, arapcaAlanlari boş loglanır
  hits.length = 0;
  dailyPayload = {
    verse: "Gökleri, yeri ve bu ikisi içinde yaydığı canlıları yaratması...",
    hadith: "Küçüklerimize merhamet etmeyen bizden değildir.",
    pray: "Allah'ım! Faydalı ilim istiyorum.",
  };
  const r2 = await calistir("tr-yalniz");
  assert.deepEqual(hits, ["/Auth/Login", "/api/Quota/My?includeUnused=true", "/api/DailyContent"]);
  assert.equal("ar" in r2.gunluk.gunler[0].ayet, false);
  assert.equal("ar" in r2.gunluk.gunler[0].hadis, false);
  assert.equal("ar" in r2.gunluk.gunler[0].dua, false);
  assert.equal(r2.gunluk.gunler[0].ayet.m, "Gökleri, yeri ve bu ikisi içinde yaydığı canlıları yaratması...");
  const r2Rapor = JSON.parse(r2.stdout.split("\n").find((l) => l.startsWith("DAILYCONTENT_YAPI ")).slice("DAILYCONTENT_YAPI ".length));
  assert.deepEqual(r2Rapor.arapcaAlanlari, []);

  // 3) Kota aşımı (fail-closed): DailyContent istenmez, Türkçe gunluk.json bozulmadan yazılır
  hits.length = 0;
  quotaAsim = true;
  const r3 = await calistir("kota-asim");
  assert.deepEqual(hits, ["/Auth/Login", "/api/Quota/My?includeUnused=true"]);
  assert.equal(r3.gunluk.gunler[0].ayet.m, "Gökleri, yeri ve bu ikisi içinde yaydığı canlıları yaratması...");
  assert.equal("ar" in r3.gunluk.gunler[0].ayet, false);
  const r3Op = JSON.parse(await fs.readFile(path.join(r3.outDir, "defter", "awqat.json"), "utf8"));
  assert.equal(r3Op.toplam, 2);
  const r3Kota = JSON.parse(await fs.readFile(path.join(r3.outDir, "defter", "awqat-kota.json"), "utf8"));
  assert.equal(r3Kota.sayac.gun.DailyContent ?? 0, 0);

  // 4) Zorunlu defter eksik (fail-closed): hiç Awqat isteği atılmaz, Türkçe gunluk.json yine yazılır
  hits.length = 0;
  quotaAsim = false;
  const r4 = await calistir("defter-eksik", { KOTA_DEFTERI_ZORUNLU: "evet" });
  assert.deepEqual(hits, []);
  assert.equal(r4.gunluk.gunler[0].ayet.m, "Gökleri, yeri ve bu ikisi içinde yaydığı canlıları yaratması...");
  assert.equal("ar" in r4.gunluk.gunler[0].ayet, false);
});

test("gunluk.mjs strict dayOfYear: stale web proxy (335) falls back to fresh official DailyContent (336); both stale keeps the old record", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gunluk-336-test-"));
  const hits = [];
  const eskiKayit = {
    t: "2026-12-01",
    g: 335,
    ayet: { m: "Başınıza her ne musibet gelirse kendi yaptıklarınız yüzündendir. O, yine de çoğunu affeder.", k: "(Şûra, 42/30)" },
    hadis: { m: "Muhakkak ki Allah nezaketle muamele eder, nezaket ve ağırbaşlılığı sever.", k: "(Ebu Davud, “Edeb”, 10)" },
    dua: { m: "Bizleri hakka, hakikate, adalete çağıranlardan eyle Allah’ım.", k: "" },
  };
  const bayatProxy = {
    dayOfYear: 335,
    items: [
      { contentTypeCode: "ayet", title: eskiKayit.ayet.m, source: eskiKayit.ayet.k },
      { contentTypeCode: "hadis", title: eskiKayit.hadis.m, source: eskiKayit.hadis.k },
      { contentTypeCode: "dua", title: eskiKayit.dua.m, source: "" },
    ],
  };
  const resmi336 = {
    id: 0,
    dayOfYear: 336,
    verse: "\"Ailene namazı emret ve kendin de ona devam et. Senden rızık istemiyoruz.\"",
    verseSource: "(Tâ-Hâ, 20/132)",
    hadith: "“Mü’min ülfet eden (insanlarla iyi geçinen) kişidir. İnsanlarla ülfet etmeyen kimsede hayır yoktur.”",
    hadithSource: "(Ahmed b. Hanbel, II, 4, 5, 335)",
    pray: "\"Kirlerimizden arındır, günahlarımızdan temizle bizi Allah’ım.\"",
    praySource: null,
  };
  let proxyModu = "bayat"; // bayat | 503
  let resmiPayload = resmi336;

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    res.setHeader("Content-Type", "application/json");
    if (u.pathname === "/daily") {
      if (proxyModu === "503") { res.writeHead(503); return res.end("{}"); }
      return res.end(JSON.stringify(bayatProxy));
    }
    if (u.pathname === "/hutbe") {
      return res.end(JSON.stringify([{ language: "tr", date: "2026-11-27", title: "Örnek Hutbe" }]));
    }
    hits.push(req.url);
    const ok = (data) => res.end(JSON.stringify({ success: true, data }));
    if (req.url === "/Auth/Login") return ok({ accessToken: "AT-gizli-token-123", refreshToken: "RT-gizli-token-456" });
    if (req.url === "/api/Quota/My?includeUnused=true") {
      return ok({
        date: "2026-12-02T03:07:00+03:00",
        role: "Developer",
        daily: [{ controllerName: "DailyContent", resultName: "Get", period: "Daily", benefit: 100, totalUsed: 0, totalExceeded: 0, lines: [] }],
        weekly: [], monthly: [], yearly: [],
      });
    }
    if (req.url === "/api/DailyContent") return ok(resmiPayload);
    res.writeHead(404);
    res.end();
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((ok) => server.close(ok));
    await fs.rm(dir, { recursive: true, force: true });
  });

  const base = "http://127.0.0.1:" + server.address().port;
  const calistir = async (alt) => {
    const outDir = path.join(dir, alt);
    await fs.mkdir(outDir, { recursive: true });
    await fs.writeFile(path.join(outDir, "gunluk.json"), JSON.stringify({ guncelleme: "2026-12-01T10:00:00.000Z", gunler: [eskiKayit] }));
    const env = {
      ...process.env,
      OUT_DIR: outDir,
      TODAY: "2026-12-02",
      GUNLUK_URL: base + "/daily",
      HUTBE_TEST_MODE: "1", HUTBE_URL: base + "/hutbe",
      AWQAT_BASE_URL: base,
      AWQAT_EMAIL: "gizli@ornek.invalid",
      AWQAT_PASSWORD: "pw-gizli-sifre",
      RESMI_TOPLAM_ISTEK_SINIRI: "3",
      GUNLUK_ISTEK_TAVANI: "yok",
      AWQAT_DEFTER: path.join(outDir, "defter", "awqat.json"),
      AWQAT_KOTA_DEFTERI: path.join(outDir, "defter", "awqat-kota.json"),
      RETRY_BASE_MS: "1",
      REQUEST_TIMEOUT_MS: "2000",
    };
    delete env.KURAN_BASE_URL;
    delete env.GUNLUK_AR_URL;
    const sonuc = await exec(process.execPath, ["scripts/gunluk.mjs"], { env }).then((r) => ({ kod: 0, ...r }), (e) => ({ kod: e.code, stdout: e.stdout ?? "", stderr: e.stderr ?? "" }));
    const gunluk = JSON.parse(await fs.readFile(path.join(outDir, "gunluk.json"), "utf8"));
    return { ...sonuc, gunluk };
  };

  // 1) Bayat web proxy (335) + güncel resmî yanıt (336): g 336 ve yeni Türkçe metinler; yalnız 3 HTTP isteği.
  hits.length = 0;
  const r1 = await calistir("proxy-bayat");
  assert.equal(r1.kod, 0, r1.stderr);
  assert.deepEqual(hits, ["/Auth/Login", "/api/Quota/My?includeUnused=true", "/api/DailyContent"]);
  assert.equal(r1.gunluk.gunler.length, 2);
  assert.deepEqual(r1.gunluk.gunler[0], eskiKayit);
  const bugun1 = r1.gunluk.gunler[1];
  assert.equal(bugun1.t, "2026-12-02");
  assert.equal(bugun1.g, 336);
  assert.equal(bugun1.ayet.k, "(Tâ-Hâ, 20/132)");
  assert.match(bugun1.ayet.m, /Ailene namazı emret/);
  // Kaynak "…" / “…” ile sarılı gönderiyor: dış tırnaklar soyulmuş olmalı (scripts/resmi/tirnak-duzenle.mjs).
  assert.equal(bugun1.ayet.m, "Ailene namazı emret ve kendin de ona devam et. Senden rızık istemiyoruz.");
  assert.equal(bugun1.hadis.m, "Mü’min ülfet eden (insanlarla iyi geçinen) kişidir. İnsanlarla ülfet etmeyen kimsede hayır yoktur.");
  assert.equal(bugun1.dua.m, "Kirlerimizden arındır, günahlarımızdan temizle bizi Allah’ım.");
  assert.equal(bugun1.hadis.k, "(Ahmed b. Hanbel, II, 4, 5, 335)");
  assert.match(bugun1.hadis.m, /Mü’min ülfet eden/);
  assert.match(bugun1.dua.m, /Kirlerimizden arındır/);
  assert.equal(bugun1.dua.k, "");
  assert.notEqual(bugun1.ayet.m, eskiKayit.ayet.m);

  // 2) Web proxy tamamen hata verirse (HTTP 503) güncel resmî yanıt yine g 336 yazar.
  hits.length = 0;
  proxyModu = "503";
  const r2 = await calistir("proxy-503");
  assert.equal(r2.kod, 0, r2.stderr);
  assert.equal(r2.gunluk.gunler.at(-1).g, 336);
  assert.equal(r2.gunluk.gunler.at(-1).ayet.k, "(Tâ-Hâ, 20/132)");
  assert.equal(hits.length, 3);

  // 3) İkisi de bayat (335): hata ile çıkar, 2026-12-02 yazılmaz, mevcut kayıt korunur.
  hits.length = 0;
  proxyModu = "bayat";
  resmiPayload = { ...resmi336, dayOfYear: 335 };
  const r3 = await calistir("ikisi-bayat");
  assert.notEqual(r3.kod, 0);
  assert.match(r3.stderr, /335\. gününü verdi, bugün 336\. gün/);
  assert.deepEqual(r3.gunluk.gunler, [eskiKayit]);
});

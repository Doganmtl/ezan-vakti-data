// 0 Diyanet API kotası koruması: bugünün geçerli ayet/hadis/dua kaydı zaten varsa DailyContent / web proxy çağrılmaz,
// ama Cuma hutbesi yine güncellenir. Tamamen çevrimdışı (yalnız 127.0.0.1 sahte sunucu).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { gecerliGunKaydi, gunlukZorlaMi, yilinGunu } from "../scripts/gunluk.mjs";

const exec = promisify(execFile);
const BUGUN = "2026-12-04"; // Cuma, yılın 338. günü

const kayit = (t, g, ek = "") => ({
  t,
  g,
  ayet: { m: `Ailene namazı emret ve kendin de ona devam et${ek}.`, k: "(Tâ-Hâ, 20/132)" },
  hadis: { m: `Mü’min ülfet eden kişidir${ek}.`, k: "(Ahmed b. Hanbel, II, 4)" },
  dua: { m: `Kirlerimizden arındır bizi Allah’ım${ek}.`, k: "" },
});
const dun = kayit("2026-12-03", 337, " (dün)");
const bugunGecerli = kayit(BUGUN, 338, " (mevcut)");
const eskiHutbe = { baslik: "Eski Hutbe", tarih: "2026-11-27", pdf: null, word: null, ses: null };

test("yilinGunu / gecerliGunKaydi / gunlukZorlaMi (saf)", () => {
  assert.equal(yilinGunu("2026-01-01"), 1);
  assert.equal(yilinGunu(BUGUN), 338);
  assert.equal(yilinGunu("2024-12-31"), 366);
  assert.deepEqual(gecerliGunKaydi([dun, bugunGecerli], BUGUN), bugunGecerli);
  assert.equal(gecerliGunKaydi([dun], BUGUN), null);                                   // bugünün kaydı yok
  assert.equal(gecerliGunKaydi([dun, { ...bugunGecerli, g: 337 }], BUGUN), null);       // g !== beklenen
  assert.equal(gecerliGunKaydi([{ ...bugunGecerli, hadis: { m: "kısa", k: "" } }], BUGUN), null); // eksik metin
  assert.equal(gecerliGunKaydi([{ ...bugunGecerli, dua: undefined }], BUGUN), null);
  assert.equal(gecerliGunKaydi([{ ...dun, g: 338 }, bugunGecerli], BUGUN), null);       // aynı g başka tarihte (aynı yıl)
  assert.deepEqual(gecerliGunKaydi([{ ...dun, t: "2025-12-04", g: 338 }, bugunGecerli], BUGUN), bugunGecerli); // geçen yıl serbest
  assert.equal(gecerliGunKaydi(undefined, BUGUN), null);
  assert.equal(gunlukZorlaMi(["node", "gunluk.mjs"], {}), false);
  assert.equal(gunlukZorlaMi(["node", "gunluk.mjs", "--gunluk-zorla"], {}), true);
  assert.equal(gunlukZorlaMi(["node", "gunluk.mjs"], { GUNLUK_ZORLA: "1" }), true);
  assert.equal(gunlukZorlaMi(["node", "gunluk.mjs"], { GUNLUK_ZORLA: "0" }), false);
});

async function ortam(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gunluk-sifir-kota-"));
  const hits = { proxy: 0, resmi: [], hutbe: 0 };
  let hutbeKaynak = [{ language: "tr", date: "2026-11-27", title: "Eski Hutbe" }];
  const proxy = {
    dayOfYear: 338,
    items: [
      { contentTypeCode: "ayet", title: "Proxy ayeti: yeryüzünde böbürlenerek yürüme.", source: "(İsrâ, 17/37)" },
      { contentTypeCode: "hadis", title: "Proxy hadisi: kolaylaştırınız, zorlaştırmayınız.", source: "(Buhârî, İlim, 11)" },
      { contentTypeCode: "dua", title: "Proxy duası: Rabbimiz, bize dünyada iyilik ver.", source: "" },
    ],
  };
  const resmi = {
    dayOfYear: 338,
    verse: "Resmî ayet: Allah sabredenlerle beraberdir.",
    verseSource: "(Bakara, 2/153)",
    hadith: "Resmî hadis: Ameller niyetlere göredir.",
    hadithSource: "(Buhârî, Bed’ü’l-vahy, 1)",
    pray: "Resmî dua: Allah’ım, bizi doğru yola ilet.",
    praySource: null,
  };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    res.setHeader("Content-Type", "application/json");
    if (u.pathname === "/daily") { hits.proxy++; return res.end(JSON.stringify(proxy)); }
    if (u.pathname === "/hutbe") { hits.hutbe++; return res.end(JSON.stringify(hutbeKaynak)); }
    if (u.pathname.startsWith("/kuran")) { res.writeHead(404); return res.end("{}"); }
    hits.resmi.push(req.url);
    const ok = (data) => res.end(JSON.stringify({ success: true, data }));
    if (req.url === "/Auth/Login") return ok({ accessToken: "AT-gizli-token-123", refreshToken: "RT-gizli-token-456" });
    if (req.url === "/api/Quota/My?includeUnused=true") {
      return ok({
        date: "2026-12-04T03:07:00+03:00",
        role: "Developer",
        daily: [{ controllerName: "DailyContent", resultName: "Get", period: "Daily", benefit: 100, totalUsed: 0, totalExceeded: 0, lines: [] }],
        weekly: [], monthly: [], yearly: [],
      });
    }
    if (req.url === "/api/DailyContent") return ok(resmi);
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

  const hazirla = async (alt, gunler, hutbeKaynakAdi = "T.C. Diyanet İşleri Başkanlığı Din Hizmetleri Genel Müdürlüğü") => {
    const outDir = path.join(dir, alt);
    await fs.mkdir(outDir, { recursive: true });
    await fs.writeFile(path.join(outDir, "gunluk.json"), JSON.stringify({
      guncelleme: "2026-12-04T00:07:00.000Z",
      kaynak: {
        gunluk: "T.C. Diyanet İşleri Başkanlığı — diyanet.gov.tr (Günün Ayeti, Hadisi, Duası)",
        hutbe: hutbeKaynakAdi,
      },
      hutbe: eskiHutbe,
      hutbeler: [eskiHutbe],
      gunler,
    }, null, 1) + "\n");
    return outDir;
  };

  const calistir = async (outDir, { ekEnv = {}, args = [] } = {}) => {
    hits.proxy = 0; hits.resmi.length = 0; hits.hutbe = 0;
    const env = {
      ...process.env,
      OUT_DIR: outDir,
      TODAY: BUGUN,
      GUNLUK_URL: base + "/daily",
      HUTBE_TEST_MODE: "1", HUTBE_URL: base + "/hutbe",
      KURAN_BASE_URL: base + "/kuran",
      AWQAT_BASE_URL: base,
      AWQAT_EMAIL: "gizli@ornek.invalid",
      AWQAT_PASSWORD: "pw-gizli-sifre",
      RESMI_TOPLAM_ISTEK_SINIRI: "3",
      GUNLUK_ISTEK_TAVANI: "yok",
      AWQAT_DEFTER: path.join(outDir, "defter", "awqat.json"),
      AWQAT_KOTA_DEFTERI: path.join(outDir, "defter", "awqat-kota.json"),
      RETRY_BASE_MS: "1",
      REQUEST_TIMEOUT_MS: "2000",
      ...ekEnv,
    };
    delete env.GUNLUK_AR_URL;
    delete env.KOTA_DEFTERI_ZORUNLU;
    if (!("GUNLUK_ZORLA" in ekEnv)) delete env.GUNLUK_ZORLA;
    const sonuc = await exec(process.execPath, ["scripts/gunluk.mjs", ...args], { env })
      .then((r) => ({ kod: 0, ...r }), (e) => ({ kod: e.code, stdout: e.stdout ?? "", stderr: e.stderr ?? "" }));
    const ham = await fs.readFile(path.join(outDir, "gunluk.json"), "utf8");
    return { ...sonuc, ham, gunluk: JSON.parse(ham), hits: { proxy: hits.proxy, resmi: [...hits.resmi], hutbe: hits.hutbe } };
  };

  return { hazirla, calistir, yeniHutbe: (liste) => { hutbeKaynak = liste; } };
}

test("gunluk.mjs 0 kota: bugünün geçerli kaydı varken DailyContent/proxy 0 kez çağrılır, yeni Cuma hutbesi yine güncellenir; değişiklik yoksa dosya yazılmaz", async (t) => {
  const o = await ortam(t);
  o.yeniHutbe([
    { language: "tr", date: "2026-11-27", title: "Eski Hutbe" },
    { language: "tr", date: BUGUN, title: "Üç Aylar ve Manevi Hazırlık", pdf_url: "https://dinhizmetleri.diyanet.gov.tr/x.pdf" },
  ]);
  const outDir = await o.hazirla("gecerli", [dun, bugunGecerli]);

  const r1 = await o.calistir(outDir);
  assert.equal(r1.kod, 0, r1.stderr);
  assert.equal(r1.hits.proxy, 0, "web proxy çağrılmamalı");
  assert.deepEqual(r1.hits.resmi, [], "resmî Awqat (giriş/kota/DailyContent) çağrılmamalı");
  assert.equal(r1.hits.hutbe, 1, "hutbe kaynağı kontrol edilmeli");
  assert.match(r1.stdout, /zaten geçerli.*0 Diyanet API kotası/);
  assert.deepEqual(r1.gunluk.gunler, [dun, bugunGecerli]);            // günün kaydı aynen korunur
  assert.equal(r1.gunluk.hutbe.tarih, BUGUN);
  assert.equal(r1.gunluk.hutbe.baslik, "Üç Aylar ve Manevi Hazırlık");
  assert.equal(r1.gunluk.hutbe.pdf, "https://dinhizmetleri.diyanet.gov.tr/x.pdf");
  assert.deepEqual(r1.gunluk.hutbeler.map((h) => h.tarih), [BUGUN, "2026-11-27"]);
  assert.notEqual(r1.gunluk.guncelleme, "2026-12-04T00:07:00.000Z");
  assert.deepEqual(Object.keys(r1.gunluk), ["guncelleme", "kaynak", "hutbe", "hutbeler", "gunler"]);
  await assert.rejects(fs.access(path.join(outDir, "defter")), "kota defteri hiç oluşturulmamalı");

  // İkinci çalışma: ne gün ne hutbe değişti → dosya byte byte aynı kalır (boş commit yok), yine 0 resmî istek.
  const r2 = await o.calistir(outDir);
  assert.equal(r2.kod, 0, r2.stderr);
  assert.equal(r2.hits.proxy, 0);
  assert.deepEqual(r2.hits.resmi, []);
  assert.equal(r2.ham, r1.ham);
  assert.match(r2.stdout, /gunluk\.json yazılmadı/);
});

test("gunluk.mjs 0 kota: bugünün kaydı yoksa ya da g yanlışsa normal çekim sürer; --gunluk-zorla / GUNLUK_ZORLA=1 geçerli kaydı da yeniden çeker", async (t) => {
  const o = await ortam(t);
  const beklenenIstek = ["/Auth/Login", "/api/Quota/My?includeUnused=true", "/api/DailyContent"];

  // 1) Bugünün kaydı yok → proxy + resmî DailyContent (3 istek), bugün g 338 ile yazılır.
  const r1 = await o.calistir(await o.hazirla("kayit-yok", [dun]));
  assert.equal(r1.kod, 0, r1.stderr);
  assert.equal(r1.hits.proxy, 1);
  assert.deepEqual(r1.hits.resmi, beklenenIstek);
  assert.equal(r1.gunluk.gunler.length, 2);
  assert.equal(r1.gunluk.gunler[1].t, BUGUN);
  assert.equal(r1.gunluk.gunler[1].g, 338);
  assert.match(r1.gunluk.gunler[1].ayet.m, /Resmî ayet/);

  // 2) Bugünün kaydı var ama g !== beklenen (337) → yeniden çekilir, kayıt g 338 ile değişir.
  const r2 = await o.calistir(await o.hazirla("g-yanlis", [{ ...bugunGecerli, g: 337 }]));
  assert.equal(r2.kod, 0, r2.stderr);
  assert.equal(r2.hits.proxy, 1);
  assert.deepEqual(r2.hits.resmi, beklenenIstek);
  assert.equal(r2.gunluk.gunler.length, 1);
  assert.equal(r2.gunluk.gunler[0].g, 338);
  assert.match(r2.gunluk.gunler[0].hadis.m, /Resmî hadis/);

  // 3) Geçerli kayıt + --gunluk-zorla → yeniden çekilir.
  const r3 = await o.calistir(await o.hazirla("zorla-arg", [dun, bugunGecerli]), { args: ["--gunluk-zorla"] });
  assert.equal(r3.kod, 0, r3.stderr);
  assert.equal(r3.hits.proxy, 1);
  assert.deepEqual(r3.hits.resmi, beklenenIstek);
  assert.match(r3.stdout, /zorla yeniden çekiliyor/);
  assert.match(r3.gunluk.gunler.at(-1).dua.m, /Resmî dua/);

  // 4) Geçerli kayıt + GUNLUK_ZORLA=1 → yeniden çekilir.
  const r4 = await o.calistir(await o.hazirla("zorla-env", [dun, bugunGecerli]), { ekEnv: { GUNLUK_ZORLA: "1" } });
  assert.equal(r4.kod, 0, r4.stderr);
  assert.equal(r4.hits.proxy, 1);
  assert.deepEqual(r4.hits.resmi, beklenenIstek);
});

test("doğrudan doğrulanmamış arşiv kaynak boş olsa da tekrar yayımlanmaz; günlük kayıtlar ve 0 kota korunur", async (t) => {
  const o = await ortam(t);
  o.yeniHutbe([]);
  const out = await o.hazirla("eski-arsiv", [dun, bugunGecerli], "Eski doğrulanmamış kaynak");
  const r = await o.calistir(out);
  assert.equal(r.kod, 0, r.stderr);
  assert.deepEqual(r.gunluk.hutbeler, []);
  assert.equal(r.gunluk.hutbe, null);
  assert.deepEqual(r.gunluk.gunler, [dun, bugunGecerli]);
  assert.deepEqual(r.hits.resmi, []);
  o.yeniHutbe([{ language: "tr", date: BUGUN, title: "Resmî yeni hutbe", pdf_url: "https://dinhizmetleri.diyanet.gov.tr/yeni.pdf" }]);
  const yeni = await o.calistir(out);
  assert.deepEqual(yeni.gunluk.hutbeler.map(h => h.tarih), [BUGUN]);
  assert.deepEqual(yeni.hits.resmi, []);
});

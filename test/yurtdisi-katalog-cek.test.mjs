import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  TURKIYE_ID,
  kapsamiCoz,
  secenekleriCoz,
  faz1EsleyiciKur,
  yurtdisiKatalogCalistir,
} from "../scripts/yurtdisi-katalog-cek.mjs";

const FAZ1 = JSON.parse(await fs.readFile("scripts/yurtdisi-faz1-ulkeler.json", "utf8")).ulkeler;

test("kapsamiCoz ve secenekleriCoz: varsayılanlar, CLI bayrakları ve hata kontrolleri", () => {
  assert.equal(kapsamiCoz([], {}), "faz1");
  assert.equal(kapsamiCoz(["--kapsam=tumu"], {}), "tumu");
  assert.equal(kapsamiCoz([], { KAPSAM: "tumu" }), "tumu");
  assert.equal(kapsamiCoz(["--kapsam=faz1"], { KAPSAM: "tumu" }), "faz1");
  assert.throws(() => kapsamiCoz(["--kapsam=gecersiz"], {}), /geçersiz --kapsam/);

  const yok = { zorla: false, yalnizUlkeler: false, toplu: false };
  assert.deepEqual(secenekleriCoz([], {}), { kapsam: "faz1", enFazlaIstek: 250, ...yok });
  assert.deepEqual(secenekleriCoz(["--kapsam=tumu", "--enFazlaIstek=40", "--zorla"], {}), { kapsam: "tumu", enFazlaIstek: 40, ...yok, zorla: true });
  assert.deepEqual(secenekleriCoz([], { EN_FAZLA_ISTEK: "75", ZORLA: "evet" }), { kapsam: "faz1", enFazlaIstek: 75, ...yok, zorla: true });
  assert.deepEqual(secenekleriCoz(["--yalniz-ulkeler"], {}), { kapsam: "faz1", enFazlaIstek: 250, ...yok, yalnizUlkeler: true });
  assert.deepEqual(secenekleriCoz([], { YALNIZ_ULKELER: "evet", TOPLU: "evet" }), { kapsam: "faz1", enFazlaIstek: 250, ...yok, yalnizUlkeler: true, toplu: true });
  assert.throws(() => secenekleriCoz(["--enFazlaIstek=0"], {}), /geçersiz --enFazlaIstek/);
});

test("21/21 Faz 1 ülkesi canlı docs/v1/yurtdisi/ulkeler.json içinde kesin countryId ile birebir eşleşir", async () => {
  const canliUlkeler = JSON.parse(await fs.readFile("docs/v1/yurtdisi/ulkeler.json", "utf8"));
  assert.equal(FAZ1.length, 21);
  const canliIdSet = new Set(canliUlkeler.map((u) => u.id));
  const esle = faz1EsleyiciKur(FAZ1);

  for (const f of FAZ1) {
    assert.ok(Number.isSafeInteger(f.countryId) && f.countryId > 0 && f.countryId !== TURKIYE_ID, `geçersiz countryId: ${f.iso2}`);
    assert.ok(canliIdSet.has(f.countryId), `canlı ulkeler.json içinde countryId=${f.countryId} (${f.iso2}) yok`);
  }
  const eslesenler = canliUlkeler.filter((u) => esle(u) !== null);
  assert.equal(eslesenler.length, 21);
});

test("yurtdisiKatalogCalistir (toplu 3 istek): tam dosya üretimi, Türkiye (id=2) hariç, NFC ve deterministik sıralama", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "yd-katalog-toplu-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const cagrilar = [];
  const istemci = {
    async getir(uc) {
      cagrilar.push(uc);
      if (uc === "ulkeler") {
        return [
          { id: 33, name: "ABD", code: "US" },
          { id: TURKIYE_ID, name: "Türkiye", code: "TR" },
          { id: 13, name: "Almanya", code: "DE" },
          { id: 999, name: "Brezilya", code: "BR" },
        ];
      }
      if (uc === "tumEyaletler") {
        return [
          { id: 585, countryId: 33, name: "California" },
          { id: 506, countryId: TURKIYE_ID, name: "Ankara" },
          { id: 854, countryId: 13, name: "Bayern" },
          { id: 9991, countryId: 999, name: "Sao Paulo" },
        ];
      }
      if (uc === "tumSehirler") {
        return [
          { id: 11005, stateId: 854, name: "Ko\u0308ln" },
          { id: 11002, stateId: 854, name: "Mu\u0308nchen" },
          { id: 9206, stateId: 506, name: "Etimesgut" },
          { id: 8654, stateId: 585, name: "Santa Clara" },
          { id: 99901, stateId: 9991, name: "Sao Paulo" },
        ];
      }
      throw Error("beklenmeyen uç: " + uc);
    },
  };

  const simdi = "2026-12-04T12:00:00.000Z";
  const r = await yurtdisiKatalogCalistir({ istemci, outDir: dir, kapsam: "faz1", faz1Listesi: FAZ1, simdi, toplu: true });
  assert.deepEqual(cagrilar, ["ulkeler", "tumEyaletler", "tumSehirler"]);
  const tumu = JSON.parse(await fs.readFile(path.join(dir, "ulkeler-tumu.json"), "utf8"));
  assert.deepEqual(tumu.ulkeler.map((u) => u.id), [13, 33, 999]);
  assert.equal(r.meta.yontem, "toplu");
  assert.equal(r.meta.istekSayisi, 3);
  assert.equal(r.meta.tamamlandi, true);
  assert.equal(r.meta.kalanUlke, 0);
  assert.equal(r.meta.kalanEyalet, 0);
  assert.equal(r.meta.turkiyeHaric, true);
  assert.equal(r.meta.ulkeSayisi, 2);
  assert.equal(r.meta.sehirSayisi, 3);

  const ulkeler = JSON.parse(await fs.readFile(path.join(dir, "ulkeler.json"), "utf8"));
  assert.deepEqual(ulkeler.map((u) => u.id), [13, 33]);
  assert.equal(ulkeler.some((u) => u.id === TURKIYE_ID), false);

  const bavyeraSehirleri = JSON.parse(await fs.readFile(path.join(dir, "sehirler/854.json"), "utf8"));
  assert.deepEqual(bavyeraSehirleri.map((s) => s.vakitIlceId), [11002, 11005]);
  assert.equal(bavyeraSehirleri[0].ad, "München");
  assert.equal(bavyeraSehirleri[1].ad, "Köln");
  await assert.rejects(fs.access(path.join(dir, "eyaletler/2.json")));
});

test("yurtdisiKatalogCalistir (üst kimliksiz GetAllStates/GetAllCities): otomatik parametreli fallback çalışır", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "yd-katalog-ustkimliksiz-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const cagrilar = [];
  const istemci = {
    async getir(uc, p = {}) {
      cagrilar.push(`${uc}:${JSON.stringify(p)}`);
      if (uc === "ulkeler") {
        return [
          { id: TURKIYE_ID, name: "Türkiye", code: "TR" },
          { id: 49, name: "ISVICRE", code: "CH" },
          { id: 999, name: "Brezilya", code: "BR" },
        ];
      }
      // Canlı Awqat davranışı: HTTP 200 dönüyor ama countryId / stateId alanı YOK!
      if (uc === "tumEyaletler") return [{ id: 1501, code: "ZH", name: "Zürich" }];
      if (uc === "tumSehirler") return [{ id: 150101, code: "ZRH", name: "Zürich" }];
      if (uc === "iller" && p.countryId === 49) return [{ id: 1501, name: "Zu\u0308rich" }];
      if (uc === "ilceler" && p.stateId === 1501) return [{ id: 150101, name: "Zu\u0308rich" }];
      throw Error(`beklenmeyen çağrı: ${uc} ${JSON.stringify(p)}`);
    },
  };

  const r = await yurtdisiKatalogCalistir({ istemci, outDir: dir, kapsam: "faz1", faz1Listesi: FAZ1, simdi: "2026-12-04T12:00:00.000Z" });
  assert.equal(r.meta.yontem, "kademeli");
  assert.equal(r.meta.ulkeSayisi, 1);
  assert.equal(r.meta.eyaletSayisi, 1);
  assert.equal(r.meta.sehirSayisi, 1);
  assert.equal(r.meta.tamamlandi, true);
  assert.equal(cagrilar.some((c) => c.includes("999") || c.includes('"countryId":2')), false);
  assert.equal(cagrilar.some((c) => c.startsWith("tum")), false, "toplu uçlar --toplu olmadan çağrılmaz");

  const sehirler = JSON.parse(await fs.readFile(path.join(dir, "sehirler/1501.json"), "utf8"));
  assert.equal(sehirler[0].ad, "Zürich");
});

test("resumable + --enFazlaIstek: bütçe dolunca mevcut veriyi kaydeder, ikinci turda kaldığı yerden devam eder", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "yd-katalog-resume-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const tur1Cagrilar = [];
  const mockApi = (kayit) => ({
    async getir(uc, p = {}) {
      kayit.push(`${uc}:${JSON.stringify(p)}`);
      if (uc === "ulkeler") {
        return [
          { id: 13, name: "ALMANYA" },
          { id: 33, name: "ABD" },
        ];
      }
      if (uc === "tumEyaletler") return [{ id: 854, name: "Bayern" }]; // üst kimliksiz -> fallback
      if (uc === "tumSehirler") return [{ id: 11002, name: "München" }];
      if (uc === "iller" && p.countryId === 13) return [{ id: 854, name: "Bayern" }];
      if (uc === "ilceler" && p.stateId === 854) return [{ id: 11002, name: "München" }];
      if (uc === "iller" && p.countryId === 33) return [{ id: 585, name: "California" }];
      if (uc === "ilceler" && p.stateId === 585) return [{ id: 8654, name: "Santa Clara" }];
      throw Error(`beklenmeyen çağrı: ${uc} ${JSON.stringify(p)}`);
    },
  });

  // 1. Tur: bütçe = 3 -> ulkeler(1) + iller:13(2) + ilceler:854(3) -> ABD (33) kalır (toplu uçlar varsayılan kapalı).
  const r1 = await yurtdisiKatalogCalistir({
    istemci: mockApi(tur1Cagrilar),
    outDir: dir,
    kapsam: "faz1",
    faz1Listesi: FAZ1,
    enFazlaIstek: 3,
    simdi: "2026-12-04T12:00:00.000Z",
  });
  assert.equal(r1.meta.tamamlandi, false);
  assert.equal(r1.meta.kalanUlke, 1);
  assert.equal(r1.meta.eyaletSayisi, 1);
  assert.equal(r1.meta.sehirSayisi, 1);
  assert.equal(tur1Cagrilar.length, 3);

  // 2. Tur: diskteki ulkeler.json + eyaletler/13.json + sehirler/854.json tekrar istenmeden yalnız ABD çekilir (2 istek)!
  const tur2Cagrilar = [];
  const r2 = await yurtdisiKatalogCalistir({
    istemci: mockApi(tur2Cagrilar),
    outDir: dir,
    kapsam: "faz1",
    faz1Listesi: FAZ1,
    enFazlaIstek: 10,
    simdi: "2026-12-04T12:05:00.000Z",
  });
  assert.deepEqual(tur2Cagrilar, ['iller:{"countryId":33}', 'ilceler:{"stateId":585}']);
  assert.equal(r2.meta.tamamlandi, true);
  assert.equal(r2.meta.kalanUlke, 0);
  assert.equal(r2.meta.kalanEyalet, 0);
  assert.equal(r2.meta.eyaletSayisi, 2);
  assert.equal(r2.meta.sehirSayisi, 2);
});

const ESLEME = JSON.parse(await fs.readFile("config/yurtdisi-ulke-esleme.json", "utf8")).ulkeler;
const TUMU = JSON.parse(await fs.readFile("docs/v1/yurtdisi/ulkeler-tumu.json", "utf8"));

test("kapsam=tumu: diskte yalnız 21 ülkelik ulkeler.json varken tam liste sayılmaz, 1 Place/Countries isteği atılır", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "yd-katalog-tumu-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(path.join(dir, "ulkeler.json"), JSON.stringify([{ id: 13, ad: "Almanya", adYerel: "ALMANYA", iso2: "DE" }]));
  const cagrilar = [];
  const istemci = { async getir(uc, p = {}) {
    cagrilar.push(`${uc}:${JSON.stringify(p)}`);
    if (uc === "ulkeler") return [{ id: 13, name: "ALMANYA" }, { id: 7, name: "MACARISTAN" }];
    if (uc === "iller") return [{ id: p.countryId * 100, name: "Eyalet" }];
    if (uc === "ilceler") return [{ id: p.stateId * 10, name: "Şehir" }];
    throw Error(uc);
  } };
  const r = await yurtdisiKatalogCalistir({ istemci, outDir: dir, kapsam: "tumu", faz1Listesi: FAZ1, ulkeEsleme: ESLEME, simdi: "2026-12-05T10:00:00.000Z" });
  assert.deepEqual(cagrilar, ["ulkeler:{}", 'iller:{"countryId":13}', 'ilceler:{"stateId":1300}', 'iller:{"countryId":7}', 'ilceler:{"stateId":700}']);
  assert.equal(r.meta.ulkeSayisi, 2);
  const ulkeler = JSON.parse(await fs.readFile(path.join(dir, "ulkeler.json"), "utf8"));
  assert.deepEqual(ulkeler.map((u) => [u.id, u.iso2, u.ad]), [[7, "HU", "Macaristan"], [13, "DE", "Almanya"]]);
  const tumu = JSON.parse(await fs.readFile(path.join(dir, "ulkeler-tumu.json"), "utf8"));
  assert.equal(tumu.ulkeSayisi, 2);
});

test("ulkeler-tumu.json diskteyse kapsam=tumu 0 Place/Countries isteğiyle tüm ülkelere geçer (207 ülke, ISO eşlemesi)", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "yd-katalog-tumu-disk-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(path.join(dir, "ulkeler-tumu.json"), JSON.stringify(TUMU));
  const cagrilar = [];
  const istemci = { async getir(uc, p = {}) { cagrilar.push(uc); if (uc === "iller") return [{ id: 100000 + p.countryId, name: "E" }]; if (uc === "ilceler") return [{ id: p.stateId * 10, name: "S" }]; throw Error(uc); } };
  const r = await yurtdisiKatalogCalistir({ istemci, outDir: dir, kapsam: "tumu", faz1Listesi: FAZ1, ulkeEsleme: ESLEME, enFazlaIstek: 4, simdi: "2026-12-05T10:00:00.000Z" });
  assert.deepEqual(cagrilar, ["iller", "ilceler", "iller", "ilceler"]);
  assert.equal(r.meta.kalanUlke, 207 - 2);
  const ulkeler = JSON.parse(await fs.readFile(path.join(dir, "ulkeler.json"), "utf8"));
  assert.equal(ulkeler.length, 207);
  assert.equal(ulkeler.filter((u) => !u.iso2).map((u) => u.id).join(), "206"); // yalnız Kudüs'ün ISO kodu yok
});

test("--yalniz-ulkeler: tam 1 Place/Countries isteği, yalnız ulkeler-tumu.json yazılır (ulkeler/meta değişmez)", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "yd-katalog-yalniz-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(path.join(dir, "ulkeler-tumu.json"), JSON.stringify(TUMU));
  const cagrilar = [];
  const istemci = { async getir(uc) { cagrilar.push(uc); if (uc === "ulkeler") return [{ id: 2, name: "TURKIYE" }, { id: 13, name: "ALMANYA" }, { id: 21, name: "FRANSA" }]; throw Error(uc); } };
  const r = await yurtdisiKatalogCalistir({ istemci, outDir: dir, kapsam: "tumu", faz1Listesi: FAZ1, ulkeEsleme: ESLEME, yalnizUlkeler: true, simdi: "2026-12-05T10:00:00.000Z" });
  assert.deepEqual(cagrilar, ["ulkeler"]);
  assert.equal(r.meta.yontem, "yalniz-ulkeler");
  assert.deepEqual((await fs.readdir(dir)).sort(), ["ulkeler-tumu.json"]);
  const tumu = JSON.parse(await fs.readFile(path.join(dir, "ulkeler-tumu.json"), "utf8"));
  assert.deepEqual(tumu.ulkeler, [{ id: 13, ad: "ALMANYA" }, { id: 21, ad: "FRANSA" }]);
});

test("yayin-dogrula.mjs (fail-closed): eyaletSayisi=0 veya sehirSayisi=0 ise yurtdisi-katalog yayınını reddeder", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "yd-yayin-fc-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "test@example.invalid");
  git("config", "user.name", "test");

  // Doğrulayıcı ve bağımlılıklarını geçici repoya kopyala
  await fs.mkdir(path.join(dir, "scripts/resmi"), { recursive: true });
  for (const f of [
    "scripts/yayin-dogrula.mjs",
    "scripts/v1-dogrulama.mjs",
    "scripts/kimlik.mjs",
    "scripts/esik.mjs",
    "scripts/bilinen-eksik.mjs",
    "scripts/resmi/sozlesme2.mjs",
    "scripts/resmi/yayin-kapsam.mjs",
    "scripts/resmi/yurtdisi-katalog.mjs",
  ]) {
    await fs.copyFile(f, path.join(dir, f));
  }
  await fs.writeFile(path.join(dir, "README.md"), "init\n");
  git("add", ".");
  git("commit", "-q", "-m", "init");

  // 1) eyaletSayisi=0, sehirSayisi=0 -> REDDEDİLMELİ
  await fs.mkdir(path.join(dir, "docs/v1/yurtdisi"), { recursive: true });
  await fs.writeFile(path.join(dir, "docs/v1/yurtdisi/ulkeler.json"), JSON.stringify([{ id: 13, ad: "Almanya", adYerel: "ALMANYA" }]));
  await fs.writeFile(path.join(dir, "docs/v1/yurtdisi/meta.json"), JSON.stringify({
    surum: 1, guncelleme: new Date().toISOString(), kapsam: "faz1", yontem: "toplu",
    ulkeSayisi: 1, eyaletSayisi: 0, sehirSayisi: 0, turkiyeHaric: true,
  }));
  git("add", "docs/v1/yurtdisi");
  assert.throws(
    () => execFileSync(process.execPath, ["scripts/yayin-dogrula.mjs", "yurtdisi-katalog"], { cwd: dir, encoding: "utf8", stdio: "pipe" }),
    /eyaletSayisi must be > 0/,
  );

  // 2) eyaletSayisi=1 ama sehirSayisi=0 -> REDDEDİLMELİ
  await fs.mkdir(path.join(dir, "docs/v1/yurtdisi/eyaletler"), { recursive: true });
  await fs.writeFile(path.join(dir, "docs/v1/yurtdisi/eyaletler/13.json"), JSON.stringify([{ id: 854, ad: "Bayern", adYerel: "Bayern" }]));
  await fs.writeFile(path.join(dir, "docs/v1/yurtdisi/meta.json"), JSON.stringify({
    surum: 1, guncelleme: new Date().toISOString(), kapsam: "faz1", yontem: "kademeli",
    ulkeSayisi: 1, eyaletSayisi: 1, sehirSayisi: 0, turkiyeHaric: true,
  }));
  git("add", "docs/v1/yurtdisi");
  assert.throws(
    () => execFileSync(process.execPath, ["scripts/yayin-dogrula.mjs", "yurtdisi-katalog"], { cwd: dir, encoding: "utf8", stdio: "pipe" }),
    /sehirSayisi must be > 0/,
  );

  // 3) Geçerli eyalet + şehir -> GEÇMELİ
  await fs.mkdir(path.join(dir, "docs/v1/yurtdisi/sehirler"), { recursive: true });
  await fs.writeFile(path.join(dir, "docs/v1/yurtdisi/sehirler/854.json"), JSON.stringify([{ ad: "München", adYerel: "München", vakitIlceId: 11002 }]));
  await fs.writeFile(path.join(dir, "docs/v1/yurtdisi/meta.json"), JSON.stringify({
    surum: 1, guncelleme: new Date().toISOString(), kapsam: "faz1", yontem: "kademeli",
    ulkeSayisi: 1, eyaletSayisi: 1, sehirSayisi: 1, turkiyeHaric: true,
  }));
  git("add", "docs/v1/yurtdisi");
  execFileSync(process.execPath, ["scripts/yayin-dogrula.mjs", "yurtdisi-katalog"], { cwd: dir, encoding: "utf8" });
});

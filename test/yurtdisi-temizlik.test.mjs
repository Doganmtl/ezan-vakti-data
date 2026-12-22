import "./yardimci/ag-koruma.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const YASAKLI_YURTDISI_YOLLARI = [
  "docs/yurtdisi-faz1b-RAPOR.md",
  "docs/YURTDISI-SOZLESME.md",
  "docs/v1/yurtdisi",
  "docs/v1/vakitler-ya",
  "docs/v1/vakitler-anlam",
  ".github/workflows/yurtdisi-vakitler.yml",
  ".github/workflows/yurtdisi-katalog.yml",
];

// Bağımsız beklenen 13 Quota/My hizmet eşlemesi (config/awqat-sozlesme.json'dan türetilmez).
const BEKLENEN_KOTA_HIZMET_ESLEMESI = {
  "PrayerTime/Monthly": { kota: "PrayerTime/PrayerTimeMonthly", parametre: "cityId" },
  "PrayerTime/DateRange": { kota: "PrayerTime/PrayerTimeDateRange", parametre: "cityId" },
  "PrayerTime/Daily": { kota: "PrayerTime/PrayerTimeDaily", parametre: "cityId" },
  "PrayerTime/Weekly": { kota: "PrayerTime/PrayerTimeWeekly", parametre: "cityId" },
  "PrayerTime/Eid": { kota: "PrayerTime/PrayerTimeEid", parametre: "cityId" },
  "PrayerTime/Ramadan": { kota: "PrayerTime/PrayerTimeRamadan", parametre: "cityId" },
  "Place/Countries": { kota: "Place/Country", parametre: undefined },
  "Place/States": { kota: "Place/State", kotaParametresiz: "Place/GetAllStates", parametre: "countryId" },
  "Place/Cities": { kota: "Place/City", kotaParametresiz: "Place/GetAllCities", parametre: "stateId" },
  "Place/CityDetail": { kota: "Place/CityDetail", parametre: "cityId" },
  "DailyContent": { kota: "DailyContent/Get", parametre: undefined },
};

const norm = (p) => String(p).replace(/\\/g, "/").replace(/\/+$/, "");

function yasakliYolEslesirMi(yol) {
  const n = norm(yol);
  return YASAKLI_YURTDISI_YOLLARI.some((y) => n === y || n.startsWith(y + "/"));
}

function gitCalistir(gitBin, cwd, args) {
  return execFileSync(gitBin, ["-c", "core.autocrlf=false", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_ALLOW_PROTOCOL: "file" },
  });
}

function yasakliYollariDenetle({ kok = process.cwd(), gitBin = "git" } = {}) {
  const ihlaller = [];
  for (const rel of YASAKLI_YURTDISI_YOLLARI) {
    if (fs.existsSync(path.join(kok, rel))) {
      ihlaller.push(`disk:${rel}`);
    }
  }

  const isWorkTree = gitCalistir(gitBin, kok, ["rev-parse", "--is-inside-work-tree"]).trim();
  assert.equal(isWorkTree, "true", "Git çalışma ağacı doğrulanamadı (fail-closed)");

  // Yalnızca yasaklı teknik yolları sorgula; hukuki yolları okumadan veya taramadan çalış.
  const trackedRaw = gitCalistir(gitBin, kok, ["ls-files", "-v", "-z", "--", ...YASAKLI_YURTDISI_YOLLARI]);
  const deletedRaw = gitCalistir(gitBin, kok, ["ls-files", "-d", "-z", "--", ...YASAKLI_YURTDISI_YOLLARI]);
  const silinenler = new Set(deletedRaw.split("\0").filter(Boolean).map(norm));

  for (const kayit of trackedRaw.split("\0").filter(Boolean)) {
    const bayrak = kayit[0];
    const relYol = norm(kayit.slice(2));
    if (!yasakliYolEslesirMi(relYol)) continue;
    // 'S' (skip-worktree): sparse-checkout nedeniyle diskte görünmese bile Git'te hâlâ takip ediliyor -> İHLAL.
    // Normal takip edilen dosya çalışma ağacında silinmişse (henüz commit edilmemiş silme) silinenler kümesindedir.
    if (bayrak === "S" || !silinenler.has(relYol)) {
      ihlaller.push(`git(${bayrak}):${relYol}`);
    }
  }
  assert.deepEqual(ihlaller, [], `Kaldırılmış yurt dışı yolu bulundu: ${ihlaller.join(", ")}`);
}

function kotaEslemeleriniDogrula(hizmetEslemesi) {
  assert.equal(typeof hizmetEslemesi, "object");
  assert.notEqual(hizmetEslemesi, null);
  const gercekAnahtarlar = Object.keys(hizmetEslemesi).filter((k) => k !== "_not").sort();
  const beklenenAnahtarlar = Object.keys(BEKLENEN_KOTA_HIZMET_ESLEMESI).sort();
  assert.deepEqual(gercekAnahtarlar, beklenenAnahtarlar, "11 hizmet anahtarı eksiksiz ve fazla anahtarsız eşleşmeli");

  const hedefler = [];
  for (const [anahtar, beklenen] of Object.entries(BEKLENEN_KOTA_HIZMET_ESLEMESI)) {
    const kayit = hizmetEslemesi[anahtar];
    assert.ok(kayit && typeof kayit === "object", `Hizmet kaydı eksik: ${anahtar}`);
    assert.equal(kayit.kota, beklenen.kota, `${anahtar}.kota eşleşmiyor`);
    assert.equal(kayit.parametre, beklenen.parametre, `${anahtar}.parametre eşleşmiyor`);
    assert.equal(kayit.kotaParametresiz, beklenen.kotaParametresiz, `${anahtar}.kotaParametresiz eşleşmiyor`);
    hedefler.push(kayit.kota);
    if (kayit.kotaParametresiz !== undefined) hedefler.push(kayit.kotaParametresiz);
  }
  assert.equal(hedefler.length, 13, "Toplam 13 Quota/My eşlemesi doğrulanmalı");
  assert.equal(new Set(hedefler).size, 13, "Quota/My eşlemeleri mükerrer olamaz");
}

test("Madde 01 (D32/ROACH-02): kaldırılan yurt dışı belgeleri ve veri yolları diskte ve Git indeksinde bulunmaz", () => {
  yasakliYollariDenetle();
});

test("Madde 01 (ROACH-02 negatif): sparse-checkout altında gizli kalan takip edilen yasaklı yollar, alt dosyalar, workflow ve Git hataları yakalanır", () => {
  const geciciKok = fs.mkdtempSync(path.join(os.tmpdir(), "ezan-r02-"));
  const kaynakDepo = path.join(geciciKok, "kaynak");
  const seyrekKopya = path.join(geciciKok, "seyrek");
  const gitOlmayan = path.join(geciciKok, "git-yok");
  try {
    fs.mkdirSync(kaynakDepo, { recursive: true });
    fs.mkdirSync(gitOlmayan, { recursive: true });

    // A + F + G: Temiz Türkiye sentetik deposu (hukuki dosya olmadan) geçmeli
    gitCalistir("git", kaynakDepo, ["init", "-b", "main"]);
    fs.mkdirSync(path.join(kaynakDepo, "docs", "v1", "vakitler"), { recursive: true });
    fs.writeFileSync(path.join(kaynakDepo, "docs", "v1", "vakitler", "9676.json"), "{}\n", "utf8");
    gitCalistir("git", kaynakDepo, ["add", "-A"]);
    gitCalistir("git", kaynakDepo, ["-c", "user.name=Test", "-c", "user.email=test@local", "commit", "-m", "temiz-tr"]);
    yasakliYollariDenetle({ kok: kaynakDepo });

    // E: Git deposu olmayan klasör ve geçersiz git ikilisi fail-closed reddedilmeli
    assert.throws(() => yasakliYollariDenetle({ kok: gitOlmayan }), /not a git repository|Git/i);
    assert.throws(() => yasakliYollariDenetle({ kok: kaynakDepo, gitBin: "olmayan-git-ikilisi-ezan-test" }));

    // D: Eski yurt dışı workflow geri eklenirse (diskte veya takip edilen) başarısız olmalı
    const wfYol = path.join(kaynakDepo, ".github", "workflows", "yurtdisi-vakitler.yml");
    fs.mkdirSync(path.dirname(wfYol), { recursive: true });
    fs.writeFileSync(wfYol, "name: sentetik\n", "utf8");
    assert.throws(() => yasakliYollariDenetle({ kok: kaynakDepo }), /disk:\.github\/workflows\/yurtdisi-vakitler\.yml/);
    fs.unlinkSync(wfYol);

    // B + C: Yasaklı belge ve docs/v1/yurtdisi alt dosyası Git'te takip ediliyor ama sparse-checkout'ta gizli
    fs.writeFileSync(path.join(kaynakDepo, "docs", "yurtdisi-faz1b-RAPOR.md"), "sentetik\n", "utf8");
    fs.mkdirSync(path.join(kaynakDepo, "docs", "v1", "yurtdisi"), { recursive: true });
    fs.writeFileSync(path.join(kaynakDepo, "docs", "v1", "yurtdisi", "sentetik.json"), "{}\n", "utf8");
    gitCalistir("git", kaynakDepo, ["add", "-A"]);
    gitCalistir("git", kaynakDepo, ["-c", "user.name=Test", "-c", "user.email=test@local", "commit", "-m", "yasakli-ekle"]);

    // Henüz commit edilmemiş çalışma ağacı silmesi (git apply sonrası durum) yanlış hata vermemeli
    fs.unlinkSync(path.join(kaynakDepo, "docs", "yurtdisi-faz1b-RAPOR.md"));
    fs.unlinkSync(path.join(kaynakDepo, "docs", "v1", "yurtdisi", "sentetik.json"));
    fs.rmdirSync(path.join(kaynakDepo, "docs", "v1", "yurtdisi"));
    yasakliYollariDenetle({ kok: kaynakDepo });

    // Sparse-checkout klonu: yalnızca /docs/v1/vakitler/ diskte, yasaklı yollar diskte YOK ama Git indeksinde 'S'
    execFileSync("git", ["-c", "core.autocrlf=false", "clone", "--no-checkout", "--local", kaynakDepo, seyrekKopya], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GIT_ALLOW_PROTOCOL: "file" },
    });
    gitCalistir("git", seyrekKopya, ["sparse-checkout", "init", "--no-cone"]);
    gitCalistir("git", seyrekKopya, ["sparse-checkout", "set", "--no-cone", "/docs/v1/vakitler/"]);
    gitCalistir("git", seyrekKopya, ["checkout", "main"]);

    assert.equal(fs.existsSync(path.join(seyrekKopya, "docs", "yurtdisi-faz1b-RAPOR.md")), false);
    assert.equal(fs.existsSync(path.join(seyrekKopya, "docs", "v1", "yurtdisi")), false);
    assert.throws(
      () => yasakliYollariDenetle({ kok: seyrekKopya }),
      (err) =>
        /git\(S\):docs\/yurtdisi-faz1b-RAPOR\.md/.test(err.message) &&
        /git\(S\):docs\/v1\/yurtdisi\/sentetik\.json/.test(err.message),
      "Sparse-checkout altında gizli kalan takip edilen yasaklı yollar yakalanmalı"
    );
  } finally {
    fs.rmSync(geciciKok, { recursive: true, force: true });
  }
});

test("Madde 01 (D32/ROACH-03): awqat-sozlesme.json ölü toplu yurt dışı uçlarını taşımaz; Türkiye uçları ve 13/13 Quota/My eşlemesi eksiksiz doğrulanır", () => {
  const soz = JSON.parse(fs.readFileSync("config/awqat-sozlesme.json", "utf8"));
  assert.equal("tumEyaletler" in soz.uclar, false, "uclar.tumEyaletler kaldırılmış olmalı");
  assert.equal("tumSehirler" in soz.uclar, false, "uclar.tumSehirler kaldırılmış olmalı");
  for (const uc of ["ulkeler", "iller", "ilceler", "aylik", "aralik", "gunlukVakit", "kotaTum"]) {
    assert.ok(soz.uclar[uc]?.yol, `Türkiye için gerekli uç korunmalı: ${uc}`);
  }
  kotaEslemeleriniDogrula(soz.kota.hizmetEslemesi);

  // Negatif tablo testi: 13 eşlemenin her birinin silinmesi veya bozulması yakalanmalı
  for (const [anahtar, beklenen] of Object.entries(BEKLENEN_KOTA_HIZMET_ESLEMESI)) {
    const eksik = structuredClone(soz.kota.hizmetEslemesi);
    delete eksik[anahtar];
    assert.throws(() => kotaEslemeleriniDogrula(eksik), `Eksik hizmet yakalanmalı: ${anahtar}`);

    const bozuk = structuredClone(soz.kota.hizmetEslemesi);
    bozuk[anahtar].kota = "Bozuk/Hedef";
    assert.throws(() => kotaEslemeleriniDogrula(bozuk), `Yanlış eşleme yakalanmalı: ${anahtar}`);

    if (beklenen.kotaParametresiz !== undefined) {
      const eksikParametresiz = structuredClone(soz.kota.hizmetEslemesi);
      delete eksikParametresiz[anahtar].kotaParametresiz;
      assert.throws(() => kotaEslemeleriniDogrula(eksikParametresiz), `Eksik parametresiz eşleme yakalanmalı: ${anahtar}`);

      const bozukParametresiz = structuredClone(soz.kota.hizmetEslemesi);
      bozukParametresiz[anahtar].kotaParametresiz = "Place/Yanlis";
      assert.throws(() => kotaEslemeleriniDogrula(bozukParametresiz), `Yanlış parametresiz eşleme yakalanmalı: ${anahtar}`);
    }
    if (beklenen.parametre !== undefined) {
      const bozukParam = structuredClone(soz.kota.hizmetEslemesi);
      bozukParam[anahtar].parametre = "yanlisId";
      assert.throws(() => kotaEslemeleriniDogrula(bozukParam), `Yanlış parametre türü yakalanmalı: ${anahtar}`);
    }
  }
});

test("Madde 01 (D32/ROACH-01/ROACH-05): publish-data.sh, AUTOMATIONS.md, offline-tests.yml sparse-checkout/paths ve 5 gerçek workflow korunur", () => {
  const pub = fs.readFileSync("scripts/publish-data.sh", "utf8");
  assert.doesNotMatch(pub, /vakitler-ya|vakitler-anlam|yurtdisi/i);
  const auto = fs.readFileSync("AUTOMATIONS.md", "utf8");
  assert.doesNotMatch(auto, /3\.688 bekleyen|04:47 yurt dışı|vakitler-ya|vakitler-anlam/);
  assert.match(auto, /yalnızca Türkiye kapsamındadır/);

  const wfs = fs.readdirSync(path.join(".github", "workflows")).filter((f) => f.endsWith(".yml")).sort();
  assert.deepEqual(wfs, ["guncelle-aylik.yml", "guncelle.yml", "gunluk.yml", "kota-oku.yml", "offline-tests.yml"]);

  const ci = fs.readFileSync(".github/workflows/offline-tests.yml", "utf8");
  assert.match(ci, /^\s*\/AUTOMATIONS\.md\s*$/m, "offline-tests.yml sparse-checkout içinde /AUTOMATIONS.md bulunmalı");
  assert.match(ci, /^\s*!\/test\/gizlilik\.test\.mjs\s*$/m, "offline-tests.yml hukuki test hariç tutmayı korumalı");
  for (const yol of [
    "AUTOMATIONS.md",
    "docs/yurtdisi-faz1b-RAPOR.md",
    "docs/YURTDISI-SOZLESME.md",
    "docs/v1/yurtdisi/**",
    "docs/v1/vakitler-ya/**",
    "docs/v1/vakitler-anlam/**",
  ]) {
    assert.ok(ci.includes(`'${yol}'`), `offline-tests.yml paths filtresi ${yol} içermeli`);
  }
  assert.doesNotMatch(ci, /'docs\/\*\*'|"docs\/\*\*"/, "Genel docs/** tetikleyicisi eklenmemeli");
});

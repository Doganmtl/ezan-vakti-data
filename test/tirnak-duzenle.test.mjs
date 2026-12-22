import "./yardimci/ag-koruma.mjs";
// Ortak tırnak kuralı: test/tirnak_vektorleri.json (Android/iOS ile aynı vektörler) + yayımlanan docs/v1/gunluk.json denetimi.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { disTirnakSoy, kartTirnagi, dengeliMi, tirnakHatasi } from "../scripts/resmi/tirnak-duzenle.mjs";
import { metinBicimle, gunlukTirnaklariniSoy } from "../scripts/gunluk.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const oku = async (p) => JSON.parse(await fs.readFile(path.join(root, p), "utf8"));
const { vakalar } = await oku("test/tirnak_vektorleri.json");

test("tirnak_vektorleri.json: en az 20 vaka, adlar benzersiz", () => {
  assert.ok(vakalar.length >= 20);
  assert.equal(new Set(vakalar.map((v) => v.ad)).size, vakalar.length);
});

for (const v of vakalar) {
  test(`vektör: ${v.ad}`, () => {
    assert.equal(disTirnakSoy(v.girdi), v.dis, "disTirnakSoy");
    assert.equal(kartTirnagi(v.girdi), v.kart, "kartTirnagi");
    // Değişmezler: soyma idempotent, kart soyulmuş metinle aynı, kelime ve kesmeler korunur.
    assert.equal(disTirnakSoy(v.dis), v.dis, "idempotent");
    assert.equal(kartTirnagi(v.dis), v.kart, "kart soyulmuş girdide aynı");
    assert.equal(disTirnakSoy(v.kart), v.dis, "kart → dis geri döner");
    const harfler = (s) => s.replace(/["“”«»‘\s]/g, "").replace(/’$/, "");
    assert.equal(harfler(v.dis), harfler(v.girdi).replace(/^’/, ""), "yalnız tırnak/boşluk değişir");
  });
}

test("dengeliMi: iç içe kıvrık, düz çift sayısı, köşeli; ‘ ’ ' sayılmaz", () => {
  assert.equal(dengeliMi("“a “b” c”"), true);
  assert.equal(dengeliMi("a” “b"), false);
  assert.equal(dengeliMi("\"a\" \"b\""), true);
  assert.equal(dengeliMi("\"a"), false);
  assert.equal(dengeliMi("«a»"), true);
  assert.equal(dengeliMi("Allah’ın ‘a Mü'min"), true);
});

test("tirnakHatasi: yayın kuralı", () => {
  assert.equal(tirnakHatasi("Dua ibadetin özüdür."), null);
  assert.equal(tirnakHatasi("Yûsuf şöyle dedi: “Bugün…”"), null);
  assert.match(tirnakHatasi("“Dua ibadetin özüdür.”"), /dış veya yetim/);
  assert.match(tirnakHatasi("\"Kur’an’ı eyle Allah’ım."), /dış veya yetim/);
  assert.match(tirnakHatasi("Ona “Gel dedi."), /dengesiz/);
  assert.equal(tirnakHatasi(undefined), "metin değil");
});

test("metinBicimle: kaynak tırnaklarını soyar, kesik metni işaretler, dengesizi reddeder", () => {
  assert.equal(metinBicimle("  \"Kirlerimizden arındır,   bizi Allah’ım.\" ", "dua"), "Kirlerimizden arındır, bizi Allah’ım.");
  assert.equal(metinBicimle("“Mü’min ülfet eden kişidir.”", "hadis"), "Mü’min ülfet eden kişidir.");
  const uzun = "\"" + "Allah’ım bize merhamet eyle ve ".repeat(9) + "bizi";
  const k = metinBicimle(uzun, "dua");
  assert.ok(k.endsWith("bizi…") && !/^["“]/.test(k) && tirnakHatasi(k) === null, k);
  // 18 Aralık canlı logunda görülen çift açılış; devamı sentetik, kelimeler aynen kalmalı.
  const dua = "Allah'ım! Örnek test metni.";
  for (const ham of ['""' + dua, '""' + dua + '"', '""' + dua + '”']) {
    assert.equal(metinBicimle(ham, "dua"), dua);
    assert.equal(tirnakHatasi(ham), "dış veya yetim tırnak");
    assert.equal(tirnakHatasi(metinBicimle(ham, "dua")), null);
  }
  assert.throws(() => metinBicimle('""Ona “Gel dedi ve gitti.', "dua"), /dengesiz tırnak/);
  assert.throws(() => metinBicimle("Ona “Gel dedi ve gitti, dönmedi.", "ayet"), /dengesiz tırnak/);
  assert.throws(() => metinBicimle("\"\"", "ayet"), /boş ya da eksik/);
});

test("gunlukTirnaklariniSoy: yalnız ayet/hadis/dua .m değişir; k, ar, t, g korunur", () => {
  const g = [{ t: "2026-12-02", g: 336, ayet: { m: "\"A metni burada.\"", k: "(Tâ-Hâ, 20/132)", ar: "ع" }, hadis: { m: "“H”", k: "(Müslim, “İman”, 1)" }, dua: { m: "D", k: "" } }, { t: "2026-11-26" }];
  const s = gunlukTirnaklariniSoy(g);
  assert.deepEqual(s, [{ t: "2026-12-02", g: 336, ayet: { m: "A metni burada.", k: "(Tâ-Hâ, 20/132)", ar: "ع" }, hadis: { m: "H", k: "(Müslim, “İman”, 1)" }, dua: { m: "D", k: "" } }, { t: "2026-11-26" }]);
  assert.equal(g[0].ayet.m, "\"A metni burada.\"", "girdi değişmez");
});

test("docs/v1/gunluk.json: tüm ayet/hadis/dua metinleri dış/yetim tırnaksız ve dengeli", async () => {
  const d = await oku("docs/v1/gunluk.json");
  let n = 0;
  for (const g of d.gunler) for (const tur of ["ayet", "hadis", "dua"]) {
    if (!g[tur]) continue;
    n++;
    assert.equal(tirnakHatasi(g[tur].m), null, `${g.t} ${tur}: ${g[tur].m.slice(0, 60)}`);
  }
  assert.ok(n > 0);
});

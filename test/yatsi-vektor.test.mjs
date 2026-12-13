import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { vektorUret, yerelAnlik } from "../scripts/resmi/yatsi-vektor.mjs";

const dosya = JSON.parse(fs.readFileSync(new URL("./vektorler/yatsi-gece-gecisi.json", import.meta.url), "utf8"));
test("ortak Yol A vektörleri: sunucu kuralı vektör beklentileriyle aynı; dosya sunucudan üretilenle birebir (mobil aynı dosyayı kullanır)", () => {
  const u = vektorUret();
  for (const k of u.kural) assert.equal(k.uretilen, k.beklenen, k.not);
  assert.deepEqual(dosya, u);
});
test("DST: boşluk ileri, çakışma ilk ofset; geçiş gecesi 00:04 gün öğle ofsetiyle DEĞİL saat dilimi kuralıyla hesaplanır", () => {
  const ms = (iso) => Date.parse(iso);
  assert.equal(yerelAnlik("America/Havana", Date.UTC(2027, 2, 14, 0, 4)), ms("2027-03-14T05:04:00Z")); // var olmayan 00:04 → 01:04 CDT
  assert.equal(yerelAnlik("Europe/Madrid", Date.UTC(2027, 9, 31, 0, 4)), ms("2027-10-30T22:04:00Z")); // geçiş gecesi hâlâ +2 (gün öğle ofseti +1 olurdu)
  assert.equal(yerelAnlik("Europe/Madrid", Date.UTC(2027, 9, 31, 2, 30)), ms("2027-10-31T00:30:00Z")); // çakışma: ilk (yaz) ofset
});

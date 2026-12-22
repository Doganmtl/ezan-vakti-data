import "./yardimci/ag-koruma.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ozet, markdown } from "../scripts/resmi/operasyon-raporu.mjs";

async function kur(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "operasyon-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const defter = path.join(dir, "defter.json");
  await fs.writeFile(defter, JSON.stringify({ surum: 1, gun: "2026-11-29", toplam: 132 }));
  await fs.writeFile(path.join(dir, "meta.json"), JSON.stringify({ uc: "Monthly", durum: { basarili: 869, planliBekleyen: [] }, monthlyDogrulama: { durum: { basarili: 30, planliBekleyen: [31, 32] } } }));
  return { v1: dir, defter, tablo: path.join(dir, "yok.json") };
}

test("report CLI defaults to no shared cap; yok survives JSON and Markdown without NaN/null", async (t) => {
  const s = await kur(t);
  const script = fileURLToPath(new URL("../scripts/resmi/operasyon-raporu.mjs", import.meta.url));
  for (const deger of [undefined, "yok"]) {
    const env = { ...process.env }; delete env.GUNLUK_ISTEK_TAVANI;
    if (deger) env.GUNLUK_ISTEK_TAVANI = deger;
    const cikti = execFileSync(process.execPath, [script, s.v1, s.defter], { encoding: "utf8", env });
    const r = JSON.parse(cikti.split("OPERASYON_OZET ")[1]);
    assert.equal(r.istek.bugun, 132); assert.equal(r.istek.tavan, "yok"); assert.equal(r.istek.kalan, "yok");
    assert.match(cikti, /132 \/ yok \/ yok/); assert.doesNotMatch(cikti, /NaN/);
    assert.equal(r.calisma.basarili, 30); assert.equal(r.calisma.planliBekleyen, 2);
  }
});

test("numeric operational caps still report remaining and exhausted counts", async (t) => {
  const s = await kur(t);
  for (const [tavan, kalan] of [[150, 18], [100, 0]]) {
    const r = await ozet({ ...s, tavan });
    assert.equal(r.istek.kalan, kalan); assert.equal(r.istek.tavan, tavan);
    assert.match(markdown(r), new RegExp(`132 / ${tavan} / ${kalan}`));
  }
});

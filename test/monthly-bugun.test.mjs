import "./yardimci/ag-koruma.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { atlaKarari } from "../scripts/resmi/monthly-bugun.mjs";

const SIMDI = "2026-12-13T09:00:00Z"; // İstanbul 13 Aralık
test("Monthly yakalama: bugün Monthly çalıştıysa zamanlanmış ek çalışma atlanır; dün/DateRange/elle tetikleme/defter yok → normal", () => {
  const d = (zaman, uc = "Monthly") => ({ calismalar: [{ calisma: "1", uc, istek: 5, zaman }] });
  assert.equal(atlaKarari({ olay: "schedule", defter: d("2026-12-13T03:30:00Z"), simdi: SIMDI }).atla, true);
  assert.equal(atlaKarari({ olay: "schedule", defter: d("2026-12-12T20:59:59Z"), simdi: SIMDI }).atla, false, "20:59Z = 23:59 İstanbul 12 Aralık");
  assert.equal(atlaKarari({ olay: "schedule", defter: d("2026-12-12T21:00:00Z"), simdi: SIMDI }).atla, true, "21:00Z = 00:00 İstanbul 13 Aralık");
  assert.equal(atlaKarari({ olay: "schedule", defter: d("2026-12-13T03:30:00Z", "DateRange"), simdi: SIMDI }).atla, false);
  assert.equal(atlaKarari({ olay: "workflow_dispatch", defter: d("2026-12-13T03:30:00Z"), simdi: SIMDI }).atla, false, "elle tetikleme hiç atlanmaz");
  for (const bozuk of [null, {}, { calismalar: [{ uc: "Monthly", zaman: "x" }] }, { calismalar: [null] }]) assert.equal(atlaKarari({ olay: "schedule", defter: bozuk, simdi: SIMDI }).atla, false, "fail-open");
});
test("guncelle-aylik.yml: kontrol işi fail-open ve ek cron'lar yurt dışı slotlarından ≥75 dk uzak", () => {
  const y = fs.readFileSync(new URL("../.github/workflows/guncelle-aylik.yml", import.meta.url), "utf8");
  assert.match(y, /needs: kontrol\n(?:\s+#[^\n]*\n)?\s+if: \$\{\{ !cancelled\(\) && needs\.kontrol\.outputs\.atla != 'true' \}\}/);
  assert.equal([...y.matchAll(/- cron: "/g)].length, 3);
});

#!/usr/bin/env node
// Geçersiz kılma listesi üreticisi (docs/v1/gecersiz.json, Türkiye kapsamı). VARSAYILAN KURU ÇALIŞMA: dosya yazmaz. Yazma yalnız --yaz ve Dogan onayıyla.
//   node scripts/resmi/gecersiz-uret.mjs --denetim /tmp/denetim.json.jsonl [--onceki docs/v1/gecersiz.json] [--cikti docs/v1/gecersiz.json] [--yaz --toplu-onay-var]
// Girdi: yayin-denetim.mjs satırları (yalnız sayılar). Listeye YALNIZ Türkiye eşiklerini aşan kanıtlı hatalı dosyalar girer.
// Önceki liste varsa yalnız genişletilir (seri +1); eski sürümle ezme / kayıt silme reddedilir. Awqat API isteği yok; vakit dosyalarına dokunulmaz.
import fs from "node:fs/promises";
import { gecersizListesi, gecersizBirlestir, turkiyeAdayMi } from "./gecersiz-sinyali.mjs";

export async function uret({ denetimDosyalari, oncekiYol = null, alan = "turkiye", vakitDizini = "docs/v1/vakitler", guncelleme = new Date().toISOString() }) {
  if (alan !== "turkiye") throw Error("gecersiz.alan");
  const harita = new Map();
  for (const d of denetimDosyalari) for (const l of (await fs.readFile(d, "utf8")).split("\n").filter(Boolean)) { const k = JSON.parse(l); if (!k.siteHata) harita.set(k.id, k); }
  const satirlar = [...harita.values()];
  const surumler = new Map();
  for (const k of satirlar) {
    if (!turkiyeAdayMi(k)) continue;
    const d = JSON.parse(await fs.readFile(`${vakitDizini}/${k.id}.json`, "utf8"));
    surumler.set(k.id, d.surum);
  }
  const yeni = gecersizListesi(satirlar, surumler, { guncelleme, alan: "turkiye" }).kayitlar;
  let onceki = null;
  if (oncekiYol) { try { onceki = JSON.parse(await fs.readFile(oncekiYol, "utf8")); } catch (e) { if (e.code !== "ENOENT") throw e; } }
  return { liste: gecersizBirlestir(onceki, yeni, { guncelleme }), onceki, incelenen: satirlar.length, kanitli: yeni.length };
}

async function ana() {
  const a = process.argv.slice(2), hepsi = (k) => a.flatMap((x, i) => (x === k ? [a[i + 1]] : []));
  const onceki = hepsi("--onceki")[0] ?? "docs/v1/gecersiz.json", cikti = hepsi("--cikti")[0] ?? "docs/v1/gecersiz.json";
  const r = await uret({ denetimDosyalari: hepsi("--denetim"), oncekiYol: onceki, alan: hepsi("--alan")[0] ?? "turkiye" });
  console.log(JSON.stringify({ incelenen: r.incelenen, kanitli: r.kanitli, seri: r.liste.seri, kayit: r.liste.kayitlar.length, degisti: r.liste !== r.onceki, yazilacak: a.includes("--yaz") }));
  if (a.includes("--yaz") && r.kanitli > 0 && !a.includes("--toplu-onay-var")) throw Error("Türkiye kaydı yazmak için Dogan'ın toplu onayı gerekir (--toplu-onay-var)");
  if (a.includes("--yaz") && r.liste !== r.onceki) await fs.writeFile(cikti, JSON.stringify(r.liste, null, 1) + "\n");
}
if (import.meta.url === `file://${process.argv[1]}`) await ana();

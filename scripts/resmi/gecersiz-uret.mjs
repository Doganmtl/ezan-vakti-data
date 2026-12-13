#!/usr/bin/env node
// Geçersiz kılma listesi üreticisi (docs/v1/gecersiz.json). VARSAYILAN KURU ÇALIŞMA: dosya yazmaz. Yazma yalnız --yaz ile ve Dogan onayından sonra.
//   node scripts/resmi/gecersiz-uret.mjs --denetim /tmp/denetim28.json.jsonl [--denetim ...] [--onceki docs/v1/gecersiz.json] [--cikti docs/v1/gecersiz.json] [--yaz]
// Girdi: yayin-denetim.mjs satırları (yalnız sayılar). Listeye YALNIZ sitede bulunan günde yayındaki değeri uyuşmayan (kanıtlı hatalı) dosyalar girer.
// Önceki liste varsa yalnız genişletilir (seri +1); eski sürümle ezme / kayıt silme reddedilir. Awqat API isteği yok; vakit dosyalarına dokunulmaz.
import fs from "node:fs/promises";
import { gecersizListesi, gecersizBirlestir, turkiyeAdayMi } from "./gecersiz-sinyali.mjs";

export async function uret({ denetimDosyalari, oncekiYol = null, alan = "yurtdisi", vakitDizini = alan === "turkiye" ? "docs/v1/vakitler" : "docs/v1/yurtdisi/vakitler", guncelleme = new Date().toISOString() }) {
  const harita = new Map(); // aynı kimlik birden çok dosyada olabilir: sonuncusu geçerli
  for (const d of denetimDosyalari) for (const l of (await fs.readFile(d, "utf8")).split("\n").filter(Boolean)) { const k = JSON.parse(l); if (!k.siteHata) harita.set(k.id, k); }
  const satirlar = [...harita.values()];
  const surumler = new Map();
  for (const k of satirlar) {
    if (alan === "turkiye" ? !turkiyeAdayMi(k) : !(k.yayinFarkli > 0)) continue;
    const d = JSON.parse(await fs.readFile(`${vakitDizini}/${k.id}.json`, "utf8")); // katalogda olmayan kimlik burada hata verir (yanlış konum riski)
    surumler.set(k.id, d.surum);
  }
  const yeni = gecersizListesi(satirlar, surumler, { guncelleme, alan }).kayitlar;
  let onceki = null;
  if (oncekiYol) { try { onceki = JSON.parse(await fs.readFile(oncekiYol, "utf8")); } catch (e) { if (e.code !== "ENOENT") throw e; } }
  return { liste: gecersizBirlestir(onceki, yeni, { guncelleme }), onceki, incelenen: satirlar.length, kanitli: yeni.length };
}

async function ana() {
  const a = process.argv.slice(2), hepsi = (k) => a.flatMap((x, i) => (x === k ? [a[i + 1]] : []));
  const onceki = hepsi("--onceki")[0] ?? "docs/v1/gecersiz.json", cikti = hepsi("--cikti")[0] ?? "docs/v1/gecersiz.json";
  const r = await uret({ denetimDosyalari: hepsi("--denetim"), oncekiYol: onceki, alan: hepsi("--alan")[0] ?? "yurtdisi" });
  console.log(JSON.stringify({ incelenen: r.incelenen, kanitli: r.kanitli, seri: r.liste.seri, kayit: r.liste.kayitlar.length, degisti: r.liste !== r.onceki, yazilacak: a.includes("--yaz") }));
  if (a.includes("--yaz") && r.kanitli > 0 && hepsi("--alan")[0] === "turkiye" && !a.includes("--toplu-onay-var")) throw Error("Türkiye kaydı yazmak için Dogan'ın toplu onayı gerekir (--toplu-onay-var)");
  if (a.includes("--yaz") && r.liste !== r.onceki) await fs.writeFile(cikti, JSON.stringify(r.liste, null, 1) + "\n");
}
if (import.meta.url === `file://${process.argv[1]}`) await ana();

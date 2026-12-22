#!/usr/bin/env node
// D30 Türkiye yayın denetimi (SALT OKUNUR): yayındaki Türkiye vakit dosyaları ile Diyanet SİTESİ arasındaki farkı sayılarla çıkarır.
// Dosyaya/depoya HİÇBİR saat değeri yazılmaz (D11), site değerleri yalnız bellekte tutulur, hiçbir dosya değiştirilmez, Awqat API isteği YOKTUR.
//   node scripts/resmi/yayin-denetim.mjs [--site] [--cikti dosya.json] [--en-cok N] [--ids ids.json]
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { siteKapisiKur } from "./site-sagiama.mjs";
import { isoTarih } from "../v1-dogrulama.mjs";

const dk = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const isoGun = (t) => isoTarih(t);

/** Türkiye: yayındaki her gün sitedeki aynı tarih/vakitle birebir karşılaştırılır (yalnız sayılar; dönüşüm/ham türetme yok).
 *  Gün farkı = o günün altı vaktindeki en büyük mutlak dakika farkı: bir=1 dk, buyuk>1 dk, ciddi>=60 dk (Dogan 13 Ara 19:31). */
export function turkiyeSiteKarsilastir(dosya, tablo) {
  const s = { kapsam: 0, kapsamDisi: 0, yayinEsit: 0, yayinFarkli: 0, bir: 0, buyuk: 0, ciddi: 0 };
  for (const g of dosya.gunler) {
    const sat = tablo.get(isoGun(g.t));
    if (!sat) { s.kapsamDisi++; continue; }
    s.kapsam++;
    const fark = Math.max(...g.v.map((x, j) => Math.abs(dk(x) - sat[j])));
    if (fark === 0) { s.yayinEsit++; continue; }
    s.yayinFarkli++;
    if (fark === 1) s.bir++; else { s.buyuk++; if (fark >= 60) s.ciddi++; }
  }
  return s;
}

async function ana() {
  const a = process.argv.slice(2), al = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
  const cikti = al("--cikti"), enCok = Number(al("--en-cok") ?? Infinity), idDosyasi = al("--ids"), site = a.includes("--site");
  const idSet = idDosyasi ? new Set(JSON.parse(await fs.readFile(idDosyasi, "utf8")).map(Number)) : null;
  const dizin = "docs/v1/vakitler";
  let kapi = null;
  if (site) {
    const taban = process.env.SITE_TABAN && /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.SITE_TABAN) ? process.env.SITE_TABAN : undefined;
    if (!taban && process.env.ALLOW_LIVE_SITE !== "evet") {
      console.error("Canlı Diyanet sitesi taraması kapalı: ALLOW_LIVE_SITE=evet veya yerel SITE_TABAN gerekir.");
      process.exit(2);
    }
    kapi = siteKapisiKur({ taban, ayar: { sayfaSiniri: 1000 } });
  }
  const sonuc = [], sayim = { turkiye: 0 };
  const jsonl = cikti ? `${cikti}.jsonl` : null, yapilan = new Set();
  if (jsonl && a.includes("--devam")) { try { for (const l of (await fs.readFile(jsonl, "utf8")).split("\n").filter(Boolean)) { const k = JSON.parse(l); yapilan.add(k.id); sonuc.push(k); } } catch { /* yeni başla */ } }
  for (const f of (await fs.readdir(dizin)).sort()) {
    if (sonuc.length >= enCok) break;
    const id = Number(f.replace(".json", ""));
    if (idSet && !idSet.has(id)) continue;
    const dosya = JSON.parse(await fs.readFile(path.join(dizin, f), "utf8"));
    sayim.turkiye++;
    if (yapilan.has(id)) continue;
    const k = { id, sinif: "turkiye", gun: dosya.gunler.length, son: dosya.gecerlilik?.son };
    if (kapi) { try { Object.assign(k, turkiyeSiteKarsilastir(dosya, (await kapi.oku(id)).tablo)); } catch (e) { k.siteHata = e.kod ?? "SITE_ERISIM"; } }
    sonuc.push(k);
    if (jsonl) await fs.appendFile(jsonl, JSON.stringify(k) + "\n");
  }
  const ozet = { sayim, incelenen: sonuc.length, siteIstek: kapi?.istatistik().istek ?? 0 };
  const cikis = JSON.stringify({ ozet, dosyalar: sonuc });
  if (cikti) await fs.writeFile(cikti, cikis); else console.log(cikis);
  console.log(JSON.stringify(ozet));
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await ana();

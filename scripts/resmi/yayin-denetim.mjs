#!/usr/bin/env node
// D29/D30 yayın denetimi (SALT OKUNUR): yayındaki yurt dışı vakit dosyalarında Diyanet'in ham değeri (türetilmiş), yayınlanan değer ve
// Diyanet SİTESİ arasındaki farkı sayılarla çıkarır. Dosyaya/depoya HİÇBİR saat değeri yazılmaz (D11), site değerleri yalnız bellekte tutulur,
// hiçbir dosya değiştirilmez, Awqat API isteği YOKTUR. Site okuması hız sınırlı (site-sagiama.mjs).
//   node scripts/resmi/yayin-denetim.mjs [--site] [--sinif donusumlu|sabit|hepsi] [--cikti dosya.json] [--en-cok N]
// Ham değer, dönüşümlü dosyada yayınlanan saatten kayıtlı gün ofseti farkı (o − hamOfset) çıkarılarak TÜRETİLİR (API'den yeniden çekilmez).
import fs from "node:fs/promises";
import path from "node:path";
import { siteKapisiKur, siteAyristir } from "./site-sagiama.mjs";
import { isoTarih } from "../v1-dogrulama.mjs";

const dk = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const isoGun = (t) => isoTarih(t);

/** Tek dosya: { sinif, gun, kaydirmaGun, hamTureti } (saat değeri yok). */
export function dosyaSiniflandir(dosya) {
  const hamAnahtar = Object.keys(dosya.kaynak?.ofset?.hamOfset ?? {});
  if (hamAnahtar.length !== 1) return { sinif: "belirsiz", sebep: "tek ham ofset kaydı yok" };
  const taban = Number(hamAnahtar[0]);
  const kaydirma = dosya.gunler.map((g) => (g.o ?? taban) - taban);
  const sifirdan = kaydirma.filter((k) => k !== 0).length;
  const anahtarlar = new Set(kaydirma.filter((k) => k !== 0));
  const sinif = sifirdan === 0 ? "ham-ayni" : sifirdan === dosya.gunler.length ? "sabit" : "donusumlu";
  return { sinif, gun: dosya.gunler.length, kaydirmaGun: sifirdan, yon: [...anahtarlar].join("/"), kaydirma, taban };
}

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

/** Siteyle karşılaştırma (yalnız sayılar). */
export function siteKarsilastir(dosya, siniflama, tablo) {
  const s = { kapsam: 0, kapsamDisi: 0, yayinEsit: 0, yayinFarkli: 0, hamEsit: 0, hamFarkli: 0 };
  dosya.gunler.forEach((g, i) => {
    const sat = tablo.get(isoGun(g.t));
    if (!sat) { s.kapsamDisi++; return; }
    s.kapsam++;
    const yay = g.v.map(dk), ham = yay.map((x) => x - siniflama.kaydirma[i]);
    if (yay.every((x, j) => x === sat[j])) s.yayinEsit++; else s.yayinFarkli++;
    if (ham.every((x, j) => x === sat[j])) s.hamEsit++; else s.hamFarkli++;
  });
  return s;
}

async function ana() {
  const a = process.argv.slice(2), al = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
  const sinifSec = al("--sinif") ?? "hepsi", cikti = al("--cikti"), enCok = Number(al("--en-cok") ?? Infinity), idDosyasi = al("--ids"), site = a.includes("--site");
  const idSet = idDosyasi ? new Set(JSON.parse(await fs.readFile(idDosyasi, "utf8")).map(Number)) : null;
  const turkiye = al("--alan") === "turkiye", dizin = turkiye ? "docs/v1/vakitler" : "docs/v1/yurtdisi/vakitler", kapi = site ? siteKapisiKur({ ayar: { sayfaSiniri: 2000 } }) : null; // denetim aracı: bir koşuda tüm 1372 dosya (üretim sınırı 800 değişmez)
  const sonuc = [], sayim = {};
  // Dayanıklılık: her dosya sonucu bir JSONL satırı olarak hemen eklenir; --devam ile daha önce yazılanlar atlanır.
  const jsonl = cikti ? `${cikti}.jsonl` : null, yapilan = new Set();
  if (jsonl && a.includes("--devam")) { try { for (const l of (await fs.readFile(jsonl, "utf8")).split("\n").filter(Boolean)) { const k = JSON.parse(l); yapilan.add(k.id); sonuc.push(k); } } catch { /* yeni başla */ } }
  for (const f of (await fs.readdir(dizin)).sort()) {
    if (sonuc.length >= enCok) break;
    const id = Number(f.replace(".json", ""));
    if (idSet && !idSet.has(id)) continue;
    const dosya = JSON.parse(await fs.readFile(path.join(dizin, f), "utf8"));
    const sn = turkiye ? { sinif: "turkiye", gun: dosya.gunler.length } : dosyaSiniflandir(dosya);
    sayim[sn.sinif] = (sayim[sn.sinif] ?? 0) + 1;
    if (!turkiye && sinifSec === "donusumlu" && !["donusumlu", "sabit"].includes(sn.sinif)) continue;
    if (!turkiye && sinifSec === "sabit" && sn.sinif !== "sabit") continue;
    if (yapilan.has(id)) continue;
    const k = { id, tz: dosya.kaynak?.ofset?.tz, sinif: sn.sinif, gun: sn.gun, kaydirmaGun: sn.kaydirmaGun, yon: sn.yon, son: dosya.gecerlilik?.son };
    if (kapi && turkiye) { try { Object.assign(k, turkiyeSiteKarsilastir(dosya, (await kapi.oku(id)).tablo)); } catch (e) { k.siteHata = e.kod ?? "SITE_ERISIM"; } }
    else if (kapi && sn.sinif !== "ham-ayni" && sn.sinif !== "belirsiz") {
      try { Object.assign(k, siteKarsilastir(dosya, sn, (await kapi.oku(id)).tablo)); } catch (e) { k.siteHata = e.kod ?? "SITE_ERISIM"; }
    }
    sonuc.push(k);
    if (jsonl) await fs.appendFile(jsonl, JSON.stringify(k) + "\n");
  }
  const ozet = { sayim, incelenen: sonuc.length, siteIstek: kapi?.istatistik().istek ?? 0 };
  const cikis = JSON.stringify({ ozet, dosyalar: sonuc });
  if (cikti) await fs.writeFile(cikti, cikis); else console.log(cikis);
  console.log(JSON.stringify(ozet));
}
if (import.meta.url === `file://${process.argv[1]}`) await ana();

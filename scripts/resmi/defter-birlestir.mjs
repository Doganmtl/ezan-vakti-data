// Eşzamanlı defter yazımı (AUT-004): kota/HTTP sayaçları KAYBEDİLMEZ, ÇOĞALTILMAZ, sessizce atılmaz. Üç yönlü (base/ours/remote) birleştirme.
//   node scripts/resmi/defter-birlestir.mjs <dosyaAdi> <base|-> <ours|-> <remote|-> <cikti>
// Çıkış 0: cikti yazıldı. Çıkış 1: güvenle birleştirilemedi (çağıran fail-closed: kota güvenilmez işareti, yeni istek yok).
import fs from "node:fs/promises";
import { realpathSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const sayacGecerli = (x) => x && typeof x === "object" && !Array.isArray(x) && Object.values(x).every((v) => Number.isSafeInteger(v) && v >= 0);

/** awqat.json: günlük HTTP defteri. Çalışma kimliğine göre birleşir (rezerv gerçekle değişir); toplam yeniden hesaplanır. */
export function awqatBirlestir(base, ours, remote) {
  for (const d of [ours, remote]) if (d?.surum !== 1 || !Array.isArray(d.calismalar) || typeof d.gun !== "string") throw new Error("awqat.json biçimi");
  const gun = ours.gun > remote.gun ? ours.gun : remote.gun;
  const m = new Map();
  for (const d of [remote, ours]) {
    if (d.gun !== gun) continue; // eski güne ait kayıtlar yeni günün toplamına girmez (defterOku da böyle davranır)
    for (const c of d.calismalar) {
      if (!Number.isSafeInteger(c?.istek) || c.istek < 0 || typeof c.calisma !== "string") throw new Error("awqat.json kaydı");
      const o = m.get(c.calisma);
      if (!o || (o.rezerv && !c.rezerv) || (!!o.rezerv === !!c.rezerv && c.istek > o.istek)) m.set(c.calisma, c);
    }
  }
  const calismalar = [...m.values()];
  return { surum: 1, gun, toplam: calismalar.reduce((a, c) => a + c.istek, 0), calismalar };
}

/** awqat-kota.json: sayaçlar için remote + (ours − base) farkı; dönem uyuşmuyorsa daha yeni dönem kazanır; rezervasyonlar birleşir. */
export function kotaBirlestir(base, ours, remote) {
  for (const d of [ours, remote]) if (d?.surum !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(d.gun ?? "") || !["gun", "ay", "yil"].every((k) => sayacGecerli(d.sayac?.[k]))) throw new Error("awqat-kota.json biçimi");
  const b = base && base.surum === 1 ? base : null;
  const donem = { gun: (d) => d.gun, ay: (d) => d.gun.slice(0, 7), yil: (d) => d.gun.slice(0, 4) };
  const sayac = {};
  for (const k of ["gun", "ay", "yil"]) {
    const dk = donem[k], ko = dk(ours), kr = dk(remote);
    if (ko !== kr) { sayac[k] = { ...(ko > kr ? ours : remote).sayac[k] }; continue; } // dönem değişmiş: yeni dönemin sayacı geçerli
    const kb = b ? dk(b) : null, bs = kb === ko && b ? b.sayac[k] : {}; // base başka dönemdeyse fark = ours'un tamamı
    const o = {};
    for (const key of new Set([...Object.keys(remote.sayac[k]), ...Object.keys(ours.sayac[k])])) {
      const fark = (ours.sayac[k][key] ?? 0) - (bs[key] ?? 0);
      if (fark < 0) throw new Error(`sayaç geriledi: ${k}/${key}`);
      o[key] = (remote.sayac[k][key] ?? 0) + fark;
    }
    sayac[k] = o;
  }
  const rez = new Map(); for (const r of [...(remote.rezervasyonlar ?? []), ...(ours.rezervasyonlar ?? [])]) rez.set(`${r.calisma}|${r.gun}`, r);
  const sonuc = { ...remote, ...ours, gun: ours.gun > remote.gun ? ours.gun : remote.gun, sayac };
  if (rez.size || ours.rezervasyonlar || remote.rezervasyonlar) sonuc.rezervasyonlar = [...rez.values()];
  return sonuc;
}

function monthlyTutulanBirlestir(ours, remote) {
  for (const d of [ours, remote]) if (d?.surum !== 1 || typeof d.ilceler !== "object" || !Array.isArray(d.olaylar)) throw new Error("monthly-tutulan.json biçimi");
  const ilceler = { ...remote.ilceler };
  for (const [id, v] of Object.entries(ours.ilceler)) { const r = ilceler[id]; ilceler[id] = !r || v.sonTespit >= r.sonTespit ? { ...v, sayi: Math.max(v.sayi ?? 1, r?.sayi ?? 0) } : r; }
  const m = new Map([...remote.olaylar, ...ours.olaylar].map((o) => [JSON.stringify(o), o]));
  return { surum: 1, ilceler, olaylar: [...m.values()].sort((a, b) => String(a.zaman).localeCompare(String(b.zaman))).slice(-300) };
}
function uyusmazlikBirlestir(ours, remote) {
  for (const d of [ours, remote]) if (d?.surum !== 1 || !Array.isArray(d.olaylar)) throw new Error("uyusmazlik.json biçimi");
  const m = new Map(remote.olaylar.map((o) => [o.id, o]));
  for (const o of ours.olaylar) { const r = m.get(o.id); if (!r || String(o.sonTespit) >= String(r.sonTespit)) m.set(o.id, o); }
  return { ...remote, ...ours, olaylar: [...m.values()] };
}

export function birlestir(ad, baseMetin, oursMetin, remoteMetin) {
  if (oursMetin === remoteMetin) return remoteMetin;
  if (baseMetin !== null && oursMetin === baseMetin) return remoteMetin;   // biz dokunmadık
  if (baseMetin !== null && remoteMetin === baseMetin) return oursMetin;   // uzak dokunmadı
  if (remoteMetin === null) return oursMetin;
  if (oursMetin === null) return remoteMetin;
  if (ad === "kota-durum.md") { const z = (t) => /Okuma: (\S+)/.exec(t)?.[1] ?? ""; return z(oursMetin) >= z(remoteMetin) ? oursMetin : remoteMetin; }
  const J = (t) => (t === null ? null : JSON.parse(t));
  const [b, o, r] = [J(baseMetin), J(oursMetin), J(remoteMetin)];
  const ser = (x) => JSON.stringify(x, null, 1) + "\n";
  switch (ad) {
    case "awqat.json": return ser(awqatBirlestir(b, o, r));
    case "awqat-kota.json": return ser(kotaBirlestir(b, o, r));
    case "monthly-tutulan.json": return ser(monthlyTutulanBirlestir(o, r));
    case "uyusmazlik.json": return ser(uyusmazlikBirlestir(o, r));
    case "kota-durum.json": return (o.okumaZamani ?? "") >= (r.okumaZamani ?? "") ? oursMetin : remoteMetin;
    default: throw new Error(`bilinmeyen defter dosyası: ${ad}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [ad, b, o, r, cikti] = process.argv.slice(2);
  const oku = async (f) => (f === "-" ? null : fs.readFile(f, "utf8").catch(() => null));
  try {
    const sonuc = birlestir(ad, await oku(b), await oku(o), await oku(r));
    if (sonuc === null) process.exit(0);
    await fs.writeFile(cikti, sonuc);
  } catch (e) { console.error(`defter birleştirme reddedildi (${ad}): ${e.message}`); process.exit(1); }
}

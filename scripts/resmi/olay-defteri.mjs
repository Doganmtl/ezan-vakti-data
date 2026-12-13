// Kalıcı olay defteri (kota-defteri dalında olaylar.json): okuma/doğrulama/göç, atomik yazım, eşzamanlı yazım birleştirme.
// Kurallar: bozuk / eksik (kurulum kaydı varken) / daha yeni şemalı defter ASLA sessizce sıfırlanmaz ve üzerine yazılmaz; çağıran
// "durum" alanına bakıp uyarı verir. Bu modülün hatası veri yayınını etkilemez (çağıran adım continue-on-error + çıkış 0).
import fs from "node:fs/promises";
import path from "node:path";
import { OLAY_SURUM, DURUM, defterBos, kapaliKonumlar, SINIR } from "./olay-yonetimi.mjs";

const unik = (a) => [...new Set(a)];
const sayi = (x) => Number.isSafeInteger(x);

function olayGecerli(o, id) {
  if (!o || typeof o !== "object" || o.id !== id) return "olay kimliği";
  for (const a of ["aile", "imza", "durum", "ilkGorulme", "sonGorulme"]) if (typeof o[a] !== "string") return `${a} alanı`;
  if (!Object.values(DURUM).includes(o.durum)) return "durum";
  if (!sayi(o.tekrar) || o.tekrar < 0) return "tekrar";
  for (const a of ["konumlar", "anahtarlar"]) if (!Array.isArray(o[a])) return a;
  return null;
}

/** Şema 1 (Paket 1 bellek biçimi) → 2. Kayıp yok: eksik alanlar türetilir. */
export function goc(d) {
  if (d?.surum === OLAY_SURUM) return d;
  if (d?.surum === 1 && d.olaylar && typeof d.olaylar === "object") {
    const olaylar = {};
    for (const [id, o] of Object.entries(d.olaylar)) {
      const kd = {}; for (const k of o.konumlar ?? []) kd[k] = { d: (o.cozulenKonumlar ?? (o.durum === DURUM.COZULDU ? o.konumlar : [])).includes(k) ? "kapali" : "acik", z: o.sonGorulme };
      olaylar[id] = { kokNeden: null, kanitlar: [], cozumGecmisi: [], kurtarmaDenemeleri: [], cozum: null, ...o, konumDurum: o.konumDurum ?? kd, cozulenKonumlar: o.cozulenKonumlar ?? kaliBos(o, kd) };
    }
    return { surum: OLAY_SURUM, olaylar };
  }
  return null;
}
const kaliBos = (o, kd) => kapaliKonumlar(o.konumlar ?? [], kd);

/**
 * Dönüş durumları: "yok" (dosya yok), "ok", "bozuk" (okunamadı/şema ihlali), "yeni-surum" (bu kod eski kalıyor).
 * yok + kurulumVar → "eksik" (silinmiş sayılır; sıfırlanmaz).
 */
export async function defterOku(dosya, { kurulumVar = false } = {}) {
  let ham;
  try { ham = await fs.readFile(dosya, "utf8"); }
  catch (e) { if (e.code === "ENOENT") return kurulumVar ? { durum: "eksik", sebep: "kurulum kaydı var ama olaylar.json yok" } : { durum: "yok", defter: defterBos() }; return { durum: "bozuk", sebep: `okunamadı (${e.code})` }; }
  let d; try { d = JSON.parse(ham); } catch { return { durum: "bozuk", sebep: "JSON ayrıştırılamadı" }; }
  if (sayi(d?.surum) && d.surum > OLAY_SURUM) return { durum: "yeni-surum", sebep: `şema ${d.surum} > ${OLAY_SURUM}` };
  const g = goc(d); if (!g) return { durum: "bozuk", sebep: "şema tanınmadı" };
  if (typeof g.olaylar !== "object" || Array.isArray(g.olaylar)) return { durum: "bozuk", sebep: "olaylar nesnesi yok" };
  for (const [id, o] of Object.entries(g.olaylar)) { const h = olayGecerli(o, id); if (h) return { durum: "bozuk", sebep: `olay ${id}: ${h}` }; }
  return { durum: "ok", defter: g, goc: d.surum !== OLAY_SURUM };
}

/** Atomik yazım (tmp + fsync + rename) ve geri okuma doğrulaması. Okunabilir olmayan sonuç bırakmaz. */
export async function defterYaz(dosya, defter) {
  if (defter?.surum !== OLAY_SURUM) throw new Error("yalnız güncel şema yazılır");
  const dir = path.dirname(dosya); await fs.mkdir(dir, { recursive: true });
  const tmp = `${dosya}.${process.pid}.tmp`, metin = JSON.stringify(defter, null, 1) + "\n";
  const fh = await fs.open(tmp, "w");
  try { await fh.writeFile(metin); await fh.sync(); } finally { await fh.close(); }
  await fs.rename(tmp, dosya);
  const geri = await defterOku(dosya);
  if (geri.durum !== "ok" || JSON.stringify(geri.defter) !== JSON.stringify(defter)) throw new Error("olay defteri geri okuma doğrulaması başarısız");
}

const enGec = (a, b) => (!a ? b : !b ? a : a.z > b.z ? a : b.z > a.z ? b : a.d === "acik" ? a : b); // eşitlikte "acik" kazanır
function olayBirlestir(a, b) {
  const konumlar = unik([...a.konumlar, ...b.konumlar]).sort((x, y) => x - y);
  const kd = {}; for (const k of konumlar) { const r = enGec(a.konumDurum?.[k], b.konumDurum?.[k]); if (r) kd[k] = r; }
  const fa = a.anahtarlar.filter((x) => !b.anahtarlar.includes(x)).length, fb = b.anahtarlar.filter((x) => !a.anahtarlar.includes(x)).length;
  const kapali = kapaliKonumlar(konumlar, kd), hepsi = konumlar.length > 0 && kapali.length === konumlar.length;
  const sticky = [a, b].some((o) => o.durum === DURUM.INSAN_KARARI);
  const ayniZaman = (x) => JSON.stringify(x);
  const birles = (xa = [], xb = [], sin) => { const m = new Map([...xa, ...xb].map((x) => [ayniZaman(x), x])); return [...m.values()].sort((p, q) => String(p.zaman).localeCompare(String(q.zaman))).slice(-sin); };
  const durum = sticky ? DURUM.INSAN_KARARI : hepsi ? DURUM.COZULDU : [a, b].some((o) => o.durum === DURUM.KONTROL_ALTINDA || o.durum === DURUM.COZULDU) ? DURUM.KONTROL_ALTINDA : DURUM.ACIK;
  const cozumGecmisi = birles(a.cozumGecmisi, b.cozumGecmisi, SINIR.cozumGecmisi), kanitlar = birles(a.kanitlar, b.kanitlar, SINIR.kanit);
  return { ...a, ...b, konumlar, konumDurum: kd, cozulenKonumlar: kapali, durum, tekrar: Math.max(a.tekrar, b.tekrar) + Math.min(fa, fb),
    ilkGorulme: a.ilkGorulme < b.ilkGorulme ? a.ilkGorulme : b.ilkGorulme, sonGorulme: a.sonGorulme > b.sonGorulme ? a.sonGorulme : b.sonGorulme,
    anahtarlar: unik([...a.anahtarlar, ...b.anahtarlar]).sort().slice(-SINIR.anahtar), cozumGecmisi, kanitlar, kapanisAnahtarlari: unik([...(a.kapanisAnahtarlari ?? []), ...(b.kapanisAnahtarlari ?? [])]).sort().slice(-SINIR.anahtar), kurtarmaDenemeleri: unik([...(a.kurtarmaDenemeleri ?? []), ...(b.kurtarmaDenemeleri ?? [])]),
    kokNeden: a.kokNeden ?? b.kokNeden ?? null, cozum: hepsi ? (b.cozum ?? a.cozum) : null };
}
/** Eşzamanlı yazımlar: iki defteri kayıpsız birleştirir (değişme/birleşme/idempotent). Konum başına son zaman kazanır, eşitlikte yeniden açık. */
export function birlestir(a, b) {
  const olaylar = {};
  for (const id of unik([...Object.keys(a.olaylar), ...Object.keys(b.olaylar)])) olaylar[id] = a.olaylar[id] && b.olaylar[id] ? olayBirlestir(a.olaylar[id], b.olaylar[id]) : (a.olaylar[id] ?? b.olaylar[id]);
  return { surum: OLAY_SURUM, olaylar };
}

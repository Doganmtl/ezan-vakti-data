// Eşzamanlı defter yazımı (AUT-004): kota/HTTP sayaçları KAYBEDİLMEZ, ÇOĞALTILMAZ, sessizce atılmaz. Üç yönlü (base/ours/remote) birleştirme.
//   node scripts/resmi/defter-birlestir.mjs <dosyaAdi> <base|-> <ours|-> <remote|-> <cikti>
// Çıkış 0: cikti yazıldı. Çıkış 1: güvenle birleştirilemedi (çağıran fail-closed: kota güvenilmez işareti, yeni istek yok).
import fs from "node:fs/promises";
import { realpathSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { takvimGunuDogrula } from "./kota.mjs";
import { defterAnahtariKanonik, katalogArsiviniAyir, katalogArsiviniKat } from "./kota-defteri.mjs";

const sayacGecerli = (x) => x && typeof x === "object" && !Array.isArray(x) && Object.values(x).every((v) => Number.isSafeInteger(v) && v >= 0);
const denemeGecerli = (v) => v === undefined || (Number.isSafeInteger(v) && v >= 1);
const rezGecerli = (r) => r && typeof r.calisma === "string" && r.calisma.length > 0 && takvimGunuDogrula(r.gun ?? "") && denemeGecerli(r.deneme) && sayacGecerli(r.kota);
const kapanisGecerli = (x) => x && typeof x === "object" && !Array.isArray(x)
  && typeof x.calisma === "string" && x.calisma.length > 0
  && takvimGunuDogrula(x.gun ?? "") && denemeGecerli(x.deneme) && sayacGecerli(x.kota)
  && (x.kapatilan === undefined || (Array.isArray(x.kapatilan) && x.kapatilan.every((s) => typeof s === "string" && s.length > 0)));

const kanonikSayac = (obj) => {
  const out = {};
  for (const [k, n] of Object.entries(obj ?? {})) {
    const ck = defterAnahtariKanonik(k);
    if (!ck) throw new Error(`geçersiz defter anahtarı: ${k}`);
    out[ck] = (out[ck] ?? 0) + n;
  }
  return out;
};

const kanonikJson = (obj) => JSON.stringify(Object.keys(obj ?? {}).sort().map((k) => [k, obj[k]]));

/** Rezervasyonun atomik (hizmet|parametre veya çiftsiz hizmet) haritasını çıkarır ve iç tutarlılığı doğrular. */
function rezAtomlar(kota) {
  const norm = kanonikSayac(kota);
  const ciftler = new Map();
  const hizmetToplamlari = new Map();
  const cocukluHizmet = new Set();
  for (const [k, n] of Object.entries(norm)) {
    if (k.includes("|")) {
      const h = k.slice(0, k.indexOf("|"));
      cocukluHizmet.add(h);
      ciftler.set(k, n);
      hizmetToplamlari.set(h, (hizmetToplamlari.get(h) ?? 0) + n);
    }
  }
  for (const h of cocukluHizmet) {
    const kayitli = norm[h];
    const beklenen = hizmetToplamlari.get(h) ?? 0;
    if (kayitli !== undefined && kayitli !== beklenen) {
      throw new Error(`tutarsız rezervasyon toplamı: ${h} (${kayitli} != ${beklenen})`);
    }
  }
  const atomlar = new Map(ciftler);
  for (const [k, n] of Object.entries(norm)) {
    if (!k.includes("|") && !cocukluHizmet.has(k)) atomlar.set(k, n);
  }
  return atomlar;
}

function atomlardanKota(atomlar) {
  const kota = {};
  for (const [k, n] of atomlar.entries()) {
    if (n <= 0) continue;
    kota[k] = n;
    if (k.includes("|")) {
      const h = k.slice(0, k.indexOf("|"));
      kota[h] = (kota[h] ?? 0) + n;
    }
  }
  return kota;
}

/**
 * awqat.json: günlük HTTP defteri.
 * - `deneme` (GITHUB_RUN_ATTEMPT) taşıyan kayıtlar `calisma#deneme` kimliğiyle ayrıştırılır: önceki denemenin tamamlanması
 *   sonraki denemenin açık rezervini düşürmez; aynı (calisma, deneme, uc) farklı istek sayısı bildirirse fail-closed reddedilir.
 * - `deneme` taşımayan tarihsel (legacy) kayıtlarda bir rezerv yalnız kendisinden sonra veya aynı anda kaydedilmiş gerçek kayıtla düşer.
 */
export function awqatBirlestir(base, ours, remote) {
  for (const d of [ours, remote]) if (d?.surum !== 1 || !Array.isArray(d.calismalar) || !takvimGunuDogrula(d.gun ?? "")) throw new Error("awqat.json biçimi");
  const gun = ours.gun > remote.gun ? ours.gun : remote.gun;
  const gercekDenemeli = new Set();
  const legacyGercekMaxZaman = new Map();
  for (const d of [remote, ours]) {
    if (d.gun !== gun) continue;
    for (const c of d.calismalar) {
      if (!Number.isSafeInteger(c?.istek) || c.istek < 0 || typeof c.calisma !== "string" || !c.calisma) throw new Error("awqat.json kaydı");
      if (!denemeGecerli(c.deneme)) throw new Error(`awqat.json geçersiz deneme: ${c.deneme}`);
      if (!c.rezerv) {
        if (c.deneme !== undefined) gercekDenemeli.add(`${c.calisma}#${c.deneme}`);
        else {
          const prev = legacyGercekMaxZaman.get(c.calisma);
          const z = typeof c.zaman === "string" ? c.zaman : "";
          if (prev === undefined || z >= prev) legacyGercekMaxZaman.set(c.calisma, z);
        }
      }
    }
  }
  const m = new Map();
  for (const d of [remote, ours]) {
    if (d.gun !== gun) continue;
    for (const c of d.calismalar) {
      if (c.rezerv) {
        if (c.deneme !== undefined) {
          if (gercekDenemeli.has(`${c.calisma}#${c.deneme}`)) continue;
        } else {
          const maxZ = legacyGercekMaxZaman.get(c.calisma);
          const rz = typeof c.zaman === "string" ? c.zaman : "";
          if (maxZ !== undefined && maxZ >= rz) continue;
        }
      }
      const anahtar = c.rezerv
        ? (c.deneme !== undefined ? `rezerv|${c.calisma}#${c.deneme}` : `rezerv-legacy|${c.calisma}|${c.zaman ?? ""}`)
        : (c.deneme !== undefined ? `gercek|${c.calisma}#${c.deneme}|${c.uc ?? ""}` : `gercek-legacy|${c.calisma}|${c.zaman ?? ""}|${c.uc ?? ""}`);
      const o = m.get(anahtar);
      if (o) {
        if (!c.rezerv && c.deneme !== undefined && o.istek !== c.istek) {
          throw new Error(`awqat.json çelişkili gerçek kayıt: ${c.calisma}#${c.deneme} (${o.istek} != ${c.istek})`);
        }
        if (c.istek > o.istek || (c.istek === o.istek && String(c.zaman ?? "") > String(o.zaman ?? ""))) m.set(anahtar, c);
      } else {
        m.set(anahtar, c);
      }
    }
  }
  const calismalar = [...m.values()];
  return { surum: 1, gun, toplam: calismalar.reduce((a, c) => a + c.istek, 0), calismalar };
}

/**
 * awqat-kota.json 3-yönlü birleştirme:
 * - Rezervasyonlar (hizmet, parametre) atomik düzeyinde 3-yönlü birleşir: BASE'deki kapanan parametre geri dirilmez,
 *   diğer tarafta sonradan eklenen bağımsız parametre korunur, aynı parametrede genişletme/kapatma çakışması fail-closed reddedilir.
 * - Aynı tüketimin iki kez sayılmasını önlemek için `kapananCalismalar` haritasındaki ortak kapanışlar tek kez sayılır;
 *   farklı tüketimli aynı kapanış veya `kapananCalismalar` olmadan iki taraflı kapanış çakışması fail-closed reddedilir.
 */
export function kotaBirlestir(base, ours, remote) {
  const dogrulaDefter = (d, etiket) => {
    if (!d || typeof d !== "object" || Array.isArray(d) || d.surum !== 1 || !takvimGunuDogrula(d.gun ?? "") || !["gun", "ay", "yil"].every((k) => sayacGecerli(d.sayac?.[k]))) {
      throw new Error(`${etiket} biçimi`);
    }
    if (d.rezervasyonlar !== undefined && (!Array.isArray(d.rezervasyonlar) || !d.rezervasyonlar.every(rezGecerli))) {
      throw new Error(`${etiket} rezervasyon biçimi`);
    }
    if (d.kapananCalismalar !== undefined) {
      if (!d.kapananCalismalar || typeof d.kapananCalismalar !== "object" || Array.isArray(d.kapananCalismalar) || !Object.values(d.kapananCalismalar).every(kapanisGecerli)) {
        throw new Error(`${etiket} kapananCalismalar biçimi`);
      }
    }
    const { etkin, arsiv } = katalogArsiviniAyir(d.sayac, d.gun);
    for (const k of ["gun", "ay", "yil"]) kanonikSayac(etkin[k]);
    return { ...d, sayac: etkin, katalogArsivi: arsiv };
  };
  ours = dogrulaDefter(ours, "awqat-kota.json");
  remote = dogrulaDefter(remote, "awqat-kota.json");
  let b = null;
  if (base !== null && base !== undefined) {
    b = dogrulaDefter(base, "base awqat-kota.json");
  }
  if (b && (ours.gun < b.gun || remote.gun < b.gun)) {
    throw new Error(`awqat-kota.json tarihi geriledi (base ${b.gun}, ours ${ours.gun}, remote ${remote.gun})`);
  }
  const donem = { gun: (d) => d.gun, ay: (d) => d.gun.slice(0, 7), yil: (d) => d.gun.slice(0, 4) };
  const hedefGun = ours.gun > remote.gun ? ours.gun : remote.gun;
  // Arşiv sabittir. Aynı dönemde silinmesini veya iki dalda tekrar toplanmasını önle.
  for (const [d, ref] of [[ours, remote], [ours, b], [remote, b]]) {
    if (!ref) continue;
    if (donem.ay(d) === donem.ay(ref) && JSON.stringify(d.katalogArsivi) !== JSON.stringify(ref.katalogArsivi)) {
      throw new Error("katalog arşivi değişti");
    }
  }

  // 1) kapananCalismalar 3-yönlü analizi (ortak kapanışları tekilleştir, çelişkiyi reddet).
  const kapNormalize = (obj) => Object.fromEntries(Object.entries(obj ?? {}).map(([id, v]) => [id, { ...v, kota: kanonikSayac(v.kota) }]));
  const bKap = kapNormalize(b?.kapananCalismalar);
  const oKap = kapNormalize(ours.kapananCalismalar);
  const rKap = kapNormalize(remote.kapananCalismalar);
  const ortakKatki = { gun: {}, ay: {}, yil: {} };
  const ortakKapatilanRez = new Set();
  const birlesikKap = { ...rKap };
  const ekleKatki = (gunStr, kotaObj) => {
    for (const [k, n] of Object.entries(kotaObj)) {
      if (gunStr === hedefGun) ortakKatki.gun[k] = (ortakKatki.gun[k] ?? 0) + n;
      if (gunStr.slice(0, 7) === hedefGun.slice(0, 7)) ortakKatki.ay[k] = (ortakKatki.ay[k] ?? 0) + n;
      if (gunStr.slice(0, 4) === hedefGun.slice(0, 4)) ortakKatki.yil[k] = (ortakKatki.yil[k] ?? 0) + n;
    }
  };
  for (const id of new Set([...Object.keys(oKap), ...Object.keys(rKap)])) {
    const bv = bKap[id], ov = oKap[id], rv = rKap[id];
    const bJ = bv ? kanonikJson(bv.kota) : null;
    const oJ = ov ? kanonikJson(ov.kota) : null;
    const rJ = rv ? kanonikJson(rv.kota) : null;
    if (ov && rv) {
      const oYeni = !bv || oJ !== bJ;
      const rYeni = !bv || rJ !== bJ;
      if (oYeni && rYeni) {
        if (oJ !== rJ) throw new Error(`çelişkili çift kapanış: ${id}`);
        // Aynı kapanış iki tarafta da yeni eklendi; artışı tek kez saymak için farkı çıkar.
        const ortakFark = {};
        for (const [k, n] of Object.entries(ov.kota)) {
          const d = n - (bv?.kota?.[k] ?? 0);
          if (d < 0) throw new Error(`kapanış geriledi: ${id}/${k}`);
          if (d > 0) ortakFark[k] = d;
        }
        ekleKatki(ov.gun, ortakFark);
        const denemeNorm = ov.deneme ?? 1;
        for (const cAd of (ov.kapatilan ?? [ov.calisma])) ortakKapatilanRez.add(`${cAd}#${denemeNorm}|${ov.gun}`);
      }
      birlesikKap[id] = (ov.zaman ?? "") >= (rv.zaman ?? "") ? ov : rv;
    } else if (ov) {
      birlesikKap[id] = ov;
    } else if (rv) {
      birlesikKap[id] = rv;
    }
  }

  // 2) Rezervasyonların (hizmet, parametre) atomik düzeyinde 3-yönlü birleştirmesi (Bölüm 11).
  const rezHarita = (list) => {
    const m = new Map();
    for (const r of list ?? []) {
      const key = `${r.calisma}#${r.deneme ?? 1}|${r.gun}`;
      const atomlar = rezAtomlar(r.kota);
      const onceki = m.get(key);
      if (!onceki) m.set(key, { meta: r, atomlar });
      else {
        for (const [ak, n] of atomlar.entries()) onceki.atomlar.set(ak, (onceki.atomlar.get(ak) ?? 0) + n);
        onceki.meta = { ...onceki.meta, ...r };
      }
    }
    return m;
  };
  const bm = rezHarita(b?.rezervasyonlar), om = rezHarita(ours.rezervasyonlar), rm = rezHarita(remote.rezervasyonlar);
  const kapDokunduMu = (kapMap, rezKey, atomKey) => {
    const [cd, rGun] = rezKey.split("|");
    const [cAd, dStr] = cd.split("#");
    const den = Number(dStr);
    for (const v of Object.values(kapMap)) {
      if (v.gun !== rGun || (v.deneme ?? 1) !== den) continue;
      const adlar = v.kapatilan ?? [v.calisma];
      if (adlar.includes(cAd) && (v.kota[atomKey] ?? 0) > 0) return true;
    }
    return false;
  };

  const bSayacGun = b && donem.gun(b) === hedefGun ? kanonikSayac(b.sayac.gun) : {};
  const oSayacGun = donem.gun(ours) === hedefGun ? kanonikSayac(ours.sayac.gun) : {};
  const rSayacGun = donem.gun(remote) === hedefGun ? kanonikSayac(remote.sayac.gun) : {};

  const rezSonuc = [];
  const ikiTarafKapananAtomlar = [];
  for (const key of new Set([...bm.keys(), ...rm.keys(), ...om.keys()])) {
    const bE = bm.get(key), oE = om.get(key), rE = rm.get(key);
    const atomKeys = new Set([...(bE?.atomlar.keys() ?? []), ...(oE?.atomlar.keys() ?? []), ...(rE?.atomlar.keys() ?? [])]);
    const yeniAtomlar = new Map();
    for (const ak of atomKeys) {
      const bV = bE?.atomlar.get(ak) ?? 0;
      const oV = oE?.atomlar.get(ak) ?? 0;
      const rV = rE?.atomlar.get(ak) ?? 0;
      if (!b) {
        if (oV !== rV) throw new Error(`base olmadan rezervasyon çakışması: ${key}/${ak}`);
        if (oV > 0) yeniAtomlar.set(ak, oV);
        continue;
      }
      if (bV === 0) {
        if (oV > 0 && rV > 0) throw new Error(`iki taraflı aynı yeni rezervasyon çakışması: ${key}/${ak}`);
        if (oV > 0) {
          // OURS yeni ekledi; REMOTE bu rezervasyonu bu parametreyle kapattıysa belirsiz → fail-closed.
          if (kapDokunduMu(rKap, key, ak) || (!rE && bE && (rSayacGun[ak] ?? 0) > (bSayacGun[ak] ?? 0))) {
            throw new Error(`yeni rezervasyon ile uzak kapanış çakışması: ${key}/${ak}`);
          }
          yeniAtomlar.set(ak, oV);
        } else if (rV > 0) {
          if (kapDokunduMu(oKap, key, ak) || (!oE && bE && (oSayacGun[ak] ?? 0) > (bSayacGun[ak] ?? 0))) {
            throw new Error(`yeni rezervasyon ile yerel kapanış çakışması: ${key}/${ak}`);
          }
          yeniAtomlar.set(ak, rV);
        }
        continue;
      }
      // bV > 0
      if ((oV > 0 && oV < bV) || (rV > 0 && rV < bV)) throw new Error(`rezervasyon kısmen küçüldü: ${key}/${ak}`);
      if (oV > bV && rV > bV) throw new Error(`iki taraflı rezervasyon genişletme çakışması: ${key}/${ak}`);
      if ((oV > bV && rV === 0) || (rV > bV && oV === 0)) throw new Error(`rezervasyon genişletme ve kapatma çakışması: ${key}/${ak}`);
      if (oV === 0 && rV === 0) {
        ikiTarafKapananAtomlar.push({ key, ak });
        continue;
      }
      if (oV === 0 || rV === 0) continue; // bir taraf kapattı, diğer taraf değiştirmedi → kapalı kalır
      yeniAtomlar.set(ak, Math.max(oV, rV)); // biri büyüttü, diğeri dokunmadı (ya da ikisi de bV)
    }
    if (yeniAtomlar.size) {
      const meta = oE && rE ? { ...rE.meta, ...oE.meta } : (oE?.meta ?? rE.meta);
      rezSonuc.push({ ...meta, kota: atomlardanKota(yeniAtomlar) });
    }
  }

  // 3) Sayaçların 3-yönlü simetrik birleştirmesi (ROACH-05) + kapananCalismalar olmadan çift kapanış koruması (Bölüm 12).
  const sayac = {};
  for (const k of ["gun", "ay", "yil"]) {
    const dk = donem[k], ko = dk(ours), kr = dk(remote);
    const os = kanonikSayac(ours.sayac[k]), rs = kanonikSayac(remote.sayac[k]);
    const kb = b ? dk(b) : null;
    if (ko !== kr) {
      // Dönem değişiminde (yeni gün/ay/yıl) eski dönemdeki tarafın BASE'e göre gerilemediğini de doğrula.
      if (b) {
        const bsEski = kanonikSayac(b.sayac[k]);
        const eskiTaraf = ko > kr ? rs : os;
        const eskiDonem = ko > kr ? kr : ko;
        if (kb === eskiDonem) {
          for (const key of new Set([...Object.keys(bsEski), ...Object.keys(eskiTaraf)])) {
            if ((eskiTaraf[key] ?? 0) < (bsEski[key] ?? 0)) throw new Error(`sayaç geriledi (${ko > kr ? "remote" : "ours"}): ${k}/${key}`);
          }
        }
      }
      sayac[k] = { ...(ko > kr ? os : rs) };
      continue;
    }
    const bs = kb === ko && b ? kanonikSayac(b.sayac[k]) : {};
    // Legacy çift kapanış koruması: kapananCalismalar ile doğrulanamayan çift kapanışta iki taraf da aynı anahtarı artırdıysa çifte sayım önlenemez → fail-closed.
    if (k === "gun") {
      for (const { key, ak } of ikiTarafKapananAtomlar) {
        if (ortakKapatilanRez.has(key)) continue;
        if ((os[ak] ?? 0) > (bs[ak] ?? 0) && (rs[ak] ?? 0) > (bs[ak] ?? 0)) {
          throw new Error(`aynı rezervasyon iki tarafta da kapatıldı ve tüketim ayrıştırılamıyor (çifte sayım riski): ${key}/${ak}`);
        }
      }
    }
    const o = {};
    for (const key of new Set([...Object.keys(bs), ...Object.keys(rs), ...Object.keys(os)])) {
      const bVal = bs[key] ?? 0;
      const oVal = os[key] ?? 0;
      const rVal = rs[key] ?? 0;
      if (bVal > 0 && (!Object.hasOwn(os, key) || !Object.hasOwn(rs, key))) {
        throw new Error(`sayaç anahtarı kayboldu (${!Object.hasOwn(os, key) ? "ours" : "remote"}): ${k}/${key}`);
      }
      const oHamFark = oVal - bVal;
      const rHamFark = rVal - bVal;
      if (oHamFark < 0) throw new Error(`sayaç geriledi (ours): ${k}/${key}`);
      if (rHamFark < 0) throw new Error(`sayaç geriledi (remote): ${k}/${key}`);
      const cikar = ortakKatki[k][key] ?? 0;
      const oFark = oHamFark - cikar;
      const rFark = rHamFark - cikar;
      if (oFark < 0 || rFark < 0) throw new Error(`kapanış tutarsızlığı: ${k}/${key}`);
      o[key] = rVal + oFark;
    }
    sayac[k] = o;
  }

  const arsiv = (hedefGun === ours.gun ? ours : remote).katalogArsivi;
  const sonuc = { ...remote, ...ours, gun: hedefGun, sayac: katalogArsiviniKat(sayac, arsiv) };
  delete sonuc.katalogArsivi;
  if (rezSonuc.length) sonuc.rezervasyonlar = rezSonuc;
  else delete sonuc.rezervasyonlar;
  if (Object.keys(birlesikKap).length) sonuc.kapananCalismalar = birlesikKap;
  else delete sonuc.kapananCalismalar;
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
  const J = (t) => (t === null ? null : JSON.parse(t));
  const ser = (x) => JSON.stringify(x, null, 1) + "\n";
  // ROACH-05: awqat-kota.json hiçbir erken dönüşle doğrulamayı atlamaz (OURS===BASE, REMOTE===BASE, OURS===REMOTE dahil).
  if (ad === "awqat-kota.json") {
    if (oursMetin === null && remoteMetin === null) {
      if (baseMetin !== null) throw new Error("awqat-kota.json her iki tarafta da kayboldu");
      return null;
    }
    if (baseMetin !== null && (oursMetin === null || remoteMetin === null)) {
      throw new Error(`awqat-kota.json ${oursMetin === null ? "ours" : "remote"} tarafında kayboldu`);
    }
    const [b, o, r] = [J(baseMetin), J(oursMetin), J(remoteMetin)];
    // Ortak taban yoksa tek nüsha iki bağımsız artış değildir.
    if (o === null) return ser(kotaBirlestir(r, r, r));
    if (r === null) return ser(kotaBirlestir(o, o, o));
    if (oursMetin === remoteMetin) return ser(b ? kotaBirlestir(b, r, b) : kotaBirlestir(r, r, r));
    return ser(kotaBirlestir(b, o, r));
  }
  if (oursMetin === remoteMetin) return remoteMetin;
  if (baseMetin !== null && oursMetin === baseMetin) return remoteMetin;   // biz dokunmadık
  if (baseMetin !== null && remoteMetin === baseMetin) return oursMetin;   // uzak dokunmadı
  if (remoteMetin === null) return oursMetin;
  if (oursMetin === null) return remoteMetin;
  if (ad === "kota-durum.md") { const z = (t) => /Okuma: (\S+)/.exec(t)?.[1] ?? ""; return z(oursMetin) >= z(remoteMetin) ? oursMetin : remoteMetin; }
  const [b, o, r] = [J(baseMetin), J(oursMetin), J(remoteMetin)];
  switch (ad) {
    case "awqat.json": return ser(awqatBirlestir(b, o, r));
    case "monthly-tutulan.json": return ser(monthlyTutulanBirlestir(o, r));
    case "uyusmazlik.json": return ser(uyusmazlikBirlestir(o, r));
    case "kota-durum.json": return (o.okumaZamani ?? "") >= (r.okumaZamani ?? "") ? oursMetin : remoteMetin;
    default: throw new Error(`bilinmeyen defter dosyası: ${ad}`);
  }
}

if (process.argv[1] && process.argv[1] !== "-" && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [ad, b, o, r, cikti] = process.argv.slice(2);
  const oku = async (f) => {
    if (f === "-") return null;
    try { return await fs.readFile(f, "utf8"); }
    catch (e) { if (e?.code === "ENOENT") return null; throw e; }
  };
  try {
    const sonuc = birlestir(ad, await oku(b), await oku(o), await oku(r));
    if (sonuc === null) process.exit(0);
    await fs.writeFile(cikti, sonuc);
  } catch (e) { console.error(`defter birleştirme reddedildi (${ad}): ${e.message}`); process.exit(1); }
}

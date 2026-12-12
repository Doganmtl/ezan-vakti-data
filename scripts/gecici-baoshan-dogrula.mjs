// GEÇİCİ (tek seferlik, iş bitince silinir): Baoshan (Diyanet cityId 12430) için TEK DateRange isteği.
// - Kimlik/giriş + Quota/My + D24 kota defteri (resmiKapiKur) kullanılır; otomatik tekrar yok (tekrarYok), en çok 1 DateRange.
// - Ham yanıt, vakitler ve kimlik bilgisi log/artifact'a YAZILMAZ; yalnız türetilmiş sayılar yazılır (D11).
// - GitHub Pages, üretim kataloğu ve karantina kaydına dokunulmaz.
// - Yunnan güçlü doğrulanırsa aynı yanıttan doğrulanmış yıllık yayın dosyası, Pages DIŞINDA bir hazırlık dalına (hazirlik/baoshan-12430) yazılır.
// - Hazırlık dalı (sonuç işareti) varsa çalışma başlamadan durur: ikinci istek yok.
import fs from "node:fs";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { resmiKapiKur, bugunIstanbul } from "./yurtdisi-vakit-cek.mjs";
import { gunEkle } from "./v1-dogrulama.mjs";
import * as M from "./resmi/yurtdisi-vakit-motor.mjs";
import { gunesOglesiUtcDk, dkSaat } from "./resmi/yurtdisi-ofset.mjs";

const ID = 12430, DAL = "hazirlik/baoshan-12430";
const ADAYLAR = { yunnan: { ad: "Baoshan (Yunnan)", geonameId: 1281673, lat: 25.11626, lon: 99.16366, tz: "Asia/Shanghai" },
  sanghay: { ad: "Baoshan (Şanghay)", geonameId: 1816917, lat: 31.40845, lon: 121.48956, tz: "Asia/Shanghai" } };
const HAM_OFSET_VARSAYIM = 480; // Diyanet Çin için Pekin saati yayınlar (varsayım; Yunnan/Şanghay adayları için ayrı ham ofset de hesaplanır)
const medyan = (a) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
const rad = (d) => (d * Math.PI) / 180;
const decl = (iso) => { const t = Date.parse(iso + "T00:00:00Z"), y = new Date(t).getUTCFullYear(), doy = Math.floor((t - Date.UTC(y, 0, 1)) / 864e5) + 1; return 23.44 * Math.sin(rad(360 / 365 * (doy - 81))); };
const gunUzunlugu = (phi, d) => { const c = (Math.sin(rad(-0.833)) - Math.sin(rad(phi)) * Math.sin(rad(d))) / (Math.cos(rad(phi)) * Math.cos(rad(d))); return Math.abs(c) > 1 ? null : 2 * Math.acos(c) * 180 / Math.PI / 15 * 60; };
function enlemKestir(D, d) { let lo = -65, hi = 65; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2, v = gunUzunlugu(m, d) ?? (Math.sin(rad(m)) * Math.sin(rad(d)) > 0 ? 0 : 1440); if ((v > D) === (d < 0)) lo = m; else hi = m; } return (lo + hi) / 2; }
const dalVarMiGit = () => { try { execFileSync("git", ["ls-remote", "--exit-code", "--heads", "origin", DAL], { stdio: "ignore" }); return true; } catch { return false; } };

export async function baoshanCalistir({ env = process.env, sozlesme = JSON.parse(fs.readFileSync("config/awqat-sozlesme.json", "utf8")), bugun = bugunIstanbul(),
  log = (m) => console.log(m), hazirlikDizini = "/tmp/hazirlik", dalVarMi = dalVarMiGit, ortam = {} } = {}) {
  const yaz = (m) => log(m);
  if (env.GITHUB_RUN_ATTEMPT && env.GITHUB_RUN_ATTEMPT !== "1") throw Error("yeniden çalıştırma yasak (GITHUB_RUN_ATTEMPT>1); istek gönderilmedi");
  if (env.ONAY !== "BAOSHAN-12430") throw Error("onay değeri yanlış; istek gönderilmedi");
  // Tek kullanım işareti: hazırlık dalı varsa çalışma daha önce yapılmıştır.
  if (dalVarMi()) throw Object.assign(Error(`${DAL} dalı var: işlem daha önce yapıldı; ikinci istek yok`), { kod: "TEKRAR" });
  const g = M.aralikIstegi(ID, bugun);
  const kenv = { ...env, RESMI_TOPLAM_ISTEK_SINIRI: "4", GUNLUK_ISTEK_TAVANI: "yok", KOTA_DEFTERI_ZORUNLU: env.KOTA_DEFTERI_ZORUNLU ?? "evet",
    AWQAT_DEFTER: env.AWQAT_DEFTER ?? ".defter/awqat.json", AWQAT_KOTA_DEFTERI: env.AWQAT_KOTA_DEFTERI ?? ".defter/awqat-kota.json" };
  const kapi = await resmiKapiKur({ env: kenv, sozlesme, bugun, log, tekrarYok: true, ...(ortam.fetchFn ? { fetchFn: ortam.fetchFn } : {}) });
  let ham = null, hata = null;
  try {
    const izin = await kapi.kotaIzni();                                  // giriş + Quota/My (ağ: 2 istek, veri kotası dışı)
    if (izin < 1) throw Error("kota izni yok");
    const pi = kapi.parametreIzni(ID);
    if (!pi.izin) throw Error(`parametre izni yok: ${pi.sebep}`);
    await kapi.oncedenYaz([ID]);                                         // rezervasyon kalıcı dala işlenir
    ham = await kapi.aralik(g);                                          // TEK DateRange (bir kez çağrılır, tekrar yok)
  } catch (e) { hata = `${e.kod ?? "HATA"}: ${String(e.message).slice(0, 120)}`; }
  finally { await kapi.kaydet(); }
  const sonuc = { id: ID, tarih: bugun, istek: kapi.istemci.toplamIstek, hata, karar: "belirsiz-durduruldu" };
  let dosya = null;
  if (ham) {
    try {
      const alanlar = sozlesme.vakit.alanlar, isoAlani = sozlesme.vakit.ofsetIso;
      const satir = Array.isArray(ham) ? ham : [];
      const kimlik = satir.every((x) => (x?.cityId ?? x?.placeId) === undefined || Number(x?.cityId ?? x?.placeId) === ID);
      const kimlikVar = satir.some((x) => (x?.cityId ?? x?.placeId) !== undefined);
      const tarihler = satir.map((x) => String(x?.[isoAlani] ?? "").slice(0, 10));
      const tarihBut = satir.length === 365 && new Set(tarihler).size === 365 && tarihler[0] === g.ilk && tarihler.at(-1) === g.son && tarihler.every((t, i) => t === gunEkle(g.ilk, i));
      // Astronomik çıkarım (türetilmiş; resmî koordinat kaydı DEĞİL)
      const lonler = [], enlemler = [], oglenler = [];
      for (const x of satir) {
        const iso = String(x?.[isoAlani] ?? "").slice(0, 10), v = alanlar.map((k) => String(x?.[k] ?? "").trim().slice(0, 5));
        if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || v.some((s) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(s))) continue;
        const m = v.map(dkSaat);
        lonler.push((gunesOglesiUtcDk(iso, 0) - (m[2] - HAM_OFSET_VARSAYIM - 5)) / 4);
        const de = decl(iso); let D = m[4] - m[1]; if (D <= 0) D += 1440;
        if (Math.abs(de) > 15) enlemler.push(enlemKestir(D, de));
        oglenler.push({ iso, m2: m[2] });
      }
      const lon = lonler.length ? medyan(lonler) : null, lat = enlemler.length >= 20 ? medyan(enlemler) : null;
      const aday = {};
      for (const [k, c] of Object.entries(ADAYLAR)) {
        const hamOfset = oglenler.length ? Math.round(medyan(oglenler.map((o) => (o.m2 - gunesOglesiUtcDk(o.iso, c.lon) - 5))) / 15) * 15 : null;
        let gate = "gecti", yillik = null;
        try { yillik = M.aralikAyristir(ham, sozlesme, { ilk: g.ilk, son: g.son, resmiId: ID, konum: { lat: c.lat, lon: c.lon, tz: c.tz } }); }
        catch (e) { gate = `RED:${e.kod ?? "DOGRULAMA"}`; }
        aday[k] = { hamOfsetDk: hamOfset, kapi: gate, lonFarkDerece: lon === null ? null : +(lon - c.lon).toFixed(2), enlemFarkDerece: lat === null ? null : +(lat - c.lat).toFixed(2), _yillik: yillik };
      }
      const guclu = (k) => aday[k].kapi === "gecti" && Math.abs(aday[k].lonFarkDerece ?? 99) <= 1.5 && Math.abs(aday[k].enlemFarkDerece ?? 99) <= 0.6;
      const butunluk = kimlik && tarihBut && satir.length === 365;
      let karar = "belirsiz-durduruldu";
      if (butunluk && guclu("yunnan") && !guclu("sanghay")) karar = "yunnan-guclu";
      else if (butunluk && guclu("sanghay") && !guclu("yunnan")) karar = "sanghay-guclu";
      Object.assign(sonuc, { karar, apiKimligi: { satir: satir.length, kimlikAlaniVar: kimlikVar, kimlikTutarli: kimlik }, tarihButunlugu: tarihBut,
        kestirim: { boylam: lon === null ? null : +lon.toFixed(2), enlem: lat === null ? null : +lat.toFixed(2), gunSayisi: { boylam: lonler.length, enlem: enlemler.length }, varsayilanHamOfsetDk: HAM_OFSET_VARSAYIM },
        adaylar: Object.fromEntries(Object.entries(aday).map(([k, v]) => [k, { ...v, _yillik: undefined }])) });
      if (karar === "yunnan-guclu" && env.DOSYA_HAZIRLA !== "hayir") {
        const alindi = new Date().toISOString();
        const { dosya: d } = M.yayinDosyasiUret({ resmiId: ID, gunler: aday.yunnan._yillik, alindi, calisma: { runId: env.GITHUB_RUN_ID ?? "yerel", commit: env.GITHUB_SHA ?? null }, eski: null, bugun });
        dosya = JSON.stringify(d) + "\n"; sonuc.yillikDosya = { hazir: true, sha256: crypto.createHash("sha256").update(dosya).digest("hex"), gun: d.gunler.length, gecerlilik: d.gecerlilik };
      } else sonuc.yillikDosya = { hazir: false };
    } catch (e) { sonuc.degerlendirmeHatasi = String(e.message).slice(0, 120); }
  }
  yaz(`BAOSHAN_SONUC ${JSON.stringify(sonuc)}`);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, "## Baoshan 12430 (türetilmiş sonuç)\n```json\n" + JSON.stringify(sonuc, null, 1) + "\n```\n");
  // Hazırlık dalı: sonuç işareti (+ varsa doğrulanmış yıllık dosya). Pages/main/katalog/karantina değişmez.
  fs.mkdirSync(hazirlikDizini, { recursive: true });
  fs.writeFileSync(`${hazirlikDizini}/sonuc.json`, JSON.stringify(sonuc, null, 1) + "\n");
  if (dosya) fs.writeFileSync(`${hazirlikDizini}/12430.json`, dosya);
  return sonuc;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  baoshanCalistir().then((s) => { if (s.hata) process.exitCode = 1; }, (e) => { console.error(`HATA: ${String(e?.message ?? e).slice(0, 160)}`); process.exitCode = 1; });
}

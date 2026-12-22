// Kalıcı kota sorgulama aracı ve onaylı teşhis (D23; KOTA-ANALIZI.md §7). Vakit yayını ve veri dosyası yazımı yok.
//  KOTA_MODU=kota   → Auth/Login + Quota/My?includeUnused=true                                    (2 HTTP; Diyanet kotası 0)
//  KOTA_MODU=teshis → Auth/Login + Quota/My?includeUnused=true + Monthly/9541 + Quota/My (varsayılan)
//                     + Monthly/9206 + Quota/My?includeUnused=true                                   (6 HTTP; Monthly hizmetinde 2)
//                     Kullanıcı onayı 28.11.2026: en çok 6 HTTP; otomatik tekrar ve ek istek yok.
// Çıktı: TOKEN_OZET (değersiz), KOTA_HAM <adım> (gizli alanlar atılmış ham yanıt), KOTA_TABLO (API / BELGE / DEFTER ayrı),
// GITHUB_STEP_SUMMARY'ye tablo. Durma: kimlik doğrulama hatası, HTTP/kota reddi (401/403/429/5xx), Quota/My aşım bildirimi,
// gizli bilgi sızıntısı şüphesi. Boş kota listesi ya da yanıtın ayrıştırılamaması teşhisi DURDURMAZ (ham yanıt incelenir).
// Bütün HTTP istekleri operasyonel deftere, sayılan istekler (giriş/yenileme/Quota/My hariç) Diyanet kota defterine yazılır.
import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { AwqatIstemci } from "./awqat-adaptor.mjs";
import { defterOku, calismaSiniri, defterYaz, rezervYaz, tavanOku, denemeOku } from "./defter.mjs";
import { kotaDefteriOku, kotaDefterineEkle, kotaDefteriYaz, rezervasyonEkle } from "./kota-defteri.mjs";
import { kotaOku, kotaYapisi, hizmetDurumu, parametreIzni, calismaSaati, calismaGunu, kotaZamanKontrol } from "./kota.mjs";
import { kotaTablosu, kotaTablosuMd, kotaDurumuYaz } from "./kota-tablo.mjs";
import path from "node:path";

const GIZLI_ANAHTAR = /token|auth|pass|sifre|şifre|email|mail|user|kullanici|secret/i;
export function temizle(x, d = 0) {
  if (d > 8) return "[derin]";
  if (Array.isArray(x)) return x.map((y) => temizle(y, d + 1));
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).filter(([k]) => !GIZLI_ANAHTAR.test(k)).map(([k, v]) => [k, temizle(v, d + 1)]));
  if (typeof x === "string" && (/@/.test(x) || /^[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}$/.test(x))) return "[gizli]";
  return x;
}

export const PLANLAR = Object.freeze({
  kota: ["kotaTum"],
  teshis: ["kotaTum", ["aylik", 9541], "kota", ["aylik", 9206], "kotaTum"],
});

export async function calistir(env = process.env, yaz = console.log, hata = console.error, { simdi } = {}) {
  const mod = env.KOTA_MODU ?? "kota";
  if (!PLANLAR[mod]) { hata("HATA: KOTA_MODU kota ya da teshis olmalı"); return 2; }
  const plan = PLANLAR[mod], httpSayisi = 1 + plan.length;
  const saat = calismaSaati(env, { simdi });
  const bugun = calismaGunu(env, saat);
  const sozlesme = JSON.parse(await fs.readFile(env.AWQAT_SOZLESME ?? "config/awqat-sozlesme.json", "utf8"));
  if (env.AWQAT_BASE_URL) sozlesme.baseUrl = env.AWQAT_BASE_URL; // yalnız testler (yerel sahte sunucu)
  const kural = sozlesme.kota, zorunlu = env.KOTA_DEFTERI_ZORUNLU === "evet";
  const defter = await defterOku(env.AWQAT_DEFTER, bugun, { zorunlu });
  const sinir = calismaSiniri({ envSinir: httpSayisi, tavan: tavanOku(env.GUNLUK_ISTEK_TAVANI), defter });
  const kotaDefteri = await kotaDefteriOku(env.AWQAT_KOTA_DEFTERI, bugun, { zorunlu });
  yaz(`Mod ${mod}: en çok ${httpSayisi} HTTP. Operasyonel defter bugün ${Number.isFinite(defter.toplam) ? defter.toplam : "okunamadı"}; bu çalışmanın tavanı ${sinir}.`);
  if (kotaDefteri.bozuk) { hata(`HATA: kota defteri okunamadı (${kotaDefteri.sebep ?? "bozuk"}); istek gönderilmedi.`); return 3; }
  if (sinir < httpSayisi) { hata("HATA: operasyonel günlük HTTP sınırı yetmiyor ya da defter okunamadı; istek gönderilmedi."); return 3; }
  // Önceden yazma (ani kesinti): teşhisin sayılan istekleri (Monthly) ilk istekten önce rezerve edilir ve dala kaydedilir.
  const calismaId = env.GITHUB_RUN_ID ?? "yerel";
  let deneme;
  try { deneme = denemeOku(env); } catch (e) { hata(`HATA: ${e.message}`); return 2; }
  const sayilan = plan.filter((p) => Array.isArray(p)).map(([, id]) => ({ hizmet: "PrayerTime/Monthly", parametre: String(id) }));
  if (sayilan.length && (env.AWQAT_KOTA_DEFTERI || env.AWQAT_DEFTER)) {
    const oncekiDefter = structuredClone(kotaDefteri);
    const oncekiOpHam = env.AWQAT_DEFTER ? await fs.readFile(env.AWQAT_DEFTER, "utf8").catch(() => null) : null;
    const sonrakiDefter = rezervasyonEkle(kotaDefteri, { calisma: calismaId, deneme, planlanan: sayilan, azami: 1, gun: bugun });
    if (env.AWQAT_KOTA_DEFTERI) await kotaDefteriYaz(env.AWQAT_KOTA_DEFTERI, sonrakiDefter);
    if (env.AWQAT_DEFTER) await rezervYaz(env.AWQAT_DEFTER, defter, { calisma: calismaId, deneme, uc: `kota-oku/${mod}`, istek: httpSayisi });
    if (zorunlu) {
      const { execFileSync } = await import("node:child_process");
      try { execFileSync("bash", ["scripts/defter-dali.sh", "kaydet"], { stdio: "inherit" }); }
      catch {
        if (env.AWQAT_KOTA_DEFTERI) await kotaDefteriYaz(env.AWQAT_KOTA_DEFTERI, oncekiDefter);
        if (env.AWQAT_DEFTER) {
          if (oncekiOpHam !== null) await fs.writeFile(env.AWQAT_DEFTER, oncekiOpHam);
          else await fs.unlink(env.AWQAT_DEFTER).catch(() => {});
        }
        hata("HATA: önceden yazma kalıcı dala kaydedilemedi; istek gönderilmedi.");
        return 3;
      }
    }
    Object.assign(kotaDefteri, sonrakiDefter);
  }
  let aktifDurum = null;
  const istemci = new AwqatIstemci({ sozlesme, email: env.AWQAT_EMAIL, sifre: env.AWQAT_PASSWORD, toplamIstekSiniri: httpSayisi, tekrarYok: true,
    simdi: saat,
    istekOncesi: ({ uc, simdi: an }) => {
      if (uc !== "aylik") return;
      const zk = kotaZamanKontrol(aktifDurum, an);
      if (!zk.gecerli) throw Object.assign(new Error(`Monthly kota engeli: ${zk.sebep}`), { kod: "KOTA" });
    },
    timeoutMs: Number(env.REQUEST_TIMEOUT_MS ?? 20_000) });
  const ozet = { mod, adimlar: [] };
  let kod = 0, adim = 1, sonKota = null, sonZaman = null;
  const guvenliYaz = (etiket, nesne) => {
    const m = JSON.stringify(nesne);
    if (istemci.gizliIcerir(m)) throw Object.assign(new Error("çıktıda gizli bilgi bulundu; yazdırılmadı"), { kod: "GUVENLIK" });
    yaz(`${etiket} ${m}`);
  };
  try {
    for (const p of plan) {
      adim++;
      if (p === "kota" || p === "kotaTum") {
        const kota = await istemci.getir(p, {});
        if (adim === 2) guvenliYaz("TOKEN_OZET", istemci.tokenBilgisi);
        guvenliYaz(`KOTA_HAM ${adim} ${p === "kotaTum" ? "includeUnused=true" : "varsayılan"}`, temizle(kota));
        const y = kotaYapisi(kota);
        if (!y.okunabilir) yaz(`  ayrıştırılamadı: ${y.neden}`);
        const okunan = kotaOku(kota);
        const g = okunan?.gruplar ?? [];
        ozet.adimlar.push({ adim, uc: p, gruplar: g.length, okunabilir: y.okunabilir });
        if (g.some((x) => x.asildi)) throw Object.assign(new Error("Quota/My aşım bildiriyor (totalExceeded > 0)"), { kod: "KOTA" });
        if (mod === "teshis" && (!y.okunabilir || !okunan)) throw Object.assign(new Error(`Quota/My okunamadı (${y.neden ?? "biçim"}); D24 gereği kota tüketen istek gönderilmedi`), { kod: "KOTA" });
        sonKota = kota; sonZaman = new Date(saat()).toISOString();
      } else {
        const [, id] = p;
        const guncelDefter = kotaDefterineEkle(kotaDefteri, istemci.istekSayilari);
        const an = saat();
        const durum = hizmetDurumu(sonKota, { hizmet: "PrayerTime/Monthly", kotaDefteri: guncelDefter, kural, bugun, simdi: an });
        const iz = parametreIzni({ durum, hizmet: "PrayerTime/Monthly", parametre: String(id), kotaDefteri: guncelDefter, calisma: {}, kural, azami: 1, simdi: an });
        if (!iz.izin) throw Object.assign(new Error(`Monthly/${id} kota engeli: ${iz.sebep}`), { kod: "KOTA" });
        aktifDurum = durum;
        let gunler;
        try { gunler = await istemci.aylik(id); } finally { aktifDurum = null; }
        yaz(`Monthly/${id}: ${gunler.length} gün (${gunler[0]?.t} – ${gunler.at(-1)?.t}); yayına yazılmadı.`);
        ozet.adimlar.push({ adim, uc: `Monthly/${id}`, gun: gunler.length });
      }
    }
  } catch (e) { hata(`DURDU (adım ${adim}): ${e.kod ?? "HATA"}: ${istemci.maskele(e.message)} — kalan adımlar gönderilmedi.`); kod = 1; }
  finally {
    const yeniKota = kotaDefterineEkle(kotaDefteri, istemci.istekSayilari, { calisma: calismaId, deneme, gun: bugun });
    if (env.AWQAT_DEFTER) await defterYaz(env.AWQAT_DEFTER, defter, { calisma: env.GITHUB_RUN_ID ?? "yerel", deneme, uc: `kota-oku/${mod}`, istek: istemci.toplamIstek });
    if (env.AWQAT_KOTA_DEFTERI) {
      await kotaDefteriYaz(env.AWQAT_KOTA_DEFTERI, yeniKota);
      await kotaDurumuYaz(path.dirname(env.AWQAT_KOTA_DEFTERI), { kota: sonKota, okumaZamani: sonZaman, kotaDefteri: yeniKota, kural, bugun, simdi: sonZaman ?? saat(), kaynak: `${env.GITHUB_WORKFLOW ?? "yerel"} #${env.GITHUB_RUN_ID ?? "yerel"} (kota-oku/${mod})` });
    }
    const tablo = kotaTablosu(sonKota, { kotaDefteri: yeniKota, kural, bugun, simdi: sonZaman ?? saat() });
    const md = kotaTablosuMd(tablo);
    yaz(`KOTA_TABLO ${JSON.stringify(tablo)}`);
    yaz(md);
    if (env.GITHUB_STEP_SUMMARY) await fs.appendFile(env.GITHUB_STEP_SUMMARY, `## Diyanet kota durumu (${bugun}, ${mod})\n\nAPI = Quota/My'nin bildirdiği · BELGE = resmî dokümantasyon · DEFTER = kendi sayımımız\n\n${md}\n\nHTTP istek: ${istemci.toplamIstek}\n`);
    yaz(`HTTP istek: ${istemci.toplamIstek} ${JSON.stringify(istemci.istekSayilari)}`);
    yaz(`KOTA_OKU_OZET ${JSON.stringify({ ...ozet, http: istemci.toplamIstek, kod })}`);
  }
  return kod;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = await calistir();

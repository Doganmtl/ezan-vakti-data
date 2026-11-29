// Günlük içerik: Diyanet'in ana sayfasında yayımladığı "Günün Ayeti / Hadisi / Duası" ile
// haftanın Cuma hutbesi. Her gün çalışır, docs/v1/gunluk.json dosyasına yazar.
//
//  • Günün ayet/hadis/duası: diyanet.gov.tr ana sayfasının kendi kullandığı herkese açık adres
//    (giriş/jeton gerekmez). Diyanet yalnızca o günün içeriğini verir; geçmiş günler bu dosyada
//    birikir (en fazla 400 gün).
//  • Cuma hutbesi: Diyanet Din Hizmetleri'nin Türkçe hutbelerini toplayan açık kaynak ayna
//    (github.com/Strekeos/turkce-hutbe-api). PDF / Word / ses bağlantıları Diyanet'in kendi
//    dosyalarına gider.
//
// Günlük içerik alınamazsa (site kapalı, biçim değişti) eski kayıtlar korunur, hutbe yine güncellenir
// ve iş akışı hata koduyla biter → GitHub e-posta atar.

import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { yazToplu } from "./atomik-yaz.mjs";
import { gunlukBirlestir } from "./v1-dogrulama.mjs";
import { ayetArapcaGetir, dogrulanmisArapcaCikar } from "./gunluk-arapca.mjs";
import { AwqatIstemci } from "./resmi/awqat-adaptor.mjs";
import { defterOku, calismaSiniri, defterYaz, rezervYaz, tavanOku } from "./resmi/defter.mjs";
import { kotaDefteriOku, kotaDefterineEkle, kotaDefteriYaz, rezervasyonEkle } from "./resmi/kota-defteri.mjs";
import { hizmetDurumu, parametreIzni, kotaLogOzeti } from "./resmi/kota.mjs";
import { kotaDurumuYaz } from "./resmi/kota-tablo.mjs";
import { yapi as dailyContentYapi, arapcaAlanlari as dailyContentArapcaAlanlari } from "./resmi/gunluk-icerik-deneme.mjs";

const OUT = process.env.OUT_DIR ?? "docs/v1";
const DOSYA = path.join(OUT, "gunluk.json");
const GUNLUK_URL = process.env.GUNLUK_URL ?? "https://diyanet.gov.tr/proxy/home/daily-content?lang=tr-TR";
const GUNLUK_AR_URL = process.env.GUNLUK_AR_URL ?? "";
const HUTBE_URL = process.env.HUTBE_URL ?? "https://raw.githubusercontent.com/Strekeos/turkce-hutbe-api/main/hutbeler.json";
const UA = "ezan-vakti-data (github.com/Doganmtl/ezan-vakti-data)";
const RESMI_DAILYCONTENT_ISTEK = 3; // giriş 1 + Quota/My?includeUnused=true 1 + GET /api/DailyContent 1 (tekrar yok)

const bugun = () =>
  process.env.TODAY ?? new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());

const temiz = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

async function getJson(url) {
  let son;
  for (let deneme = 1; deneme <= 3; deneme++) {
    try {
      const r = await fetch(url, {
        headers: { "User-Agent": UA, Accept: "application/json" },
        signal: AbortSignal.timeout(Number(process.env.REQUEST_TIMEOUT_MS ?? 20_000)),
        redirect: "error",
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      son = e;
      await new Promise((ok) => setTimeout(ok, Number(process.env.RETRY_BASE_MS ?? 3000) * deneme));
    }
  }
  throw new Error(`${url}: ${son?.message ?? son}`);
}

async function istegeBagliJson(url) {
  if (!url) return null;
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(Number(process.env.REQUEST_TIMEOUT_MS ?? 15_000)),
      redirect: "error",
    });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

/**
 * Resmî Awqat `GET /api/DailyContent` (kalıcı D24 desteği; fail-closed & fail-safe).
 * Yalnız `AWQAT_EMAIL` ve `AWQAT_PASSWORD` tanımlıysa çalışır; en çok 3 HTTP isteği atar
 * (giriş + Quota/My?includeUnused=true + DailyContent; otomatik tekrar yok).
 * Kota dolu/belirsizse ya da zorunlu defter bozuk/eksikse istek atmaz; hata hâlinde Türkçe
 * günlük içeriği bozmadan `null` döner. Loglara yalnızca maskelenmiş yapı özeti yazılır.
 */
export async function resmiGunlukIcerikGetir(tarih, env = process.env) {
  if (!env.AWQAT_EMAIL || !env.AWQAT_PASSWORD) return null;
  let istemci = null;
  try {
    const sozlesme = JSON.parse(await fs.readFile(env.AWQAT_SOZLESME ?? "config/awqat-sozlesme.json", "utf8"));
    if (env.AWQAT_BASE_URL) sozlesme.baseUrl = env.AWQAT_BASE_URL; // yalnız testler (yerel sahte sunucu)
    const hamSinir = env.RESMI_TOPLAM_ISTEK_SINIRI === undefined || env.RESMI_TOPLAM_ISTEK_SINIRI === ""
      ? RESMI_DAILYCONTENT_ISTEK
      : Number(env.RESMI_TOPLAM_ISTEK_SINIRI);
    const hedefSinir = Number.isSafeInteger(hamSinir) && hamSinir >= RESMI_DAILYCONTENT_ISTEK
      ? Math.min(hamSinir, RESMI_DAILYCONTENT_ISTEK)
      : 0;
    const zorunlu = env.KOTA_DEFTERI_ZORUNLU === "evet";
    const defter = await defterOku(env.AWQAT_DEFTER, tarih, { zorunlu });
    const sinir = calismaSiniri({ envSinir: hedefSinir, tavan: tavanOku(env.GUNLUK_ISTEK_TAVANI), defter });
    const kotaDefteri = await kotaDefteriOku(env.AWQAT_KOTA_DEFTERI, tarih, { zorunlu });
    if (kotaDefteri.bozuk) {
      console.warn(`Uyarı — resmî DailyContent atlandı: kota defteri okunamadı (${kotaDefteri.sebep ?? "bozuk"}).`);
      return null;
    }
    if (defter.bozuk || sinir < RESMI_DAILYCONTENT_ISTEK) {
      console.warn(`Uyarı — resmî DailyContent atlandı: operasyonel HTTP tavanı yetmiyor veya defter bozuk (tavan ${sinir}).`);
      return null;
    }

    const calismaId = env.GITHUB_RUN_ID ?? "yerel";
    istemci = new AwqatIstemci({
      sozlesme,
      email: env.AWQAT_EMAIL,
      sifre: env.AWQAT_PASSWORD,
      toplamIstekSiniri: sinir,
      tekrarYok: true,
      timeoutMs: Number(env.REQUEST_TIMEOUT_MS ?? 20_000),
    });

    let sonKota = null;
    let sonZaman = null;
    try {
      const kota = await istemci.getir("kotaTum", {});
      sonKota = kota;
      sonZaman = new Date().toISOString();
      const ozetMetin = istemci.maskele(JSON.stringify(kotaLogOzeti(kota)));
      if (!istemci.gizliIcerir(ozetMetin)) console.log(`KOTA_OZET ${ozetMetin}`);

      const durum = hizmetDurumu(kota, { hizmet: "DailyContent", kotaDefteri, kural: sozlesme.kota, bugun: tarih });
      const pIzin = parametreIzni({ durum, hizmet: "DailyContent", parametre: "", kotaDefteri, calisma: {}, kural: sozlesme.kota, azami: 1 });
      const donemSigar = Object.values(durum.donemler ?? {}).every((d) => d.kullanim + 1 <= d.sinir - d.pay);
      if (!durum.izin || !pIzin.izin || !donemSigar) {
        const sebep = !durum.izin ? durum.sebep : !pIzin.izin ? pIzin.sebep : "DailyContent dönem sınırı dolu";
        console.warn(`Uyarı — resmî DailyContent atlandı (kota): ${istemci.maskele(sebep)}`);
        return null;
      }

      // Önceden yazma (ani kesinti koruması): DailyContent çağrısından önce 1 hak ve HTTP tavanı rezerve edilir.
      if (env.AWQAT_KOTA_DEFTERI || env.AWQAT_DEFTER) {
        if (env.AWQAT_KOTA_DEFTERI) {
          Object.assign(kotaDefteri, rezervasyonEkle(kotaDefteri, { calisma: calismaId, planlanan: [{ hizmet: "DailyContent", parametre: "" }], azami: 1, gun: tarih }));
          await kotaDefteriYaz(env.AWQAT_KOTA_DEFTERI, kotaDefteri);
        }
        if (env.AWQAT_DEFTER) {
          await rezervYaz(env.AWQAT_DEFTER, defter, { calisma: calismaId, uc: "DailyContent", istek: sinir });
        }
        if (zorunlu) {
          const { execFileSync } = await import("node:child_process");
          try { execFileSync("bash", ["scripts/defter-dali.sh", "kaydet"], { stdio: "inherit" }); }
          catch {
            console.warn("Uyarı — resmî DailyContent atlandı: önceden yazma kalıcı dala kaydedilemedi.");
            return null;
          }
        }
      }

      const veri = await istemci.getir("gunlukIcerik", {});
      const y = dailyContentYapi(veri);
      const rapor = { istek: istemci.toplamIstek, arapcaAlanlari: dailyContentArapcaAlanlari(y), yapi: y };
      const metin = istemci.maskele(JSON.stringify(rapor));
      if (istemci.gizliIcerir(metin)) console.warn("Uyarı — resmî DailyContent yapısı gizli değer içeriyor; loglanmadı.");
      else console.log(`DAILYCONTENT_YAPI ${metin}`);
      return veri;
    } catch (e) {
      console.warn(`Uyarı — resmî DailyContent alınamadı (${e.kod ?? "HATA"}): ${istemci.maskele(e.message)}`);
      return null;
    } finally {
      if (env.AWQAT_DEFTER) {
        await defterYaz(env.AWQAT_DEFTER, defter, { calisma: calismaId, uc: "DailyContent", istek: istemci.toplamIstek });
      }
      if (env.AWQAT_KOTA_DEFTERI) {
        const yeniKota = kotaDefterineEkle(kotaDefteri, istemci.istekSayilari, { calisma: calismaId });
        const yazilan = await kotaDefteriYaz(env.AWQAT_KOTA_DEFTERI, yeniKota);
        if (yazilan && sonKota) {
          await kotaDurumuYaz(path.dirname(env.AWQAT_KOTA_DEFTERI), {
            kota: sonKota,
            okumaZamani: sonZaman,
            kotaDefteri: { sayac: yazilan.sayac },
            kural: sozlesme.kota,
            bugun: tarih,
            kaynak: `${env.GITHUB_WORKFLOW ?? "yerel"} #${calismaId} (DailyContent)`,
          });
        }
      }
    }
  } catch (e) {
    const mesaj = istemci ? istemci.maskele(e.message) : String(e?.message ?? e);
    console.warn(`Uyarı — resmî DailyContent başlatılamadı: ${mesaj}`);
    return null;
  }
}

async function gununIcerigi(tarih) {
  const j = await getJson(GUNLUK_URL);
  const gunNo = Number(j?.dayOfYear) || null;
  // Diyanet günü sunucu saatine göre değiştirir; yılın günü bizim tarihle tutmuyorsa kota harcamadan ve yanlış güne yazmadan çıkalım.
  const [y, a, d] = tarih.split("-").map(Number);
  const beklenen = Math.round((Date.UTC(y, a - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000) + 1;
  // (Artık yıl sayımı farkı için 1 günlük sapmaya izin verilir.)
  if (gunNo && Math.abs(gunNo - beklenen) > 1) throw new Error(`Diyanet yılın ${gunNo}. gününü verdi, bugün ${beklenen}. gün; atlandı`);

  const resmiYanit = await resmiGunlukIcerikGetir(tarih);
  const arYanit = await istegeBagliJson(GUNLUK_AR_URL);
  const bul = (kod) => j?.items?.find((x) => x?.contentTypeCode === kod);
  const parca = async (kod) => {
    const x = bul(kod);
    let m = temiz(x?.title);
    // Diyanet uzun metinleri 255 karakterde kesiyor (kendi sitesinde de öyle görünüyor): yarım kaldığını belli et.
    if (m.length >= 250 && !/[.!?…"”'’)]$/.test(m)) {
      m = m.replace(/["“]$/, "") + "…";
      if (/^["“]/.test(m) && !/["”]/.test(m.slice(1))) m = m.slice(1); // kapanmayan tırnak
    }
    if (m.length < 10) throw new Error(`"${kod}" boş ya da eksik geldi`);
    const k = temiz(x?.source);
    let ar = dogrulanmisArapcaCikar(x, kod, j, resmiYanit)
      ?? (arYanit ? dogrulanmisArapcaCikar(x, kod, j, arYanit) : null);
    if (!ar && kod === "ayet") {
      ar = await ayetArapcaGetir(k, { ua: UA });
    }
    return ar ? { m, k, ar } : { m, k };
  };
  return {
    t: tarih,
    g: gunNo,
    ayet: await parca("ayet"),
    hadis: await parca("hadis"),
    dua: await parca("dua"),
  };
}

const diyanetMi = (u) => (typeof u === "string" && /^https:\/\/[a-z.]*diyanet\.gov\.tr\//.test(u) ? u : null);
const hutbeKaydi = (h) => ({ baslik: temiz(h.title), tarih: h.date, pdf: diyanetMi(h.pdf_url), word: diyanetMi(h.doc_url), ses: diyanetMi(h.audio_url) });
export const HUTBE_ARSIV = 52;

/**
 * Hutbe arşivi (saf): kaynaktaki geçerli Türkçe hutbeler ile mevcut arşiv birleşir (tarih anahtarlı; aynı tarihte
 * kaynağın güncel kaydı kazanır), en yeni önce en çok n kayıt. Diyanet hutbeyi Cuma'dan birkaç gün önce yayımlar;
 * en fazla 7 gün ilerisi kabul edilir. Kaynakta olmayan eski kayıtlar korunur (kaynak geçmişi kısaltsa da arşiv kaybolmaz).
 */
export function hutbeArsivi(eski, kaynakListesi, tarih, n = HUTBE_ARSIV) {
  const sinir = new Date(Date.parse(tarih) + 7 * 86_400_000).toISOString().slice(0, 10);
  const m = new Map((Array.isArray(eski) ? eski : []).filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h?.tarih ?? "") && h?.baslik).map((h) => [h.tarih, h]));
  for (const h of kaynakListesi ?? []) {
    if (h?.language !== "tr" || !/^\d{4}-\d{2}-\d{2}$/.test(h?.date ?? "") || !temiz(h?.title) || h.date > sinir) continue;
    m.set(h.date, hutbeKaydi(h));
  }
  return [...m.values()].sort((a, b) => b.tarih.localeCompare(a.tarih)).slice(0, n);
}

async function hutbeleriGetir(tarih, eskiArsiv) {
  const j = await getJson(HUTBE_URL);
  const arsiv = hutbeArsivi(eskiArsiv, Array.isArray(j) ? j : j?.data ?? [], tarih);
  if (!arsiv.length) throw new Error("Hutbe listesi boş");
  return arsiv;
}

export async function main() {
  const tarih = bugun();
  let eski = { gunler: [] };
  try {
    eski = JSON.parse(await fs.readFile(DOSYA, "utf8"));
  } catch {}

  const hatalar = [];
  let gun = null;
  let hutbe = eski.hutbe ?? null;
  let hutbeler = Array.isArray(eski.hutbeler) ? eski.hutbeler : (hutbe ? [hutbe] : []);
  try {
    gun = await gununIcerigi(tarih);
    console.log(`✓ ${tarih} günün ayeti/hadisi/duası alındı (yılın ${gun.g}. günü)`);
  } catch (e) {
    hatalar.push(`Günlük içerik: ${e.message}`);
  }
  try {
    hutbeler = await hutbeleriGetir(tarih, hutbeler);
    hutbe = hutbeler[0];
    console.log(`✓ Hutbe: ${hutbe.tarih} "${hutbe.baslik}" (arşiv ${hutbeler.length})`);
  } catch (e) {
    console.warn(`Uyarı — hutbe alınamadı, eskisi korunuyor: ${e.message}`);
  }

  const gunler = gunlukBirlestir(eski.gunler ?? [], gun);

  const yeni = {
    guncelleme: new Date().toISOString(),
    kaynak: {
      gunluk: "T.C. Diyanet İşleri Başkanlığı — diyanet.gov.tr (Günün Ayeti, Hadisi, Duası)",
      hutbe: "T.C. Diyanet İşleri Başkanlığı Din Hizmetleri Genel Müdürlüğü (ayna: github.com/Strekeos/turkce-hutbe-api)",
    },
    hutbe,           // en son yayımlanan (geriye uyumlu)
    hutbeler,        // arşiv, en yeni önce (en çok 52)
    gunler: gunler.slice(-400),
  };
  await yazToplu([[DOSYA, yeni, 1]]);

  if (hatalar.length) {
    console.error("HATA:\n" + hatalar.join("\n"));
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch((e) => {
  console.error(`HATA: ${e.message}`);
  process.exit(1);
});

// Günlük içerik: Diyanet'in ana sayfasında yayımladığı "Günün Ayeti / Hadisi / Duası" ile
// haftanın Cuma hutbesi. Her gün çalışır, docs/v1/gunluk.json dosyasına yazar.
//
//  • Günün ayet/hadis/duası: diyanet.gov.tr ana sayfasının kendi kullandığı herkese açık adres
//    (giriş/jeton gerekmez). Diyanet yalnızca o günün içeriğini verir; geçmiş günler bu dosyada
//    birikir (en fazla 400 gün).
//  • Cuma hutbesi: yalnız Diyanet Din Hizmetleri Genel Müdürlüğünün resmî sitesi ve dosyaları.
//
// Günlük içerik alınamazsa (site kapalı, biçim değişti) eski kayıtlar korunur, hutbe yine güncellenir
// ve iş akışı hata koduyla biter → GitHub e-posta atar.
//
// 0 kota koruması: docs/v1/gunluk.json içinde bugünün (t) ve doğru yılın gününün (g) geçerli ayet/hadis/dua kaydı
// zaten varsa web proxy ve resmî DailyContent hiç çağrılmaz (0 Diyanet API kotası); yalnız hutbe kaynağı kontrol edilir.
// Elle zorlamak için: `node scripts/gunluk.mjs --gunluk-zorla` veya GUNLUK_ZORLA=1.
// İçerik (günler + hutbe arşivi) değişmediyse dosya yazılmaz → yayın adımı boş commit üretmez.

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
import { disTirnakSoy, tirnakHatasi } from "./resmi/tirnak-duzenle.mjs";

const OUT = process.env.OUT_DIR ?? "docs/v1";
const DOSYA = path.join(OUT, "gunluk.json");
const GUNLUK_URL = process.env.GUNLUK_URL ?? "https://diyanet.gov.tr/proxy/home/daily-content?lang=tr-TR";
const GUNLUK_AR_URL = process.env.GUNLUK_AR_URL ?? "";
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

const RESMI_TURKCE_ALANLARI = {
  ayet: { metin: ["verse", "ayet"], kaynak: ["verseSource", "ayetSource"] },
  hadis: { metin: ["hadith", "hadis"], kaynak: ["hadithSource", "hadisSource"] },
  dua: { metin: ["pray", "prayer", "dua"], kaynak: ["praySource", "prayerSource", "duaSource"] },
};

export function metinBicimle(ham, kod) {
  // Kaynak (resmî DailyContent / web proxy) metni kimi gün "…" ya da “…” ile sarılı, kimi gün tek tarafı açık gönderiyor;
  // uygulamalar kartta kendi tırnağını eklediği için dış/yetim tırnaklar burada soyulur (bkz. scripts/resmi/tirnak-duzenle.mjs).
  let m = disTirnakSoy(temiz(ham));
  // Diyanet uzun metinleri 255 karakterde kesiyor (kendi sitesinde de öyle görünüyor): yarım kaldığını belli et.
  if (m.length >= 250 && !/[.!?…"”'’)]$/.test(m)) {
    m = disTirnakSoy(m.replace(/["“]$/, "") + "…");
  }
  if (m.length < 10) throw new Error(`"${kod}" boş ya da eksik geldi`);
  const tirnak = tirnakHatasi(m);
  if (tirnak) throw new Error(`"${kod}" metninde ${tirnak}: ${m.slice(0, 80)}`);
  return m;
}

/** Arşivdeki günlerin ayet/hadis/dua metinlerini aynı kuralla soyar (kelimelere ve kaynak alanına dokunmaz). */
export function gunlukTirnaklariniSoy(gunler) {
  return (Array.isArray(gunler) ? gunler : []).map((g) => {
    if (!g || typeof g !== "object") return g;
    const yeni = { ...g };
    for (const tur of ["ayet", "hadis", "dua"]) {
      if (g[tur] && typeof g[tur].m === "string") yeni[tur] = { ...g[tur], m: disTirnakSoy(g[tur].m) };
    }
    return yeni;
  });
}

function ilkDoluMetin(nesne, alanlar) {
  if (!nesne || typeof nesne !== "object") return "";
  for (const a of alanlar) {
    const t = temiz(nesne[a]);
    if (t) return t;
  }
  return "";
}

/**
 * Günün içeriği. Web proxy (diyanet.gov.tr) ve resmî DailyContent aynı çalışmada okunur (ek HTTP isteği yok).
 * Yılın günü bizim tarihle birebir tutmalı (±1 toleransı yok) ve başka bir tarihte kayıtlı `g` yeniden kabul edilmez;
 * proxy bayat/hatalıysa Türkçe metin ve `g` güncel resmî yanıttan üretilir. İkisi de geçersizse hata verilir.
 */
/** Takvim yılının kaçıncı günü (1-tabanlı; ISO tarih "YYYY-MM-DD"). */
export function yilinGunu(tarih) {
  const [y, a, d] = tarih.split("-").map(Number);
  return Math.round((Date.UTC(y, a - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000) + 1;
}

const gecerliParca = (p) => Boolean(p && typeof p === "object" && typeof p.m === "string" && temiz(p.m).length >= 10 && typeof p.k === "string");

/**
 * Mevcut arşivde bugünün geçerli kaydı (saf): `t === tarih`, `g === yılın günü`, ayet/hadis/dua metinleri dolu
 * ve aynı `g` başka bir tarihte kayıtlı değil. Yoksa null.
 */
export function gecerliGunKaydi(gunler, tarih) {
  if (!Array.isArray(gunler)) return null;
  const beklenen = yilinGunu(tarih);
  const kayit = gunler.find((x) => x?.t === tarih);
  if (!kayit || kayit.g !== beklenen) return null;
  if (!["ayet", "hadis", "dua"].every((k) => gecerliParca(kayit[k]))) return null;
  if (gunler.some((x) => x?.t !== tarih && x?.g === beklenen && String(x?.t ?? "").slice(0, 4) === tarih.slice(0, 4))) return null;
  return kayit;
}

/** `--gunluk-zorla` argümanı veya GUNLUK_ZORLA=1: bugünün kaydı geçerli olsa da yeniden çek. */
export function gunlukZorlaMi(argv = process.argv, env = process.env) {
  return argv.includes("--gunluk-zorla") || env.GUNLUK_ZORLA === "1";
}

export async function gununIcerigi(tarih, eskiGunler = []) {
  const beklenen = yilinGunu(tarih);
  const eskiGunNolar = new Set(
    (Array.isArray(eskiGunler) ? eskiGunler : [])
      .filter((x) => x?.t && x.t !== tarih && Number.isInteger(x?.g))
      .map((x) => x.g)
  );

  let j = null;
  let proxyHata = null;
  try {
    j = await getJson(GUNLUK_URL);
  } catch (e) {
    proxyHata = e;
  }
  const proxyGunNo = Number(j?.dayOfYear) || null;
  let proxyGecerli = false;
  if (j && !proxyHata) {
    if (proxyGunNo !== null && proxyGunNo !== beklenen) {
      proxyHata = new Error(`Diyanet yılın ${proxyGunNo}. gününü verdi, bugün ${beklenen}. gün; atlandı`);
    } else if (proxyGunNo !== null && eskiGunNolar.has(proxyGunNo)) {
      proxyHata = new Error(`Diyanet yılın ${proxyGunNo}. günü zaten önceki tarihte kayıtlı; atlandı`);
    } else {
      proxyGecerli = true;
    }
  }

  const resmiYanit = await resmiGunlukIcerikGetir(tarih);
  const rVeri = resmiYanit?.data && typeof resmiYanit.data === "object" ? resmiYanit.data : resmiYanit;
  const resmiGunNo = Number(rVeri?.dayOfYear) || null;
  const resmiTrTam = Boolean(
    ilkDoluMetin(rVeri, RESMI_TURKCE_ALANLARI.ayet.metin) &&
    ilkDoluMetin(rVeri, RESMI_TURKCE_ALANLARI.hadis.metin) &&
    ilkDoluMetin(rVeri, RESMI_TURKCE_ALANLARI.dua.metin)
  );
  let resmiHata = null;
  let resmiTrGecerli = false;
  if (rVeri) {
    if (resmiGunNo !== null && resmiGunNo !== beklenen) {
      resmiHata = new Error(`Resmî DailyContent yılın ${resmiGunNo}. gününü verdi, bugün ${beklenen}. gün; atlandı`);
    } else if (resmiGunNo !== null && eskiGunNolar.has(resmiGunNo)) {
      resmiHata = new Error(`Resmî DailyContent yılın ${resmiGunNo}. günü zaten önceki tarihte kayıtlı; atlandı`);
    } else if (resmiTrTam && (resmiGunNo === beklenen || (!proxyGecerli && resmiGunNo === null))) {
      resmiTrGecerli = true;
    }
  }

  if (!resmiTrGecerli && !proxyGecerli) {
    throw proxyHata ?? resmiHata ?? new Error("Günlük içerik alınamadı");
  }

  const arYanit = await istegeBagliJson(GUNLUK_AR_URL);
  const resmiArUygun = resmiYanit && (resmiGunNo === null || resmiGunNo === beklenen) ? resmiYanit : null;
  const bul = (kod) => (proxyGecerli ? j?.items?.find((x) => x?.contentTypeCode === kod) : null);

  const parca = async (kod) => {
    const x = bul(kod);
    const alan = RESMI_TURKCE_ALANLARI[kod];
    const hamMetin = resmiTrGecerli ? ilkDoluMetin(rVeri, alan.metin) : x?.title;
    const m = metinBicimle(hamMetin, kod);
    const k = resmiTrGecerli
      ? (ilkDoluMetin(rVeri, alan.kaynak) || temiz(x?.source))
      : temiz(x?.source);
    let ar = dogrulanmisArapcaCikar(x, kod, proxyGecerli ? j : null, resmiArUygun)
      ?? (arYanit ? dogrulanmisArapcaCikar(x, kod, proxyGecerli ? j : null, arYanit) : null);
    if (!ar && kod === "ayet") {
      ar = await ayetArapcaGetir(k, { ua: UA });
    }
    return ar ? { m, k, ar } : { m, k };
  };

  return {
    t: tarih,
    g: resmiTrGecerli ? (resmiGunNo ?? beklenen) : proxyGunNo,
    ayet: await parca("ayet"),
    hadis: await parca("hadis"),
    dua: await parca("dua"),
  };
}

const diyanetMi = (u) => typeof u === "string" && /^https:\/\//i.test(u) && resmiHutbeUrl(u) ? u : null;
const hutbeKaydi = (h) => ({ baslik: temiz(h.title), tarih: h.date, pdf: diyanetMi(h.pdf_url), word: diyanetMi(h.doc_url), ses: diyanetMi(h.audio_url) });
export const HUTBE_ARSIV = 52;

/**
 * Hutbe arşivi (saf): kaynaktaki geçerli Türkçe hutbeler ile mevcut arşiv birleşir (tarih anahtarlı; aynı tarihte
 * kaynağın güncel kaydı kazanır), en yeni önce en çok n kayıt. Diyanet hutbeyi Cuma'dan birkaç gün önce yayımlar;
 * en fazla 7 gün ilerisi kabul edilir. Kaynakta olmayan eski kayıtlar korunur (kaynak geçmişi kısaltsa da arşiv kaybolmaz).
 */
export function hutbeArsivi(eski, kaynakListesi, tarih, n = HUTBE_ARSIV) {
  const sinir = new Date(Date.parse(tarih) + 7 * 86_400_000).toISOString().slice(0, 10);
  const m = new Map((Array.isArray(eski) ? eski : []).filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h?.tarih ?? "") && h?.baslik).map((h) => [h.tarih, { ...h, pdf: diyanetMi(h.pdf), word: diyanetMi(h.word), ses: diyanetMi(h.ses) }]));
  for (const h of kaynakListesi ?? []) {
    if (h?.language !== "tr" || !/^\d{4}-\d{2}-\d{2}$/.test(h?.date ?? "") || !temiz(h?.title) || h.date > sinir) continue;
    m.set(h.date, hutbeKaydi(h));
  }
  return [...m.values()].sort((a, b) => b.tarih.localeCompare(a.tarih)).slice(0, n);
}

// Yalnız Diyanet'in resmî duyuruları ve Türkçe hutbe dosyaları; dış kaynağa yönlendirme yok.
const HUTBE_ORIGIN = "https://dinhizmetleri.diyanet.gov.tr";
const HUTBE_KAYNAK = "T.C. Diyanet İşleri Başkanlığı Din Hizmetleri Genel Müdürlüğü";
const HUTBE_GECIS = HUTBE_KAYNAK + " (önceki arşiv: doğrudan yeniden doğrulama sürüyor)";
function htmlMetin(s) {
  const named = { amp:"&", quot:'"', apos:"'", lt:"<", gt:">", nbsp:" ", ndash:"–", mdash:"—", rsquo:"’", lsquo:"‘", ccedil:"ç", Ccedil:"Ç", ouml:"ö", Ouml:"Ö", uuml:"ü", Uuml:"Ü", icirc:"î", Icirc:"Î", acirc:"â", Acirc:"Â", ucirc:"û", Ucirc:"Û" };
  return temiz(String(s).replace(/<[^>]*>/g," ").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(m,x)=>{
    if(x.startsWith("#")) { const n = x[1].toLowerCase()==="x" ? parseInt(x.slice(2),16) : Number(x.slice(1)); return n>=0 && n<=0x10ffff ? String.fromCodePoint(n) : m; }
    return named[x] ?? m;
  }).replace(/[\u200b-\u200f\ufeff]/g,"")).normalize("NFC");
}
function resmiHutbeUrl(raw, base=HUTBE_ORIGIN) {
  try { const u=new URL(raw,base); return u.origin===HUTBE_ORIGIN && !u.username && !u.password ? u : null; } catch { return null; }
}
function baglantilar(html,base) {
  const a=[];
  for(const m of String(html).matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a\s*>/gi)) {
    const u=resmiHutbeUrl((m[1]??m[2]).replace(/&amp;/gi,"&"),base);
    if(u) a.push({url:u,text:htmlMetin(m[3])});
  }
  return a;
}
function hutbeBaslik(s,url) {
  const m=htmlMetin(s).match(/^(\d{2})\.(\d{2})\.(\d{4})\s+(Cuma|(?:Kurban |Ramazan )?Bayramı?) Hutbesi\s*:\s*(.+)$/i);
  if(!m) return null;
  let date=m[3]+"-"+m[2]+"-"+m[1];
  const title=m[5].replace(/\s*\(\s*Sesli Hutbe[^)]*\)\s*$/i,"").trim();
  // Diyanet duyuru 1280 başlığında yıl yanlış; resmî PDF sayfa 1 tarihi 15.05.2026 olarak doğrulandı.
  const u=resmiHutbeUrl(url);
  if(date==="2025-05-15" && title==="Toplumsal Sorumluluklarımız" && u && (/^\/Detay\/1280(?:\/|$)/i.test(u.pathname)||u.searchParams.get("UrlSuffix")?.startsWith("1280/"))) date="2026-05-15";
  const d=new Date(date+"T00:00:00Z");
  if(!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10)!==date || (m[4].toLocaleLowerCase("tr-TR")==="cuma"&&d.getUTCDay()!==5)) return null;
  return title ? {date,title} : null;
}
export function resmiHutbeListesi(html,tarih) {
  const limit=new Date(Date.parse(tarih)+7*86400000).toISOString().slice(0,10), map=new Map();
  for(const a of baglantilar(html,HUTBE_ORIGIN)) {
    if(!(/^\/Detay\/\d+(?:\/|$)/i.test(a.url.pathname) || (a.url.pathname.toLowerCase()==="/sayfa" && a.url.searchParams.has("UrlSuffix")))) continue;
    const h=hutbeBaslik(a.text,a.url.href);
    if(h && h.date<=limit && !map.has(h.date)) map.set(h.date,{...h,url:a.url.href});
  }
  return [...map.values()].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,HUTBE_ARSIV);
}
export function resmiHutbeDetayi(html,entry) {
  const basliklar=[...String(html).matchAll(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]\s*>/gi)].map(m=>hutbeBaslik(m[1],entry.url)).filter(Boolean);
  const norm=s=>htmlMetin(s).toLocaleLowerCase("tr-TR");
  if(!basliklar.some(h=>h.date===entry.date && norm(h.title)===norm(entry.title))) throw Error("Resmî hutbe başlığı/tarihi doğrulanamadı: "+entry.date);
  const a=baglantilar(html,entry.url).filter(x=>/^\/Documents\//i.test(x.url.pathname));
  const sec=(ext,uygun)=>{const l=[...new Set(a.filter(x=>ext.test(x.url.pathname)&&uygun(norm(x.text))).map(x=>x.url.href))];return l.length===1?l[0]:null;};
  const ayni=t=>t===norm(entry.title);
  const pdf_url=sec(/\.pdf$/i,ayni),doc_url=sec(/\.docx?$/i,ayni),audio_url=sec(/\.mp3$/i,t=>t===norm("Sesli Hutbe ("+entry.title+")"));
  if(!pdf_url && !doc_url) throw Error("Resmî Türkçe hutbe dosyası doğrulanamadı: "+entry.date);
  return {language:"tr",date:entry.date,title:entry.title,pdf_url,doc_url,audio_url};
}
async function resmiHutbeHtml(url) {
  let u=resmiHutbeUrl(url);
  for(let i=0;i<4 && u;i++) {
    const r=await fetch(u.href,{headers:{"User-Agent":UA,Accept:"text/html"},signal:AbortSignal.timeout(Number(process.env.REQUEST_TIMEOUT_MS??20000)),redirect:"manual"});
    if(r.status>=300&&r.status<400) { const loc=r.headers.get("location"); u=loc?resmiHutbeUrl(loc,u.href):null; continue; }
    if(!r.ok) throw Error("Resmî hutbe HTTP "+r.status);
    return await r.text();
  }
  throw Error("Resmî hutbe yönlendirmesi reddedildi");
}
async function hutbeleriGetir(tarih,eskiArsiv,kaynakDogrulanmis) {
  // Sadece çevrimdışı testler için loopback JSON fixture; üretimde URL değiştirilemez.
  const testUrl=process.env.HUTBE_TEST_MODE==="1"?process.env.HUTBE_URL:null;
  if(testUrl) {
    const u=new URL(testUrl);
    if(u.protocol!=="http:"||u.hostname!=="127.0.0.1"||u.username||u.password) throw Error("Hutbe test kaynağı yalnız loopback olabilir");
    const j=await getJson(u.href);
    return {arsiv:hutbeArsivi(eskiArsiv,Array.isArray(j)?j:j?.data??[],tarih),tamam:true};
  }
  const liste=resmiHutbeListesi(await resmiHutbeHtml(HUTBE_ORIGIN+"/"),tarih);
  if(!liste.length) throw Error("Resmî hutbe listesi boş");
  const mevcut=new Set(eskiArsiv.map(h=>h.tarih));
  const yeni=[];
  // En yeni iki kayıt her çalışmada, eksik tarihler ise arşive eklenirken resmî sayfadan doğrulanır.
  for(const [i,h] of liste.entries()) {
    if(kaynakDogrulanmis&&i>=2&&mevcut.has(h.date)) continue;
    try { yeni.push(resmiHutbeDetayi(await resmiHutbeHtml(h.url),h)); }
    catch(e) { if(i===0) throw e; console.warn("Resmî hutbe arşivi: "+h.date+" — "+e.message); }
  }
  if(!yeni.length) throw Error("Resmî hutbe doğrulanamadı");
  if(!kaynakDogrulanmis) {
    // İlk geçişte eski üçüncü taraf başlık/tarih kayıtları doğrudan doğrulanmadan yeni kaynak adıyla yayımlanmaz.
    const resmi=hutbeArsivi([],yeni,tarih);
    const tarihler=new Set(resmi.map(h=>h.tarih));
    const enEski=resmi.at(-1)?.tarih;
    const tamam=resmi.length>=Math.min(HUTBE_ARSIV,eskiArsiv.length) && eskiArsiv.every(h=>tarihler.has(h.tarih)||(resmi.length===HUTBE_ARSIV&&h.tarih<enEski));
    // Yeni hutbe doğrudan doğrulandı; eski arşivi kaybetmeden eksik doğrulamaları sonraki kontrolde tekrar dene.
    return {arsiv:tamam?resmi:hutbeArsivi(eskiArsiv,yeni,tarih),tamam};
  }
  return {arsiv:hutbeArsivi(eskiArsiv,yeni,tarih),tamam:true};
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
  let hutbeKaynagi = eski.kaynak?.hutbe === HUTBE_KAYNAK ? HUTBE_KAYNAK : HUTBE_GECIS;
  const hutbeKaynakDogrulanmis = eski.kaynak?.hutbe === HUTBE_KAYNAK;
  const mevcut = gecerliGunKaydi(eski.gunler, tarih);
  if (mevcut && !gunlukZorlaMi()) {
    console.log(`ℹ ${tarih} günün ayeti/hadisi/duası zaten geçerli (yılın ${mevcut.g}. günü); DailyContent ve web proxy çağrılmadı (0 Diyanet API kotası). Zorlamak için --gunluk-zorla veya GUNLUK_ZORLA=1.`);
  } else {
    if (mevcut) console.log(`ℹ ${tarih} günün kaydı geçerli ama zorla yeniden çekiliyor (--gunluk-zorla / GUNLUK_ZORLA=1).`);
    try {
      gun = await gununIcerigi(tarih, eski.gunler ?? []);
      console.log(`✓ ${tarih} günün ayeti/hadisi/duası alındı (yılın ${gun.g}. günü)`);
    } catch (e) {
      hatalar.push(`Günlük içerik: ${e.message}`);
    }
  }
  try {
    const sonuc = await hutbeleriGetir(tarih, hutbeler, hutbeKaynakDogrulanmis);
    hutbeler = sonuc.arsiv;
    hutbe = hutbeler[0];
    hutbeKaynagi = sonuc.tamam ? HUTBE_KAYNAK : HUTBE_GECIS;
    console.log(`✓ Hutbe: ${hutbe.tarih} "${hutbe.baslik}" (arşiv ${hutbeler.length})`);
  } catch (e) {
    console.warn(`Uyarı — hutbe alınamadı, eskisi korunuyor: ${e.message}`);
  }

  const gunler = gunlukBirlestir(gunlukTirnaklariniSoy(eski.gunler ?? []), gun);

  const icerik = {
    kaynak: {
      gunluk: "T.C. Diyanet İşleri Başkanlığı — diyanet.gov.tr (Günün Ayeti, Hadisi, Duası)",
      hutbe: hutbeKaynagi,
    },
    hutbe,           // en son yayımlanan (geriye uyumlu)
    hutbeler,        // arşiv, en yeni önce (en çok 52)
    gunler: gunler.slice(-400),
  };
  const ayni = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const degisti = !eski.guncelleme || !["kaynak", "hutbe", "hutbeler", "gunler"].every((k) => ayni(eski[k], icerik[k]));
  if (degisti) {
    await yazToplu([[DOSYA, { guncelleme: new Date().toISOString(), ...icerik }, 1]]);
  } else {
    console.log("ℹ Günün kaydı ve hutbe değişmedi; gunluk.json yazılmadı (boş commit yok).");
  }

  if (hatalar.length) {
    console.error("HATA:\n" + hatalar.join("\n"));
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch((e) => {
  console.error(`HATA: ${e.message}`);
  process.exit(1);
});

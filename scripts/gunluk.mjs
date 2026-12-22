// Üretimde yalnız resmî Cuma hutbesi güncellenir. Mevcut günler eski istemciler için korunur.
// Eski günlük ayrıştırıcılar sadece ağ korumalı, yerel regresyon testlerinde çalışır.

import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { yazToplu } from "./atomik-yaz.mjs";
import { gunlukBirlestir, gunlukKayitDogrula } from "./v1-dogrulama.mjs";
import { ayetArapcaGetir, dogrulanmisArapcaCikar, gunNumarasiDogrula } from "./gunluk-arapca.mjs";
import { AwqatIstemci } from "./resmi/awqat-adaptor.mjs";
import { defterOku, calismaSiniri, defterYaz, rezervYaz, tavanOku, denemeOku } from "./resmi/defter.mjs";
import { kotaDefteriOku, kotaDefterineEkle, kotaDefteriYaz, rezervasyonEkle } from "./resmi/kota-defteri.mjs";
import { yerelLoopbackUrlMi, hizmetDurumu, parametreIzni, kotaLogOzeti, calismaSaati, calismaGunu, kotaZamanKontrol } from "./resmi/kota.mjs";
import { kotaDurumuYaz } from "./resmi/kota-tablo.mjs";
import { yapi as dailyContentYapi, arapcaAlanlari as dailyContentArapcaAlanlari } from "./resmi/gunluk-icerik-deneme.mjs";
import { disTirnakSoy, tirnakHatasi } from "./resmi/tirnak-duzenle.mjs";

const OUT = process.env.OUT_DIR ?? "docs/v1";
const DOSYA = path.join(OUT, "gunluk.json");
const GUNLUK_URL = process.env.GUNLUK_URL ?? "";
const GUNLUK_AR_URL = process.env.GUNLUK_AR_URL ?? "";
const UA = "ezan-vakti-data (github.com/Doganmtl/ezan-vakti-data)";
const RESMI_DAILYCONTENT_ISTEK = 3; // giriş 1 + Quota/My?includeUnused=true 1 + GET /api/DailyContent 1 (tekrar yok)

const bugun = () => calismaGunu(process.env, null, { ekUrlAlanlari: ["GUNLUK_URL", "HUTBE_URL", "KURAN_BASE_URL"] });

function yerelGunlukTesti(env = process.env) {
  const gUrl = env.GUNLUK_URL ?? GUNLUK_URL;
  const gArUrl = env.GUNLUK_AR_URL ?? GUNLUK_AR_URL;
  return globalThis[Symbol.for("ezanVakti.testAgKoruma.v1")] === true
    && !process.argv.includes("--yalniz-hutbe")
    && [gUrl, gArUrl, env.AWQAT_BASE_URL, env.KURAN_BASE_URL].every(u => !u || u === "kapali" || yerelLoopbackUrlMi(u));
}

const pozitifTamSayi = (v) => {
  if (typeof v === "number") return Number.isSafeInteger(v) && v > 0 ? v : null;
  if (typeof v === "string" && /^\d+$/.test(v.trim())) {
    const n = Number(v.trim());
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
};

// ROACH-09: Yalnız string değerler temizlenir; nesne/dizi/boolean/sayı otomatik String() dönüşümüne uğramaz.
const BOZUK_NESNE_METNI = /\[object [A-Za-z0-9_]+\]/;
const temiz = (s) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");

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
export async function resmiGunlukIcerikGetir(tarih, env = process.env, { simdi, bekle } = {}) {
  if (!yerelGunlukTesti(env) || !yerelLoopbackUrlMi(env.AWQAT_BASE_URL)) return null;
  if (!env.AWQAT_EMAIL || !env.AWQAT_PASSWORD) return null;
  let istemci = null;
  try {
    const saat = calismaSaati(env, { simdi });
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
    const deneme = denemeOku(env);
    let aktifDurum = null;
    istemci = new AwqatIstemci({
      sozlesme,
      email: env.AWQAT_EMAIL,
      sifre: env.AWQAT_PASSWORD,
      toplamIstekSiniri: sinir,
      tekrarYok: true,
      simdi: saat,
      ...(bekle ? { bekle } : {}),
      istekOncesi: ({ uc, simdi: an }) => {
        if (uc !== "gunlukIcerik") return;
        const zk = kotaZamanKontrol(aktifDurum, an);
        if (!zk.gecerli) throw Object.assign(new Error(`DailyContent kota zaman engeli: ${zk.sebep}`), { kod: "KOTA" });
      },
      timeoutMs: Number(env.REQUEST_TIMEOUT_MS ?? 20_000),
    });

    let sonKota = null;
    let sonZaman = null;
    try {
      const kota = await istemci.getir("kotaTum", {});
      sonKota = kota;
      sonZaman = new Date(saat()).toISOString();
      const ozetMetin = istemci.maskele(JSON.stringify(kotaLogOzeti(kota)));
      if (!istemci.gizliIcerir(ozetMetin)) console.log(`KOTA_OZET ${ozetMetin}`);

      const an = saat();
      const durum = hizmetDurumu(kota, { hizmet: "DailyContent", kotaDefteri, kural: sozlesme.kota, bugun: tarih, parametreli: false, simdi: an });
      const pIzin = parametreIzni({ durum, hizmet: "DailyContent", parametre: "", kotaDefteri, calisma: {}, kural: sozlesme.kota, azami: 1, simdi: an });
      const donemSigar = Object.values(durum.donemler ?? {}).every((d) => d.kullanim + 1 <= d.sinir - d.pay);
      if (!durum.izin || !pIzin.izin || !donemSigar) {
        const sebep = !durum.izin ? durum.sebep : !pIzin.izin ? pIzin.sebep : "DailyContent dönem sınırı dolu";
        console.warn(`Uyarı — resmî DailyContent atlandı (kota): ${istemci.maskele(sebep)}`);
        return null;
      }

      // Önceden yazma (ani kesinti koruması): DailyContent çağrısından önce 1 hak ve HTTP tavanı rezerve edilir.
      if (env.AWQAT_KOTA_DEFTERI || env.AWQAT_DEFTER) {
        if (env.AWQAT_KOTA_DEFTERI) {
          Object.assign(kotaDefteri, rezervasyonEkle(kotaDefteri, { calisma: calismaId, deneme, planlanan: [{ hizmet: "DailyContent", parametre: "" }], azami: 1, gun: tarih }));
          await kotaDefteriYaz(env.AWQAT_KOTA_DEFTERI, kotaDefteri);
        }
        if (env.AWQAT_DEFTER) {
          await rezervYaz(env.AWQAT_DEFTER, defter, { calisma: calismaId, deneme, uc: "DailyContent", istek: sinir });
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

      const tazeKontrol = kotaZamanKontrol(durum, saat());
      if (!tazeKontrol.gecerli) {
        console.warn(`Uyarı — resmî DailyContent atlandı (kota zamanı): ${istemci.maskele(tazeKontrol.sebep)}`);
        return null;
      }
      aktifDurum = durum;
      let veri;
      try { veri = await istemci.getir("gunlukIcerik", {}); } finally { aktifDurum = null; }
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
        await defterYaz(env.AWQAT_DEFTER, defter, { calisma: calismaId, deneme, uc: "DailyContent", istek: istemci.toplamIstek });
      }
      if (env.AWQAT_KOTA_DEFTERI) {
        const yeniKota = kotaDefterineEkle(kotaDefteri, istemci.istekSayilari, { calisma: calismaId, deneme, gun: tarih });
        const yazilan = await kotaDefteriYaz(env.AWQAT_KOTA_DEFTERI, yeniKota);
        if (yazilan && sonKota) {
          await kotaDurumuYaz(path.dirname(env.AWQAT_KOTA_DEFTERI), {
            kota: sonKota,
            okumaZamani: sonZaman,
            kotaDefteri: yazilan,
            kural: sozlesme.kota,
            bugun: tarih,
            simdi: sonZaman,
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
  if (typeof ham !== "string") {
    throw new Error(`"${kod}" metni string değil (${ham === null ? "null" : Array.isArray(ham) ? "dizi" : typeof ham})`);
  }
  // Kaynak (resmî DailyContent / web proxy) metni kimi gün "…" ya da “…” ile sarılı, kimi gün tek tarafı açık gönderiyor;
  // uygulamalar kartta kendi tırnağını eklediği için dış/yetim tırnaklar burada soyulur (bkz. scripts/resmi/tirnak-duzenle.mjs).
  let m = disTirnakSoy(temiz(ham));
  if (BOZUK_NESNE_METNI.test(m)) throw new Error(`"${kod}" metni bozuk nesne dönüşümü içeriyor`);
  // Diyanet uzun metinleri 255 karakterde kesiyor (kendi sitesinde de öyle görünüyor): yarım kaldığını belli et.
  if (m.length >= 250 && !/[.!?…"”'’)]$/.test(m)) {
    m = disTirnakSoy(m.replace(/["“]$/, "") + "…");
  }
  if (m.length < 10) throw new Error(`"${kod}" boş ya da eksik geldi`);
  const tirnak = tirnakHatasi(m);
  if (tirnak) throw new Error(`"${kod}" metninde ${tirnak}: ${m.slice(0, 80)}`);
  return m;
}

function kaynakBicimle(ham, kod) {
  if (ham === undefined || ham === null || ham === "") return "";
  if (typeof ham !== "string") {
    throw new Error(`"${kod}" kaynak alanı string değil (${Array.isArray(ham) ? "dizi" : typeof ham})`);
  }
  const k = temiz(ham);
  if (BOZUK_NESNE_METNI.test(k)) throw new Error(`"${kod}" kaynak alanı bozuk nesne dönüşümü içeriyor`);
  return k;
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

function ilkDoluMetin(nesne, alanlar, { kati = false } = {}) {
  if (!nesne || typeof nesne !== "object" || Array.isArray(nesne)) return "";
  for (const a of alanlar) {
    const ham = nesne[a];
    if (ham === undefined || ham === null) continue;
    if (typeof ham !== "string") {
      if (kati) throw new Error(`"${a}" alanı string değil (${Array.isArray(ham) ? "dizi" : typeof ham})`);
      continue;
    }
    const t = temiz(ham);
    if (BOZUK_NESNE_METNI.test(t)) {
      if (kati) throw new Error(`"${a}" alanı bozuk nesne dönüşümü içeriyor`);
      continue;
    }
    if (t) return t;
  }
  return "";
}

/**
 * Günün içeriği. Web proxy (diyanet.gov.tr) ve resmî DailyContent aynı çalışmada okunur (ek HTTP isteği yok).
 * Yılın günü bizim tarihle birebir tutmalı (±1 toleransı yok) ve başka bir tarihte kayıtlı `g` yeniden kabul edilmez;
 * proxy bayat/hatalıysa Türkçe metin ve `g` güncel resmî yanıttan üretilir. İkisi de geçersizse hata verilir.
 */
/** Katı ISO takvim günü doğrulaması (YYYY-MM-DD; 31 Şubat ve JS rollover reddedilir). */
export function gecerliIsoTarih(tarih) {
  if (typeof tarih !== "string") return false;
  const m = tarih.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const y = Number(m[1]), a = Number(m[2]), d = Number(m[3]);
  const dt = new Date(Date.UTC(y, a - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === a - 1 && dt.getUTCDate() === d;
}

/** Takvim yılının kaçıncı günü (1-tabanlı; katı ISO tarih "YYYY-MM-DD"). Geçersiz/taşmalı tarihte hata fırlatır. */
export function yilinGunu(tarih) {
  if (!gecerliIsoTarih(tarih)) throw new Error(`Geçersiz takvim tarihi: ${tarih}`);
  const [y, a, d] = tarih.split("-").map(Number);
  return Math.round((Date.UTC(y, a - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000) + 1;
}

const gecerliParca = (p) => Boolean(
  p && typeof p === "object" && !Array.isArray(p)
  && typeof p.m === "string" && temiz(p.m).length >= 10 && !BOZUK_NESNE_METNI.test(p.m) && tirnakHatasi(p.m) === null
  && typeof p.k === "string" && !BOZUK_NESNE_METNI.test(p.k)
  && (p.ar === undefined || (typeof p.ar === "string" && temiz(p.ar).length > 0 && !BOZUK_NESNE_METNI.test(p.ar)))
);

/** Aynı takvim yılında önceki geçerli tarihlerde kayıtlı gün numaraları kümesi (farklı yıl, bozuk veya gelecek tarihler hariç). */
function ayniYilOncekiGunNolari(gunler, tarih) {
  const yil = tarih.slice(0, 4);
  return new Set(
    (Array.isArray(gunler) ? gunler : [])
      .filter((x) => gecerliIsoTarih(x?.t) && x.t.slice(0, 4) === yil && x.t < tarih && Number.isInteger(x?.g))
      .map((x) => x.g)
  );
}

/**
 * Mevcut arşivde bugünün geçerli kaydı (saf): `t === tarih`, `g === yılın günü`, ayet/hadis/dua metinleri dolu,
 * tırnak hatasız ve aynı yılın önceki geçerli tarihinde aynı `g` kayıtlı değil. Yoksa null.
 */
export function gecerliGunKaydi(gunler, tarih) {
  if (!Array.isArray(gunler) || !gecerliIsoTarih(tarih)) return null;
  const beklenen = yilinGunu(tarih);
  const kayit = gunler.find((x) => x?.t === tarih);
  if (!kayit || kayit.g !== beklenen) return null;
  if (!["ayet", "hadis", "dua"].every((k) => gecerliParca(kayit[k]))) return null;
  if (ayniYilOncekiGunNolari(gunler, tarih).has(beklenen)) return null;
  return kayit;
}

/** `--gunluk-zorla` argümanı veya GUNLUK_ZORLA=1: bugünün kaydı geçerli olsa da yeniden çek. */
export function gunlukZorlaMi(argv = process.argv, env = process.env) {
  return argv.includes("--gunluk-zorla") || env.GUNLUK_ZORLA === "1";
}

export async function gununIcerigi(tarih, eskiGunler = []) {
  if (!yerelGunlukTesti()) throw new Error("Günlük metin çekimi kapalı");
  const beklenen = yilinGunu(tarih);
  const eskiGunNolar = ayniYilOncekiGunNolari(eskiGunler, tarih);

  let j = null;
  let proxyHata = null;
  try {
    j = await getJson(GUNLUK_URL);
  } catch (e) {
    proxyHata = e;
  }
  const proxyGunBilgi = j && typeof j === "object" && !Array.isArray(j) ? gunNumarasiDogrula(j) : { gecerli: false, varMi: false, gun: null };
  const proxyGunNo = proxyGunBilgi.gecerli ? proxyGunBilgi.gun : null;
  let proxyGecerli = false;
  const proxyOgeler = {};
  if (j && !proxyHata) {
    if (!j || typeof j !== "object" || Array.isArray(j)) {
      proxyHata = new Error("Diyanet proxy yanıtı nesne değil; atlandı");
    } else if (proxyGunNo === null) {
      proxyHata = new Error(`Diyanet yılın gün numarasını vermedi veya geçersiz/çelişkili verdi (beklenen ${beklenen}); atlandı`);
    } else if (proxyGunNo !== beklenen) {
      proxyHata = new Error(`Diyanet yılın ${proxyGunNo}. gününü verdi, bugün ${beklenen}. gün; atlandı`);
    } else if (eskiGunNolar.has(proxyGunNo)) {
      proxyHata = new Error(`Diyanet yılın ${proxyGunNo}. günü zaten önceki tarihte kayıtlı; atlandı`);
    } else if (!Array.isArray(j.items)) {
      proxyHata = new Error("Diyanet proxy items alanı dizi değil; atlandı");
    } else {
      try {
        for (const kod of ["ayet", "hadis", "dua"]) {
          const oge = j.items.find((x) => x && typeof x === "object" && x.contentTypeCode === kod);
          if (!oge) throw new Error(`proxy "${kod}" öğesi eksik`);
          metinBicimle(oge.title, kod);
          kaynakBicimle(oge.source, kod);
          proxyOgeler[kod] = oge;
        }
        proxyGecerli = true;
      } catch (e) {
        proxyHata = new Error(`Diyanet proxy içeriği geçersiz (${e.message}); atlandı`);
      }
    }
  }

  const resmiYanit = await resmiGunlukIcerikGetir(tarih);
  const resmiGunBilgi = resmiYanit && typeof resmiYanit === "object" && !Array.isArray(resmiYanit)
    ? gunNumarasiDogrula(resmiYanit)
    : { gecerli: false, varMi: false, gun: null };
  const rVeri = resmiYanit?.data && typeof resmiYanit.data === "object" && !Array.isArray(resmiYanit.data)
    ? resmiYanit.data
    : (resmiYanit && typeof resmiYanit === "object" && !Array.isArray(resmiYanit) ? resmiYanit : null);
  const resmiGunHamVar = resmiGunBilgi.varMi;
  const resmiGunNo = resmiGunBilgi.gecerli ? resmiGunBilgi.gun : null;
  let resmiHata = null;
  let resmiTrTam = false;
  if (rVeri) {
    try {
      for (const kod of ["ayet", "hadis", "dua"]) {
        metinBicimle(ilkDoluMetin(rVeri, RESMI_TURKCE_ALANLARI[kod].metin, { kati: true }), kod);
        kaynakBicimle(ilkDoluMetin(rVeri, RESMI_TURKCE_ALANLARI[kod].kaynak, { kati: true }), kod);
      }
      resmiTrTam = true;
    } catch (e) {
      resmiHata = e;
    }
  }
  let resmiTrGecerli = false;
  if (rVeri) {
    if (resmiGunHamVar && resmiGunNo === null) {
      resmiHata = new Error(`Resmî DailyContent geçersiz veya çelişkili dayOfYear verdi (beklenen ${beklenen}); atlandı`);
    } else if (resmiGunNo !== null && resmiGunNo !== beklenen) {
      resmiHata = new Error(`Resmî DailyContent yılın ${resmiGunNo}. gününü verdi, bugün ${beklenen}. gün; atlandı`);
    } else if (eskiGunNolar.has(resmiGunNo ?? beklenen)) {
      resmiHata = new Error(`Resmî DailyContent yılın ${resmiGunNo ?? beklenen}. günü zaten önceki tarihte kayıtlı; atlandı`);
    } else if (!resmiGunHamVar) {
      resmiHata = new Error(`Resmî DailyContent dayOfYear alanı vermedi (beklenen ${beklenen}); atlandı`);
    } else if (resmiTrTam && resmiGunNo === beklenen) {
      resmiTrGecerli = true;
    }
  }

  if (!resmiTrGecerli && !proxyGecerli) {
    throw proxyHata ?? resmiHata ?? new Error("Günlük içerik alınamadı");
  }

  const arYanit = await istegeBagliJson(GUNLUK_AR_URL);
  // ROACH-08-C: Resmî yanıtın Arapçası yalnız katman-tutarlı dayOfYear === beklenen doğrulandığında aday olur.
  const resmiArUygun = resmiYanit && resmiGunBilgi.gecerli && resmiGunNo === beklenen ? resmiYanit : null;
  const bul = (kod) => (proxyGecerli ? (proxyOgeler[kod] ?? null) : null);

  const parca = async (kod) => {
    const x = bul(kod);
    const alan = RESMI_TURKCE_ALANLARI[kod];
    const resmiHam = resmiTrGecerli ? ilkDoluMetin(rVeri, alan.metin, { kati: true }) : null;
    const hamMetin = resmiTrGecerli ? resmiHam : x?.title;
    const m = metinBicimle(hamMetin, kod);
    const resmiKaynak = resmiTrGecerli ? kaynakBicimle(ilkDoluMetin(rVeri, alan.kaynak, { kati: true }), kod) : "";
    const proxyKaynak = proxyGecerli ? kaynakBicimle(x?.source, kod) : "";
    const kaynakNorm = (s) => s.replace(/^[(\s]+|[)\s]+$/g, "").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ").toLocaleLowerCase("tr-TR");
    const kaynaklarAyni = Boolean(resmiKaynak && proxyKaynak && kaynakNorm(resmiKaynak) === kaynakNorm(proxyKaynak));
    // Bölüm 18: Farklı veya eksik kaynak referansında yalnız Türkçe metin eşitliğiyle başka kaynaktan Arapça/kaynak taşınmaz.
    const proxyAyniMetin = Boolean(
      proxyGecerli && x?.title && resmiHam
      && disTirnakSoy(temiz(x.title)) === disTirnakSoy(temiz(resmiHam))
      && kaynaklarAyni
    );
    if (resmiTrGecerli && proxyGecerli && x?.title && !proxyAyniMetin) {
      console.warn(`ℹ ${kod}: DailyContent ile web proxy metni veya kaynağı eşleşmedi; resmî DailyContent esas alındı, proxy alanları karıştırılmadı.`);
    }
    const k = resmiTrGecerli ? resmiKaynak : proxyKaynak;
    // ROACH-08-A/B/C: Ortak eşleşme motoru gün tutarlılığı + çelişkisizlik + pozitif içerik/kaynak/kimlik kanıtı arar;
    // Türkçe karşılığın eksikliği asla eşleşme kanıtı sayılmaz.
    let ar = null;
    if (resmiTrGecerli) {
      ar = dogrulanmisArapcaCikar(null, kod, resmiYanit, null);
      if (!ar && proxyGecerli && proxyAyniMetin) {
        ar = dogrulanmisArapcaCikar(x, kod, j, arYanit);
      }
    } else {
      ar = dogrulanmisArapcaCikar(x, kod, j, resmiArUygun)
        ?? (arYanit ? dogrulanmisArapcaCikar(x, kod, j, arYanit) : null);
    }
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

/** Aynı güne denk gelen Cuma ve Bayram hutbelerinin birbirini ezmemesi için kararlı tür anahtarı (v1 JSON şeması değişmez). */
const BAYRAM_BASLIK_RE = /(?<![\p{L}\p{N}])(?:(?:ramazan|kurban)\s+)?bayram(?:ı|i)?(?![\p{L}\p{N}])/iu;
export function hutbeTuru(baslik, tur = null) {
  if (tur === "bayram" || tur === "cuma") return tur;
  return BAYRAM_BASLIK_RE.test(String(baslik ?? "")) ? "bayram" : "cuma";
}
export function hutbeAnahtari(tarih, baslik, tur = null) {
  return `${tarih}|${hutbeTuru(baslik, tur)}`;
}
const hutbeBaslikNorm = (s) => temiz(String(s ?? "")).toLocaleLowerCase("tr-TR");
const ayniHutbeKaydiMi = (a, b) => a.tarih === b.tarih && (
  hutbeBaslikNorm(a.baslik) === hutbeBaslikNorm(b.baslik)
  || (Boolean(a.pdf) && a.pdf === b.pdf)
  || (Boolean(a.word) && a.word === b.word)
);

/**
 * Hutbe arşivi (saf): kaynaktaki geçerli Türkçe hutbeler ile mevcut arşiv birleşir (tarih+tür anahtarlı; aynı tarih ve
 * aynı türde kaynağın güncel kaydı kazanır, aynı güne denk gelen Cuma ve Bayram hutbeleri birbirini ezmez, aynı
 * başlık/PDF taşıyan kayıt tür sezgisi farklı olsa da duplike olmaz), en yeni önce en çok n kayıt. Diyanet hutbeyi
 * Cuma'dan birkaç gün önce yayımlar; en fazla 7 gün ilerisi kabul edilir. Kaynakta olmayan eski kayıtlar korunur.
 */
export function hutbeArsivi(eski, kaynakListesi, tarih, n = HUTBE_ARSIV) {
  if (!gecerliIsoTarih(tarih)) throw new Error(`Geçersiz hutbe arşivi tarihi: ${tarih}`);
  if (!Array.isArray(eski)) throw new Error("Geçersiz mevcut hutbe arşivi (dizi değil)");
  const m = new Map();
  for (const h of eski) {
    if (!h || typeof h !== "object" || Array.isArray(h) || !gecerliIsoTarih(h.tarih) || typeof h.baslik !== "string" || !h.baslik.trim()) {
      throw new Error(`Mevcut hutbe arşivinde geçersiz kayıt: ${String(h?.tarih)}`);
    }
    const kayit = { baslik: h.baslik, tarih: h.tarih, pdf: diyanetMi(h.pdf), word: diyanetMi(h.word), ses: diyanetMi(h.ses) };
    for (const [k, v] of m.entries()) { if (ayniHutbeKaydiMi(v, kayit)) m.delete(k); }
    m.set(hutbeAnahtari(kayit.tarih, kayit.baslik), kayit);
  }
  const sinir = new Date(Date.parse(tarih + "T00:00:00Z") + 7 * 86_400_000).toISOString().slice(0, 10);
  for (const h of kaynakListesi ?? []) {
    if (h?.language !== "tr" || !gecerliIsoTarih(h?.date) || !temiz(h?.title) || h.date > sinir) continue;
    const kayit = hutbeKaydi(h);
    for (const [k, v] of m.entries()) { if (ayniHutbeKaydiMi(v, kayit)) m.delete(k); }
    m.set(hutbeAnahtari(kayit.tarih, kayit.baslik, h.tur), kayit);
  }
  return [...m.entries()]
    .sort(([ka, a], [kb, b]) => b.tarih.localeCompare(a.tarih) || ka.localeCompare(kb) || a.baslik.localeCompare(b.baslik, "tr"))
    .map(([, v]) => v)
    .slice(0, n);
}

// Yalnız Diyanet'in resmî duyuruları ve Türkçe hutbe dosyaları; dış kaynağa yönlendirme yok.
const HUTBE_ORIGIN = "https://dinhizmetleri.diyanet.gov.tr";
const HUTBE_KAYNAK = "T.C. Diyanet İşleri Başkanlığı Din Hizmetleri Genel Müdürlüğü";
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
  const tur=/bayram/i.test(m[4])?"bayram":"cuma";
  // Diyanet duyuru 1280 başlığında yıl yanlış; resmî PDF sayfa 1 tarihi 15.05.2026 olarak doğrulandı.
  const u=resmiHutbeUrl(url);
  if(date==="2025-05-15" && title==="Toplumsal Sorumluluklarımız" && u && (/^\/Detay\/1280(?:\/|$)/i.test(u.pathname)||u.searchParams.get("UrlSuffix")?.startsWith("1280/"))) date="2026-05-15";
  const d=new Date(date+"T00:00:00Z");
  if(!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10)!==date || (tur==="cuma"&&d.getUTCDay()!==5)) return null;
  return title ? {date,title,tur} : null;
}
export function resmiHutbeListesi(html,tarih) {
  if (!gecerliIsoTarih(tarih)) throw new Error(`Geçersiz hutbe liste tarihi: ${tarih}`);
  const limit=new Date(Date.parse(tarih + "T00:00:00Z")+7*86400000).toISOString().slice(0,10), map=new Map();
  for(const a of baglantilar(html,HUTBE_ORIGIN)) {
    if(!(/^\/Detay\/\d+(?:\/|$)/i.test(a.url.pathname) || (a.url.pathname.toLowerCase()==="/sayfa" && a.url.searchParams.has("UrlSuffix")))) continue;
    const h=hutbeBaslik(a.text,a.url.href);
    const key=h?hutbeAnahtari(h.date,h.title,h.tur):null;
    if(h && h.date<=limit && !map.has(key)) map.set(key,{...h,url:a.url.href});
  }
  return [...map.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.tur.localeCompare(b.tur)||a.title.localeCompare(b.title,"tr")).slice(0,HUTBE_ARSIV);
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
  return {language:"tr",date:entry.date,title:entry.title,tur:hutbeTuru(entry.title,entry.tur),pdf_url,doc_url,audio_url};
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
async function hutbeleriGetir(tarih,eskiArsiv) {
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
  const mevcut=new Set(eskiArsiv.map(h=>hutbeAnahtari(h.tarih,h.baslik)));
  const yeni=[];
  // En yeni iki kayıt her çalışmada, eksik tarih+tür kayıtları ise arşive eklenirken resmî sayfadan doğrulanır.
  for(const [i,h] of liste.entries()) {
    if(i>=2&&mevcut.has(hutbeAnahtari(h.date,h.title,h.tur))) continue;
    try { yeni.push(resmiHutbeDetayi(await resmiHutbeHtml(h.url),h)); }
    catch(e) { if(i===0) throw e; console.warn("Resmî hutbe arşivi: "+h.date+" — "+e.message); }
  }
  if(!yeni.length) throw Error("Resmî hutbe doğrulanamadı");
  return {arsiv:hutbeArsivi(eskiArsiv,yeni,tarih),tamam:true};
}

export async function main() {
  const tarih = bugun();
  if (!gecerliIsoTarih(tarih)) throw new Error(`Geçersiz çalışma tarihi (TODAY): ${tarih}`);
  let eski = { gunler: [] };
  try {
    const okunan = JSON.parse(await fs.readFile(DOSYA, "utf8"));
    if (!okunan || typeof okunan !== "object" || Array.isArray(okunan)) {
      throw new Error("kök JSON nesne değil");
    }
    if (okunan.gunler !== undefined) {
      if (!Array.isArray(okunan.gunler)) throw new Error("gunler alanı dizi değil");
      // ROACH-09: Eski arşivdeki her kaydın tarih, gün ve içerik parçaları herhangi bir ağ isteği/yazım öncesi tam doğrulanır.
      for (const x of okunan.gunler) {
        gunlukKayitDogrula(x, "eski günlük kayıt");
      }
    }
    if (okunan.kaynak?.hutbe === HUTBE_KAYNAK) {
      if (okunan.hutbeler !== undefined) {
        if (!Array.isArray(okunan.hutbeler)) throw new Error("hutbeler alanı dizi değil");
        for (const h of okunan.hutbeler) {
          if (!h || typeof h !== "object" || Array.isArray(h) || !gecerliIsoTarih(h.tarih) || typeof h.baslik !== "string" || !h.baslik.trim()) {
            throw new Error(`hutbeler içinde geçersiz kayıt: ${String(h?.tarih)}`);
          }
        }
      }
      if (okunan.hutbe !== undefined && okunan.hutbe !== null) {
        if (typeof okunan.hutbe !== "object" || Array.isArray(okunan.hutbe) || !gecerliIsoTarih(okunan.hutbe.tarih) || typeof okunan.hutbe.baslik !== "string" || !okunan.hutbe.baslik.trim()) {
          throw new Error(`hutbe alanında geçersiz kayıt: ${String(okunan.hutbe?.tarih)}`);
        }
      }
    }
    eski = okunan;
  } catch (e) {
    if (e?.code !== "ENOENT") throw new Error(`Mevcut ${DOSYA} okunamadı veya bozuk: ${e?.message ?? e}`);
  }

  const yalnizHutbe = !yerelGunlukTesti() || !process.env.GUNLUK_URL;
  const hatalar = [];
  let gun = null;
  // Kaynağı doğrudan doğrulanmamış önceki arşiv hiçbir koşulda yeniden yayımlanmaz.
  const hutbeKaynakDogrulanmis = eski.kaynak?.hutbe === HUTBE_KAYNAK;
  let hutbe = hutbeKaynakDogrulanmis ? (eski.hutbe ?? null) : null;
  let hutbeler = hutbeKaynakDogrulanmis && Array.isArray(eski.hutbeler) ? eski.hutbeler : (hutbe ? [hutbe] : []);
  const mevcut = gecerliGunKaydi(eski.gunler, tarih);
  if (yalnizHutbe) {
    if (!hutbeKaynakDogrulanmis || !Array.isArray(eski.gunler)) throw new Error("Doğrulanmış hutbe arşivi gerekli");
    console.log("Yalnız hutbe kontrolü. Günlük arşiv korunuyor.");
  } else if (mevcut && !gunlukZorlaMi()) {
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
    const sonuc = await hutbeleriGetir(tarih, hutbeler);
    hutbeler = sonuc.arsiv;
    hutbe = hutbeler[0] ?? null;
    if (hutbe) console.log(`✓ Hutbe: ${hutbe.tarih} "${hutbe.baslik}" (arşiv ${hutbeler.length})`);
  } catch (e) {
    if (yalnizHutbe) throw e;
    console.warn(`Uyarı — hutbe alınamadı, eskisi korunuyor: ${e.message}`);
  }

  const gunler = yalnizHutbe ? eski.gunler : gunlukBirlestir(gunlukTirnaklariniSoy(eski.gunler ?? []), gun);

  const icerik = yalnizHutbe ? { ...eski, hutbe, hutbeler } : {
    kaynak: {
      gunluk: "T.C. Diyanet İşleri Başkanlığı — diyanet.gov.tr (Günün Ayeti, Hadisi, Duası)",
      hutbe: HUTBE_KAYNAK,
    },
    hutbe,           // en son yayımlanan (geriye uyumlu)
    hutbeler,        // arşiv, en yeni önce (en çok 52)
    gunler: gunler.slice(-400),
  };
  const ayni = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const degisti = !eski.guncelleme || !["kaynak", "hutbe", "hutbeler", "gunler"].every((k) => ayni(eski[k], icerik[k]));
  if (degisti) {
    const cikti = { guncelleme: "", ...icerik };
    cikti.guncelleme = new Date().toISOString();
    await yazToplu([[DOSYA, cikti, 1]]);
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

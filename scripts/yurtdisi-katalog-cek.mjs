// Kalıcı yurt dışı katalog üreticisi (Faz 1A).
// Önce Place/Countries + Place/GetAllStates + Place/GetAllCities (3 istek) yolunu dener;
// toplu uçlar 404/405 dönerse yalnızca scripts/yurtdisi-faz1-ulkeler.json içindeki 21 öncelikli
// ülke için D24 kotalı parametreli States/{countryId} + Cities/{stateId} yedeğine düşer.
// Türkiye (countryId=2) her zaman hariç tutulur; mevcut docs/v1/ Türkiye hattına dokunulmaz.

import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { yazToplu } from "./atomik-yaz.mjs";
import { AwqatIstemci } from "./resmi/awqat-adaptor.mjs";
import { defterOku, calismaSiniri, defterYaz, rezervYaz, tavanOku } from "./resmi/defter.mjs";
import { kotaDefteriOku, kotaDefterineEkle, kotaDefteriYaz, rezervasyonEkle } from "./resmi/kota-defteri.mjs";
import { hizmetDurumu, parametreIzni } from "./resmi/kota.mjs";
import { nfcAd, aramaAnahtari, katalogCek, yurtdisiKatalogDogrula } from "./resmi/yurtdisi-katalog.mjs";

export const TURKIYE_ID = 2;
const VARSAYILAN_OUT = "docs/v1/yurtdisi";
const FAZ1_DOSYA = "scripts/yurtdisi-faz1-ulkeler.json";
const SOZLESME_DOSYA = "config/awqat-sozlesme.json";

const bugunIstanbul = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());

export function kapsamiCoz(argv = process.argv.slice(2), env = process.env) {
  const arg = argv.find((a) => a.startsWith("--kapsam="));
  const deger = (arg ? arg.slice("--kapsam=".length) : env.KAPSAM ?? "faz1").trim().toLowerCase();
  if (!["faz1", "tumu"].includes(deger)) throw Error(`geçersiz --kapsam değeri: ${deger} (faz1|tumu beklenir)`);
  return deger;
}

/** Faz 1 ülke yapılandırmasından (iso2 / ad / adYerel) hızlı eşleme tablosu kurar. */
export function faz1EsleyiciKur(faz1Listesi) {
  const isoSet = new Set();
  const adHaritasi = new Map();
  for (const u of faz1Listesi) {
    const iso = String(u.iso2 ?? "").toUpperCase();
    if (iso) isoSet.add(iso);
    for (const parca of [u.ad, ...(String(u.adYerel ?? "").split("/"))]) {
      const temiz = parca.trim();
      if (temiz) adHaritasi.set(aramaAnahtari(temiz), u);
    }
  }
  return (hamUlke) => {
    const kod = String(hamUlke?.iso2 ?? hamUlke?.code ?? "").trim().toUpperCase();
    if (kod && isoSet.has(kod)) return faz1Listesi.find((x) => x.iso2 === kod) ?? null;
    for (const aday of [hamUlke?.ad, hamUlke?.name, hamUlke?.adYerel]) {
      if (!aday) continue;
      const bul = adHaritasi.get(aramaAnahtari(String(aday)));
      if (bul) return bul;
    }
    return null;
  };
}

/** Katalog verisini Türkiye (id=2) hariç, deterministik ID sıralı ve NFC biçimli dosya haritasına dönüştürür. */
export function katalogDosyalariniHazirla(katalog, { faz1Listesi, kapsam, simdi = new Date().toISOString() }) {
  const esleFaz1 = faz1EsleyiciKur(faz1Listesi);
  const tumUlkeler = katalog.ulkeler
    .filter((u) => u.id !== TURKIYE_ID)
    .map((u) => {
      const f1 = esleFaz1(u);
      const kayit = {
        id: u.id,
        ad: nfcAd(f1?.ad ?? u.ad),
        adYerel: nfcAd(u.adYerel ?? f1?.adYerel ?? u.ad),
      };
      if (f1?.iso2) kayit.iso2 = f1.iso2;
      return kayit;
    })
    .sort((a, b) => a.id - b.id);

  const faz1UlkeIdleri = new Set(tumUlkeler.filter((u) => esleFaz1(u) !== null).map((u) => u.id));
  const hedefUlkeler = kapsam === "faz1" ? tumUlkeler.filter((u) => faz1UlkeIdleri.has(u.id)) : tumUlkeler;
  const hedefUlkeSet = new Set(hedefUlkeler.map((u) => u.id));

  const eyaletler = katalog.eyaletler
    .filter((e) => e.countryId !== TURKIYE_ID && hedefUlkeSet.has(e.countryId))
    .map((e) => ({ id: e.id, countryId: e.countryId, ad: nfcAd(e.ad), adYerel: nfcAd(e.adYerel ?? e.ad) }))
    .sort((a, b) => a.id - b.id);
  const eyaletSet = new Set(eyaletler.map((e) => e.id));
  const faz1EyaletSet = new Set(eyaletler.filter((e) => faz1UlkeIdleri.has(e.countryId)).map((e) => e.id));

  const sehirler = katalog.sehirler
    .filter((s) => eyaletSet.has(s.stateId))
    .map((s) => ({
      ad: nfcAd(s.ad),
      adYerel: nfcAd(s.adYerel ?? s.ad),
      vakitIlceId: s.vakitIlceId ?? s.id,
      stateId: s.stateId,
    }))
    .sort((a, b) => a.vakitIlceId - b.vakitIlceId);

  yurtdisiKatalogDogrula({ ulkeler: hedefUlkeler, eyaletler, sehirler });

  const eyaletGruplari = new Map();
  for (const e of eyaletler) {
    if (!eyaletGruplari.has(e.countryId)) eyaletGruplari.set(e.countryId, []);
    eyaletGruplari.get(e.countryId).push({ id: e.id, ad: e.ad, adYerel: e.adYerel });
  }
  const sehirGruplari = new Map();
  for (const s of sehirler) {
    if (!sehirGruplari.has(s.stateId)) sehirGruplari.set(s.stateId, []);
    sehirGruplari.get(s.stateId).push({ ad: s.ad, adYerel: s.adYerel, vakitIlceId: s.vakitIlceId });
  }

  const faz1SehirSayisi = sehirler.filter((s) => faz1EyaletSet.has(s.stateId)).length;
  const meta = {
    surum: 1,
    guncelleme: simdi,
    kapsam,
    yontem: katalog.yontem,
    istekSayisi: katalog.istekSayisi,
    ulkeSayisi: hedefUlkeler.length,
    eyaletSayisi: eyaletler.length,
    sehirSayisi: sehirler.length,
    faz1UlkeSayisi: hedefUlkeler.filter((u) => faz1UlkeIdleri.has(u.id)).length,
    faz1SehirSayisi,
    turkiyeHaric: true,
  };

  const dosyalar = new Map();
  dosyalar.set("ulkeler.json", hedefUlkeler);
  for (const [countryId, liste] of [...eyaletGruplari.entries()].sort((a, b) => a[0] - b[0])) {
    dosyalar.set(`eyaletler/${countryId}.json`, liste);
  }
  for (const [stateId, liste] of [...sehirGruplari.entries()].sort((a, b) => a[0] - b[0])) {
    dosyalar.set(`sehirler/${stateId}.json`, liste);
  }
  dosyalar.set("meta.json", meta);
  return { meta, dosyalar };
}

/**
 * Yurt dışı katalog çekimi ve atomik yazım (bağımlılık enjeksiyonlu, çevrimdışı test edilebilir).
 * Canlı çalıştırmada kota defteri rezervasyonu ve D24 parametre sınırları zorunlu olarak uygulanır.
 */
export async function yurtdisiKatalogCalistir({
  istemci,
  outDir = VARSAYILAN_OUT,
  kapsam = "faz1",
  faz1Listesi,
  simdi = new Date().toISOString(),
  kota = null,
  kotaDefteri = null,
  sozlesme = null,
  bugun = bugunIstanbul(),
} = {}) {
  const esleFaz1 = faz1EsleyiciKur(faz1Listesi);

  // D24 kota kontrolü: canlı kota yanıtı verildiyse Place/Countries iznini doğrula.
  if (kota && sozlesme && kotaDefteri) {
    const durum = hizmetDurumu(kota, { hizmet: "Place/Countries", kotaDefteri, kural: sozlesme.kota, bugun });
    const izin = parametreIzni({ durum, hizmet: "Place/Countries", parametre: "", kotaDefteri, calisma: {}, kural: sozlesme.kota, azami: 1 });
    if (!durum.izin || !izin.izin) throw Error(`D24 kota engeli (Place/Countries): ${durum.sebep ?? izin.sebep ?? "dolu"}`);
  }

  // Katalog çekimi: önce toplu 3 istek (Countries + GetAllStates + GetAllCities),
  // 404/405 hatasında otomatik olarak YALNIZ Faz 1 (21 öncelikli ülke) için kademeli yedek.
  let hamKatalog;
  let istekSayisi = 0;
  const cagir = async (uc, params = {}) => {
    istekSayisi++;
    return await istemci.getir(uc, params);
  };
  const hamUlkeler = await cagir("ulkeler", {});
  const ulkeler = (Array.isArray(hamUlkeler) ? hamUlkeler : [])
    .map((u) => ({
      id: Number(u.id),
      ad: nfcAd(u.ad ?? u.name ?? u.code ?? ""),
      adYerel: nfcAd(u.adYerel ?? u.name ?? u.ad ?? u.code ?? ""),
      code: u.code ?? u.iso2,
    }))
    .filter((u) => Number.isSafeInteger(u.id) && u.id > 0 && u.id !== TURKIYE_ID);

  const faz1Idleri = ulkeler.filter((u) => esleFaz1(u) !== null).map((u) => u.id);
  const sarici = {
    async getir(uc, params) {
      if (uc === "ulkeler") return ulkeler;
      return await istemci.getir(uc, params);
    },
  };

  try {
    const hamEyaletler = await cagir("tumEyaletler", {});
    const hamSehirler = await cagir("tumSehirler", {});
    const eyaletler = (Array.isArray(hamEyaletler) ? hamEyaletler : [])
      .map((e) => ({
        id: Number(e.id),
        countryId: Number(e.countryId ?? e.ulkeId),
        ad: nfcAd(e.ad ?? e.name ?? ""),
        adYerel: nfcAd(e.adYerel ?? e.name ?? e.ad ?? ""),
      }))
      .filter((e) => Number.isSafeInteger(e.id) && e.id > 0 && e.countryId !== TURKIYE_ID);
    const sehirler = (Array.isArray(hamSehirler) ? hamSehirler : [])
      .map((c) => ({
        id: Number(c.id),
        vakitIlceId: Number(c.id),
        stateId: Number(c.stateId ?? c.eyaletId),
        ad: nfcAd(c.ad ?? c.name ?? ""),
        adYerel: nfcAd(c.adYerel ?? c.name ?? c.ad ?? ""),
      }))
      .filter((c) => Number.isSafeInteger(c.id) && c.id > 0);
    hamKatalog = { yontem: "toplu", istekSayisi, ulkeler, eyaletler, sehirler };
  } catch {
    // Toplu uçlar 404/405 ile desteklenmiyorsa yalnızca Faz 1 öncelikli ülkelerle kademeli yedek.
    const yedek = await katalogCek(sarici, { ulkeIdleri: faz1Idleri, maxUlke: faz1Listesi.length });
    hamKatalog = {
      ...yedek,
      yontem: "kademeli",
      istekSayisi: istekSayisi + Math.max(0, yedek.istekSayisi - 1),
    };
  }

  const { meta, dosyalar } = katalogDosyalariniHazirla(hamKatalog, { faz1Listesi, kapsam, simdi });
  await yazToplu(
    [...dosyalar.entries()].map(([goreli, veri]) => [path.join(outDir, goreli), veri, 2]),
  );
  return { meta, dosyaSayisi: dosyalar.size };
}

async function ana() {
  const kapsam = kapsamiCoz(process.argv.slice(2), process.env);
  const env = process.env;
  if (!env.AWQAT_EMAIL || !env.AWQAT_PASSWORD) throw Error("AWQAT_EMAIL ve AWQAT_PASSWORD zorunludur");

  const sozlesme = JSON.parse(await fs.readFile(env.AWQAT_SOZLESME ?? SOZLESME_DOSYA, "utf8"));
  if (env.AWQAT_BASE_URL) sozlesme.baseUrl = env.AWQAT_BASE_URL;
  const faz1 = JSON.parse(await fs.readFile(env.FAZ1_ULKELER ?? FAZ1_DOSYA, "utf8")).ulkeler;
  const bugun = env.TODAY ?? bugunIstanbul();
  const zorunlu = env.KOTA_DEFTERI_ZORUNLU === "evet";
  const calismaId = env.GITHUB_RUN_ID ?? "yerel";

  const defter = await defterOku(env.AWQAT_DEFTER, bugun, { zorunlu });
  const hamSinir = Number(env.RESMI_TOPLAM_ISTEK_SINIRI ?? 110);
  const sinir = calismaSiniri({ envSinir: hamSinir, tavan: tavanOku(env.GUNLUK_ISTEK_TAVANI), defter });
  const kotaDefteri = await kotaDefteriOku(env.AWQAT_KOTA_DEFTERI, bugun, { zorunlu, calisma: calismaId });
  if (defter.bozuk || kotaDefteri.bozuk || sinir < 5) {
    throw Error(`Kota/defter koruması nedeniyle katalog çekimi durduruldu (tavan=${sinir})`);
  }

  const istemci = new AwqatIstemci({
    sozlesme,
    email: env.AWQAT_EMAIL,
    sifre: env.AWQAT_PASSWORD,
    toplamIstekSiniri: sinir,
    timeoutMs: Number(env.REQUEST_TIMEOUT_MS ?? 20_000),
  });

  try {
    const kota = await istemci.getir("kotaTum", {});
    // İstek öncesi rezervasyon (ani kesinti koruması)
    if (env.AWQAT_KOTA_DEFTERI) {
      const rez = rezervasyonEkle(kotaDefteri, {
        calisma: calismaId,
        planlanan: [
          { hizmet: "Place/Countries", parametre: "" },
          { hizmet: "Place/States", parametre: "" },
          { hizmet: "Place/Cities", parametre: "" },
        ],
        azami: 1,
        gun: bugun,
      });
      Object.assign(kotaDefteri, rez);
      await kotaDefteriYaz(env.AWQAT_KOTA_DEFTERI, kotaDefteri);
    }
    if (env.AWQAT_DEFTER) {
      await rezervYaz(env.AWQAT_DEFTER, defter, { calisma: calismaId, uc: "YurtdisiKatalog", istek: sinir });
    }

    const { meta } = await yurtdisiKatalogCalistir({
      istemci,
      outDir: env.OUT_DIR ?? VARSAYILAN_OUT,
      kapsam,
      faz1Listesi: faz1,
      kota,
      kotaDefteri,
      sozlesme,
      bugun,
    });
    console.log(`YURTDISI_KATALOG_OZET ${JSON.stringify(meta)}`);
  } finally {
    if (env.AWQAT_KOTA_DEFTERI) {
      await kotaDefteriYaz(env.AWQAT_KOTA_DEFTERI, kotaDefterineEkle(kotaDefteri, istemci.istekSayilari, { calisma: calismaId }));
    }
    if (env.AWQAT_DEFTER) {
      await defterYaz(env.AWQAT_DEFTER, defter, { calisma: calismaId, uc: "YurtdisiKatalog", istek: istemci.toplamIstek });
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  ana().catch((e) => {
    console.error(e?.message ?? e);
    process.exit(1);
  });
}

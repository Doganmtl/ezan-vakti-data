// Kalıcı yurt dışı katalog üreticisi (Faz 1A — parametreli fallback + kaldığı yerden devam).
// Önce Place/Countries + Place/GetAllStates + Place/GetAllCities (3 istek) yolunu dener;
// toplu uçlar 404/405 dönerse ya da üst kimlik (countryId/stateId) eksik olup eşleşen eyalet/şehir 0 kalırsa
// otomatik olarak D24 kotalı parametreli States/{countryId} + Cities/{stateId} yedeğine düşer.
// Diskte mevcut geçerli dosyalar varsa (--zorla verilmedikçe) tekrar API isteği atmaz (resumable).
// Türkiye (countryId=2) her zaman hariç tutulur; mevcut docs/v1/ Türkiye hattına dokunulmaz.

import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { yazToplu } from "./atomik-yaz.mjs";
import { AwqatIstemci } from "./resmi/awqat-adaptor.mjs";
import { defterOku, calismaSiniri, defterYaz, rezervYaz, tavanOku } from "./resmi/defter.mjs";
import { kotaDefteriOku, kotaDefterineEkle, kotaDefteriYaz, rezervasyonEkle } from "./resmi/kota-defteri.mjs";
import { hizmetDurumu, parametreIzni } from "./resmi/kota.mjs";
import { nfcAd, aramaAnahtari, yurtdisiKatalogDogrula } from "./resmi/yurtdisi-katalog.mjs";

export const TURKIYE_ID = 2;
export const VARSAYILAN_EN_FAZLA_ISTEK = 250;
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

export function secenekleriCoz(argv = process.argv.slice(2), env = process.env) {
  const kapsam = kapsamiCoz(argv, env);
  const istekArg = argv.find((a) => a.startsWith("--enFazlaIstek="));
  const hamIstek = istekArg ? istekArg.slice("--enFazlaIstek=".length) : (env.EN_FAZLA_ISTEK ?? String(VARSAYILAN_EN_FAZLA_ISTEK));
  const enFazlaIstek = Number(hamIstek);
  if (!Number.isSafeInteger(enFazlaIstek) || enFazlaIstek < 1) {
    throw Error(`geçersiz --enFazlaIstek değeri: ${hamIstek}`);
  }
  const zorla = argv.includes("--zorla") || String(env.ZORLA ?? "").toLowerCase() === "evet";
  return { kapsam, enFazlaIstek, zorla };
}

/** Faz 1 ülke yapılandırmasından (önce kesin countryId, sonra iso2 / ad / adYerel) hızlı eşleme tablosu kurar. */
export function faz1EsleyiciKur(faz1Listesi) {
  const idHaritasi = new Map();
  const isoHaritasi = new Map();
  const adHaritasi = new Map();
  for (const u of faz1Listesi) {
    if (Number.isSafeInteger(u.countryId) && u.countryId > 0) idHaritasi.set(u.countryId, u);
    const iso = String(u.iso2 ?? "").toUpperCase();
    if (iso) isoHaritasi.set(iso, u);
    for (const parca of [u.ad, ...(String(u.adYerel ?? "").split("/"))]) {
      const temiz = parca.trim();
      if (temiz) adHaritasi.set(aramaAnahtari(temiz), u);
    }
  }
  return (hamUlke) => {
    const id = Number(hamUlke?.id ?? hamUlke?.countryId);
    if (Number.isSafeInteger(id) && idHaritasi.has(id)) return idHaritasi.get(id);
    const kod = String(hamUlke?.iso2 ?? hamUlke?.code ?? "").trim().toUpperCase();
    if (kod && isoHaritasi.has(kod)) return isoHaritasi.get(kod);
    for (const aday of [hamUlke?.ad, hamUlke?.name, hamUlke?.adYerel]) {
      if (!aday) continue;
      const bul = adHaritasi.get(aramaAnahtari(String(aday)));
      if (bul) return bul;
    }
    return null;
  };
}

async function yerelJsonOku(dosyaYolu) {
  try {
    const ham = await fs.readFile(dosyaYolu, "utf8");
    return JSON.parse(ham);
  } catch {
    return null;
  }
}

/** Katalog verisini Türkiye (id=2) hariç, deterministik ID sıralı ve NFC biçimli dosya haritasına dönüştürür. */
export function katalogDosyalariniHazirla(
  katalog,
  {
    faz1Listesi,
    kapsam,
    simdi = new Date().toISOString(),
    kalanUlke = 0,
    kalanEyalet = 0,
  },
) {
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
    tamamlandi: kalanUlke === 0 && kalanEyalet === 0,
    kalanUlke,
    kalanEyalet,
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
 * Yurt dışı katalog çekimi ve atomik yazım (bağımlılık enjeksiyonlu, resumable, çevrimdışı test edilebilir).
 */
export async function yurtdisiKatalogCalistir({
  istemci,
  outDir = VARSAYILAN_OUT,
  kapsam = "faz1",
  faz1Listesi,
  simdi = new Date().toISOString(),
  enFazlaIstek = VARSAYILAN_EN_FAZLA_ISTEK,
  zorla = false,
  kota = null,
  kotaDefteri = null,
  sozlesme = null,
  bugun = bugunIstanbul(),
} = {}) {
  const esleFaz1 = faz1EsleyiciKur(faz1Listesi);

  if (kota && sozlesme && kotaDefteri) {
    const durum = hizmetDurumu(kota, { hizmet: "Place/Countries", kotaDefteri, kural: sozlesme.kota, bugun });
    const izin = parametreIzni({ durum, hizmet: "Place/Countries", parametre: "", kotaDefteri, calisma: {}, kural: sozlesme.kota, azami: 1 });
    if (!durum.izin || !izin.izin) throw Error(`D24 kota engeli (Place/Countries): ${durum.sebep ?? izin.sebep ?? "dolu"}`);
  }

  let istekSayisi = 0;
  const butceVar = () => istekSayisi < enFazlaIstek;
  const cagir = async (uc, params = {}) => {
    if (!butceVar()) throw Error("ISTEK_BUTCESI_DOLDU");
    istekSayisi++;
    return await istemci.getir(uc, params);
  };

  // 1) Ülkeler: diskte geçerli ulkeler.json varsa (--zorla değilse) yeniden çekme.
  let ulkeler = null;
  if (!zorla) {
    const mevcutUlkeler = await yerelJsonOku(path.join(outDir, "ulkeler.json"));
    if (Array.isArray(mevcutUlkeler) && mevcutUlkeler.length > 0 && mevcutUlkeler.every((u) => Number.isSafeInteger(u?.id) && u.id > 0 && u.id !== TURKIYE_ID)) {
      ulkeler = mevcutUlkeler.map((u) => ({
        id: Number(u.id),
        ad: nfcAd(u.ad),
        adYerel: nfcAd(u.adYerel ?? u.ad),
        iso2: u.iso2,
      }));
    }
  }
  if (!ulkeler) {
    const hamUlkeler = await cagir("ulkeler", {});
    ulkeler = (Array.isArray(hamUlkeler) ? hamUlkeler : [])
      .map((u) => ({
        id: Number(u.id),
        ad: nfcAd(u.ad ?? u.name ?? u.code ?? ""),
        adYerel: nfcAd(u.adYerel ?? u.name ?? u.ad ?? u.code ?? ""),
        code: u.code ?? u.iso2,
      }))
      .filter((u) => Number.isSafeInteger(u.id) && u.id > 0 && u.id !== TURKIYE_ID);
  }

  // Hedef ülke listesi: Faz 1 ülkeleri daima önce işlenir.
  const faz1Ulkeler = ulkeler.filter((u) => esleFaz1(u) !== null).sort((a, b) => a.id - b.id);
  const digerUlkeler = ulkeler.filter((u) => esleFaz1(u) === null).sort((a, b) => a.id - b.id);
  const hedefUlkeler = kapsam === "faz1" ? faz1Ulkeler : [...faz1Ulkeler, ...digerUlkeler];
  const hedefUlkeSet = new Set(hedefUlkeler.map((u) => u.id));

  // Diskte zaten eyalet dosyası var mı kontrol et (varsa toplu denemeyi atlayıp doğrudan resumable devam ederiz).
  let diskteEyaletVar = false;
  if (!zorla) {
    try {
      const mevcutEyaletDosyalari = await fs.readdir(path.join(outDir, "eyaletler"));
      diskteEyaletVar = mevcutEyaletDosyalari.some((f) => /^[0-9]+\.json$/.test(f));
    } catch {
      diskteEyaletVar = false;
    }
  }

  // 2) Önce toplu GetAllStates + GetAllCities (yalnız diskte eyalet yoksa ve bütçe >= 2 ise).
  let hamKatalog = null;
  if (!diskteEyaletVar && enFazlaIstek - istekSayisi >= 2) {
    try {
      const hamEyaletler = await cagir("tumEyaletler", {});
      const hamSehirler = await cagir("tumSehirler", {});
      const eyaletler = (Array.isArray(hamEyaletler) ? hamEyaletler : [])
        .filter((e) => {
          const cid = Number(e?.countryId ?? e?.ulkeId);
          return Number.isSafeInteger(cid) && cid > 0 && cid !== TURKIYE_ID && hedefUlkeSet.has(cid);
        })
        .map((e) => ({
          id: Number(e.id),
          countryId: Number(e.countryId ?? e.ulkeId),
          ad: nfcAd(e.ad ?? e.name ?? ""),
          adYerel: nfcAd(e.adYerel ?? e.name ?? e.ad ?? ""),
        }))
        .filter((e) => Number.isSafeInteger(e.id) && e.id > 0);
      const eyaletSet = new Set(eyaletler.map((e) => e.id));
      const sehirler = (Array.isArray(hamSehirler) ? hamSehirler : [])
        .filter((c) => {
          const sid = Number(c?.stateId ?? c?.eyaletId);
          return Number.isSafeInteger(sid) && sid > 0 && eyaletSet.has(sid);
        })
        .map((c) => ({
          id: Number(c.id),
          vakitIlceId: Number(c.id),
          stateId: Number(c.stateId ?? c.eyaletId),
          ad: nfcAd(c.ad ?? c.name ?? ""),
          adYerel: nfcAd(c.adYerel ?? c.name ?? c.ad ?? ""),
        }))
        .filter((c) => Number.isSafeInteger(c.id) && c.id > 0);
      if (hedefUlkeler.length > 0 && (eyaletler.length === 0 || sehirler.length === 0)) {
        throw Error("toplu yanıt üst kimlik (countryId/stateId) içermiyor");
      }
      hamKatalog = { yontem: "toplu", istekSayisi, ulkeler, eyaletler, sehirler, kalanUlke: 0, kalanEyalet: 0 };
    } catch {
      hamKatalog = null;
    }
  }

  // 3) Parametreli + Resumable (States/{countryId} + Cities/{stateId}) yedek/devam yolu.
  if (!hamKatalog) {
    const eyaletler = [];
    const sehirler = [];
    let kalanUlke = 0;
    let kalanEyalet = 0;

    for (const u of hedefUlkeler) {
      let ulkeEyaletleri = null;
      if (!zorla) {
        const mevcut = await yerelJsonOku(path.join(outDir, `eyaletler/${u.id}.json`));
        if (Array.isArray(mevcut) && mevcut.length > 0) {
          ulkeEyaletleri = mevcut.map((e) => ({
            id: Number(e.id),
            countryId: u.id,
            ad: nfcAd(e.ad),
            adYerel: nfcAd(e.adYerel ?? e.ad),
          }));
        }
      }
      if (!ulkeEyaletleri) {
        if (!butceVar()) {
          kalanUlke++;
          continue;
        }
        const hamEyaletler = await cagir("iller", { countryId: u.id });
        ulkeEyaletleri = (Array.isArray(hamEyaletler) ? hamEyaletler : [])
          .map((e) => ({
            id: Number(e.id),
            countryId: u.id,
            ad: nfcAd(e.ad ?? e.name ?? ""),
            adYerel: nfcAd(e.adYerel ?? e.name ?? e.ad ?? ""),
          }))
          .filter((e) => Number.isSafeInteger(e.id) && e.id > 0);
      }
      eyaletler.push(...ulkeEyaletleri);

      for (const e of ulkeEyaletleri) {
        let eyaletSehirleri = null;
        if (!zorla) {
          const mevcut = await yerelJsonOku(path.join(outDir, `sehirler/${e.id}.json`));
          if (Array.isArray(mevcut) && mevcut.length > 0) {
            eyaletSehirleri = mevcut.map((s) => ({
              id: Number(s.vakitIlceId ?? s.id),
              vakitIlceId: Number(s.vakitIlceId ?? s.id),
              stateId: e.id,
              ad: nfcAd(s.ad),
              adYerel: nfcAd(s.adYerel ?? s.ad),
            }));
          }
        }
        if (!eyaletSehirleri) {
          if (!butceVar()) {
            kalanEyalet++;
            continue;
          }
          const hamSehirler = await cagir("ilceler", { stateId: e.id });
          eyaletSehirleri = (Array.isArray(hamSehirler) ? hamSehirler : [])
            .map((c) => ({
              id: Number(c.id),
              vakitIlceId: Number(c.id),
              stateId: e.id,
              ad: nfcAd(c.ad ?? c.name ?? ""),
              adYerel: nfcAd(c.adYerel ?? c.name ?? c.ad ?? ""),
            }))
            .filter((c) => Number.isSafeInteger(c.id) && c.id > 0);
        }
        sehirler.push(...eyaletSehirleri);
      }
    }

    hamKatalog = { yontem: "kademeli", istekSayisi, ulkeler, eyaletler, sehirler, kalanUlke, kalanEyalet };
  }

  const { meta, dosyalar } = katalogDosyalariniHazirla(hamKatalog, {
    faz1Listesi,
    kapsam,
    simdi,
    kalanUlke: hamKatalog.kalanUlke,
    kalanEyalet: hamKatalog.kalanEyalet,
  });
  await yazToplu(
    [...dosyalar.entries()].map(([goreli, veri]) => [path.join(outDir, goreli), veri, 2]),
  );
  return { meta, dosyaSayisi: dosyalar.size };
}

async function ana() {
  const { kapsam, enFazlaIstek, zorla } = secenekleriCoz(process.argv.slice(2), process.env);
  const env = process.env;
  if (!env.AWQAT_EMAIL || !env.AWQAT_PASSWORD) throw Error("AWQAT_EMAIL ve AWQAT_PASSWORD zorunludur");

  const sozlesme = JSON.parse(await fs.readFile(env.AWQAT_SOZLESME ?? SOZLESME_DOSYA, "utf8"));
  if (env.AWQAT_BASE_URL) sozlesme.baseUrl = env.AWQAT_BASE_URL;
  const faz1 = JSON.parse(await fs.readFile(env.FAZ1_ULKELER ?? FAZ1_DOSYA, "utf8")).ulkeler;
  const bugun = env.TODAY ?? bugunIstanbul();
  const zorunlu = env.KOTA_DEFTERI_ZORUNLU === "evet";
  const calismaId = env.GITHUB_RUN_ID ?? "yerel";

  const defter = await defterOku(env.AWQAT_DEFTER, bugun, { zorunlu });
  const hamSinir = Number(env.RESMI_TOPLAM_ISTEK_SINIRI ?? Math.max(270, enFazlaIstek + 20));
  const sinir = calismaSiniri({ envSinir: hamSinir, tavan: tavanOku(env.GUNLUK_ISTEK_TAVANI), defter });
  const kotaDefteri = await kotaDefteriOku(env.AWQAT_KOTA_DEFTERI, bugun, { zorunlu, calisma: calismaId });
  if (defter.bozuk || kotaDefteri.bozuk || sinir < 5) {
    throw Error(`Kota/defter koruması nedeniyle katalog çekimi durduruldu (tavan=${sinir})`);
  }

  const etkinButce = Math.min(enFazlaIstek, Math.max(1, sinir - 5));
  const istemci = new AwqatIstemci({
    sozlesme,
    email: env.AWQAT_EMAIL,
    sifre: env.AWQAT_PASSWORD,
    toplamIstekSiniri: sinir,
    timeoutMs: Number(env.REQUEST_TIMEOUT_MS ?? 20_000),
  });

  try {
    const kota = await istemci.getir("kotaTum", {});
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
      enFazlaIstek: etkinButce,
      zorla,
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

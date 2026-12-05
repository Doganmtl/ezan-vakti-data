// config/yurtdisi-ulke-esleme.json GeoNames kapsamını eşleme motoruna uygular (saf modül; ağ ve dosya sistemi yok).
//
// Motor her ülkeyi tekil bir iki harfli kodla işler. ISO 3166 kodunu paylaşan ya da ISO kodu olmayan Diyanet ülkeleri
// (29 Kırım ⊂ UA, 206 Kudüs = GeoNames 281184) motor içinde ayrı iç kodla (QM, QN, …: ISO kullanıcı atamalı aralık)
// çalışır; GeoNames satırları ülkeye tam bir kez atanır (çakışma = hata) ve çıktı gerçek ISO koduna geri çevrilir.
// Süzgeçler: admin1 (yalnız bu admin1), admin1Haric, geonameHaric, ekAdmin1 ("IL.WE" → ülkenin aynı adlı admin1'i),
// geonameIdler (yalnız bu kimlikler; tek eyalet = şehrin kendisi).

/** ISO 3166 kullanıcı atamalı aralığı (QM–QZ): GeoNames'te ülke kodu olarak kullanılmaz. */
const IC_KODLAR = ["QM", "QN", "QO", "QP", "QQ", "QR", "QS", "QT", "QU", "QV", "QW", "QX", "QY", "QZ"];

/**
 * [esleme]: config/yurtdisi-ulke-esleme.json; [admin1]/[sehirler]/[ikincil]: admin1Parse/citiesParse çıktıları.
 * Döner: motor girdisi (ulkeler iç kodlu, admin1/şehir satırları ülkeye atanmış) ve geriCevir(katalog).
 */
export function ulkeKapsamiUygula(esleme, { admin1, sehirler, ikincil = [] }) {
  const ulkeler = [...esleme.ulkeler].sort((a, b) => a.countryId - b.countryId);
  const gercekIso = new Set([...admin1.map((a) => a.iso2), ...sehirler.map((s) => s.iso2), ...ikincil.map((s) => s.iso2)]);
  const isoSayisi = new Map();
  for (const u of ulkeler) if (u.geonames?.iso2) isoSayisi.set(u.geonames.iso2, (isoSayisi.get(u.geonames.iso2) ?? 0) + 1);
  const bos = IC_KODLAR.filter((k) => !gercekIso.has(k));
  const kurallar = ulkeler.map((u) => {
    const g = u.geonames ?? {};
    // Kodu paylaşan ülkelerden yalnız admin1 listesiyle tanımlanan (alt bölge) ve ISO kodu olmayan kayıt iç kod alır.
    const ic = !g.iso2 || (isoSayisi.get(g.iso2) > 1 && g.admin1);
    const kod = ic ? bos.shift() : g.iso2;
    if (!kod) throw Error(`iç kod kalmadı: ${u.countryId}`);
    return { u, g, kod, idler: g.geonameIdler ? new Set(g.geonameIdler) : null, ek: new Map((g.ekAdmin1 ?? []).map((x) => [x, x.split(".")])) };
  });
  if (new Set(kurallar.map((k) => k.kod)).size !== kurallar.length) throw Error("motor ülke kodu tekil değil");
  // Bir şehir satırının ülkesi ve atanmış admin1'i (yoksa null). geonameIdler kaydı aynı şehri başka ülkenin süzgecinden önce alır.
  const sehirKurali = (s) => {
    const l = [];
    for (const k of kurallar) {
      const { g } = k;
      if (k.idler) { if (k.idler.has(s.geonameId)) l.push([k, "01"]); continue; }
      if (g.suzgec && g.suzgec !== "kktc-kuzey") throw Error(`bilinmeyen süzgeç: ${g.suzgec}`);
      if ((g.geonameHaric ?? []).includes(s.geonameId)) continue;
      const ek = [...k.ek.values()].find(([iso, a]) => iso === s.iso2 && a === s.admin1);
      if (ek) { l.push([k, ek[1]]); continue; }
      if (s.iso2 !== g.iso2) continue;
      if (g.admin1 && !g.admin1.includes(s.admin1)) continue;
      if ((g.admin1Haric ?? []).includes(s.admin1)) continue;
      // Başka ülkeye ekAdmin1 ile verilmiş admin1'in şehirleri kaynak ülkede kalmaz.
      if (kurallar.some((o) => o !== k && o.ek.has(`${s.iso2}.${s.admin1}`))) continue;
      l.push([k, s.admin1]);
    }
    const ozel = l.filter(([k]) => k.idler);
    if (ozel.length > 1 || (!ozel.length && l.length > 1)) throw Error(`GeoNames ${s.geonameId} birden çok ülkeye düşüyor: ${l.map(([k]) => k.u.countryId).join(", ")}`);
    return ozel[0] ?? l[0] ?? null;
  };
  const geri = new Map(); // iç kod:admin1 → gerçek admin1 kodu (ör. QM:11 → UA.11)
  const sehirAta = (liste) => {
    const sonuc = [];
    for (const s of liste) {
      const r = sehirKurali(s);
      if (!r) continue;
      const [k, adm] = r;
      geri.set(`${k.kod}:${adm}`, `${s.iso2}.${s.admin1}`);
      sonuc.push(k.kod === s.iso2 && adm === s.admin1 ? s : { ...s, iso2: k.kod, admin1: adm });
    }
    return sonuc;
  };
  const sehirler2 = sehirAta(sehirler), ikincil2 = sehirAta(ikincil);
  const admin2 = [];
  for (const k of kurallar) {
    const { g } = k;
    if (k.idler) {
      // Şehir-ülke (Kudüs): tek eyalet, kimliği ve adı şehrin kendisi; admin1 kodu şehrin GeoNames admin1'i.
      for (const id of g.geonameIdler) {
        const s = [...sehirler2, ...ikincil2].find((x) => x.geonameId === id && x.iso2 === k.kod);
        if (!s) throw Error(`geonameIdler kimliği GeoNames şehirlerinde yok: ${id}`);
        admin2.push({ kod: `${k.kod}.01`, iso2: k.kod, admin1: "01", ad: s.ad, adAscii: s.adAscii, geonameId: s.geonameId });
      }
      continue;
    }
    for (const a of admin1) {
      if (a.iso2 !== g.iso2) continue;
      if (g.admin1 && !g.admin1.includes(a.admin1)) continue;
      if ((g.admin1Haric ?? []).includes(a.admin1)) continue;
      // Başka ülkeye ekAdmin1 ile verilen admin1 (IL.WE) burada eyalet olmaz; alan ülkenin aynı kodlu admin1'ine katılır.
      if (kurallar.some((o) => o !== k && o.ek.has(a.kod))) continue;
      admin2.push(k.kod === a.iso2 ? a : { ...a, kod: `${k.kod}.${a.admin1}`, iso2: k.kod });
      geri.set(`${k.kod}:${a.admin1}`, a.kod);
    }
    for (const [x, [, adm]] of k.ek) if (!admin2.some((a) => a.iso2 === k.kod && a.admin1 === adm)) throw Error(`ekAdmin1 ${x}: ${k.kod}.${adm} eyaleti yok`);
  }
  admin2.sort((a, b) => a.kod < b.kod ? -1 : a.kod > b.kod ? 1 : 0);
  const kodById = new Map(kurallar.map((k) => [k.u.countryId, k]));
  const motorUlkeleri = kurallar.map(({ u, kod }) => ({ countryId: u.countryId, iso2: kod, ad: u.ad, adYerel: u.adYerel }));
  const icKodlar = new Map(kurallar.filter((k) => k.kod !== k.g.iso2).map((k) => [k.kod, k.u.countryId]));

  /** Motor çıktısını gerçek ISO koduna çevirir (Kırım → UA, Kudüs → null; admin1Kodu GeoNames'teki gerçek kod). */
  function geriCevir(katalog) {
    if (!icKodlar.size) return katalog;
    const iso = (countryId) => kodById.get(countryId).u.iso2;
    const adminKodu = (kod) => {
      const [k, a] = [kod.slice(0, 2), kod.slice(3)];
      if (!icKodlar.has(k)) return kod;
      const g = geri.get(`${k}:${a}`);
      if (!g) throw Error(`iç admin1 kodu çözülemedi: ${kod}`);
      return g;
    };
    const isoDuzelt = (x) => (x && "countryId" in x && icKodlar.has(x.iso2) ? { ...x, iso2: iso(x.countryId) } : x);
    katalog.ulkeler = katalog.ulkeler.map((u) => ({ ...u, iso2: iso(u.id) }));
    for (const [cid, l] of Object.entries(katalog.eyaletler)) katalog.eyaletler[cid] = l.map((e) => ({ ...e, kod: adminKodu(e.kod) }));
    for (const [cid, l] of Object.entries(katalog.sehirler)) katalog.sehirler[cid] = l.map((s) => ({ ...s, admin1Kodu: adminKodu(s.admin1Kodu) }));
    const m = katalog.meta;
    m.capalar = m.capalar.map(isoDuzelt);
    m.eslesmeyenDiyanet = m.eslesmeyenDiyanet.map((e) => { const x = isoDuzelt(e); return x.admin1Kodu ? { ...x, admin1Kodu: adminKodu(x.admin1Kodu) } : x; });
    m.istatistikler = m.istatistikler.map(isoDuzelt);
    return katalog;
  }

  return { motorUlkeleri, geonamesAdmin1: admin2, geonamesSehirler: sehirler2, geonamesSehirlerIkincil: ikincil2, icKodlar, geriCevir };
}

/** GeoNames'ten okunacak gerçek ISO kodları (ülke iso2 + ekAdmin1 kaynakları; geonameIdler kaydının ülkesi ayrıca verilmelidir). */
export const kapsamIsoKumesi = (esleme) => new Set(esleme.ulkeler.flatMap((u) => [u.geonames?.iso2, ...(u.geonames?.ekAdmin1 ?? []).map((x) => x.slice(0, 2))]).filter(Boolean));

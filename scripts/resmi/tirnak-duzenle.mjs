// Ortak tırnak kuralı (veri hattı + Android + iOS). Saf ve deterministik: ağ, dosya, saat yok.
// Kotlin ve Swift sürümleri bu dosyadan satır satır taşınır; davranış test/tirnak_vektorleri.json ile sabitlenir.
//
// • Çift tırnak ailesi: " “ ” « »
// • disTirnakSoy(s): yalnız metnin TAMAMINI saran dengeli dış çifti ya da uçtaki yetim (eşi olmayan) tırnağı soyar.
//   İç diyaloglar ("… dedi: “…”", "“…?” (diye soruldu) “…” buyurdu.") olduğu gibi kalır.
// • ‘…’ yalnız bütün metni saran çift olduğunda soyulur; ' ve kelime içi ’ (kesme: Allah’ın) hiç ellenmez.
// • kartTirnagi(s): disTirnakSoy sonrası metin tırnakla başlamıyor/bitmiyorsa ve dengeliyse “…” ile sarar; aksi hâlde sarmaz.

const ACILIS = new Set(['"', "“", "«"]);
const KAPANIS = new Set(['"', "”", "»"]);
const AILE = new Set(['"', "“", "”", "«", "»"]);

/** Kıvrık ve köşeli tırnaklar iç içe doğru kapanıyor, düz " sayısı çift ise true. ‘ ’ ' sayılmaz. */
export function dengeliMi(s) {
  let kivrik = 0;
  let kose = 0;
  let duz = 0;
  for (const c of String(s ?? "")) {
    if (c === "“") kivrik++;
    else if (c === "”") { if (--kivrik < 0) return false; }
    else if (c === "«") kose++;
    else if (c === "»") { if (--kose < 0) return false; }
    else if (c === '"') duz++;
  }
  return kivrik === 0 && kose === 0 && duz % 2 === 0;
}

const duzVar = (s) => s.includes('"');

/** Uçtaki tek bir tırnak, kalan metin dengeli kalacak biçimde soyulabiliyorsa soyulmuş metni, yoksa null döner. */
function birAdim(t) {
  if (t.length < 2) return AILE.has(t) ? "" : null;
  const ilk = t[0];
  const son = t[t.length - 1];
  // 1) Bütün metni saran dengeli çift: “…”, "…", «…» (karışık da olabilir: “…").
  if (ACILIS.has(ilk) && KAPANIS.has(son)) {
    const ic = t.slice(1, -1);
    const duzCift = ilk === '"' || son === '"';
    if (dengeliMi(ic) && !(duzCift && duzVar(ic))) return ic;
  }
  // 2) Yalnız bütün metni saran ‘…’ (içinde başka ‘ yok; kesme ’ serbest).
  if (ilk === "‘" && son === "’" && !t.slice(1, -1).includes("‘")) return t.slice(1, -1);
  // 3) Ardışık dış tırnaklar: tek tek kaldırma ara adımda dengeli olmayabilir.
  // İçeride çift tırnak yoksa tüm uç grubu yalnız biçimdir; kelime/kesme değişmez.
  const bas = t.match(/^["“«]+/)?.[0] ?? "";
  const sonBlok = t.slice(bas.length).match(/["”»]+$/)?.[0] ?? "";
  if (bas.length >= 2 || sonBlok.length >= 2) {
    const ic = t.slice(bas.length, t.length - sonBlok.length);
    if (![...ic].some(c => AILE.has(c))) return ic;
    // İç alıntı varsa yalnız tek, açıkça yinelenmiş uç işaretinin çıkarılması
    // dengeyi sağlıyorsa kabul edilir. İki farklı aday varsa yorum yapılmaz.
    if (!dengeliMi(t)) {
      const adaylar = [];
      if (bas.length >= 2 && bas[0] === bas[1] && dengeliMi(t.slice(1))) adaylar.push(t.slice(1));
      if (sonBlok.length >= 2 && sonBlok.at(-1) === sonBlok.at(-2) && dengeliMi(t.slice(0, -1))) adaylar.push(t.slice(0, -1));
      if (adaylar.length === 1) return adaylar[0];
    }
  }
  if (dengeliMi(t)) return null; // dengeli iç diyalog korunur
  // 4) Baştaki yetim tırnak.
  if (ACILIS.has(ilk)) {
    const kalan = t.slice(1);
    if (ilk === '"' ? !duzVar(kalan) : dengeliMi(kalan)) return kalan;
  }
  // 5) Sondaki yetim tırnak.
  if (KAPANIS.has(son)) {
    const kalan = t.slice(0, -1);
    if (son === '"' ? !duzVar(kalan) : dengeliMi(kalan)) return kalan;
  }
  return null;
}

/** Dış/yetim tırnakları soyar; kelimelere ve iç tırnaklara dokunmaz. Değişiklik kalmayana kadar tekrarlar. */
export function disTirnakSoy(s) {
  let t = String(s ?? "").trim();
  for (;;) {
    const sonraki = birAdim(t);
    if (sonraki === null) return t;
    t = sonraki.trim();
  }
}

/** Kart sunumu: soyulmuş metni gerekirse tek kat “…” ile sarar. */
export function kartTirnagi(s) {
  const d = disTirnakSoy(s);
  if (!d) return d;
  const ilk = d[0];
  const son = d[d.length - 1];
  if (AILE.has(ilk) || AILE.has(son) || ilk === "‘" || !dengeliMi(d)) return d;
  return "“" + d + "”";
}

/** Yayın kuralı: metin zaten soyulmuş (dış/yetim tırnak yok) ve dengeli olmalı. Hata yoksa null, varsa açıklama. */
export function tirnakHatasi(s) {
  if (typeof s !== "string") return "metin değil";
  if (disTirnakSoy(s) !== s.trim()) return "dış veya yetim tırnak";
  if (!dengeliMi(s)) return "dengesiz tırnak";
  return null;
}

// Yayın manifesti ve güvenli yayın kurtarma (C). Ağ yok (Diyanet isteği yok); yalnız git + dosya.
//   uret:    veri adımından sonra, yayın ÖNCESİ: çalışma ağacında bu koşunun yazdığı kapsam dosyaları (+ taban SHA'ları) → manifest
//   dogrula: yayın SONRASI: manifest ↔ origin/main'deki gerçek durum (kimlik, SHA-256, tarih kapsamı, metadata tutarlılığı)
//   kurtar:  yalnız TEKNİK yayın hatasında, kalıcı olay defteri izin verirse; güncel main ÜZERİNDE, her denemede plan yeniden hesaplanır
// Güvenlik: main'deki dosya, koşunun tabanından değiştiyse ASLA ezilmez; hepsi-ya-da-hiçbiri; ff-only push; kurallar yayin-koruma.mjs'te.
import crypto from "node:crypto";
import fs from "node:fs/promises";
import { realpathSync } from "node:fs";
import { readFileSync as require_readSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { eylemKorumasi, yayinSonucuSinifla } from "./yayin-koruma.mjs";
export { eylemKorumasi, yayinSonucuSinifla };

/**
 * Manifest kapsamı = scripts/publish-data.sh kapsamı (test iki dosyayı karşılaştırır; ayrışırsa test kırılır).
 * Yeni dizin (ör. vakitler-anlam, vakitler-ya) YALNIZ publish-data.sh kapsamına eklendiğinde buraya eklenir.
 */
export const KAPSAM = Object.freeze({
  prayer: { dizinler: ["docs/v1/ilceler", "docs/v1/vakitler"], dosyalar: ["docs/v1/iller.json", "docs/v1/meta.json"], vakitDizini: "docs/v1/vakitler", meta: "docs/v1/meta.json" },
  "yurtdisi-vakit": { dizinler: ["docs/v1/yurtdisi/vakitler"], dosyalar: ["docs/v1/yurtdisi/vakit-meta.json"], vakitDizini: "docs/v1/yurtdisi/vakitler", meta: "docs/v1/yurtdisi/vakit-meta.json" },
});
/** Yol kapsamda mı (traversal/mutlak yol yok, yalnız .json). */
export function yolKapsamda(kind, yol) {
  const k = KAPSAM[kind];
  if (!k || typeof yol !== "string" || yol.includes("..") || yol.startsWith("/") || yol.includes("\\") || yol.includes("//")) return false;
  return k.dosyalar.includes(yol) || k.dizinler.some((d) => yol.startsWith(d + "/") && /^[A-Za-z0-9_.\-\/]+\.json$/.test(yol));
}
export const MANIFEST_SURUM = 1;
export const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "buffer", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
const gitS = (cwd, ...args) => git(cwd, ...args).toString("utf8");

/** Dosyadan tarih kapsamı (kimliğe bağlı değil): sozlesme 2 gecerlilik {ilk,son} ya da gunler. */
export function kapsamOku(metin) {
  try {
    const d = JSON.parse(metin);
    const g = d.gecerlilik;
    if (g?.ilk && g?.son) return { ilk: g.ilk, son: g.son, guncelleme: d.guncelleme ?? null, surum: d.surum ?? null };
    return { ilk: null, son: null, guncelleme: d.guncelleme ?? null, surum: d.surum ?? null };
  } catch { return null; }
}
const idOf = (yol) => { const m = /\/(\d+)\.json$/.exec(yol); return m ? Number(m[1]) : null; };

const HEX64 = /^[0-9a-f]{64}$/, HEX40 = /^[0-9a-f]{40}$/;
/** Manifest şeması: kurtarma yapmadan önce HER ZAMAN doğrulanır (AUT-002). Geçersizse fırlatır. */
export function manifestSemaDogrula(m) {
  if (m?.surum !== MANIFEST_SURUM) throw new Error("manifest sürümü");
  if (!KAPSAM[m.kind]) throw new Error("manifest kapsamı tanınmıyor");
  if (typeof m.calisma !== "string" || !m.calisma) throw new Error("manifest çalışma kimliği");
  if (!HEX40.test(m.tabanCommit ?? "")) throw new Error("manifest kaynak commit'i");
  if (!Number.isFinite(Date.parse(m.zaman))) throw new Error("manifest zamanı");
  if (!Array.isArray(m.dosyalar)) throw new Error("manifest dosya listesi");
  const gorulen = new Set();
  for (const f of m.dosyalar) {
    if (!yolKapsamda(m.kind, f?.yol)) throw new Error(`manifest yolu kapsam dışı: ${String(f?.yol).slice(0, 80)}`);
    if (gorulen.has(f.yol)) throw new Error("manifestte tekrarlanan yol");
    gorulen.add(f.yol);
    if (!HEX64.test(f.sha256 ?? "")) throw new Error("manifest SHA-256");
    if (f.taban !== null && !HEX64.test(f.taban ?? "")) throw new Error("manifest taban SHA");
    if (f.id !== null && !Number.isSafeInteger(f.id)) throw new Error("manifest kimliği");
    if (f.yol !== KAPSAM[m.kind].meta && f.id !== idOf(f.yol)) throw new Error("manifest kimliği yolla uyuşmuyor");
  }
  return m;
}

/** Çalışma ağacında (HEAD'e göre) değişen/yeni kapsam dosyaları → manifest. */
export function manifestUret({ kind, cwd = ".", calisma = "yerel", zaman = new Date().toISOString() }) {
  const k = KAPSAM[kind]; if (!k) throw new Error("bilinmeyen kapsam");
  const taban = gitS(cwd, "rev-parse", "HEAD").trim();
  const yollar = gitS(cwd, "status", "--porcelain", "-z", "--untracked-files=all", "--", ...k.dizinler, ...k.dosyalar).split("\0").filter(Boolean).map((s) => s.slice(3));
  const dosyalar = [];
  for (const yol of yollar.sort()) {
    if (!yolKapsamda(kind, yol)) continue;
    let buf; try { buf = require_readSync(path.join(cwd, yol)); } catch { continue; } // silinmiş dosya manifeste girmez (silme zaten yasak)
    let tabanSha = null; try { tabanSha = sha256(git(cwd, "show", `HEAD:${yol}`)); } catch { /* yeni dosya */ }
    const vakit = yol.startsWith(k.vakitDizini + "/");
    dosyalar.push({ yol, id: idOf(yol) !== null && yol !== k.meta ? idOf(yol) : null, sha256: sha256(buf), taban: tabanSha, ...(vakit ? (kapsamOku(buf.toString("utf8")) ?? {}) : {}) });
  }
  return manifestSemaDogrula({ surum: MANIFEST_SURUM, kind, zaman, calisma: String(calisma), tabanCommit: taban, dosyalar });
}

/** Varsayılan yeni-sürüm doğrulayıcısı (AUT-006): sözleşme 2 doğrulaması ve kapsam. Üretimde zorunlu; testler enjekte edebilir. */
export async function varsayilanDosyaDogrula(metin, f, simdi) {
  const { sozlesme2Dogrula } = await import("./sozlesme2.mjs");
  const d = JSON.parse(metin);
  sozlesme2Dogrula(d, { simdi });
  if (!d.gecerlilik?.ilk || !d.gecerlilik?.son) throw new Error("tarih kapsamı yok");
  if (f.son && d.gecerlilik.son < f.son) throw new Error("tarih kapsamı daha dar");
}

/**
 * Yayın sonrası doğrulama. anaOku(yol) → Buffer|null; anaListele(dizin) → yol listesi (aynı main commit'i).
 * Sınıflar: ok | kayip | farkli (SHA ayrı) | mainYeni (SHA ayrı AMA main'deki sürüm daha yeni VE tam doğrulamadan geçti: sorun değil) | bozuk.
 * "Daha yeni guncelleme" tek başına yetmez (AUT-006): dosyaDogrula (varsayılan: sözleşme 2 + kapsam) geçmezse "farkli" sayılır.
 */
export async function manifestDogrula(manifest, { anaOku, anaListele, dosyaDogrula = varsayilanDosyaDogrula, simdi = new Date().toISOString() }) {
  manifestSemaDogrula(manifest);
  const k = KAPSAM[manifest.kind]; const sonuc = { ok: [], kayip: [], farkli: [], mainYeni: [], bozuk: [], yeniSurumRed: [], metaSorunu: null };
  for (const f of manifest.dosyalar) {
    const buf = anaOku(f.yol);
    if (!buf) { sonuc.kayip.push(f.yol); continue; }
    const vakit = f.yol.startsWith(k.vakitDizini + "/");
    if (sha256(buf) === f.sha256) {
      if (vakit) { const kap = kapsamOku(buf.toString("utf8")); if (!kap || kap.ilk !== (f.ilk ?? null) || kap.son !== (f.son ?? null)) { sonuc.bozuk.push(f.yol); continue; } }
      sonuc.ok.push(f.yol); continue;
    }
    const kap = vakit ? kapsamOku(buf.toString("utf8")) : { guncelleme: null };
    if (!kap) { sonuc.bozuk.push(f.yol); continue; }
    if (vakit && f.guncelleme && kap.guncelleme && kap.guncelleme > f.guncelleme) {
      try { await dosyaDogrula(buf.toString("utf8"), f, simdi); sonuc.mainYeni.push(f.yol); }
      catch (e) { sonuc.farkli.push(f.yol); sonuc.yeniSurumRed.push({ yol: f.yol, sebep: String(e.message).slice(0, 120) }); }
    } else sonuc.farkli.push(f.yol);
  }
  // Metadata tutarlılığı: vakit-meta.hazir (yurt dışı) main'deki vakit dosyası sayısıyla eşit olmalı.
  if (manifest.kind === "yurtdisi-vakit") {
    const m = anaOku(k.meta);
    if (!m) sonuc.metaSorunu = "vakit-meta.json main'de yok";
    else { try { const meta = JSON.parse(m.toString("utf8")); const n = anaListele(k.vakitDizini).filter((y) => /\/\d+\.json$/.test(y)).length;
      if (meta.hazir !== n) sonuc.metaSorunu = `vakit-meta.hazir=${meta.hazir} ama main'de ${n} dosya`; } catch { sonuc.metaSorunu = "vakit-meta.json ayrıştırılamadı"; } }
  }
  const sorun = sonuc.kayip.length + sonuc.farkli.length + sonuc.bozuk.length + (sonuc.metaSorunu ? 1 : 0);
  return { ...sonuc, sorunVar: sorun > 0, beklenen: manifest.dosyalar.length };
}

/**
 * Kurtarma kararı (saf). anaSha: yol → main'deki SHA|null. Kural: yalnız main'deki dosya TABAN SHA'sında (koşudan beri dokunulmamış) ya da yok
 * ve tabanda da yoktu ise bizim sürüm uygulanır. Başka bir şeyse (main değişmiş) dosya ezilmez ve plan tümden iptal olur (hepsi ya da hiçbiri).
 */
export function kurtarmaKarari(manifest, dogrulama, anaSha) {
  const meta = KAPSAM[manifest.kind].meta;
  const sorunlu = new Set([...dogrulama.kayip, ...dogrulama.farkli, ...dogrulama.bozuk]);
  if (dogrulama.metaSorunu) sorunlu.add(meta);
  if (!sorunlu.size) return { karar: "gerekmez", uygula: [], atla: [] };
  const uygula = [], atla = [];
  for (const f of manifest.dosyalar) {
    const gercek = anaSha(f.yol);
    if (gercek === f.sha256) continue;                      // zaten bizim sürüm
    if (!sorunlu.has(f.yol) && f.yol !== meta) continue;
    if (dogrulama.mainYeni.includes(f.yol)) { atla.push({ yol: f.yol, sebep: "main-daha-yeni-dogrulanmis-surum" }); continue; }
    if (gercek === (f.taban ?? null)) uygula.push(f.yol);
    else atla.push({ yol: f.yol, sebep: "main-koşudan-beri-degisti" });
  }
  if (atla.some((a) => a.sebep === "main-koşudan-beri-degisti")) return { karar: "iptal", uygula: [], atla, sebep: "main'de çakışan değişiklik: eski veriyle ezilmez; sonraki zamanlanmış koşu hedefleri yeniden alır" };
  const metaM = manifest.dosyalar.find((f) => f.yol === meta);
  if (uygula.length && metaM && !uygula.includes(meta) && anaSha(meta) !== metaM.sha256) return { karar: "iptal", uygula: [], atla, sebep: "meta tutarsız uygulanamaz" };
  return { karar: uygula.length ? "uygula" : "gerekmez", uygula, atla };
}

const mainOkuyucu = (cwd, ref) => ({
  anaOku: (yol) => { try { return git(cwd, "show", `${ref}:${yol}`); } catch { return null; } },
  anaListele: (d) => gitS(cwd, "ls-tree", "-r", "--name-only", ref, "--", d).split("\n").filter(Boolean),
});

/**
 * Güvenli kurtarma. HER denemede: main fetch → o commit üzerinde doğrulama + plan (AUT-001) → kaynak dosyaların SHA-256'sı manifestle eşleşmeli (AUT-002)
 * → plan sonrası main hareket ettiyse baştan (en çok 3) → geçici worktree'de uygula + kapsam doğrulayıcısı → ff-only push.
 * oncesi: yalnız test kancası (plan ile worktree arasındaki eşzamanlı yayını canlandırmak için).
 */
export async function kurtar({ manifest, kaynakDizin, cwd = ".", uzak = "origin", env = process.env, dogrula = null, dosyaDogrula, oncesi = null, mesaj, simdi = new Date().toISOString() }) {
  manifestSemaDogrula(manifest);
  const ret = eylemKorumasi(env, { tabanCommit: manifest.tabanCommit });
  if (ret) throw new Error(`kurtarma reddedildi: ${ret}`);
  if (env.GITHUB_ACTIONS === "true" && env.GITHUB_RUN_ID !== manifest.calisma) throw new Error("kurtarma reddedildi: manifest bu koşuya ait değil");
  // Kaynak bütünlüğü: kopyalanacak her dosya manifestteki SHA-256 ile eşleşmeli ve kapsam bilgisi tutarlı olmalı.
  const kaynaklar = new Map();
  for (const f of manifest.dosyalar) {
    const buf = await fs.readFile(path.join(kaynakDizin, f.yol)).catch(() => null);
    if (!buf || sha256(buf) !== f.sha256) throw new Error(`kaynak bütünlüğü bozuk: ${f.yol}`);
    kaynaklar.set(f.yol, buf);
  }
  for (let deneme = 1; deneme <= 3; deneme++) {
    gitS(cwd, "fetch", "--no-tags", "--depth=1", uzak, "refs/heads/main");
    const bas = gitS(cwd, "rev-parse", "FETCH_HEAD").trim();
    const okuyucu = mainOkuyucu(cwd, bas);
    const d = await manifestDogrula(manifest, { ...okuyucu, dosyaDogrula, simdi });
    if (!d.sorunVar) return { uygulandi: false, sebep: "gerekmez", deneme };
    const plan = kurtarmaKarari(manifest, d, (yol) => { const b = okuyucu.anaOku(yol); return b ? sha256(b) : null; });
    if (plan.karar !== "uygula") return { uygulandi: false, sebep: plan.karar, plan, deneme };
    if (oncesi) await oncesi({ bas, plan, deneme });
    const simdikiMain = gitS(cwd, "ls-remote", uzak, "refs/heads/main").split("\t")[0];
    if (simdikiMain !== bas) continue; // plan eskidi: yeni main üzerinde baştan hesapla
    const gecici = await fs.mkdtemp(path.join(os.tmpdir(), "yayin-kurtar-"));
    const wt = path.join(gecici, "wt");
    try {
      gitS(cwd, "worktree", "add", "--detach", wt, bas);
      for (const yol of plan.uygula) {
        const hedef = path.join(wt, yol);
        await fs.mkdir(path.dirname(hedef), { recursive: true });
        await fs.writeFile(hedef, kaynaklar.get(yol));
        if (sha256(await fs.readFile(hedef)) !== manifest.dosyalar.find((f) => f.yol === yol).sha256) throw new Error(`kopya SHA uyuşmuyor: ${yol}`);
      }
      gitS(wt, "add", "--", ...plan.uygula);
      if (!gitS(wt, "diff", "--cached", "--name-only").trim()) return { uygulandi: false, sebep: "degisiklik-yok", deneme };
      if (gitS(wt, "diff", "--cached", "--no-renames", "--diff-filter=D", "--name-only").trim()) throw new Error("silme yasak");
      if (dogrula) await dogrula(wt); else execFileSync("node", ["scripts/yayin-dogrula.mjs", manifest.kind], { cwd: wt, stdio: "inherit" }); // mevcut veri kapıları aynen
      gitS(wt, "-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com", "commit", "-q", "-m", mesaj ?? `Data snapshot: ${manifest.kind} (kurtarma)`);
      gitS(wt, "push", uzak, "HEAD:refs/heads/main"); // fast-forward only: reddedilirse hata, ezme yok
      return { uygulandi: true, dosya: plan.uygula.length, deneme };
    } finally {
      try { gitS(cwd, "worktree", "remove", "--force", wt); } catch { /* temizlik en iyi çaba */ }
      await fs.rm(gecici, { recursive: true, force: true }).catch(() => {});
    }
  }
  throw new Error("main sürekli değişti: 3 denemede kurtarma yapılamadı");
}

/** Kurtarma ön kontrolü (AUT-005): kalıcı olay defterinden. Defter okunamıyorsa ya da INSAN_KARARI/tekrar sınırı varsa izin YOK. Deneme, uygulamadan ÖNCE kaydedilir. */
export async function kurtarmaOnKontrol({ dosya, kind, calisma, zaman }) {
  const O = await import("./olay-yonetimi.mjs"), D = await import("./olay-defteri.mjs");
  if (!dosya) return { izin: false, sebep: "olay defteri yolu yok (fail-closed)" };
  const o = await D.defterOku(dosya, { kurulumVar: false });
  if (!["ok", "yok"].includes(o.durum)) return { izin: false, sebep: `olay defteri ${o.durum}: kurtarma yetkisi doğrulanamadı` };
  let defter = o.defter; const id = O.olayId("YAYIN_SIZINTISI", kind);
  if (!defter.olaylar[id]) defter = O.gozlemIsle(defter, [{ aile: "YAYIN_SIZINTISI", imza: kind, kokNeden: "Yazılan veri ile main'deki yayın uyuşmuyor (manifest)", anahtar: `onkontrol|${calisma}`, zaman, konumlar: [0], durum: O.DURUM.KONTROL_ALTINDA }]);
  const olay = defter.olaylar[id];
  if (olay.durum === O.DURUM.INSAN_KARARI && !olay.kurtarmaYetkisi) return { izin: false, sebep: "olay INSAN_KARARI: yeni yetki olmadan otomatik kurtarma yok" };
  const r = O.kurtarmaDenemesi(olay, String(calisma));
  defter = { ...defter, olaylar: { ...defter.olaylar, [id]: r.olay } };
  await D.defterYaz(dosya, defter);
  return r.izin ? { izin: true } : { izin: false, sebep: r.sebep };
}

// ---- CLI ----
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [cmd, a1, a2] = process.argv.slice(2);
  const e = process.env;
  let sonOzet = null;
  const yaz = async (o) => { if (e.YAYIN_SONUC) await fs.writeFile(e.YAYIN_SONUC, JSON.stringify(o, null, 1) + "\n"); };
  try {
    if (cmd === "sinifla") { // sinifla <outcome> <logdosyasi>
      const log = await fs.readFile(a2, "utf8").catch(() => "");
      console.log(yayinSonucuSinifla(a1, log));
    } else if (cmd === "uret") {
      const m = manifestUret({ kind: a1, calisma: e.GITHUB_RUN_ID ?? "yerel" });
      await fs.writeFile(a2, JSON.stringify(m, null, 1) + "\n");
      console.log(`YAYIN_MANIFEST ${m.dosyalar.length} dosya`);
    } else if (cmd === "dogrula" || cmd === "kurtar") {
      const m = manifestSemaDogrula(JSON.parse(await fs.readFile(a2, "utf8")));
      if (!m.dosyalar.length) { await yaz({ denetim: "tamam", sorunVar: false, beklenen: 0, ok: 0, kayip: [], farkli: [], bozuk: [], mainYeni: [], metaSorunu: null }); console.log("YAYIN_DOGRULAMA boş manifest"); process.exit(0); }
      gitS(".", "fetch", "--no-tags", "--depth=1", "origin", "refs/heads/main");
      const d = await manifestDogrula(m, mainOkuyucu(".", "FETCH_HEAD"));
      const ozet = { denetim: "tamam", ...d, ok: d.ok.length };
      sonOzet = ozet;
      console.log(`YAYIN_DOGRULAMA ${JSON.stringify(ozet)}`);
      await yaz(ozet);
      if (cmd === "kurtar" && d.sorunVar) {
        const sinif = e.YAYIN_SONUCU_SINIFI;
        if (sinif !== "teknik") { console.log(`YAYIN_KURTARMA atlandı: yayın sonucu "${sinif ?? "?"}" (yalnız teknik hata kurtarma yetkisi verir)`); }
        else {
          const izin = await kurtarmaOnKontrol({ dosya: e.OLAY_DEFTERI, kind: m.kind, calisma: m.calisma, zaman: new Date().toISOString() });
          if (!izin.izin) console.log(`::warning title=Yayın kurtarma reddedildi::${izin.sebep}`);
          else console.log(`YAYIN_KURTARMA ${JSON.stringify(await kurtar({ manifest: m, kaynakDizin: ".", env: e }))}`);
        }
      }
    } else throw new Error("kullanım: yayin-manifest.mjs sinifla|uret|dogrula|kurtar ...");
  } catch (err) {
    // Denetim başarısızlığı BAŞARILI kontrol gibi raporlanmaz (AUT-007): sonuç dosyasına yazılır, olay açılır; mevcut yayın etkilenmez.
    console.error(`::warning title=Yayın bütünlüğü adımı::${String(err.message).slice(0, 300)}`);
    await yaz({ ...(sonOzet ?? {}), denetim: "basarisiz", sebep: String(err.message).slice(0, 300) }).catch(() => {});
  }
  process.exitCode = 0;
}

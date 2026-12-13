// Yayın manifesti ve güvenli yayın kurtarma (C). Ağ yok (Diyanet isteği yok); yalnız git + dosya.
//   uret:    veri adımından sonra, yayın ÖNCESİ: çalışma ağacında bu koşunun yazdığı kapsam dosyaları (+ taban SHA'ları) → manifest
//   dogrula: yayın SONRASI: manifest ↔ origin/main'deki gerçek durum (kimlik, SHA-256, tarih kapsamı, metadata tutarlılığı)
//   kurtar:  yalnız tespit edilen eksik/farklı dosyalar için, güncel main ÜZERİNE ekleyerek (eski veriyle ezmeden) yayın
// Güvenlik: main'deki dosya, koşunun tabanından değiştiyse (başka yayın/merge) ASLA ezilmez; hepsi-ya-da-hiçbiri; ff-only push.
import crypto from "node:crypto";
import fs from "node:fs/promises";
import { readFileSync as require_readSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const KAPSAM = Object.freeze({
  prayer: { dizinler: ["docs/v1/vakitler"], dosyalar: ["docs/v1/meta.json"], vakitDizini: "docs/v1/vakitler", meta: "docs/v1/meta.json" },
  "yurtdisi-vakit": { dizinler: ["docs/v1/yurtdisi/vakitler"], dosyalar: ["docs/v1/yurtdisi/vakit-meta.json"], vakitDizini: "docs/v1/yurtdisi/vakitler", meta: "docs/v1/yurtdisi/vakit-meta.json" },
});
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

/** Çalışma ağacında (HEAD'e göre) değişen/yeni kapsam dosyaları → manifest. */
export function manifestUret({ kind, cwd = ".", calisma = "yerel", zaman = new Date().toISOString() }) {
  const k = KAPSAM[kind]; if (!k) throw new Error("bilinmeyen kapsam");
  const taban = gitS(cwd, "rev-parse", "HEAD").trim();
  const yollar = gitS(cwd, "status", "--porcelain", "-z", "--untracked-files=all", "--", ...k.dizinler, ...k.dosyalar).split("\0").filter(Boolean).map((s) => s.slice(3));
  const dosyalar = [];
  for (const yol of yollar.sort()) {
    const mevcut = yol.startsWith(k.vakitDizini + "/") || k.dosyalar.includes(yol);
    if (!mevcut) continue;
    let buf; try { buf = require_readSync(path.join(cwd, yol)); } catch { continue; } // silinmiş dosya manifeste girmez (silme zaten yasak)
    let tabanSha = null; try { tabanSha = sha256(git(cwd, "show", `HEAD:${yol}`)); } catch { /* yeni dosya */ }
    dosyalar.push({ yol, id: yol === k.meta ? null : idOf(yol), sha256: sha256(buf), taban: tabanSha, ...(yol === k.meta ? {} : (kapsamOku(buf.toString("utf8")) ?? {})) });
  }
  return { surum: MANIFEST_SURUM, kind, zaman, calisma: String(calisma), tabanCommit: taban, dosyalar };
}

/**
 * Yayın sonrası doğrulama. anaOku(yol) → Buffer|null (main'deki içerik); anaListele(dizin) → yol listesi (main).
 * Sınıflar: ok | kayip (main'de yok) | farkli (SHA ayrı, main bizden eski/aynı sürüm) | main-yeni (SHA ayrı ama main daha yeni sürüm: sorun değil) | bozuk (ayrışmıyor/kapsam uyuşmuyor).
 */
export function manifestDogrula(manifest, { anaOku, anaListele }) {
  const k = KAPSAM[manifest.kind]; const sonuc = { ok: [], kayip: [], farkli: [], mainYeni: [], bozuk: [], metaSorunu: null };
  for (const f of manifest.dosyalar) {
    const buf = anaOku(f.yol);
    if (!buf) { sonuc.kayip.push(f.yol); continue; }
    if (sha256(buf) === f.sha256) {
      if (f.yol !== k.meta) { const kap = kapsamOku(buf.toString("utf8")); if (!kap || kap.ilk !== (f.ilk ?? null) || kap.son !== (f.son ?? null)) { sonuc.bozuk.push(f.yol); continue; } }
      sonuc.ok.push(f.yol); continue;
    }
    const kap = kapsamOku(buf.toString("utf8"));
    if (!kap) { sonuc.bozuk.push(f.yol); continue; }
    if (f.guncelleme && kap.guncelleme && kap.guncelleme > f.guncelleme) sonuc.mainYeni.push(f.yol); else sonuc.farkli.push(f.yol);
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
  const sorunlu = new Set([...dogrulama.kayip, ...dogrulama.farkli]);
  if (dogrulama.metaSorunu || dogrulama.bozuk.length) sorunlu.add(KAPSAM[manifest.kind].meta);
  if (!sorunlu.size) return { karar: "gerekmez", uygula: [], atla: [] };
  const uygula = [], atla = [];
  for (const f of manifest.dosyalar) {
    const gercek = anaSha(f.yol);
    if (gercek === f.sha256) continue;                      // zaten bizim sürüm
    if (!sorunlu.has(f.yol) && !(f.yol === KAPSAM[manifest.kind].meta)) continue;
    if (dogrulama.mainYeni.includes(f.yol)) { atla.push({ yol: f.yol, sebep: "main-daha-yeni-surum" }); continue; }
    if (gercek === (f.taban ?? null)) uygula.push(f.yol);
    else atla.push({ yol: f.yol, sebep: "main-koşudan-beri-degisti" });
  }
  const meta = KAPSAM[manifest.kind].meta;
  if (atla.some((a) => a.sebep === "main-koşudan-beri-degisti")) return { karar: "iptal", uygula: [], atla, sebep: "main'de çakışan değişiklik: eski veriyle ezilmez; sonraki zamanlanmış koşu hedefleri yeniden alır" };
  if (uygula.length && manifest.dosyalar.some((f) => f.yol === meta) && !uygula.includes(meta) && anaSha(meta) !== manifest.dosyalar.find((f) => f.yol === meta).sha256)
    return { karar: "iptal", uygula: [], atla, sebep: "meta tutarsız uygulanamaz" };
  return { karar: uygula.length ? "uygula" : "gerekmez", uygula, atla };
}

/** Kurtarmayı güncel main üzerinde uygular: geçici worktree, yalnız onaylı dosyalar, kapsam doğrulayıcısı, ff-only push. Ağ: yalnız git remote (Diyanet yok). */
export async function kurtarmaUygula({ manifest, plan, kaynakDizin, cwd = ".", uzak = "origin", dogrula = null, mesaj }) {
  if (plan.karar !== "uygula") return { uygulandi: false, sebep: plan.karar };
  const gecici = await fs.mkdtemp(path.join(os.tmpdir(), "yayin-kurtar-"));
  const wt = path.join(gecici, "wt");
  try {
    gitS(cwd, "fetch", "--no-tags", "--depth=1", uzak, "refs/heads/main");
    const bas = gitS(cwd, "rev-parse", "FETCH_HEAD").trim();
    gitS(cwd, "worktree", "add", "--detach", wt, bas);
    for (const yol of plan.uygula) { await fs.mkdir(path.dirname(path.join(wt, yol)), { recursive: true }); await fs.copyFile(path.join(kaynakDizin, yol), path.join(wt, yol)); }
    gitS(wt, "add", "--", ...plan.uygula);
    if (!gitS(wt, "diff", "--cached", "--name-only").trim()) return { uygulandi: false, sebep: "degisiklik-yok" };
    if (gitS(wt, "diff", "--cached", "--no-renames", "--diff-filter=D", "--name-only").trim()) throw new Error("silme yasak");
    if (dogrula) await dogrula(wt); else execFileSync("node", ["scripts/yayin-dogrula.mjs", manifest.kind], { cwd: wt, stdio: "inherit" });
    gitS(wt, "-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com", "commit", "-q", "-m", mesaj ?? `Data snapshot: ${manifest.kind} (kurtarma)`);
    gitS(wt, "push", uzak, "HEAD:refs/heads/main"); // fast-forward only: reddedilirse (yarış) hata, ezme yok
    return { uygulandi: true, dosya: plan.uygula.length };
  } finally {
    try { gitS(cwd, "worktree", "remove", "--force", wt); } catch { /* temizlik en iyi çaba */ }
    await fs.rm(gecici, { recursive: true, force: true }).catch(() => {});
  }
}

/** Gerçek GitHub koşusu için publish-data.sh ile aynı koruma: yalnız main'deki özgün schedule/dispatch koşusu. */
export function eylemKorumasi(env) {
  if (env.GITHUB_ACTIONS !== "true") return null; // yerel/test
  if (env.GITHUB_REF !== "refs/heads/main") return "geçersiz ref";
  if (!["schedule", "workflow_dispatch"].includes(env.GITHUB_EVENT_NAME)) return "geçersiz olay";
  if (env.GITHUB_RUN_ATTEMPT !== "1") return "yeniden çalıştırma yasak";
  return null;
}

// ---- CLI ----
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [cmd, kind, dosya] = process.argv.slice(2);
  const e = process.env;
  try {
    if (cmd === "uret") {
      const m = manifestUret({ kind, calisma: e.GITHUB_RUN_ID ?? "yerel" });
      await fs.writeFile(dosya, JSON.stringify(m, null, 1) + "\n");
      console.log(`YAYIN_MANIFEST ${m.dosyalar.length} dosya`);
    } else if (cmd === "dogrula" || cmd === "kurtar") {
      const m = JSON.parse(await fs.readFile(dosya, "utf8"));
      if (!m.dosyalar.length) { console.log("YAYIN_DOGRULAMA {\"sorunVar\":false,\"beklenen\":0}"); if (e.YAYIN_SONUC) await fs.writeFile(e.YAYIN_SONUC, JSON.stringify({ sorunVar: false, beklenen: 0, ok: 0, kayip: [], farkli: [], bozuk: [], mainYeni: [], metaSorunu: null }) + "\n"); process.exit(0); }
      gitS(".", "fetch", "--no-tags", "--depth=1", "origin", "refs/heads/main");
      const oku = (yol) => { try { return git(".", "show", `FETCH_HEAD:${yol}`); } catch { return null; } };
      const listele = (d) => gitS(".", "ls-tree", "-r", "--name-only", "FETCH_HEAD", "--", d).split("\n").filter(Boolean);
      const d = manifestDogrula(m, { anaOku: oku, anaListele: listele });
      const ozet = { ...d, ok: d.ok.length };
      console.log(`YAYIN_DOGRULAMA ${JSON.stringify(ozet)}`);
      if (e.YAYIN_SONUC) await fs.writeFile(e.YAYIN_SONUC, JSON.stringify(ozet, null, 1) + "\n");
      if (cmd === "kurtar" && d.sorunVar) {
        const k = eylemKorumasi(e); if (k) throw new Error("kurtarma reddedildi: " + k);
        const plan = kurtarmaKarari(m, d, (yol) => { const b = oku(yol); return b ? sha256(b) : null; });
        console.log(`YAYIN_KURTARMA_PLAN ${JSON.stringify(plan)}`);
        const r = await kurtarmaUygula({ manifest: m, plan, kaynakDizin: "." });
        console.log(`YAYIN_KURTARMA ${JSON.stringify(r)}`);
      }
    } else throw new Error("kullanım: yayin-manifest.mjs uret|dogrula|kurtar <prayer|yurtdisi-vakit> <manifest.json>");
  } catch (err) { console.error(`::warning title=Yayın bütünlüğü adımı::${err.message}`); process.exitCode = 0; }
}

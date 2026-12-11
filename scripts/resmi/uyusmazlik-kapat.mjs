// Yayın sonrası kapanış (D25 E): VERIFIED olayları PUBLISHED (yayın commit'iyle) ya da RECOVERY_FAILED yapar; çalışma özetini
// nihai duruma getirir (AUTO_RECOVERY_SUCCESS yalnız bağımsız yayın doğrulayıcısından geçmiş yayın commit'i varsa).
//   AWQAT_UYUSMAZLIK_DEFTERI=.defter/uyusmazlik.json UYUSMAZLIK_OZET=uyusmazlik-ozet.json YAYIN_SONUCU=success|failure|skipped \
//   ONCEKI_COMMIT=$GITHUB_SHA node scripts/resmi/uyusmazlik-kapat.mjs
import fs from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { defterOku, defterYaz, yayinKapat } from "./uyusmazlik.mjs";

/** Saf: çalışma özetini yayın sonucuna göre nihai duruma getirir. */
export function ozetiKapat(ozet, { yayinlanan = [], basarisiz = [] }) {
  if (!ozet || ozet.durum !== "AUTO_RECOVERY_VERIFIED") return ozet;
  if (yayinlanan.includes(ozet.olayId)) return { ...ozet, durum: "AUTO_RECOVERY_SUCCESS", yayin: "yayinlandi" };
  return { ...ozet, durum: "AUTO_RECOVERY_FAILED", yayin: "engellendi", otomatikIyilestirilen: 0, basarisiz: ozet.ilceler.length, nihaiDogrulama: ozet.nihaiDogrulama,
    sebep: basarisiz.includes(ozet.olayId) ? "yayın adımı başarısız ya da kanıtlanamadı; canlı veri korundu" : ozet.sebep };
}

export async function kapat({ defterYolu, ozetYolu, yayinSonucu, oncekiCommit, commit, calisma, zaman = new Date().toISOString() }) {
  if (!defterYolu) return { atlandi: true };
  const o = await defterOku(defterYolu);
  if (o.devre || o.bozuk) return { atlandi: true, bozuk: !!o.bozuk };
  const r = yayinKapat(o.defter, { yayinSonucu, commit, oncekiCommit, zaman, calisma });
  if (r.yayinlanan.length || r.basarisiz.length) await defterYaz(defterYolu, r.defter);
  if (ozetYolu) {
    let ozet = null; try { ozet = JSON.parse(await fs.readFile(ozetYolu, "utf8")); } catch { /* özet yok */ }
    if (ozet) await fs.writeFile(ozetYolu, JSON.stringify(ozetiKapat(ozet, r), null, 1) + "\n");
  }
  return r;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const e = process.env;
  const r = await kapat({ defterYolu: e.AWQAT_UYUSMAZLIK_DEFTERI, ozetYolu: e.UYUSMAZLIK_OZET, yayinSonucu: e.YAYIN_SONUCU ?? "skipped", oncekiCommit: e.ONCEKI_COMMIT,
    commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), calisma: e.GITHUB_RUN_ID ?? "yerel" });
  console.log(`UYUSMAZLIK_KAPANIS ${JSON.stringify({ yayinlanan: r.yayinlanan ?? [], basarisiz: r.basarisiz ?? [] })}`);
}

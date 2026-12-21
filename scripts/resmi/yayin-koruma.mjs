// Yayın/kurtarma güvenlik kuralları TEK yerde (AUT-003). publish-data.sh'in GitHub koruması artık bu dosyadaki `eylemKorumasi`yı
// çağırır (CLI: `node scripts/resmi/yayin-koruma.mjs eylem <baslangicHEAD>`); iki kopya kalmadı. test/olay-yonetimi.test.mjs
// betiği aynı ortam tablosuyla çalıştırıp davranışı denetler.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Yalnız main schedule/workflow_dispatch koşusu; geçerli yeniden deneme numarası gerekir. Dönüş: null (izin) ya da ret nedeni. Yerel/test ortamında null. */
export function eylemKorumasi(env, { koşuHead = null, tabanCommit = null } = {}) {
  if (env.GITHUB_ACTIONS !== "true") return null;
  if (env.GITHUB_REF !== "refs/heads/main") return "invalid ref";
  if (!["schedule", "workflow_dispatch"].includes(env.GITHUB_EVENT_NAME ?? "")) return "invalid event";
  if (!/^[1-9]\d*$/.test(env.GITHUB_RUN_ATTEMPT ?? "")) return "invalid run attempt";
  // publish-data.sh: GITHUB_SHA === koşunun başlangıç HEAD'i. Kurtarmada manifestin kaydettiği başlangıç commit'i aynı olmalı.
  if (tabanCommit !== null && env.GITHUB_SHA !== tabanCommit) return "event SHA mismatch";
  if (koşuHead !== null && env.GITHUB_SHA !== koşuHead) return "event SHA mismatch";
  return null;
}

/**
 * Yayın adımı sonucunu sınıflar. Kurtarma YALNIZ "teknik" için yetkilidir:
 *  basarili | guvenlik (publish-data.sh / yayin-dogrula reddi: stale checkout, ref, rerun, doğrulama...) | teknik (push/ağ hatası) | belirsiz (fail-closed)
 */
export function yayinSonucuSinifla(outcome, log = "") {
  if (outcome === "success") return "basarili";
  if (outcome !== "failure") return "belirsiz";
  const L = String(log);
  if (/DATA_PUBLISH: (stale checkout|invalid ref|event SHA mismatch|rerun forbidden|invalid run attempt)|unexpected (staged path|staged changes)|deletion forbidden|\bError: |Error:\s|timestamp must be|identity set changed|lost or exceeds/.test(L)) return "guvenlik";
  if (/DATA_PUBLISH: snapshot committed/.test(L)) return "basarili"; // commit atıldı: yalnız sonraki adım patladı
  if (/! \[(remote )?rejected\]|failed to push|unable to access|Could not resolve host|Connection (reset|timed out|refused)|RPC failed|the remote end hung up|HTTP 5\d\d|error: failed to push/i.test(L)) return "teknik";
  return "belirsiz";
}

// CLI: publish-data.sh çağırır. İzin → çıkış 0; ret → "DATA_PUBLISH: <neden>" stderr + çıkış 1 (fail-closed: beklenmeyen hata da ret).
try {
  if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)) && process.argv[2] === "eylem") {
    const ret = eylemKorumasi(process.env, { koşuHead: process.argv[3] ?? null });
    if (ret) { console.error(`DATA_PUBLISH: ${ret}`); process.exit(1); }
  }
} catch (e) { console.error(`DATA_PUBLISH: protection error ${e?.message ?? e}`); process.exit(1); }

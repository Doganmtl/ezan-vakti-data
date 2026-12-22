// Gölge veri seti: resmi API'den çekilen vakitleri YAYINA DEĞİL ayrı bir klasöre yazar ve mevcut
// docs/v1 ile gün gün karşılaştırır. Hiçbir workflow'a bağlı değildir.
// D24 güvenlik kilidi: bu tek seferlik CLI aracı canlı Diyanet API için kilitlidir; yalnızca
// doğrulanmış yerel loopback test sunucusu (AWQAT_BASE_URL=http://127.0.0.1:<port>) ile çalıştırılır.
// Kimlik bilgileri loglanmaz, dosyaya yazılmaz.
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { AwqatIstemci } from "./awqat-adaptor.mjs";
import { yazToplu } from "../atomik-yaz.mjs";

export function yerelAdresDogrula(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  const m = s.match(/^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/);
  if (!m) return null;
  const port = Number(m[1]);
  return Number.isSafeInteger(port) && port >= 1 && port <= 65535 ? s : null;
}

export function karsilastir(bizim, resmi) {
  const b = new Map((bizim ?? []).map((g) => [g.t, g.v.join(" ")]));
  const fark = [], ortak = [];
  for (const g of resmi) { if (!b.has(g.t)) continue; ortak.push(g.t); if (b.get(g.t) !== g.v.join(" ")) fark.push({ t: g.t, bizim: b.get(g.t), resmi: g.v.join(" ") }); }
  return { ortakGun: ortak.length, fark };
}

export async function golgeCalistir({ istemci, tablo, ilceler, out, v1 = "docs/v1", simdi = () => new Date().toISOString() }) {
  const rapor = { guncelleme: simdi(), ilceler: {}, hatalar: {} }, dosyalar = [];
  for (const id of ilceler) {
    const kayit = tablo.ilceler[id];
    if (!kayit || kayit.resmi === null) { rapor.hatalar[id] = "resmi kimlik eşlemesi yok"; continue; }
    try {
      const gunler = await istemci.aylik(kayit.resmi);
      let bizim = null; try { bizim = JSON.parse(await fs.readFile(path.join(v1, "vakitler", id + ".json"), "utf8")).gunler; } catch {}
      rapor.ilceler[id] = { resmi: kayit.resmi, gun: gunler.length, ...karsilastir(bizim, gunler) };
      dosyalar.push([path.join(out, "vakitler", id + ".json"), { guncelleme: rapor.guncelleme, kaynak: "awqat-golge", gunler }]);
    } catch (e) { rapor.hatalar[id] = `${e.kod ?? "HATA"}: ${e.message}`; if (e.kod === "KOTA" || e.kod === "YETKI" || e.kod === "GIRIS") break; }
  }
  rapor.istekSayilari = istemci.istekSayilari;
  const ham = JSON.stringify(rapor);
  if (istemci.gizliIcerir?.(ham)) throw new Error("Gölge raporu gizli değer içeriyor; yazılmadı.");
  dosyalar.push([path.join(out, "rapor.json"), rapor, 1]);
  await yazToplu(dosyalar);
  return rapor;
}

export async function cli(env = process.env, argv = process.argv.slice(2)) {
  if (env.ALLOW_LIVE_API !== "evet") { console.error("Canlı API kapalı: ALLOW_LIVE_API=evet gerekir (kullanıcı onayı)."); return 2; }
  const baseUrl = yerelAdresDogrula(env.AWQAT_BASE_URL);
  if (!baseUrl) { console.error("Eski tek seferlik golge CLI aracı canlı Diyanet API için D24 gereği kilitlidir (yalnız geçerli yerel http://127.0.0.1:<port> testi izinli)."); return 2; }
  const ilceler = (argv[0] ?? "").split(",").filter(Boolean).map(Number);
  if (!ilceler.length || ilceler.some((n) => !Number.isSafeInteger(n) || n <= 0)) { console.error("Geçerli ilçe listesi verin (ör. 9541,9206)."); return 2; }
  const sinir = Number(env.RESMI_TOPLAM_ISTEK_SINIRI);
  if (!Number.isSafeInteger(sinir) || sinir < 1) { console.error("Geçerli RESMI_TOPLAM_ISTEK_SINIRI gerekir."); return 2; }
  if (!env.AWQAT_EMAIL || !env.AWQAT_PASSWORD) { console.error("AWQAT_EMAIL ve AWQAT_PASSWORD gerekli; istek gönderilmedi."); return 2; }
  const sozlesme = JSON.parse(await fs.readFile(env.AWQAT_SOZLESME ?? "config/awqat-sozlesme.json", "utf8"));
  // EK-01: doğrulanmış yerel adres sözleşmeye zorunlu olarak uygulanır; canlı yapılandırmaya sessiz geri dönüş engellenir.
  sozlesme.baseUrl = baseUrl;
  const tablo = JSON.parse(await fs.readFile(env.ESLESME_TABLOSU ?? "eslesme/ilce-kimlikleri.json", "utf8"));
  const istemci = new AwqatIstemci({ sozlesme, email: env.AWQAT_EMAIL, sifre: env.AWQAT_PASSWORD, toplamIstekSiniri: sinir, tekrarYok: true });
  const rapor = await golgeCalistir({ istemci, tablo, ilceler, out: env.GOLGE_DIR ?? "golge", v1: env.V1_DIR ?? "docs/v1" });
  console.log(JSON.stringify({ ilce: Object.keys(rapor.ilceler).length, hata: rapor.hatalar, istek: rapor.istekSayilari }, null, 1));
  return Object.keys(rapor.hatalar).length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = await cli();
}

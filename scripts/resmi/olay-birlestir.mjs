// defter-dali.sh push yarışında: yerel olaylar.json ile uzak olaylar.json'u kayıpsız birleştirir (uzak dosyanın üzerine yazar).
//   node scripts/resmi/olay-birlestir.mjs <yerel.json> <uzak-hedef.json>
// Okunamayan (bozuk/yeni şema) dosyada HİÇBİR ŞEY yazılmaz ve çıkış 1 olur (sessiz sıfırlama yok).
import * as D from "./olay-defteri.mjs";
const [yerel, hedef] = process.argv.slice(2);
const a = await D.defterOku(yerel), b = await D.defterOku(hedef);
if (a.durum === "yok") process.exit(0);                       // yerel olay defteri yok: birleştirilecek bir şey yok
if (a.durum !== "ok" || !["ok", "yok"].includes(b.durum)) { console.error(`olay birleştirme reddedildi: yerel=${a.durum} uzak=${b.durum}`); process.exit(1); }
await D.defterYaz(hedef, b.durum === "ok" ? D.birlestir(b.defter, a.defter) : a.defter);

import "./yardimci/ag-koruma.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { hutbeArsivi, HUTBE_ARSIV, resmiHutbeListesi, resmiHutbeDetayi } from "../scripts/gunluk.mjs";
const k = (date, title = "Hutbe " + date, extra = {}) => ({ language: "tr", date, title, pdf_url: `https://dinhizmetleri.diyanet.gov.tr/${date}.pdf`, ...extra });
test("hutbe archive: newest first, merged with the old archive, at most 52, Diyanet links only", () => {
  const eski = [{ baslik: "Eski", tarih: "2025-01-03", pdf: null, word: null, ses: null }];
  const a = hutbeArsivi(eski, [k("2026-11-20"), k("2026-11-27"), k("2026-11-13", "x", { pdf_url: "https://kotu.example/x.pdf" })], "2026-11-27");
  assert.deepEqual(a.map((h) => h.tarih), ["2026-11-27", "2026-11-20", "2026-11-13", "2025-01-03"]);
  assert.equal(a[2].pdf, null);                                   // Diyanet dışı bağlantı alınmaz
  assert.equal(HUTBE_ARSIV, 52);
  const cok = Array.from({ length: 80 }, (_, i) => k(new Date(Date.UTC(2025, 0, 3 + 7 * i)).toISOString().slice(0, 10)));
  assert.equal(hutbeArsivi([], cok, "2026-11-27").length, 52);
});
test("hutbe archive: future (>7 days), non-Turkish and malformed entries ignored; source update wins on same date", () => {
  const a = hutbeArsivi([{ baslik: "Eski başlık", tarih: "2026-11-27" }], [k("2026-12-11"), { ...k("2026-11-20"), language: "en" }, { date: "x", title: "y", language: "tr" }, k("2026-11-27", "Yeni başlık")], "2026-11-27");
  assert.deepEqual(a.map((h) => [h.tarih, h.baslik]), [["2026-11-27", "Yeni başlık"]]);
  assert.deepEqual(hutbeArsivi([{ baslik: "K", tarih: "2026-11-20" }], [], "2026-11-27").map((h) => h.tarih), ["2026-11-20"]); // kaynak boşsa arşiv korunur
});

test("resmi duyuru ve detay: tarih, Türkçe başlık ve yalnız resmi dosyalar", () => {
  const title="11.12.2026 Cuma Hutbesi: Rağbetin Sabahında (Sesli Hutbe, Türkçe)";
  const html='<a href="/Detay/1361/11122026-cuma-hutbesi">'+title+'</a><a href="https://example.org/Detay/1361/x">'+title+'</a>';
  const entries=resmiHutbeListesi(html,"2026-12-11");
  assert.equal(entries.length,1);
  assert.equal(entries[0].date,"2026-12-11");
  const detail='<h1>'+title+'</h1><a href="/Documents/Reg.pdf">Rağbetin Sabahında</a><a href="/Documents/Reg.doc">Rağbetin Sabahında</a><a href="/Documents/Reg.mp3">Sesli Hutbe (Rağbetin Sabahında)</a><a href="https://example.org/a.pdf">Rağbetin Sabahında</a><a href="/Documents/en.pdf">English title</a>';
  const h=resmiHutbeDetayi(detail,entries[0]);
  assert.equal(h.pdf_url,"https://dinhizmetleri.diyanet.gov.tr/Documents/Reg.pdf");
  assert.equal(h.doc_url,"https://dinhizmetleri.diyanet.gov.tr/Documents/Reg.doc");
  assert.equal(h.audio_url,"https://dinhizmetleri.diyanet.gov.tr/Documents/Reg.mp3");
  assert.throws(()=>resmiHutbeDetayi(detail.replace(title,"Başka tarih"),entries[0]));
  assert.throws(()=>resmiHutbeDetayi('<h1>'+title+'</h1><a href="https://example.org/a.pdf">Rağbetin Sabahında</a>',entries[0]));
});

test("resmi arşiv: bayram kaydı ve yalnız PDF ile teyitli 1280 tarih düzeltmesi", () => {
  const old="15.05.2025 Cuma Hutbesi: Toplumsal Sorumluluklarımız (Sesli Hutbe, Türkçe)";
  const bayram="27.05.2026 Kurban Bayramı Hutbesi: Kurban Bayramı (Sesli Hutbe, Türkçe)";
  const entries=resmiHutbeListesi('<a href="/Detay/1280/x">'+old+'</a><a href="/Detay/1284/x">'+bayram+'</a><a href="/Detay/999/x">'+old+'</a>',"2026-12-11");
  assert.deepEqual(entries.map(x=>x.date),["2026-05-27","2026-05-15"]);
  assert.equal(resmiHutbeDetayi('<h1>'+old+'</h1><a href="/Documents/Toplumsal%20Sorumluluklar%C4%B1m%C4%B1z.pdf">Toplumsal Sorumluluklarımız</a>',entries[1]).date,"2026-05-15");
});

test("aynı güne denk gelen Cuma ve Bayram hutbeleri birbirini ezmez (2026-03-20)", () => {
  const cuma="20.03.2026 Cuma Hutbesi: Hayatı Ramazan Kılmak (Sesli Hutbe, Türkçe)";
  const bayram="20.03.2026 Ramazan Bayramı Hutbesi: Ramazan Bayramı (Sesli Hutbe, Türkçe)";
  const html=`<a href="/Detay/1250/cuma">${cuma}</a><a href="/Detay/1251/bayram">${bayram}</a>`;
  const entries=resmiHutbeListesi(html,"2026-03-20");
  assert.equal(entries.length,2);
  assert.deepEqual(entries.map(x=>[x.date,x.tur]),[["2026-03-20","bayram"],["2026-03-20","cuma"]]);
  const cDet=resmiHutbeDetayi(`<h1>${cuma}</h1><a href="/Documents/Hayati.pdf">Hayatı Ramazan Kılmak</a>`,entries[1]);
  const bDet=resmiHutbeDetayi(`<h1>${bayram}</h1><a href="/Documents/RamazanBayrami.pdf">Ramazan Bayramı</a>`,entries[0]);
  const arsiv=hutbeArsivi([], [cDet, bDet], "2026-03-20");
  assert.equal(arsiv.length,2);
  assert.deepEqual(arsiv.map(x=>[x.tarih,x.baslik]),[["2026-03-20","Ramazan Bayramı"],["2026-03-20","Hayatı Ramazan Kılmak"]]);
  // Aynı gün + aynı tür güncellemesi hâlâ üzerine yazar, diğer türe dokunmaz:
  const arsiv2=hutbeArsivi(arsiv, [{...cDet, title:"Hayatı Ramazan Kılmak (Güncel)"}], "2026-03-20");
  assert.equal(arsiv2.length,2);
  assert.ok(arsiv2.some(x=>x.baslik==="Ramazan Bayramı"));
  assert.ok(arsiv2.some(x=>x.baslik==="Hayatı Ramazan Kılmak (Güncel)"));
  // Başlığında "Bayram" / "Bayramın" geçen bir Cuma hutbesi eski arşivde olsa da sonraki çalışmada duplike olmaz:
  const bayramliCumaEski=[{baslik:"Bayram Sevinci",tarih:"2026-05-22",pdf:"https://dinhizmetleri.diyanet.gov.tr/Documents/BayramSevinci.pdf",word:null,ses:null}];
  const bayramliCumaYeni=[{language:"tr",date:"2026-05-22",title:"Bayram Sevinci",tur:"cuma",pdf_url:"https://dinhizmetleri.diyanet.gov.tr/Documents/BayramSevinci.pdf",doc_url:null,audio_url:null}];
  const tekil=hutbeArsivi(bayramliCumaEski,bayramliCumaYeni,"2026-05-22");
  assert.equal(tekil.length,1);
  assert.equal(tekil[0].baslik,"Bayram Sevinci");
});

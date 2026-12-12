import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const wf=async f=>fs.readFile(".github/workflows/"+f,"utf8");
const pos=(s,x)=>{const i=s.indexOf(x);assert.ok(i>=0,"missing: "+x);return i;};
const URETIM=["guncelle.yml","guncelle-aylik.yml"]; // 9. tur Plan A: resmi API, awqat-uretim
for(const [file,fetchStep,kind] of [["guncelle.yml","node scripts/guncelle.mjs","prayer"],["guncelle-aylik.yml","node scripts/guncelle.mjs","prayer"],["gunluk.yml","node scripts/gunluk.mjs","daily"]]){
 test(file+": tests before network, publish only via guarded script",async()=>{const s=await wf(file);
  assert.ok(pos(s,"node --test test/*.test.mjs")<pos(s,fetchStep),"offline tests must precede network step");
  assert.ok(pos(s,fetchStep)<pos(s,"bash scripts/publish-data.sh "+kind));
  for(const bad of ["git push","git pull","-X theirs","--force","git commit","scripts/dogrula.mjs","ALLOW_LIVE_API"])assert.ok(!s.includes(bad),file+" must not contain "+bad);
  if(!URETIM.includes(file)&&file!=="gunluk.yml")assert.ok(!s.includes("AWQAT_"),file+" must not use official API secrets");
  assert.match(s,/group: veri-guncelleme\n\s+cancel-in-progress: false/);});
}
// Üretim: secret'lar yalnız veri çekme adımında; Environment awqat-uretim; günlük defter her durumda kaydedilir; uç sabit.
for(const [file,uc] of [["guncelle.yml","DateRange"],["guncelle-aylik.yml","Monthly"]])test(file+": production official run is isolated, capped and ledgered",async()=>{const s=await wf(file);
 assert.match(s,/\n    environment: awqat-uretim\n/);assert.match(s,new RegExp("RESMI_UC: "+uc+"\\n"));
 assert.match(s,/GUNLUK_ISTEK_TAVANI: "yok"/);assert.match(s,/RESMI_TOPLAM_ISTEK_SINIRI: "(110|40)"/);assert.match(s,/AWQAT_DEFTER: \.defter\/awqat\.json/);
 const adimlar=s.split(/\n      - /);const gizli=adimlar.filter(a=>/secrets\./.test(a));
 assert.equal(gizli.length,1);assert.ok(gizli[0].includes("run: node scripts/guncelle.mjs"),"secrets only in the fetch step");
 const kaydet=adimlar.find(a=>a.includes("defter-dali.sh kaydet"));assert.ok(kaydet&&/if: always\(\)/.test(kaydet),"ledger saved even on failure");
 assert.ok(pos(s,"defter-dali.sh al")<pos(s,"node scripts/guncelle.mjs")&&pos(s,"node scripts/guncelle.mjs")<pos(s,"defter-dali.sh kaydet"));
 assert.ok(!/awqat-test|pull_request|pilot\//.test(s));});
// gunluk.yml: kalıcı DailyContent (en çok 3 HTTP: giriş + Quota/My + DailyContent); awqat-uretim; secret'lar yalnız gunluk.mjs adımında; kalıcı defter zorunlu.
test("gunluk.yml: official DailyContent is isolated, capped at 3 HTTP, and uses durable mandatory ledger",async()=>{const s=await wf("gunluk.yml");
 assert.match(s,/\n    environment: awqat-uretim\n/);assert.doesNotMatch(s,/actions\/cache/);
 assert.match(s,/RESMI_TOPLAM_ISTEK_SINIRI: "3"/);assert.match(s,/GUNLUK_ISTEK_TAVANI: "yok"/);
 assert.match(s,/KOTA_DEFTERI_ZORUNLU: evet/);assert.match(s,/AWQAT_DEFTER: \.defter\/awqat\.json/);assert.match(s,/AWQAT_KOTA_DEFTERI: \.defter\/awqat-kota\.json/);
 const adimlar=s.split(/\n      - /);const gizli=adimlar.filter(a=>/secrets\./.test(a));
 assert.equal(gizli.length,1);assert.ok(gizli[0].includes("run: node scripts/gunluk.mjs"),"secrets only in the daily fetch step");
 const al=s.indexOf("run: bash scripts/defter-dali.sh al"),cek=s.indexOf("run: node scripts/gunluk.mjs"),kaydet=s.indexOf("run: bash scripts/defter-dali.sh kaydet"),yayin=s.indexOf("publish-data.sh daily");
 assert.ok(al>0&&al<cek&&cek<kaydet&&kaydet<yayin,`${al} ${cek} ${kaydet} ${yayin}`);
 assert.match(s,/name: Defteri kaydet\n        if: always\(\)/);
 assert.ok(!/awqat-test|pull_request|pilot\//.test(s));});
// gunluk.yml: günlük 00:07 ve 04:37 UTC korunur; yalnız Cuma 02:00 UTC (05:00 TSİ) hutbe güncellemesi eklenir.
test("gunluk.yml: daily crons kept, Friday 05:00 TSİ hutbe cron added",async()=>{const s=await wf("gunluk.yml");
 const cronlar=[...s.matchAll(/- cron: "([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(cronlar,["7 0 * * *","37 4 * * *","0 2 * * 5"]);
 assert.ok(s.includes("workflow_dispatch: {}"));});
test("no other workflow sends official API requests or uses its secrets",async()=>{for(const f of await fs.readdir(".github/workflows")){if(URETIM.includes(f)||f==="kota-oku.yml"||f==="gunluk.yml"||f==="yurtdisi-katalog.yml"||f==="yurtdisi-vakitler.yml"||f==="gecici-baoshan-dogrula.yml")continue;assert.ok(!/AWQAT_|awqatsalah|ALLOW_LIVE_API/i.test(await wf(f)),f);}});

// yurtdisi-katalog.yml: yalnız elle tetikleme (cron yok), awqat-uretim, ortak concurrency, kalıcı defter zorunlu, yalnız yurtdisi-katalog yayını.
test("yurtdisi-katalog.yml: manual only, awqat-uretim, shared concurrency, durable ledger, guarded yurtdisi publish",async()=>{const s=await wf("yurtdisi-katalog.yml");
 assert.match(s,/on:\n  workflow_dispatch:/);assert.doesNotMatch(s,/\n  (push|schedule|pull_request):/);
 assert.match(s,/\n    environment: awqat-uretim\n/);assert.doesNotMatch(s,/actions\/cache/);
 assert.match(s,/group: veri-guncelleme\n\s+cancel-in-progress: false/);
 for(const bad of ["git push","git pull","-X theirs","--force","git commit","scripts/dogrula.mjs","ALLOW_LIVE_API"])assert.ok(!s.includes(bad),"yurtdisi-katalog.yml must not contain "+bad);
 assert.match(s,/KOTA_DEFTERI_ZORUNLU: evet/);assert.match(s,/AWQAT_DEFTER: \.defter\/awqat\.json/);assert.match(s,/AWQAT_KOTA_DEFTERI: \.defter\/awqat-kota\.json/);
 const adimlar=s.split(/\n      - /);const gizli=adimlar.filter(a=>/secrets\./.test(a));
 assert.equal(gizli.length,1);assert.ok(gizli[0].includes("run: node scripts/yurtdisi-katalog-cek.mjs"),"secrets only in the catalog fetch step");
 const testPos=pos(s,"node --test test/*.test.mjs"),al=pos(s,"bash scripts/defter-dali.sh al"),cek=pos(s,"node scripts/yurtdisi-katalog-cek.mjs"),kaydet=pos(s,"bash scripts/defter-dali.sh kaydet"),yayin=pos(s,"bash scripts/publish-data.sh yurtdisi-katalog");
 assert.ok(testPos<al&&al<cek&&cek<kaydet&&kaydet<yayin);
 assert.match(s,/name: Defteri kaydet\n        if: always\(\)/);
 assert.ok(!/awqat-test|pull_request|pilot\//.test(s));});

// ---- 8. tur G0: Environment ve secret izolasyonu (genel kural; dosya adına bağlı değil) ----
// Basit, bağımlılıksız YAML okuması: üst düzey "on:" bloğu ve job blokları metin olarak ayrıştırılır.
const blok=(s,anahtar)=>{const m=s.match(new RegExp("^"+anahtar+":[^\\n]*\\n((?:[ \\t]+[^\\n]*\\n|\\n)*)","m"));return m?m[1]:"";};
const joblar=s=>{const j=blok(s,"jobs");return j.split(/\n(?=  [A-Za-z0-9_-]+:\s*\n)/).filter(x=>/^\s*[A-Za-z0-9_-]+:/.test(x));};
export function izolasyonDenetle(ad,s){const h=[];const on=blok(s,"on"),perm=blok(s,"permissions");
 for(const j of joblar(s)){const env=(j.match(/^\s{4}environment:\s*([^\s#]+)/m)??[])[1]??null;
  if(/secrets\.AWQAT_/.test(j)&&!env)h.push(ad+": AWQAT secret'ı Environment'sız job'da");
  if(env==="awqat-test"){
   if(!/^  push:\s*\n\s+branches:\s*\[pilot\/[^\]]+\]\s*$/m.test(on)||/schedule|workflow_dispatch|pull_request|workflow_run|repository_dispatch/.test(on))h.push(ad+": awqat-test yalnız pilot/* push ile tetiklenebilir");
   if(!/contents:\s*read/.test(perm)||/write/.test(perm))h.push(ad+": awqat-test işi yazma yetkisi almamalı");}
  if(env==="awqat-uretim"){
   if(/pull_request|pilot\//.test(on))h.push(ad+": awqat-uretim PR veya pilot dalından tetiklenemez");
   const dallar=[...on.matchAll(/branches:\s*\[([^\]]*)\]/g)].flatMap(m=>m[1].split(",").map(x=>x.trim().replace(/['"]/g,"")));
   if(dallar.some(d=>d!=="main"))h.push(ad+": awqat-uretim yalnız main");
   if(/AWQAT_TEST|awqat-test/.test(j))h.push(ad+": üretim işinde test Environment'ı/secret'ı");}
  if(env&&!["awqat-test","awqat-uretim"].includes(env))h.push(ad+": bilinmeyen Environment "+env);}
 if(/pull_request/.test(on)&&/secrets\.|ALLOW_LIVE_API|environment:/.test(s))h.push(ad+": PR ile tetiklenen workflow secret/canlı API/Environment kullanamaz");
 return h;}
test("environment isolation holds for every workflow in the repository",async()=>{for(const f of await fs.readdir(".github/workflows"))assert.deepEqual(izolasyonDenetle(f,await wf(f)),[],f);});
test("environment isolation checker rejects unsafe patterns",()=>{
 const base=(on,env,extra="")=>`name: x\non:\n${on}permissions:\n  contents: read\njobs:\n  j:\n    runs-on: ubuntu-latest\n${env?`    environment: ${env}\n`:""}    steps:\n      - run: echo \${{ secrets.AWQAT_EMAIL }}${extra}\n`;
 const pilot="  push:\n    branches: [pilot/awqat-x]\n";
 assert.deepEqual(izolasyonDenetle("ok",base(pilot,"awqat-test")),[]);
 assert.match(izolasyonDenetle("a",base(pilot,null)).join(),/Environment'sız/);
 assert.match(izolasyonDenetle("b",base("  workflow_dispatch:\n","awqat-test")).join(),/pilot/);
 assert.match(izolasyonDenetle("c",base("  push:\n    branches: [main]\n","awqat-test")).join(),/pilot/);
 assert.match(izolasyonDenetle("d",base(pilot,"awqat-uretim")).join(),/awqat-uretim/);
 assert.match(izolasyonDenetle("e",base("  pull_request:\n    branches: [develop]\n","awqat-uretim")).join(),/PR/);
 assert.match(izolasyonDenetle("f",base("  push:\n    branches: [main, develop]\n","awqat-uretim")).join(),/yalnız main/);
 assert.deepEqual(izolasyonDenetle("g",base("  schedule:\n    - cron: '17 1 * * 1,4'\n  workflow_dispatch:\n","awqat-uretim")),[]);
 assert.match(izolasyonDenetle("h",base(pilot,"baska")).join(),/bilinmeyen/);
 assert.match(izolasyonDenetle("i",base(pilot,"awqat-test").replace("contents: read","contents: write")).join(),/yazma/);});
test("offline CI cannot reach the live API: no secrets/env, and every live-flag test targets 127.0.0.1",async()=>{
 const s=await wf("offline-tests.yml");assert.ok(!/secrets\.|ALLOW_LIVE_API|environment:|AWQAT_/.test(s));
 for(const f of (await fs.readdir("test")).filter(x=>x.endsWith(".mjs"))){const t=await fs.readFile("test/"+f,"utf8");
  if(/ALLOW_LIVE_API\s*:\s*"evet"/.test(t))assert.match(t,/AWQAT_BASE_URL\s*:\s*"http:\/\/127\.0\.0\.1:/,f+": canlı bayrak yalnız yerel sahte sunucuyla");}
 const {AwqatIstemci}=await import("../scripts/resmi/awqat-adaptor.mjs");const S=JSON.parse(await fs.readFile("config/awqat-sozlesme.json","utf8"));
 assert.throws(()=>new AwqatIstemci({sozlesme:{...S,baseUrl:"http://example.invalid"},email:"a",sifre:"b",toplamIstekSiniri:1}));});
// D23: kalıcı defter dalı (kota-defteri): iki üretim iş akışı veri isteğinden önce alır (yoksa durur), her durumda kaydeder;
// Actions cache defteri kalmadı (cache kaybında tüketim sıfırlanmasın).
for(const f of ["guncelle.yml","guncelle-aylik.yml"])test(f+": durable ledger branch taken before requests and always saved; no cache ledger; mandatory ledger",async()=>{const s=await wf(f);
 assert.doesNotMatch(s,/actions\/cache/);
 const al=s.indexOf("run: bash scripts/defter-dali.sh al"),cek=s.indexOf("run: node scripts/guncelle.mjs"),kaydet=s.indexOf("run: bash scripts/defter-dali.sh kaydet"),yayin=s.indexOf("publish-data.sh");
 assert.ok(al>0&&al<cek&&cek<kaydet&&kaydet<yayin,`${al} ${cek} ${kaydet} ${yayin}`);
 assert.match(s,/name: Defteri kaydet\n        if: always\(\)/);assert.match(s,/KOTA_DEFTERI_ZORUNLU: evet/);
 assert.match(s,/AWQAT_KOTA_DEFTERI: \.defter\/awqat-kota\.json/);assert.match(s,/AWQAT_DEFTER: \.defter\/awqat\.json/);assert.match(s,/group: veri-guncelleme/);});

// kota-oku.yml (kalıcı kota sorgu aracı + teşhis): yalnız elle; awqat-uretim; ortak concurrency; kalıcı defter dalı
// istekten önce alınır ve her durumda kaydedilir; yazma izni yalnız defter dalına push için; yayın yok.
test("kota-oku.yml: manual only, awqat-uretim, shared concurrency, durable ledger before/after, no publish",async()=>{const s=await wf("kota-oku.yml");
 assert.match(s,/on:\n  workflow_dispatch:/);assert.doesNotMatch(s,/\n  (push|schedule|pull_request):/);assert.match(s,/environment: awqat-uretim/);
 assert.match(s,/group: veri-guncelleme/);assert.match(s,/permissions:\n  contents: write/);
 const al=s.indexOf("defter-dali.sh al"),oku=s.indexOf("node scripts/resmi/kota-oku.mjs"),kaydet=s.indexOf("defter-dali.sh kaydet");
 assert.ok(al>0&&al<oku&&oku<kaydet);assert.match(s,/name: Defteri kaydet\n        if: always\(\)/);
 assert.doesNotMatch(s,/guncelle\.mjs|publish-data|actions\/cache/);assert.match(s,/KOTA_DEFTERI_ZORUNLU: evet/);assert.match(s,/KOTA_MODU: \$\{\{ inputs\.mod \}\}/);});

// D24 zamanlaması: DateRange günde 3, Monthly günde 1 (İstanbul 02:13/10:13/20:43, 06:23); elle tetikleme sürer.
test("D24 schedule: DateRange 3×/day, Monthly 1×/day, manual dispatch kept, scheduled runs use default group sizes",async()=>{
 const dr=await wf("guncelle.yml"),ml=await wf("guncelle-aylik.yml");
 assert.deepEqual([...dr.matchAll(/- cron: "([^"]+)"/g)].map(m=>m[1]),["13 23 * * *","13 7 * * *","43 17 * * *"]);
 assert.deepEqual([...ml.matchAll(/- cron: "([^"]+)"/g)].map(m=>m[1]),["23 3 * * *"]);
 for(const s of [dr,ml]){assert.match(s,/\n  workflow_dispatch:\n/);assert.match(s,/DILIM_BOYUTU: \$\{\{ inputs\.dilim \|\| '(100|30)' \}\}/);}});

// GEÇİCİ (kaldırılacak): tek seferlik Baoshan doğrulaması: yalnız elle, main, awqat-uretim, zamanlama yok, tek DateRange, artifact/cache yok.
test("GEÇİCİ gecici-baoshan-dogrula.yml: yalnız workflow_dispatch, main, awqat-uretim, defter önce/sonra, artifact yok",async()=>{const s=await wf("gecici-baoshan-dogrula.yml");
 assert.match(s,/on:\n  workflow_dispatch:/);assert.doesNotMatch(s,/\n  (push|schedule|pull_request|workflow_run):/);assert.match(s,/environment: awqat-uretim/);
 assert.match(s,/github\.ref == 'refs\/heads\/main'/);assert.match(s,/github\.run_attempt == 1/);assert.match(s,/group: veri-guncelleme/);
 assert.doesNotMatch(s,/upload-artifact|actions\/cache/);
 const al=s.indexOf("defter-dali.sh al"),cek=s.indexOf("node scripts/gecici-baoshan-dogrula.mjs"),kaydet=s.indexOf("defter-dali.sh kaydet");assert.ok(al>0&&al<cek&&cek<kaydet);assert.match(s,/name: Defteri kaydet\n        if: \$\{\{ always\(\) \}\}/);
 assert.equal((s.match(/node scripts\/gecici-baoshan-dogrula\.mjs/g)??[]).length,1);});

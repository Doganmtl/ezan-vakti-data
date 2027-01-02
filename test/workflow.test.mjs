import "./yardimci/ag-koruma.mjs";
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
  if(!URETIM.includes(file))assert.ok(!s.includes("AWQAT_"),file+" must not use official API secrets");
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
test("gunluk.yml: yalnız hutbe, erken çıkış kontrolü, günlük kimlik bilgileri ve kota defteri yok",async()=>{
 const s=await wf("gunluk.yml");
 assert.match(s,/\n    environment: awqat-uretim\n/);
 assert.match(s,/run: node scripts\/hutbe-kontrol\.mjs\n/);
 assert.match(s,/run: node scripts\/gunluk\.mjs --yalniz-hutbe\n/);
 assert.ok(pos(s,"node scripts/hutbe-kontrol.mjs")<pos(s,"actions/setup-node@"),"early exit check must precede setup-node");
 assert.ok(pos(s,"node scripts/hutbe-kontrol.mjs")<pos(s,"node --test test/*.test.mjs"),"early exit check must precede offline tests");
 assert.match(s,/if: \$\{\{ steps\.kontrol\.outputs\.calistir == 'true' \}\}/);
 assert.doesNotMatch(s,/AWQAT_|secrets\.|GUNLUK_URL|GUNLUK_AR_URL|KURAN_BASE_URL|defter-dali|continue-on-error|actions\/cache|pull_request|pilot\//i);
 assert.equal(s.match(/node scripts\/gunluk\.mjs/g)?.length,1);
});
// gunluk.yml: Perşembe 18:00 – Cuma 09:00 TSİ saatlik (05:00 ana, diğerleri koşullu) + resmî dini-gunler.json 2027 Bayram 1. Günleri.
test("gunluk.yml: Perşembe 18:00 – Cuma 09:00 saatlik + resmî 2027 bayram cronları ve dini-gunler.json eşleşmesi",async()=>{
 const s=await wf("gunluk.yml");
 const cronlar=[...s.matchAll(/- cron: "([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(cronlar,["0 15-23 * * 4","0 0,1,3-5 * * 5","0 2 * * 5","0 6 * * 5","0 2 9 3 *","0 6 9 3 *","0 2 16 5 *","0 6 16 5 *"]);
 assert.ok(s.includes("workflow_dispatch: {}"));
 // Her Cuma-dışı cron tarihi docs/v1/dini-gunler.json içinde resmî Bayram 1. Gün kaydına ve hutbe-kontrol.mjs setlerine karşılık gelmelidir.
 const { BAYRAM_ANA_CRONLAR, BAYRAM_TEKRAR_CRONLAR, CUMA_ANA_CRON, CUMA_TEKRAR_CRON, CUMA_SAATLIK_CRONLAR } = await import("../scripts/hutbe-kontrol.mjs");
 const dini=JSON.parse(await fs.readFile("docs/v1/dini-gunler.json","utf8"));
 const bayramIlkGunleri=new Set(dini.gunler.filter(g=>g.tur==="bayram"&&/Bayram[ıi]\s+1\.\s*Gün/i.test(g.ad)).map(g=>g.tarih.slice(5)));
 const haftalik=cronlar.filter(x=>/ \* \* [45]$/.test(x));
 assert.deepEqual(new Set(haftalik),new Set([...CUMA_SAATLIK_CRONLAR,CUMA_ANA_CRON,CUMA_TEKRAR_CRON]));
 // Haftalık cronlar Perşembe 18:00'den Cuma 09:00 TSİ'ye her saati tam bir kez kapsar (TSİ = UTC+3).
 const saatler=haftalik.flatMap(c=>{const [,s,,,g]=c.split(" ");return s.split(",").flatMap(p=>{const [a,b=a]=p.split("-").map(Number);return Array.from({length:b-a+1},(_,i)=>(Number(g)-4)*24+a+i+3);});}).sort((a,b)=>a-b);
 assert.deepEqual(saatler,Array.from({length:16},(_,i)=>18+i));
 const bayramCronlar=cronlar.filter(x=>!haftalik.includes(x));
 assert.deepEqual(new Set(bayramCronlar),new Set([...BAYRAM_ANA_CRONLAR,...BAYRAM_TEKRAR_CRONLAR]));
 for(const c of bayramCronlar){
  const [dk,saat,gun,ay]=c.split(" ");
  assert.ok(dk==="0"&&(saat==="2"||saat==="6"),`beklenmeyen bayram saati: ${c}`);
  const ayGun=`${String(Number(ay)).padStart(2,"0")}-${String(Number(gun)).padStart(2,"0")}`;
  assert.ok(bayramIlkGunleri.has(ayGun),`cron ${c} (${ayGun}) resmî dini-gunler.json Bayram 1. Gün listesinde yok`);
 }
});
test("no other workflow sends official API requests or uses its secrets",async()=>{for(const f of await fs.readdir(".github/workflows")){if(URETIM.includes(f)||f==="kota-oku.yml")continue;assert.ok(!/AWQAT_|awqatsalah|ALLOW_LIVE_API/i.test(await wf(f)),f);}});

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
 for(const f of (await fs.readdir("test")).filter(x=>x.endsWith(".mjs") && x!=="gizlilik.test.mjs")){const t=await fs.readFile("test/"+f,"utf8");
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
 assert.match(s,/group: veri-guncelleme/);assert.match(s,/^permissions:\n  contents: read$/m);assert.match(s,/\n    permissions:\n      contents: write\n/);
 const al=s.indexOf("defter-dali.sh al"),oku=s.indexOf("node scripts/resmi/kota-oku.mjs"),kaydet=s.indexOf("defter-dali.sh kaydet");
 assert.ok(al>0&&al<oku&&oku<kaydet);assert.match(s,/name: Defteri kaydet\n        if: always\(\)/);
 assert.doesNotMatch(s,/guncelle\.mjs|publish-data|actions\/cache/);assert.match(s,/KOTA_DEFTERI_ZORUNLU: evet/);assert.match(s,/KOTA_MODU: \$\{\{ inputs\.mod \}\}/);});

// D24 zamanlaması: DateRange günde 3, Monthly günde 1 (İstanbul 02:13/10:13/20:43, 06:23); elle tetikleme sürer.
test("D24 schedule: DateRange 3×/day, Monthly 1×/day, manual dispatch kept, scheduled runs use default group sizes",async()=>{
 const dr=await wf("guncelle.yml"),ml=await wf("guncelle-aylik.yml");
 assert.deepEqual([...dr.matchAll(/- cron: "([^"]+)"/g)].map(m=>m[1]),["13 23 * * *","13 7 * * *","43 17 * * *"]);
 // Monthly günde en çok 1 çalışma: asıl cron 03:23Z; GitHub gecikme/atlamasına karşı iki yakalama cron'u, İstanbul gününde Monthly zaten çalıştıysa `kontrol` işiyle hiç başlamaz (test/monthly-bugun.test.mjs).
 assert.deepEqual([...ml.matchAll(/- cron: "([^"]+)"/g)].map(m=>m[1]),["23 3 * * *","3 6 * * *","8 18 * * *"]);assert.match(ml,/needs: kontrol/);assert.match(ml,/monthly-bugun\.mjs/);
 for(const s of [dr,ml]){assert.match(s,/\n  workflow_dispatch:\n/);assert.match(s,/DILIM_BOYUTU: \$\{\{ inputs\.dilim \|\| '(100|30)' \}\}/);}});

// Güvenlik sertleştirmesi (SEC-03D/SEC-03G): tüm 3. taraf Action referansları 40-hex commit SHA ile sabitlenmeli ve üst düzey izin salt okunur kalmalı.
test("all workflow actions are pinned to full 40-char commit SHAs",async()=>{
 for(const f of await fs.readdir(".github/workflows")){
  const s=await wf(f);
  const uses=[...s.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)].map(m=>m[1]);
  assert.ok(uses.length>0,f+" must declare at least one action");
  for(const u of uses)assert.match(u,/@[0-9a-f]{40}$/,`${f}: unpinned action ${u}`);
 }
});
test("least-privilege permissions: top-level read-only and kontrol job has no write scope",async()=>{
 for(const f of await fs.readdir(".github/workflows")){
  const s=await wf(f);
  assert.match(s,/^permissions:\n  contents: read$/m,`${f}: top-level permissions must be contents: read`);
 }
 const ml=await wf("guncelle-aylik.yml");
 const kontrolJob=joblar(ml).find(j=>/^\s*kontrol:/m.test(j));
 assert.ok(kontrolJob,"kontrol job missing in guncelle-aylik.yml");
 assert.doesNotMatch(kontrolJob,/contents:\s*write/,"read-only kontrol job must not hold contents: write");
});

import {execFileSync} from "node:child_process";
import {gunlerDogrula,listeDogrula,gunEkle} from "./v1-dogrulama.mjs";
import {gecisDogrula,onayliEklemeler,kimlikGecisiDogrula} from "./kimlik.mjs";
import {siniflandir,yayinKarari,oncelik,D06,SINIFLAR} from "./esik.mjs";
import {sozlesme2Dogrula,gecisTuru,dosyaYolAGunuVar} from "./resmi/sozlesme2.mjs";
import {bilinenEksikDogrula,KAYNAKLAR} from "./bilinen-eksik.mjs";
import {yolKapsamda,yoldanId} from "./resmi/yayin-kapsam.mjs";
const git=(...args)=>execFileSync("git",args,{encoding:"utf8",maxBuffer:32*1024*1024});
const kind=process.argv[2];
if(!["prayer","daily","yurtdisi-katalog","yurtdisi-vakit"].includes(kind))throw Error("unknown publish kind");
const files=git("diff","--cached","--name-only","-z","--no-renames").split("\0").filter(Boolean);
// Yol kuralı TEK kaynaktan (yayin-manifest.mjs KAPSAM.desenler): yayın doğrulayıcı, manifest ve kurtarma aynı tabloyu kullanır.
const allowed=p=>kind==="daily"?p==="docs/v1/gunluk.json":kind==="yurtdisi-katalog"?/^docs\/v1\/yurtdisi\/(meta\.json|ulkeler\.json|ulkeler-tumu\.json|(?:eyaletler|sehirler)\/[0-9]+\.json)$/.test(p):yolKapsamda(kind,p);
if(!files.length||files.some(p=>!allowed(p)))throw Error("unexpected staged path");
if(git("diff","--cached","--no-renames","--diff-filter=D","--name-only").trim())throw Error("deletion forbidden");
const json=(p,old=false)=>JSON.parse(git("show",(old?"HEAD:":":")+"docs/v1/"+p));
const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Istanbul"}).format(new Date());
// New timestamps: strict UTC "Z" (SOZLESME.md) and not more than 5 min in the future. Old (HEAD) values: parseable.
const UTC_Z=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
function stamp(x){if(typeof x!=="string"||!UTC_Z.test(x))throw Error("timestamp must be UTC Z: "+x);const n=Date.parse(x);if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,19)!==x.slice(0,19))throw Error("invalid timestamp");if(n>Date.now()+300_000)throw Error("future timestamp");return n;}
function oldStamp(x){const n=Date.parse(x);if(typeof x!=="string"||!Number.isFinite(n))throw Error("invalid old timestamp");return n;}
function notOlder(next,old){if(stamp(next)<oldStamp(old))throw Error("older timestamp");}
function ids(a,b){listeDogrula(a);listeDogrula(b);const s=new Set(b.map(x=>x.id));if(a.length!==s.size||a.some(x=>!s.has(x.id)))throw Error("identity set changed");}
function archive(d){if(!Array.isArray(d.gunler))throw Error("invalid daily archive");const set=new Set();for(const g of d.gunler){if(typeof g.t!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(g.t)||gunEkle(g.t,0)!==g.t||set.has(g.t))throw Error("invalid daily date");set.add(g.t);}return set;}
if(kind==="daily"){
 const d=json("gunluk.json"),old=json("gunluk.json",true);
 notOlder(d.guncelleme,old.guncelleme);
 const days=archive(d),prior=archive(old);
 const expected=[...new Set([...prior,...days])].sort().slice(-400);
 if(days.size!==expected.length||expected.some(t=>!days.has(t)))throw Error("daily archive lost or exceeds retention");
 // Tırnak kuralı (scripts/resmi/tirnak-duzenle.mjs): ayet/hadis/dua metinleri dış/yetim tırnakla başlayıp bitmez ve dengelidir.
 const {tirnakHatasi}=await import("./resmi/tirnak-duzenle.mjs");
 for(const g of d.gunler)for(const tur of ["ayet","hadis","dua"]){if(g[tur]===undefined)continue;const h=tirnakHatasi(g[tur]?.m);if(h)throw Error("daily quote rule: "+g.t+" "+tur+": "+h);}
}else if(kind==="yurtdisi-vakit"){
 // Faz 1C: yalnız ofsetli sözleşme 2 yıllık dosyalar ve vakit-meta.json. Hedef kümesi gözden geçirilmiş commit'teki (HEAD) katalogdan.
 // Faz 1C.2: hedef = katalog ∩ resmi/meta.json çapaları (lat/lon/IANA tz); her günün o'su o tz'nin ofsetine eşit olmalı.
 const {vakitMetaDogrula,vakitMetaUret,durumlariOku,capaKonumlari,dosyaOfsetDogrula}=await import("./resmi/yurtdisi-vakit-motor.mjs");
 if(!files.includes("docs/v1/yurtdisi/vakit-meta.json"))throw Error("vakit-meta.json must be staged with yurtdisi prayer files");
 const m=vakitMetaDogrula(json("yurtdisi/vakit-meta.json"));stamp(m.guncelleme);
 if(git("ls-tree","HEAD","--","docs/v1/yurtdisi/vakit-meta.json").trim())notOlder(m.guncelleme,json("yurtdisi/vakit-meta.json",true).guncelleme);
 const konum=capaKonumlari(json("yurtdisi/resmi/meta.json",true)),hedef=new Map();
 for(const u of json("yurtdisi/ulkeler.json",true)){let e=[];try{e=json("yurtdisi/eyaletler/"+u.id+".json",true);}catch{continue;}
  for(const x of e){let c=[];try{c=json("yurtdisi/sehirler/"+x.id+".json",true);}catch{continue;}for(const s of c)if(konum.has(s.vakitIlceId))hedef.set(s.vakitIlceId,konum.get(s.vakitIlceId).tz);}}
 if(m.toplamHedef!==hedef.size)throw Error("vakit-meta toplamHedef differs from reviewed catalog");
 // Karantina (D24 kademeli çekim): her kayıt hedef kümesinde; sayaçlar yayınlanacak dosyalardan meta.gun'e göre yeniden
 // hesaplanır ve kesişimsiz bölüm (taze + karantinaSayisi + bekleyen = toplamHedef) ile hazir birebir tutmalı.
 if(!/^\d{4}-\d{2}-\d{2}$/.test(m.gun??""))throw Error("vakit-meta.gun required (karantina)");
 for(const k of m.karantina)if(!hedef.has(k.id))throw Error("vakit-meta karantina id outside catalog: "+k.id);
 // Anlam adresi kuralları (HEAD'deki gözden geçirilmiş tasima.json + katalog imzası): yeni anlamlı kimlik eski adrese YAZILAMAZ (eski adreste dosya olmasa da),
 // anlam dosyası yalnız en yeni anlam adresine yazılır, katalog imzası ile taşıma imzası uyuşmalı, donmuş eski adres dosyası değişmemiş olmalı.
 const {anlamTutarliligi,vakitAdresleri}=await import("./resmi/capa-gecis.mjs");
 const {YATSI_GECE_GECISI_ETKIN,sirali:siraliYolA}=await import("./resmi/sozlesme2.mjs");
 let tasima=null;try{tasima=json("yurtdisi/resmi/tasima.json",true);}catch{/* tasima yok: anlam kaydı yok */}
 if(tasima){
  let rm=null;try{rm=json("yurtdisi/resmi/meta.json",true);}catch{/* katalog meta yok */}
  const crypto=await import("node:crypto");
  const hatalar=anlamTutarliligi(tasima,{kimlikImzasi:rm?.kimlikImzasi,dosyaImzasi:a=>{try{return crypto.createHash("sha256").update(execFileSync("git",["show","HEAD:docs/v1/"+a],{maxBuffer:32*1024*1024,stdio:["ignore","pipe","ignore"]})).digest("hex").slice(0,16);}catch{return null;}}});
  if(hatalar.length)throw Error("yurtdisi anlam tutarlılığı: "+hatalar.join("; "));
 }
 for(const p of files){const mm=p.match(/^docs\/v1\/yurtdisi\/(vakitler|vakitler-anlam|vakitler-ya)\/[0-9]+(?:-[0-9a-f]{12})?\.json$/);if(!mm)continue;const id=yoldanId(p),rel=p.slice("docs/v1/".length);
  if(!hedef.has(id))throw Error("yurtdisi prayer file outside catalog: "+id);
  const ad=vakitAdresleri(tasima,id);
  if(mm[1]==="vakitler"&&ad.anlamli)throw Error("yurtdisi prayer file written to old address of a re-meaning id: "+id);
  if(mm[1]==="vakitler"&&git("ls-tree","HEAD","--","docs/v1/yurtdisi/vakitler-ya/"+id+".json").trim())throw Error("old address frozen: id has a vakitler-ya series (sticky Yol A routing): "+id);
  if(mm[1]==="vakitler-anlam"&&rel!==ad.yaz)throw Error("yurtdisi meaning file does not match latest meaning address: "+p);
  if(mm[1]==="vakitler-ya"&&!YATSI_GECE_GECISI_ETKIN)throw Error("vakitler-ya publishing is closed (Yol A switch off): "+id);
  const cur=json(rel),head=git("ls-tree","HEAD","--",p).trim()?json(rel,true):null;
  // Eski adres (vakitler/) yayındaki uygulamalarca okunur ve gün içinde kesin artan sırayı şart koşar: Yol A şalteri açık olsa bile gece yarısı geçişli gün YAZILAMAZ.
  if(mm[1]==="vakitler"&&dosyaYolAGunuVar(cur.gunler))throw Error("Yol A day in old-address file (old readers reject whole file; use vakitler-ya): "+id);
  sozlesme2Dogrula(cur,{simdi:new Date(Date.now()).toISOString(),ofsetZorunlu:true});
  if(cur.kaynak.tur!=="resmi-yillik"||cur.kaynak.resmiId!==id)throw Error("yurtdisi prayer source/id mismatch: "+id);
  try{dosyaOfsetDogrula(cur,hedef.get(id));}catch(e){throw Error("yurtdisi prayer offset != IANA tz offset: "+id+" ("+e.message+")");}
  const tur=gecisTuru(head,cur),z=tur==="dogrulandi"?cur.dogrulama.zaman:cur.guncelleme;
  if(stamp(z)>Date.parse(m.guncelleme))throw Error("yurtdisi prayer file newer than vakit-meta: "+id);
  gunlerDogrula(cur.gunler,today,14,mm[1]==="vakitler-ya"?{siraliFn:siraliYolA}:{});}
 {const hl=[...hedef].map(([vakitIlceId,tz])=>({vakitIlceId,tz}));
  const d=await durumlariOku("docs/v1/yurtdisi",hl,{bugun:m.gun,simdi:m.guncelleme});
  const r=vakitMetaUret({hedefler:hl,durumlar:d,simdi:m.guncelleme,gun:m.gun,karantina:m.karantina});
  for(const k of ["hazir","taze","karantinaSayisi","bekleyen","enErkenBitis"])if(r[k]!==m[k])throw Error("vakit-meta "+k+" differs from published files: "+m[k]+" != "+r[k]);}
}else if(kind==="yurtdisi-katalog"){
 const {yurtdisiKatalogDogrula}=await import("./resmi/yurtdisi-katalog.mjs");
 const m=json("yurtdisi/meta.json");
 stamp(m.guncelleme);
 if(git("ls-tree","HEAD","--","docs/v1/yurtdisi/meta.json").trim()){notOlder(m.guncelleme,json("yurtdisi/meta.json",true).guncelleme);}
 if(m.turkiyeHaric!==true)throw Error("yurtdisi meta must exclude Turkey");
 if(!(Number.isSafeInteger(m.eyaletSayisi)&&m.eyaletSayisi>0))throw Error("yurtdisi meta eyaletSayisi must be > 0");
 if(!(Number.isSafeInteger(m.sehirSayisi)&&m.sehirSayisi>0))throw Error("yurtdisi meta sehirSayisi must be > 0");
 const ulkeler=json("yurtdisi/ulkeler.json");
 if(!Array.isArray(ulkeler)||!ulkeler.length||ulkeler.some(u=>u.id===2))throw Error("invalid yurtdisi countries or Turkey included");
 const eyaletler=[],sehirler=[];
 for(const p of files){
  if(/^docs\/v1\/yurtdisi\/eyaletler\/[0-9]+\.json$/.test(p))eyaletler.push(...json(p.slice("docs/v1/".length)));
  if(/^docs\/v1\/yurtdisi\/sehirler\/[0-9]+\.json$/.test(p))sehirler.push(...json(p.slice("docs/v1/".length)));
 }
 yurtdisiKatalogDogrula({ulkeler,eyaletler,sehirler});
 if(files.includes("docs/v1/yurtdisi/ulkeler-tumu.json")){const {ulkelerTumuDogrula}=await import("./yurtdisi-katalog-cek.mjs");const tumu=ulkelerTumuDogrula(json("yurtdisi/ulkeler-tumu.json"));const ids=new Set(tumu.map(u=>u.id));if(ulkeler.some(u=>!ids.has(u.id)))throw Error("ulkeler.json country missing from ulkeler-tumu.json");}
}else{
 const m=json("meta.json"),old=json("meta.json",true);
 notOlder(m.guncelleme,old.guncelleme);
 const il=json("iller.json");ids(il,json("iller.json",true));
 if(il.length!==81||m.ilSayisi!==81)throw Error("province coverage");
 // Approved migrations come from the reviewed commit (HEAD), never from this run's output.
 let approved=new Map();try{approved=onayliEklemeler(gecisDogrula(JSON.parse(git("show","HEAD:eslesme/onayli-gecisler.json"))));}catch(e){if(!/does not exist|exists on disk|fatal/.test(String(e.stderr??e.message)))throw e;}
 // Known exceptions per source come from the reviewed commit (HEAD); the run output cannot change them.
 if(!KAYNAKLAR.includes(m.kaynakTuru))throw Error("unknown source type");
 const known=bilinenEksikDogrula(JSON.parse(git("show","HEAD:config/bilinen-eksik.json")))[m.kaynakTuru];
 // Uç modu (öncelik kuralını belirler): yalnız resmi kaynakta Monthly/DateRange; meta.uc ile aynı olmalı.
 const mod=m.dilim?.mod;
 // Öncelikli ilçe listesi gözden geçirilmiş commit'ten (HEAD) okunur; çalışma çıktısı değiştiremez.
 let oncelikli=new Set();try{const o=JSON.parse(git("show","HEAD:config/oncelikli-ilceler.json"));if(o?.surum!==1||!Array.isArray(o.ilceler)||!o.ilceler.every(Number.isSafeInteger))throw Error("invalid priority list");oncelikli=new Set(o.ilceler);}catch(e){if(!/does not exist|exists on disk|fatal/.test(String(e.stderr??e.message)))throw e;}
 const onc=(id,head)=>oncelik(head,{mod,bugun:today,oncelikli:!!mod&&oncelikli.has(id)});
 if(mod!==undefined&&(!["Monthly","DateRange"].includes(mod)||m.kaynakTuru!=="resmi"||m.uc!==mod))throw Error("invalid endpoint mode");
 // Monthly'nin yayın kararı kendi diliminden hesaplanır; kök durum son DateRange özetini koruyabilir.
 const d=m.uc==="Monthly"?(m.monthlyDogrulama?.durum??m.durum):m.durum,LISTS=[...SINIFLAR,"bilinenEksik","planliBekleyen"];
 if(!d||!Number.isSafeInteger(d.basarili)||!LISTS.every(k=>Array.isArray(d[k])&&d[k].every(Number.isSafeInteger)))throw Error("missing district status");
 const cls=new Map();for(const k of SINIFLAR)for(const id of d[k]){if(cls.has(id))throw Error("district classified twice");cls.set(id,k);}
 const waiting=new Set(d.planliBekleyen);for(const id of waiting)if(cls.has(id))throw Error("planned district also classified: "+id);
 // Independent recomputation: classes from HEAD files, D06 with fixed constants (no env override).
 const R={toplam:0,basarili:0,yedek:[],kisaKapsam:[],tukenmis:[],eksik:[],bilinenEksik:[],planliBekleyen:[],planliKullanilamaz:0};
 const attemptedLast=[],waitingLast=[];
 const seen=new Set(),allowedFiles=new Set(["docs/v1/iller.json","docs/v1/meta.json"]);
 for(const x of il){
 const dp="ilceler/"+x.id+".json",districts=json(dp);
 allowedFiles.add("docs/v1/"+dp);const prev=json(dp,true);listeDogrula(districts);listeDogrula(prev);kimlikGecisiDogrula(districts,prev,approved.get(x.id));listeDogrula(districts,seen);
 for(const dd of districts){
  const vp="vakitler/"+dd.id+".json",full="docs/v1/"+vp;allowedFiles.add(full);R.toplam++;
  const changed=files.includes(full),exists=git("ls-tree","HEAD","--",full).trim(),head=exists?json(vp,true):null;
  if(known.has(dd.id)){
   if(changed)throw Error("known exception modified: "+dd.id);
   const k=siniflandir(head,today);if(cls.get(dd.id)!==k)throw Error("known exception misclassified: "+dd.id);
   R.bilinenEksik.push(dd.id);R[k].push(dd.id);continue;
  }
  if(changed){
   if(cls.has(dd.id)||waiting.has(dd.id))throw Error("unrefreshed district modified: "+dd.id);
   const current=json(vp);
   if(current.sozlesme===2||head?.sozlesme===2){
    // Sözleşme 2: içerik değiştiyse (yenilendi/ilk) guncelleme bu çalışmada alınmış olmalı; değişmediyse (dogrulandi)
    // guncelleme/kaynak/içerik AYNEN kalmalı ve yalnız doğrulama bu çalışmada ilerlemiş olmalı. Eski alım yeniyi ezemez.
    if(current.sozlesme!==2)throw Error("contract 2 downgrade: "+dd.id);
    if(dosyaYolAGunuVar(current.gunler))throw Error("Yol A day in Turkey file (old readers reject whole file; Turkey has no vakitler-ya): "+dd.id);
    sozlesme2Dogrula(current,{simdi:new Date(Date.now()).toISOString()});
    const tur=gecisTuru(head,current),runStart=oldStamp(m.guncelleme);
    if(tur==="dogrulandi"){if(stamp(current.dogrulama.zaman)<runStart)throw Error("verification not from this run: "+dd.id);}
    else{if(stamp(current.guncelleme)<runStart)throw Error("fresh district not from this run: "+dd.id);if(head)notOlder(current.guncelleme,head.guncelleme);}
    if(current.kaynak.tur!=="ayna"&&m.kaynakTuru!=="resmi")throw Error("official contract file from non-official run: "+dd.id);
   }else{
    if(current.guncelleme!==m.guncelleme)throw Error("fresh district timestamp mismatch: "+dd.id);
    stamp(current.guncelleme);if(head)notOlder(current.guncelleme,head.guncelleme);
   }
   gunlerDogrula(current.gunler,today,14);R.basarili++;attemptedLast.push(onc(dd.id,head)??"");continue;
  }
  // Not refreshed: file untouched; its class is recomputed from HEAD, never trusted from the run output.
  const k=siniflandir(head,today);
  if(waiting.has(dd.id)){R.planliBekleyen.push(dd.id);if(k==="tukenmis"||k==="eksik")R.planliKullanilamaz++;waitingLast.push(onc(dd.id,head)??"");continue;}
  if(!cls.has(dd.id))throw Error("district neither refreshed nor classified: "+dd.id);
  if(cls.get(dd.id)!==k)throw Error(`district ${dd.id} class ${cls.get(dd.id)} != recomputed ${k}`);
  R[k].push(dd.id);attemptedLast.push(onc(dd.id,head)??"");
 }}
 for(const id of [...cls.keys(),...waiting])if(!seen.has(id))throw Error("classified unknown district: "+id);
 const knownSeen=[...known].filter(id=>seen.has(id)).sort((a,b)=>a-b);
 if(JSON.stringify([...d.bilinenEksik].sort((a,b)=>a-b))!==JSON.stringify(knownSeen))throw Error("known exception list differs from reviewed config");
 if(R.basarili!==d.basarili)throw Error("fresh district count mismatch");
 // Staged updates: the waiting districts must not have less remaining coverage than any attempted one.
 if(R.planliBekleyen.length){
  if(!m.dilim||!Number.isSafeInteger(m.dilim.boyut)||m.dilim.secilen!==attemptedLast.length||attemptedLast.length>m.dilim.boyut)throw Error("invalid staged-update metadata");
  const maxA=attemptedLast.reduce((a,b)=>a>b?a:b,""),minW=waitingLast.reduce((a,b)=>a<b?a:b,"9999");
  // Hedefli çalışma (ILCE_LISTESI, bilinçli insan seçimi): sıra kuralı uygulanmaz; seçilen sayı yine yukarıda doğrulanır.
  if(maxA>minW&&m.dilim.hedefli!==true)throw Error("staged update skipped a district with less coverage");
 }
 const karar=yayinKarari(R,D06);
 if(!karar.yayinla)throw Error("D06 threshold: "+karar.sebep);
 if(seen.size!==m.ilceSayisi||seen.size<old.ilceSayisi)throw Error("district coverage changed");
 if(files.some(f=>!allowedFiles.has(f)))throw Error("orphan staged file");
}
console.log("DATA_PUBLISH: staged snapshot validated");

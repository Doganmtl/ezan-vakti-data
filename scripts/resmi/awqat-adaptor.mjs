// Diyanet Awqat Salah resmi API adaptörü. Tüm uç, alan, token ve kota bilgisi config/awqat-sozlesme.json'dan
// gelir; kodda varsayım yoktur. Kimlik bilgileri yalnız çağıran tarafından (ortam/secret) verilir, loglanmaz.
// Bu modül tek başına ağ isteği başlatmaz; istemci oluşturulup çağrılmadıkça hiçbir şey yapmaz.
import { isoTarih } from "../v1-dogrulama.mjs";
import { sirali } from "./sozlesme2.mjs";
import { kanonikKimlik, SAYISAL_PARAM_ADLARI } from "./kota.mjs";

// ROACH-07: Kesmeden önce tam saat doğrulaması (HH:MM veya HH:MM:SS; 00-23, 00-59, 00-59; yalnız string).
const SAAT_TAM = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

export function saatDogrula(ham, tarih) {
  if (typeof ham !== "string") throw new AwqatHatasi("VERI", `${tarih}: geçersiz saat`);
  const temiz = ham.trim();
  const m = SAAT_TAM.exec(temiz);
  if (!m) throw new AwqatHatasi("VERI", `${tarih}: geçersiz saat`);
  return `${m[1]}:${m[2]}`;
}

export class AwqatHatasi extends Error {
  constructor(kod, mesaj, { durum } = {}) { super(mesaj); this.kod = kod; this.durum = durum; }
}

export function sozlesmeDogrula(s) {
  const yok = (k) => { throw new AwqatHatasi("SOZLESME", "sözleşmede eksik alan: " + k); };
  if (s?.surum !== 1) yok("surum");
  // Yalnız https; http yalnız yerel test sunucusu (127.0.0.1) için.
  if (typeof s.baseUrl !== "string" || !/^(https:\/\/|http:\/\/127\.0\.0\.1:\d+$)/.test(s.baseUrl)) yok("baseUrl (https)");
  for (const u of ["giris", "yenile", "aylik"]) {
    const x = s.uclar?.[u];
    if (!x || !["GET", "POST"].includes(x.yontem) || typeof x.yol !== "string" || !x.yol.startsWith("/")) yok("uclar." + u);
  }
  for (const k of ["veri", "basari"]) if (typeof s.zarf?.[k] !== "string") yok("zarf." + k);
  for (const k of ["erisim", "yenileme"]) if (typeof s.token?.[k] !== "string") yok("token." + k);
  if (!(s.token.erisimOmruDk > 0) || !(s.token.guvenlikPayiDk >= 0)) yok("token.erisimOmruDk");
  if (typeof s.vakit?.tarih !== "string" || s.vakit.tarihBicimi !== "DD.MM.YYYY" || !Array.isArray(s.vakit.alanlar) || s.vakit.alanlar.length !== 6) yok("vakit");
  if (!Number.isSafeInteger(s.kota?.calismaBasinaUcParametreAzami) || s.kota.calismaBasinaUcParametreAzami < 1) yok("kota.calismaBasinaUcParametreAzami");
  return s;
}

const b64json = (x) => { try { return JSON.parse(Buffer.from(x.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")); } catch { return null; } };
const GIZLI_IDDIA = /^(sub|email|mail|name|unique_name|nameid|jti|upn|preferred_username|given_name|family_name)$|emailaddress|nameidentifier|\/name$|password|secret|token/i;
/**
 * Giriş/yenileme yanıtının güvenli özeti. Token değerleri yalnız yerelde çözülür; çıktıya yalnız alan adları, JWT başlığındaki
 * alg/typ, iat/nbf/exp zamanları, ömür ve kısa rol değeri girer. Kimlik iddialarının (sub, e-posta, ad, jti) yalnız adı yazılır.
 */
export function tokenOzeti({ veri, erisim, yenileme, uc, simdi = Date.now(), yenilemeZamani = null }) {
  const jwt = (t) => {
    const p = typeof t === "string" ? t.split(".") : [];
    if (p.length !== 3) return null;
    const h = b64json(p[0]), y = b64json(p[1]);
    return h && y && typeof y === "object" ? { h, y } : null;
  };
  const zaman = (sn) => (Number.isFinite(sn) ? new Date(sn * 1000).toISOString() : null);
  const e = jwt(erisim), r = jwt(yenileme);
  const rolAnahtari = e ? Object.keys(e.y).find((k) => /(^|\/)role(s)?$/i.test(k)) : undefined;
  const rolDegeri = rolAnahtari ? [].concat(e.y[rolAnahtari]).filter((v) => typeof v === "string" && /^[\w .-]{1,40}$/.test(v) && !v.includes("@")) : [];
  const sureAlanlari = Object.fromEntries(Object.entries(veri ?? {}).filter(([k, v]) => /expir|valid|sure|lifetime|ttl/i.test(k) && (typeof v === "number" || (typeof v === "string" && /^[\d:TZ.+ -]{4,40}$/.test(v)))));
  return {
    kaynak: uc,
    yanitAlanlari: Object.keys(veri ?? {}).sort(),
    sureAlanlari,
    erisim: e ? { jwt: true, alg: e.h.alg ?? null, typ: e.h.typ ?? null, iat: zaman(e.y.iat), nbf: zaman(e.y.nbf), exp: zaman(e.y.exp),
      omurDk: Number.isFinite(e.y.exp) && Number.isFinite(e.y.iat) ? Math.round((e.y.exp - e.y.iat) / 60) : null,
      kalanDk: Number.isFinite(e.y.exp) ? Math.round((e.y.exp * 1000 - simdi) / 60000) : null,
      iddiaAdlari: Object.keys(e.y).sort(), rol: rolDegeri, gizliIddialarYazilmadi: Object.keys(e.y).filter((k) => GIZLI_IDDIA.test(k)).length }
      : { jwt: false, var: typeof erisim === "string" && erisim.length > 0 },
    yenileme: typeof yenileme === "string" && yenileme ? { var: true, jwt: !!r, exp: r ? zaman(r.y.exp) : null } : { var: false },
    istemciYenilemeZamani: Number.isFinite(yenilemeZamani) ? new Date(yenilemeZamani).toISOString() : null,
  };
}

/** Resmi API'nin bir gününü v1/v2 {t, v, h?} biçimine çevirir; geçersizse hata. */
export function vakitDonustur(g, s) {
  if (!g || typeof g !== "object" || Array.isArray(g)) throw new AwqatHatasi("VERI", "geçersiz gün kaydı");
  const tHam = g[s.vakit.tarih];
  if (typeof tHam !== "string") throw new AwqatHatasi("VERI", "geçersiz tarih");
  const t = tHam.trim();
  isoTarih(t);
  const v = s.vakit.alanlar.map((k) => saatDogrula(g[k], t));
  if (!sirali(v)) throw new AwqatHatasi("VERI", `${t}: vakitler sıralı değil`);
  const h = s.vakit.hicri && typeof g[s.vakit.hicri] === "string" && g[s.vakit.hicri].trim() ? g[s.vakit.hicri].trim() : undefined;
  return h ? { t, v, h } : { t, v };
}

export class AwqatIstemci {
  #s; #email; #sifre; #fetch; #simdi; #bekle; #timeout; #maxBekleMs; #istekOncesi;
  #erisim = null; #yenileme = null; #bitis = 0; #tokenOzet = null; #sayac = new Map(); #toplam = 0; #toplamSinir; #tekrarYok;
  constructor({ sozlesme, email, sifre, fetchFn = globalThis.fetch, simdi = Date.now,
    bekle = (ms) => new Promise((r) => setTimeout(r, ms)), timeoutMs = 20_000, maxBekleMs = 120_000, toplamIstekSiniri, tekrarYok = false, istekOncesi = null, ...fazla } = {}) {
    const bilinmeyen = Object.keys(fazla);
    if (bilinmeyen.length) throw new AwqatHatasi("SECENEK", "AwqatIstemci bilinmeyen seçenek: " + bilinmeyen.join(", "));
    if (typeof fetchFn !== "function") throw new AwqatHatasi("SECENEK", "fetchFn fonksiyon olmalı");
    if (istekOncesi !== null && typeof istekOncesi !== "function") throw new AwqatHatasi("SECENEK", "istekOncesi fonksiyon olmalı");
    // Toplam kota belgelerde net değil (bkz. sözleşme "belirsizlikler"): çağıran açık bir üst sınır vermek zorunda.
    if (!Number.isSafeInteger(toplamIstekSiniri) || toplamIstekSiniri < 1) throw new AwqatHatasi("KOTA_KORUMA", "toplam istek sınırı verilmedi");
    this.#toplamSinir = toplamIstekSiniri;
    this.#tekrarYok = tekrarYok; // pilot: hiçbir tekrar yok, ilk hata durdurur
    this.#istekOncesi = istekOncesi;
    this.#s = sozlesmeDogrula(sozlesme);
    if (process.env.NODE_TEST_CONTEXT && fetchFn === globalThis.fetch && !/^http:\/\/(127\.0\.0\.1|\[::1\]|localhost)(:\d+)?$/.test(this.#s.baseUrl)) {
      throw new AwqatHatasi("TEST_AG_KORUMA", `test ortamında gerçek fetch yalnız loopback baseUrl ile kullanılabilir (${this.#s.baseUrl})`);
    }
    if (typeof email !== "string" || !email || typeof sifre !== "string" || !sifre) throw new AwqatHatasi("KIMLIK", "Awqat kimlik bilgisi tanımlı değil");
    this.#email = email; this.#sifre = sifre;
    this.#fetch = fetchFn; this.#simdi = simdi; this.#bekle = bekle; this.#timeout = timeoutMs; this.#maxBekleMs = maxBekleMs;
  }
  /** Bu çalışmada uç+parametre başına yapılan istek sayıları (kota izleme). */
  get istekSayilari() { return Object.fromEntries(this.#sayac); }
  get toplamIstek() { return this.#toplam; }
  /** Metindeki kimlik bilgisi ve token'ları maskeler (rapor/log yazmadan önce). */
  maskele(m) { return this.#temizle(m, 0); }
  /** Metin e-posta, şifre, erişim/yenileme token'ı ya da Authorization başlığı içeriyor mu? */
  gizliIcerir(m) {
    const x = String(m ?? "");
    return [this.#sifre, this.#email, this.#erisim, this.#yenileme].some((g) => g && x.includes(g)) || /bearer\s|authorization/i.test(x);
  }

  /** D11: sunucu/ağ metni loga girmez; yalnız büyük harfli sistem hata kodu (ör. ECONNRESET) ya da "bilinmiyor". */
  #agKodu(e) {
    const k = e?.code ?? e?.cause?.code;
    return typeof k === "string" && /^[A-Z][A-Z0-9_]{2,40}$/.test(k) ? k : "bilinmiyor";
  }
  #temizle(m, sinir = 200) {
    let x = String(m ?? "");
    for (const gizli of [this.#sifre, this.#erisim, this.#yenileme, this.#email]) if (gizli) x = x.split(gizli).join("***");
    return sinir ? x.slice(0, sinir) : x;
  }
  #yol(uc, p = {}) {
    return this.#s.uclar[uc].yol.replace(/\{(\w+)\}/g, (_, k) => {
      if (p[k] === undefined || p[k] === null || p[k] === "") throw new AwqatHatasi("PARAM", "eksik parametre: " + k);
      if (SAYISAL_PARAM_ADLARI.has(k)) {
        const id = kanonikKimlik(p[k]);
        if (!id) throw new AwqatHatasi("PARAM", "geçersiz kimlik parametresi: " + k);
        return id;
      }
      return encodeURIComponent(String(p[k]));
    });
  }
  async #istek(uc, params, { govde, yetki = true } = {}) {
    const { yontem } = this.#s.uclar[uc];
    const yol = this.#yol(uc, params);
    let gonderilecekGovde = govde;
    // Kota anahtarı: hassas parametre (yenileme token) sayaca yazılmaz; DateRange aynı yer (cityId) için tarih aralığı veya sayı/0-dolgulu/metin biçimi değişse de tek anahtarda sayılır.
    let govdeAnahtar = "";
    if (govde) {
      if (uc === "aralik" && (govde.cityId !== undefined || govde.placeId !== undefined)) {
        const cId = govde.cityId !== undefined ? kanonikKimlik(govde.cityId) : undefined;
        const pId = govde.placeId !== undefined ? kanonikKimlik(govde.placeId) : undefined;
        if ((govde.cityId !== undefined && !cId) || (govde.placeId !== undefined && !pId)) {
          throw new AwqatHatasi("PARAM", "geçersiz DateRange yer kimliği");
        }
        if (cId && pId && cId !== pId) {
          throw new AwqatHatasi("PARAM", "çelişkili DateRange cityId/placeId");
        }
        const id = cId ?? pId;
        govdeAnahtar = " " + JSON.stringify({ cityId: id });
        gonderilecekGovde = { ...govde, ...(govde.cityId !== undefined ? { cityId: Number(id) } : {}), ...(govde.placeId !== undefined ? { placeId: Number(id) } : {}) };
      } else {
        govdeAnahtar = " " + JSON.stringify(govde);
      }
    }
    const anahtar = uc === "yenile" ? "yenile" : uc === "giris" ? `${yontem} ${yol}` : `${yontem} ${yol}${govdeAnahtar}`;
    const n = this.#sayac.get(anahtar) ?? 0;
    const sinir = uc === "giris" ? (this.#s.kota.calismaBasinaGirisAzami ?? 3) : uc === "yenile" ? (this.#s.kota.calismaBasinaYenilemeAzami ?? 20) : this.#s.kota.calismaBasinaUcParametreAzami;
    if (n >= sinir) throw new AwqatHatasi("KOTA_KORUMA", `kota koruması: ${uc} bu çalışmada ${n} kez çağrıldı`);
    if (this.#toplam >= this.#toplamSinir) throw new AwqatHatasi("KOTA_KORUMA", `kota koruması: toplam istek sınırı ${this.#toplamSinir} doldu`);
    this.#sayac.set(anahtar, n + 1);
    this.#toplam++;
    const headers = { Accept: "application/json" };
    if (gonderilecekGovde) headers["Content-Type"] = "application/json";
    if (yetki) headers.Authorization = `Bearer ${this.#erisim}`;
    try {
      return await this.#fetch(this.#s.baseUrl + yol, { method: yontem, headers, body: gonderilecekGovde ? JSON.stringify(gonderilecekGovde) : undefined,
        redirect: "error", signal: AbortSignal.timeout(this.#timeout) });
    } catch (e) {
      throw new AwqatHatasi("AG", `${uc}: ağ hatası (${e?.name === "TimeoutError" ? "zaman aşımı" : this.#agKodu(e)})`);
    }
  }
  async #zarf(res, uc) {
    let j; try { j = await res.json(); } catch { throw new AwqatHatasi("ZARF", `${uc}: JSON olmayan yanıt`, { durum: res.status }); }
    if (j?.[this.#s.zarf.basari] !== true) throw new AwqatHatasi("BASARISIZ", `${uc}: başarısız yanıt (HTTP ${res.status})`, { durum: res.status });
    return j[this.#s.zarf.veri];
  }
  #tokenAl(veri, uc) {
    const a = veri?.[this.#s.token.erisim], r = veri?.[this.#s.token.yenileme];
    if (typeof a !== "string" || !a) throw new AwqatHatasi("TOKEN", `${uc}: erişim token'ı yok`);
    this.#erisim = a;
    if (typeof r === "string" && r) this.#yenileme = r; else if (this.#s.token.rotasyon) this.#yenileme = null;
    this.#bitis = this.#simdi() + (this.#s.token.erisimOmruDk - this.#s.token.guvenlikPayiDk) * 60_000;
    this.#tokenOzet = tokenOzeti({ veri, erisim: a, yenileme: r, uc, simdi: this.#simdi(), yenilemeZamani: this.#bitis });
  }
  /** Son giriş/yenilemenin güvenli özeti (token değeri, e-posta, kimlik iddiaları içermez). Henüz giriş yoksa null. */
  get tokenBilgisi() { return this.#tokenOzet; }
  async #giris() {
    const res = await this.#istek("giris", {}, { govde: { email: this.#email, password: this.#sifre }, yetki: false });
    if (!res.ok) throw new AwqatHatasi("GIRIS", `giriş başarısız (HTTP ${res.status})`, { durum: res.status });
    this.#tokenAl(await this.#zarf(res, "giris"), "giris");
  }
  async #yenile() {
    const res = await this.#istek("yenile", { refreshToken: this.#yenileme }, { yetki: false });
    if (!res.ok) throw new AwqatHatasi("YENILE", `token yenileme başarısız (HTTP ${res.status})`, { durum: res.status });
    this.#tokenAl(await this.#zarf(res, "yenile"), "yenile");
  }
  async #tokenHazirla(zorla = false) {
    if (this.#erisim && !zorla && this.#simdi() < this.#bitis) return;
    if (this.#yenileme) { try { await this.#yenile(); return; } catch (e) { if (e.kod === "KOTA_KORUMA") throw e; this.#yenileme = null; } }
    await this.#giris();
  }
  #retryAfter(res) {
    const h = res.headers.get("retry-after");
    if (h === null) return null;
    const sn = Number(h);
    if (Number.isFinite(sn) && sn >= 0) return sn * 1000;
    const t = Date.parse(h);
    return Number.isFinite(t) ? Math.max(0, t - this.#simdi()) : null;
  }
  /** Yetkili GET; 401'de bir kez yeniden kimlik doğrulama, 429'da Retry-After, 5xx/ağda tek tekrar, 403'te tekrar yok. */
  async getir(uc, params, govde) {
    await this.#tokenHazirla();
    let yeniKimlik = false;
    for (let deneme = 0; ; deneme++) {
      if (this.#istekOncesi) {
        await this.#istekOncesi({ uc, params, govde, deneme, simdi: this.#simdi() });
      }
      let res;
      try { res = await this.#istek(uc, params, { govde }); }
      catch (e) { if (e.kod === "AG" && deneme === 0 && !this.#tekrarYok) { await this.#bekle(1000); continue; } throw e; }
      if (res.status === 401 && this.#tekrarYok) throw new AwqatHatasi("YETKI", `${uc}: 401 (pilotta tekrar yok)`, { durum: 401 });
      if (res.status === 401 && !yeniKimlik) { yeniKimlik = true; await this.#tokenHazirla(true); continue; }
      if (res.status === 429) {
        const ms = this.#retryAfter(res);
        if (ms === null || ms > this.#maxBekleMs || this.#tekrarYok) throw new AwqatHatasi("KOTA", `${uc}: 429, Retry-After ${ms === null ? "yok" : Math.round(ms / 1000) + " sn"}; kota tüketmemek için durduruldu`, { durum: 429 });
        await this.#bekle(ms); continue;
      }
      if (res.status === 403) throw new AwqatHatasi("YETKI", `${uc}: 403 (yetki veya kota); tekrar denenmez`, { durum: 403 });
      if (res.status >= 500 && deneme === 0 && !this.#tekrarYok) { await this.#bekle(1000); continue; }
      if (!res.ok) throw new AwqatHatasi("HTTP", `${uc}: HTTP ${res.status}`, { durum: res.status });
      return this.#zarf(res, uc);
    }
  }
  /** Bir ilçenin aylık vakitleri, v1 satırları olarak. */
  async aylik(cityId, kaydet = null) {
    const id = kanonikKimlik(cityId);
    if (!id) throw new AwqatHatasi("PARAM", "geçersiz cityId");
    const veri = await this.getir("aylik", { cityId: id });
    if (!Array.isArray(veri) || veri.length === 0) throw new AwqatHatasi("VERI", "boş vakit listesi");
    if (veri.some(g => [g?.cityId, g?.placeId].some(v => v != null && kanonikKimlik(v) !== id)))
      throw new AwqatHatasi("VERI", "Monthly yanıtında farklı yer kimliği");
    const gunler = veri.map((g) => vakitDonustur(g, this.#s));
    if (new Set(gunler.map((x) => x.t)).size !== gunler.length) throw new AwqatHatasi("VERI", "tekrarlanan tarih");
    if (kaydet) await kaydet(veri);
    return gunler;
  }
  /** Bir ilçenin günlük vakti (GET /api/PrayerTime/Daily/{cityId}), doğrulanmış v1 satır(lar)ı olarak. */
  async gunlukVakit(cityId, kaydet = null) {
    const id = kanonikKimlik(cityId);
    if (!id) throw new AwqatHatasi("PARAM", "geçersiz cityId");
    const ham = await this.getir("gunlukVakit", { cityId: id });
    const veri = Array.isArray(ham) ? ham : (ham && typeof ham === "object" ? [ham] : []);
    if (veri.length === 0) throw new AwqatHatasi("VERI", "Daily yanıtı boş");
    if (veri.some((g) => [g?.cityId, g?.placeId].some((v) => v != null && kanonikKimlik(v) !== id)))
      throw new AwqatHatasi("VERI", "Daily yanıtında farklı yer kimliği");
    const gunler = veri.map((g) => vakitDonustur(g, this.#s));
    if (new Set(gunler.map((x) => x.t)).size !== gunler.length) throw new AwqatHatasi("VERI", "Daily yanıtında tekrarlanan tarih");
    if (kaydet) await kaydet(veri);
    return gunler;
  }
}

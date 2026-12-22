// Yapısal çevrimdışı test ağ koruması (K50 düzeltici faaliyet, Bölüm 12).
// Haricî bağımlılık gerektirmez; yalnız 127.0.0.1 / ::1 / localhost hedeflerine izin verir.
// Kapatılan yüzeyler: globalThis.fetch, node:http, node:https, net.Socket.prototype.connect
// (Undici dışa 3xx redirect ve ham TCP soketleri dahil), tls.connect, node:dns.
// NODE_OPTIONS=--import=... ile tüm alt Node.js süreçlerine otomatik yayılır.
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import dns from "node:dns";

const KURULDU = Symbol.for("ezanVakti.testAgKoruma.v1");
const LOOPBACK = new Set(["127.0.0.1", "::1", "[::1]", "::ffff:127.0.0.1", "localhost"]);
const SAYAC = Symbol.for("ezanVakti.testAgKoruma.sayac");

if (!globalThis[SAYAC]) globalThis[SAYAC] = { engellenen: 0, son: null };

export function engellenenBaglantiSayisi() { return globalThis[SAYAC].engellenen; }
export function sonEngellenenBaglanti() { return globalThis[SAYAC].son; }

export function loopbackHostMu(host) {
  if (typeof host !== "string") return false;
  const h = host.trim().toLowerCase();
  return LOOPBACK.has(h);
}

export function loopbackUrlMu(girdi) {
  try {
    const raw = typeof girdi === "string" ? girdi : girdi instanceof URL ? girdi.href : typeof girdi?.url === "string" ? girdi.url : null;
    if (!raw) return false;
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    return loopbackHostMu(u.hostname);
  } catch {
    return false;
  }
}

function engelle(katman, hedef) {
  globalThis[SAYAC].engellenen++;
  globalThis[SAYAC].son = { katman, hedef: String(hedef) };
  const err = new Error(`TEST_NET_BLOCKED [${katman}]: çevrimdışı testte dış ağ bağlantısı engellendi (${hedef})`);
  err.code = "TEST_NET_BLOCKED";
  return err;
}

function httpHedefHost(args) {
  const ilk = args[0];
  if (typeof ilk === "string") {
    try { return new URL(ilk).hostname; } catch { return ilk; }
  }
  if (ilk instanceof URL) return ilk.hostname;
  if (ilk && typeof ilk === "object") {
    if (ilk.socketPath) return "__IPC__";
    const h = ilk.hostname ?? ilk.host;
    if (typeof h === "string" && h.trim()) {
      const temiz = h.trim();
      if (temiz.startsWith("[")) return temiz.slice(0, temiz.indexOf("]") + 1);
      return temiz.split(":")[0];
    }
    return "localhost"; // Node http.request default host when omitted
  }
  return "";
}

function netHedefHost(args) {
  let ilk = args[0];
  if (Array.isArray(ilk)) ilk = ilk[0]; // net._normalizeArgs([options, cb]) formu (Undici dahil)
  if (ilk && typeof ilk === "object") {
    if (ilk.path && ilk.port === undefined && ilk.host === undefined) return "__IPC__";
    if (typeof ilk.host === "string" && ilk.host.trim()) return ilk.host;
    if (typeof ilk.hostname === "string" && ilk.hostname.trim()) return ilk.hostname;
    if (ilk.fd !== undefined) return "__IPC__";
    return "localhost"; // net.connect({ port }) varsayılanı localhost
  }
  if (typeof ilk === "number" || (typeof ilk === "string" && /^\d+$/.test(ilk))) {
    const host = typeof args[1] === "string" ? args[1] : "localhost";
    return host;
  }
  if (typeof ilk === "string") return "__IPC__"; // Unix socket / named pipe yolu
  return "";
}

const TEMIZLENECEK_CANLI_ENV = [
  "AWQAT_EMAIL", "AWQAT_PASSWORD", "AWQAT_BASE_URL",
  "ALLOW_LIVE_API", "ALLOW_LIVE_SITE",
  "SITE_SAGLAMA", "SITE_TABAN", "KURAN_BASE_URL", "GUNLUK_URL", "GUNLUK_AR_URL",
];

/** Alt Node süreçleri için canlı kimlik/URL/izin kalıntılarını temizleyip ağ korumasını miras bırakır. */
export function temizTestEnv(ek = {}) {
  const env = { ...process.env };
  for (const k of TEMIZLENECEK_CANLI_ENV) {
    delete env[k];
  }
  for (const [k, v] of Object.entries(ek)) {
    if (v === undefined) delete env[k];
    else env[k] = String(v);
  }
  return env;
}

export function agKorumaKur() {
  if (globalThis[KURULDU]) return;
  globalThis[KURULDU] = true;

  // Alt Node.js süreçlerine --import preload olarak otomatik yayılım
  const preloadFlag = `--import=${import.meta.url}`;
  const mevcutOpt = process.env.NODE_OPTIONS ?? "";
  const ustSurec = !mevcutOpt.includes(preloadFlag);
  // Başlangıçta üst test sürecinde dış kabuktan gelebilecek canlı izin kalıntılarını temizle;
  // her süreçte (üst + alt) loopback dışı URL ortam değişkenlerini temizle.
  if (ustSurec) {
    for (const k of ["ALLOW_LIVE_API", "ALLOW_LIVE_SITE"]) delete process.env[k];
  }
  for (const k of ["AWQAT_BASE_URL", "SITE_TABAN", "KURAN_BASE_URL", "GUNLUK_URL", "GUNLUK_AR_URL"]) {
    if (process.env[k] && !loopbackUrlMu(process.env[k])) delete process.env[k];
  }
  if (ustSurec) {
    process.env.NODE_OPTIONS = mevcutOpt ? `${mevcutOpt} ${preloadFlag}` : preloadFlag;
  }

  // 1. globalThis.fetch
  const origFetch = globalThis.fetch;
  if (typeof origFetch === "function") {
    globalThis.fetch = function guardedFetch(input, init) {
      const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url;
      if (!loopbackUrlMu(input)) return Promise.reject(engelle("fetch", raw));
      return origFetch.call(this, input, init);
    };
  }

  // 2 & 3. node:http & node:https
  for (const [ad, mod] of [["http", http], ["https", https]]) {
    for (const fn of ["request", "get"]) {
      const orig = mod[fn];
      if (typeof orig !== "function") continue;
      mod[fn] = function guardedHttp(...args) {
        const host = httpHedefHost(args);
        if (host !== "__IPC__" && !loopbackHostMu(host)) throw engelle(`${ad}.${fn}`, host);
        return orig.apply(this, args);
      };
    }
  }

  // 4. net.Socket.prototype.connect (Undici 3xx redirect ve ham TCP soketleri dahil)
  const origConnect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function guardedConnect(...args) {
    const host = netHedefHost(args);
    if (host !== "__IPC__" && !loopbackHostMu(host)) throw engelle("net.connect", host);
    return origConnect.apply(this, args);
  };

  // 5. tls.connect
  const origTls = tls.connect;
  tls.connect = function guardedTls(...args) {
    const ilk = args[0];
    let host = "";
    let servername = "";
    if (ilk && typeof ilk === "object") {
      if (ilk.socket || ilk.path) return origTls.apply(this, args);
      host = ilk.host ?? ilk.hostname ?? "localhost";
      servername = ilk.servername ?? "";
    } else if (typeof ilk === "number") {
      host = typeof args[1] === "string" ? args[1] : "localhost";
    }
    if (!loopbackHostMu(host) || (servername && !loopbackHostMu(servername))) {
      throw engelle("tls.connect", servername || host);
    }
    return origTls.apply(this, args);
  };

  // 6. node:dns (lookup + promises + resolve*)
  const origLookup = dns.lookup;
  dns.lookup = function guardedLookup(hostname, ...rest) {
    if (!loopbackHostMu(hostname)) {
      const err = engelle("dns.lookup", hostname);
      const cb = rest.find((a) => typeof a === "function");
      if (cb) { queueMicrotask(() => cb(err)); return; }
      throw err;
    }
    return origLookup.call(this, hostname, ...rest);
  };
  if (dns.promises?.lookup) {
    const origPLookup = dns.promises.lookup;
    dns.promises.lookup = function guardedPLookup(hostname, ...rest) {
      if (!loopbackHostMu(hostname)) return Promise.reject(engelle("dns.promises.lookup", hostname));
      return origPLookup.call(this, hostname, ...rest);
    };
  }
  const resolveFns = ["resolve", "resolve4", "resolve6", "resolveAny", "resolveCname", "resolveMx", "resolveNs", "resolveTxt", "resolveSrv"];
  for (const fn of resolveFns) {
    if (typeof dns[fn] === "function") {
      const orig = dns[fn];
      dns[fn] = function guardedResolve(hostname, ...rest) {
        if (!loopbackHostMu(hostname)) {
          const err = engelle(`dns.${fn}`, hostname);
          const cb = rest.find((a) => typeof a === "function");
          if (cb) { queueMicrotask(() => cb(err)); return; }
          throw err;
        }
        return orig.call(this, hostname, ...rest);
      };
    }
    if (typeof dns.promises?.[fn] === "function") {
      const origP = dns.promises[fn];
      dns.promises[fn] = function guardedPResolve(hostname, ...rest) {
        if (!loopbackHostMu(hostname)) return Promise.reject(engelle(`dns.promises.${fn}`, hostname));
        return origP.call(this, hostname, ...rest);
      };
    }
  }
}

agKorumaKur();

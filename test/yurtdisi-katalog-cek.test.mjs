import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  TURKIYE_ID,
  kapsamiCoz,
  yurtdisiKatalogCalistir,
} from "../scripts/yurtdisi-katalog-cek.mjs";

const FAZ1 = JSON.parse(await fs.readFile("scripts/yurtdisi-faz1-ulkeler.json", "utf8")).ulkeler;

test("kapsamiCoz: varsayılan faz1, --kapsam=tumu ve env desteği, geçersiz değerde hata", () => {
  assert.equal(kapsamiCoz([], {}), "faz1");
  assert.equal(kapsamiCoz(["--kapsam=tumu"], {}), "tumu");
  assert.equal(kapsamiCoz([], { KAPSAM: "tumu" }), "tumu");
  assert.equal(kapsamiCoz(["--kapsam=faz1"], { KAPSAM: "tumu" }), "faz1");
  assert.throws(() => kapsamiCoz(["--kapsam=gecersiz"], {}), /geçersiz --kapsam/);
});

test("yurtdisiKatalogCalistir (toplu 3 istek): tam dosya üretimi, Türkiye (id=2) hariç, NFC ve deterministik sıralama", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "yd-katalog-toplu-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const cagrilar = [];
  const istemci = {
    async getir(uc) {
      cagrilar.push(uc);
      if (uc === "ulkeler") {
        return [
          { id: 33, name: "ABD", code: "US" },
          { id: TURKIYE_ID, name: "Türkiye", code: "TR" },
          { id: 13, name: "Almanya", code: "DE" },
          { id: 999, name: "Brezilya", code: "BR" },
        ];
      }
      if (uc === "tumEyaletler") {
        return [
          { id: 585, countryId: 33, name: "California" },
          { id: 506, countryId: TURKIYE_ID, name: "Ankara" },
          { id: 854, countryId: 13, name: "Bayern" },
          { id: 9991, countryId: 999, name: "Sao Paulo" },
        ];
      }
      if (uc === "tumSehirler") {
        return [
          { id: 11005, stateId: 854, name: "Ko\u0308ln" },
          { id: 11002, stateId: 854, name: "Mu\u0308nchen" },
          { id: 9206, stateId: 506, name: "Etimesgut" },
          { id: 8654, stateId: 585, name: "Santa Clara" },
          { id: 99901, stateId: 9991, name: "Sao Paulo" },
        ];
      }
      throw Error("beklenmeyen uç: " + uc);
    },
  };

  const simdi = "2026-12-04T12:00:00.000Z";
  const r = await yurtdisiKatalogCalistir({ istemci, outDir: dir, kapsam: "faz1", faz1Listesi: FAZ1, simdi });
  assert.deepEqual(cagrilar, ["ulkeler", "tumEyaletler", "tumSehirler"]);
  assert.equal(r.meta.yontem, "toplu");
  assert.equal(r.meta.istekSayisi, 3);
  assert.equal(r.meta.turkiyeHaric, true);
  assert.equal(r.meta.ulkeSayisi, 2); // Yalnız DE ve US (TR hariç, BR faz1 dışı)
  assert.equal(r.meta.sehirSayisi, 3);

  const ulkeler = JSON.parse(await fs.readFile(path.join(dir, "ulkeler.json"), "utf8"));
  assert.deepEqual(ulkeler.map((u) => u.id), [13, 33]); // ID sırasıyla ve TR (2) yok
  assert.equal(ulkeler.some((u) => u.id === TURKIYE_ID), false);

  const bavyeraSehirleri = JSON.parse(await fs.readFile(path.join(dir, "sehirler/854.json"), "utf8"));
  assert.deepEqual(bavyeraSehirleri.map((s) => s.vakitIlceId), [11002, 11005]); // ID sırasıyla
  assert.equal(bavyeraSehirleri[0].ad, "München"); // NFC
  assert.equal(bavyeraSehirleri[1].ad, "Köln"); // NFC

  // Türkiye dosyası (eyaletler/2.json) yazılmamalı
  await assert.rejects(fs.access(path.join(dir, "eyaletler/2.json")));

  const meta = JSON.parse(await fs.readFile(path.join(dir, "meta.json"), "utf8"));
  assert.equal(meta.guncelleme, simdi);
  assert.equal(meta.faz1SehirSayisi, 3);
});

test("yurtdisiKatalogCalistir (GetAll* 404 fallback): yalnız Faz 1 ülkeleri için kademeli çekim yapar, TR hariç tutulur", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "yd-katalog-fallback-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const cagrilar = [];
  const istemci = {
    async getir(uc, p = {}) {
      cagrilar.push(`${uc}:${JSON.stringify(p)}`);
      if (uc === "ulkeler") {
        return [
          { id: TURKIYE_ID, name: "Türkiye", code: "TR" },
          { id: 15, name: "İsviçre", code: "CH" },
          { id: 999, name: "Brezilya", code: "BR" },
        ];
      }
      if (uc === "tumEyaletler") {
        const err = new Error("HTTP 404");
        err.durum = 404;
        throw err;
      }
      if (uc === "iller" && p.countryId === 15) {
        return [{ id: 1501, name: "Zu\u0308rich" }];
      }
      if (uc === "ilceler" && p.stateId === 1501) {
        return [{ id: 150101, name: "Zu\u0308rich" }];
      }
      throw Error(`beklenmeyen çağrı: ${uc} ${JSON.stringify(p)}`);
    },
  };

  const r = await yurtdisiKatalogCalistir({ istemci, outDir: dir, kapsam: "faz1", faz1Listesi: FAZ1, simdi: "2026-12-04T12:00:00.000Z" });
  assert.equal(r.meta.yontem, "kademeli");
  assert.equal(r.meta.ulkeSayisi, 1);
  assert.equal(r.meta.sehirSayisi, 1);
  // Brezilya (999) ve Türkiye (2) için hiç iller çağrısı atılmamış olmalı
  assert.equal(cagrilar.some((c) => c.includes("999") || c.includes('"countryId":2')), false);

  const sehirler = JSON.parse(await fs.readFile(path.join(dir, "sehirler/1501.json"), "utf8"));
  assert.equal(sehirler[0].ad, "Zürich");
  assert.equal(sehirler[0].ad, sehirler[0].ad.normalize("NFC"));
});

test("yurtdisiKatalogCalistir (--kapsam=tumu): Faz 1 dışı ülkeleri de (TR hariç) dahil eder", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "yd-katalog-tumu-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const istemci = {
    async getir(uc) {
      if (uc === "ulkeler") return [{ id: TURKIYE_ID, name: "Türkiye", code: "TR" }, { id: 13, name: "Almanya", code: "DE" }, { id: 999, name: "Brezilya", code: "BR" }];
      if (uc === "tumEyaletler") return [{ id: 854, countryId: 13, name: "Bayern" }, { id: 9991, countryId: 999, name: "São Paulo" }];
      if (uc === "tumSehirler") return [{ id: 11002, stateId: 854, name: "München" }, { id: 99901, stateId: 9991, name: "São Paulo" }];
      throw Error("beklenmeyen uç: " + uc);
    },
  };

  const r = await yurtdisiKatalogCalistir({ istemci, outDir: dir, kapsam: "tumu", faz1Listesi: FAZ1, simdi: "2026-12-04T12:00:00.000Z" });
  assert.equal(r.meta.ulkeSayisi, 2); // DE + BR (TR hariç)
  assert.equal(r.meta.faz1UlkeSayisi, 1);
  assert.equal(r.meta.faz1SehirSayisi, 1);
  assert.equal(r.meta.sehirSayisi, 2);
});

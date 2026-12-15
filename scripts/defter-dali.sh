#!/usr/bin/env bash
# Kalıcı defter dalı (D23): operasyonel HTTP defteri (awqat.json) ve Diyanet kota defteri (awqat-kota.json) depodaki
# `kota-defteri` dalında tutulur. Bütün yazan iş akışları aynı concurrency grubundadır (veri-guncelleme), sırayla çalışır.
#   al      → dalı .defter/ altına alır; dal ya da dosyalar yoksa HATA (tüketim sıfırlanmaz, istek gönderilmez)
#   kaydet  → değişiklik varsa commit + fast-forward push (son kota durumu kota-durum.md/json dahil) (her durumda çağrılır: başarısız/yarım çalışmanın istekleri de)
set -euo pipefail
DAL=kota-defteri
case "${1:-}" in
  al)
    git fetch --no-tags --depth=1 origin "$DAL"
    git worktree add --detach .defter FETCH_HEAD >/dev/null
    for f in awqat.json awqat-kota.json; do
      [ -s ".defter/$f" ] || { echo "::error::$DAL dalında $f yok; istek gönderilmeyecek"; exit 1; }
    done
    if [ -e .defter/kota-guvenilmez.json ]; then
      echo "::error::kota-guvenilmez.json var: önceki eşzamanlı yazımda kota/HTTP sayacı güvenle birleştirilemedi; yeni canlı istek gönderilmeyecek (insan kararıyla kaldırılır)"; exit 1
    fi
    echo "Defter dalı: $(git -C .defter rev-parse --short HEAD)"
    ;;
  kaydet)
    # Olay adımı, al atlandığında yalnız .defter/olaylar.json oluşturabilir.
    # Bu dizin gerçek kota worktree'si değildir; üst deponun index'ine asla yazma.
    if [ ! -e .defter/.git ] && [ ! -e .defter/awqat.json ] && [ ! -e .defter/awqat-kota.json ]; then
      echo "Defter dalı alınmamıştı; kaydedilecek bir şey yok"
      exit 0
    fi
    [ -f .defter/.git ] || { echo "::error::Defter worktree işareti yok veya geçersiz"; exit 1; }
    KOK_DEFTER=$(cd .defter && pwd -P)
    GIT_DEFTER=$(git -C .defter rev-parse --show-toplevel) || { echo "::error::Defter worktree doğrulanamadı"; exit 1; }
    [ "$(cd "$GIT_DEFTER" && pwd -P)" = "$KOK_DEFTER" ] || { echo "::error::Defter worktree kökü uyuşmuyor"; exit 1; }
    for f in awqat.json awqat-kota.json; do
      [ -s ".defter/$f" ] || { echo "::error::Defterde $f yok veya boş; kaydedilmeyecek"; exit 1; }
    done
    cd .defter
    git add awqat.json awqat-kota.json
    for f in kota-durum.json kota-durum.md uyusmazlik.json monthly-tutulan.json olaylar.json olay-kurulum.json kapsam-2027.json; do [ -f "$f" ] && git add "$f"; done
    if git diff --cached --quiet; then echo "Defter değişmedi"; exit 0; fi
    git -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
      commit -q -m "defter: ${GITHUB_WORKFLOW:-yerel} #${GITHUB_RUN_ID:-0}"
    if ! git push origin "HEAD:refs/heads/$DAL"; then
      # Eşzamanlı yazım (non-fast-forward; concurrency grubu normalde engeller). Sayaçlar ÜÇ YÖNLÜ birleştirilir (kayıpsız, çoğaltmasız);
      # herhangi biri güvenle birleştirilemezse yalnız olay defteri + "kota güvenilmez" işareti yazılır, adım kırmızı biter ve
      # sonraki çalışmalar `al` adımında durur (YENİ canlı istek gönderilmez) — işaret insan kararıyla kaldırılır.
      echo "::warning::Defter push reddedildi (eşzamanlı yazım); üç yönlü birleştirme deneniyor"
      OURS=$(git rev-parse HEAD); BASE=$(git rev-parse HEAD~1); KOK=$OLDPWD
      DEFTERLER="awqat.json awqat-kota.json kota-durum.json kota-durum.md uyusmazlik.json monthly-tutulan.json"
      TMP=$(mktemp -d)
      for f in $DEFTERLER olaylar.json olay-kurulum.json kapsam-2027.json; do git show "$OURS:$f" > "$TMP/ours.$f" 2>/dev/null || rm -f "$TMP/ours.$f"; git show "$BASE:$f" > "$TMP/base.$f" 2>/dev/null || rm -f "$TMP/base.$f"; done
      for deneme in 1 2 3; do
        git fetch --no-tags --depth=1 origin "$DAL"
        git reset -q --hard FETCH_HEAD
        BIRLESTIRILEMEDI=0
        for f in $DEFTERLER; do
          [ -f "$TMP/ours.$f" ] || continue
          B=-; [ -f "$TMP/base.$f" ] && B="$TMP/base.$f"
          R=-; [ -f "$f" ] && R="$f"
          if node "$KOK/scripts/resmi/defter-birlestir.mjs" "$f" "$B" "$TMP/ours.$f" "$R" "$TMP/out.$f"; then
            [ -f "$TMP/out.$f" ] && { cp "$TMP/out.$f" "$f"; rm -f "$TMP/out.$f"; git add "$f"; }
          else BIRLESTIRILEMEDI=1; fi
        done
        if [ -f "$TMP/ours.olaylar.json" ]; then node "$KOK/scripts/resmi/olay-birlestir.mjs" "$TMP/ours.olaylar.json" olaylar.json && git add olaylar.json || echo "::error::olay defteri birleştirilemedi (bozuk/yeni şema); değiştirilmedi"; fi
        if [ -f "$TMP/ours.kapsam-2027.json" ]; then node "$KOK/scripts/resmi/kapsam-2027-takip.mjs" birlestir "$TMP/ours.kapsam-2027.json" kapsam-2027.json && git add kapsam-2027.json || echo "::warning::kapsam-2027.json birleştirilemedi; kota defteri etkilenmedi"; fi
        [ -f "$TMP/ours.olay-kurulum.json" ] && [ ! -f olay-kurulum.json ] && { cp "$TMP/ours.olay-kurulum.json" olay-kurulum.json; git add olay-kurulum.json; }
        if [ "$BIRLESTIRILEMEDI" = 1 ]; then
          printf '{"surum":1,"zaman":"%s","calisma":"%s","sebep":"eszamanli yazimda kota/HTTP sayaci guvenle birlestirilemedi"}\n' "$(date -u +%FT%TZ)" "${GITHUB_RUN_ID:-0}" > kota-guvenilmez.json
          git add kota-guvenilmez.json
        fi
        git diff --cached --quiet || git -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" commit -q -m "defter (birleştirme): ${GITHUB_WORKFLOW:-yerel} #${GITHUB_RUN_ID:-0}"
        if git push origin "HEAD:refs/heads/$DAL"; then
          if [ "$BIRLESTIRILEMEDI" = 1 ]; then echo "::error::Kota/HTTP sayaçları birleştirilemedi; kota-guvenilmez.json yazıldı, yeni canlı istek gönderilmeyecek. İnsan kararı gerekir"; exit 1; fi
          echo "Defter birleştirilerek kaydedildi: $(git rev-parse --short HEAD)"; exit 0
        fi
      done
      echo "::error::Defter 3 denemede kaydedilemedi"; exit 1
    fi
    echo "Defter kaydedildi: $(git rev-parse --short HEAD)"
    ;;
  *) echo "kullanım: $0 al|kaydet" >&2; exit 2 ;;
esac

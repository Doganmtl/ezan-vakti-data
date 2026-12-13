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
    echo "Defter dalı: $(git -C .defter rev-parse --short HEAD)"
    ;;
  kaydet)
    [ -d .defter ] || { echo "Defter dalı alınmamıştı; kaydedilecek bir şey yok"; exit 0; }
    cd .defter
    git add awqat.json awqat-kota.json
    for f in kota-durum.json kota-durum.md uyusmazlik.json monthly-tutulan.json olaylar.json olay-kurulum.json; do [ -f "$f" ] && git add "$f"; done
    if git diff --cached --quiet; then echo "Defter değişmedi"; exit 0; fi
    git -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
      commit -q -m "defter: ${GITHUB_WORKFLOW:-yerel} #${GITHUB_RUN_ID:-0}"
    if ! git push origin "HEAD:refs/heads/$DAL"; then
      # Eşzamanlı yazım (non-fast-forward). Kota/HTTP sayaçları yeniden uygulanarak ÇOĞALTILMAZ ya da KAYBEDİLMEZ:
      #  - uzak, sayaç dosyalarına dokunmadıysa (yalnız olaylar.json vb. değiştiyse) bizim dosyalarımız üstüne eklenir (olaylar.json birleştirilir);
      #  - değiştiyse yalnız olay defteri ayrı commit ile kaydedilir ve adım kırmızı biter (eski davranış: sayaç kaybı görünür).
      echo "::warning::Defter push reddedildi (eşzamanlı yazım); güvenli birleştirme deneniyor"
      OURS=$(git rev-parse HEAD); BASE=$(git rev-parse HEAD~1); KOK=$OLDPWD
      YEREL=$(mktemp); cp -f olaylar.json "$YEREL" 2>/dev/null || rm -f "$YEREL"
      SAYAC="awqat.json awqat-kota.json kota-durum.json kota-durum.md uyusmazlik.json monthly-tutulan.json"
      for deneme in 1 2 3; do
        git fetch --no-tags --depth=1 origin "$DAL"
        UZAK=$(git rev-parse FETCH_HEAD)
        TAM=1
        # shellcheck disable=SC2086
        git diff --quiet "$BASE" "$UZAK" -- $SAYAC 2>/dev/null || TAM=0
        git reset -q --hard "$UZAK"
        if [ "$TAM" = 1 ]; then for f in $SAYAC olay-kurulum.json; do git show "$OURS:$f" > "$f" 2>/dev/null || rm -f "$f"; done; fi
        [ -f "$YEREL" ] && { node "$KOK/scripts/resmi/olay-birlestir.mjs" "$YEREL" olaylar.json || echo "::error::olay birleştirme reddedildi (bozuk/yeni şema)"; }
        git add olaylar.json 2>/dev/null || true
        [ "$TAM" = 1 ] && for f in $SAYAC olay-kurulum.json; do [ -f "$f" ] && git add "$f"; done
        git diff --cached --quiet || git -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" commit -q -m "defter (birleştirme): ${GITHUB_WORKFLOW:-yerel} #${GITHUB_RUN_ID:-0}"
        if git push origin "HEAD:refs/heads/$DAL"; then
          [ "$TAM" = 1 ] && { echo "Defter birleştirilerek kaydedildi: $(git rev-parse --short HEAD)"; exit 0; }
          echo "::error::Sayaç dosyaları eşzamanlı değişti; yalnız olay defteri kaydedildi. Çalışmanın sayaçları kaydedilemedi: insan kontrolü gerekir"; exit 1
        fi
      done
      echo "::error::Defter 3 denemede kaydedilemedi"; exit 1
    fi
    echo "Defter kaydedildi: $(git rev-parse --short HEAD)"
    ;;
  *) echo "kullanım: $0 al|kaydet" >&2; exit 2 ;;
esac

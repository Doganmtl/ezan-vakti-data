#!/usr/bin/env bash
set -euo pipefail
kind=${1:?usage: publish-data.sh prayer|daily}
case "$kind" in
 prayer) scope=(docs/v1/iller.json docs/v1/ilceler docs/v1/vakitler docs/v1/meta.json);;
 daily) scope=(docs/v1/gunluk.json);;
 *) exit 2;;
esac
yayinla() {
base=$(git rev-parse HEAD)
# GitHub Actions must be a valid main schedule/manual run (kurallar TEK yerde: scripts/resmi/yayin-koruma.mjs; yerel/test ortamında izin).
node scripts/resmi/yayin-koruma.mjs eylem "$base" || exit 1
# Yayın çakışması (D28): main koşu sırasında ilerlediyse (ör. yalnız kod/belge/başka veri kapsamı), koşunun ürettiği
# veri yok sayılmaz. Güncel main alınır; main, BU yayının kapsamındaki dosyalara dokunmadıysa checkout yalnız
# ileri sarılır (ff-only, çalışma ağacındaki yeni veri korunur) ve doğrulama güncel HEAD'e karşı yapılır.
# Kapsamdaki bir dosya main'de değiştiyse yayın reddedilir (yayındaki veri ezilmez). Force/rebase/pull yok.
# actions/checkout sığ (depth 1) olabilir: ata ilişkisini kanıtlamak için yalnız sığsa sınırlı derinlik alınır.
if [ "$(git rev-parse --is-shallow-repository)" = true ]; then
  git fetch --no-tags --depth=200 origin refs/heads/main
else
  git fetch --no-tags origin refs/heads/main
fi
remote=$(git rev-parse FETCH_HEAD)
if [ "$base" != "$remote" ]; then
  # Yeniden denemede eski kodla yayın yapma; özgün koşuların D28 davranışı korunur.
  if [ "${GITHUB_ACTIONS:-}" = true ] && [ "${GITHUB_RUN_ATTEMPT:-1}" != 1 ]; then
    echo "DATA_PUBLISH: stale checkout; refusing to publish" >&2; exit 1
  fi
  git merge-base --is-ancestor "$base" "$remote" || { echo "DATA_PUBLISH: stale checkout; refusing to publish" >&2; exit 1; }
  if [ -n "$(git diff --name-only "$base" "$remote" -- "${scope[@]}")" ]; then
    echo "DATA_PUBLISH: stale checkout; refusing to publish" >&2
    exit 1
  fi
  echo "DATA_PUBLISH: main advanced outside publish scope; fast-forwarding checkout ($base -> $remote)"
  git merge --ff-only "$remote" >/dev/null || { echo "DATA_PUBLISH: stale checkout; refusing to publish" >&2; exit 1; }
  base=$remote
fi
# No pre-staged files; stage only intended outputs.
git diff --cached --quiet || { echo "DATA_PUBLISH: unexpected staged changes" >&2; exit 1; }
# Henüz hiç var olmamış kapsam dizinleri (ör. vakitler-anlam, vakitler-ya) `git add` pathspec hatası verir: yalnız diskte ya da izlenen yolları ekle (izlenen ama silinmiş yol eklenir → silme doğrulayıcıda reddedilir).
addscope=()
for p in "${scope[@]}"; do
  if [ -e "$p" ] || git ls-files --error-unmatch -- "$p" >/dev/null 2>&1; then addscope+=("$p"); fi
done
[ "${#addscope[@]}" -gt 0 ] || { echo "DATA_PUBLISH: no changes"; exit 0; }
git add -- "${addscope[@]}"
if git diff --cached --quiet; then
  echo "DATA_PUBLISH: no changes"
  exit 0
fi
# Reject any accidental deletion or temporary files in the staged dataset.
node scripts/yayin-dogrula.mjs "$kind"
git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' commit -m "Data snapshot: $kind"
# Explicit destination, fast-forward only. Never pull/rebase or force.
git push origin HEAD:refs/heads/main
echo "DATA_PUBLISH: snapshot committed"
}
# Betik ff-merge ile kendini güncelleyebilir; bash gövdeyi tamamen okumuş olsun diye işlev + exit.
yayinla
exit $?

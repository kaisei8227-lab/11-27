#!/bin/sh
# カード・クラスの画像の一覧（js/art-manifest.js）を作る。
# 画像があるかをブラウザが毎回試さなくて済むので、読み込みが速くなる。
# Render では Dockerfile がビルドの前に自動で実行する。パソコンで画像を足した時は
#   sh scripts/gen-art-manifest.sh
# を実行する（実行しなくても、一覧に無い画像はクラスの代用画像で表示される）。
cd "$(dirname "$0")/../src/main/resources/static" || exit 1
out=js/art-manifest.js
list() { # $1=フォルダ  → "名前":"拡張子?v=サイズ" を , でつなぐ（webp → png → jpg の順で優先）
    first=1
    for f in "$1"/*.webp "$1"/*.png "$1"/*.jpg; do
        [ -f "$f" ] || continue
        name=$(basename "$f"); key=${name%.*}; ext=.${name##*.}
        case " $seen " in *" $1/$key "*) continue ;; esac
        seen="$seen $1/$key"
        size=$(wc -c < "$f" | tr -d ' ')
        [ $first -eq 1 ] || printf ','
        printf '"%s":"%s?v=%s"' "$key" "$ext" "$size"
        first=0
    done
}
seen=""
{
    echo "// 自動生成（scripts/gen-art-manifest.sh）。手で書き換えない"
    printf 'const ART_MANIFEST = { cards: {'; list img/cards; printf '}, classes: {'; list img/classes; printf '}, leaders: {'; list img/leaders; printf '} };\n'
} > "$out"
echo "art-manifest: $(grep -o '"[0-9]*":' "$out" | wc -l) cards"

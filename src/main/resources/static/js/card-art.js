// js/card-art.js
// カードのイラスト。
//   1. img/cards/{カードID}.webp（なければ .png → .jpg）
//   2. 個別画像が無ければ、クラスの代用画像 img/classes/{クラス}.webp
//   3. それも無ければ画像を消して、今までどおりの紋章（名前の1文字目）を見せる
//
// js/art-manifest.js（画像の一覧）があれば、それを見て最初から正しい画像を指定する。
// 無い画像を毎回試して失敗する（読み込みが何度も走る）のを防ぐため。
// 一覧の URL には ?v=ファイルサイズ が付くので、画像を差し替えると新しい画像が読まれる。

const CARD_ART_DIR = "img/cards/";
const CLASS_ART_DIR = "img/classes/";
const CARD_ART_EXTS = [".webp", ".png", ".jpg"];

// クラス名 → 代用画像のファイル名
// クラスのロゴ img/class_icons/{key}.png（無所属も neutral.png）
const CLASS_LOGO_KEYS = ["noble", "monster", "ghost", "witch", "puppet", "hunter", "pirate", "neutral"];
function classLogoHtml(cls, fallback = "✦") {
    const key = CLASS_ART_FILES[cls];
    if (key && CLASS_LOGO_KEYS.includes(key)) return `<img class="cls-logo" src="img/class_icons/${key}.png" alt="${cls}" draggable="false">`;
    return fallback;
}
const CLASS_ART_FILES = {
    "貴族": "noble",
    "怪物": "monster",
    "幽霊": "ghost",
    "無所属": "neutral",
    "魔女": "witch",
    "人形": "puppet",
    "狩人": "hunter",
    "海賊": "pirate",
};

const HAS_ART_MANIFEST = typeof ART_MANIFEST !== "undefined" && ART_MANIFEST && ART_MANIFEST.cards;

// トークンのイラスト（名前 → img/cards/{キー}.webp）。T04 ミラの魔法は場に置く魔法なのでカードとしては出ない
const TOKEN_ART_KEYS = { "操り人形": "T01", "財宝": "T02", "ゴースト": "T03", "スケルトン": "T05", "防壁": "T06", "聖域の盾": "T07", "騎士": "T08", "傀儡": "T09",
    "石の番兵": "T10", "小さな使い魔": "T11", "幽霊船員": "T12", "身代わり人形": "T13", "亡霊": "T14", "壊れた人形": "T15",
    "ぜんまい人形": "373" }; // ぜんまい人形のトークンは、同じ名前のカード No.373 の絵を使う

// 一覧が無い時のために、一度わかった結果（使えた URL / 無かった）を覚えておく
const CardArtCache = {
    resolved: new Map(), // "card:12" / "class:noble" → 使えた URL（無ければ ""）
};

// このカードで最初に使う画像の URL（一覧があれば確実な URL、無ければ最初の候補）
function cardArtUrl(card) {
    const cls = CLASS_ART_FILES[card.class] || "";
    // No.1279〜1288（ノアの病院・狂気のアラなど）は番号を持つ専用カードなので、トークン扱いでも自分の画像を使う。
    // 番号を持たないトークン（id 0）と、操り人形・財宝（id 99001・99002）は名前で選ぶ
    const hasOwn = card.id != null && (!card.isToken || (card.id > 0 && card.id < 90000));
    if (HAS_ART_MANIFEST) {
        if (hasOwn && ART_MANIFEST.cards[card.id]) return { src: CARD_ART_DIR + card.id + ART_MANIFEST.cards[card.id], final: true };
        const tokenKey = card.isToken && TOKEN_ART_KEYS[card.name];
        if (tokenKey && ART_MANIFEST.cards[tokenKey]) return { src: CARD_ART_DIR + tokenKey + ART_MANIFEST.cards[tokenKey], final: true };
        if (cls && ART_MANIFEST.classes[cls]) return { src: CLASS_ART_DIR + cls + ART_MANIFEST.classes[cls], final: true };
        return null;
    }
    const keyCard = `card:${card.id}`, keyCls = `class:${cls}`;
    if (hasOwn && CardArtCache.resolved.has(keyCard)) {
        const u = CardArtCache.resolved.get(keyCard);
        if (u) return { src: u, final: true };
    } else if (hasOwn) {
        return { src: `${CARD_ART_DIR}${card.id}${CARD_ART_EXTS[0]}`, stage: "card" };
    }
    if (cls && CardArtCache.resolved.has(keyCls)) {
        const u = CardArtCache.resolved.get(keyCls);
        return u ? { src: u, final: true } : null;
    }
    return cls ? { src: `${CLASS_ART_DIR}${cls}${CARD_ART_EXTS[0]}`, stage: "class" } : null;
}

function cardArtSrc(img) {
    const ext = CARD_ART_EXTS[Number(img.dataset.ext || 0)];
    return img.dataset.stage === "class"
        ? CLASS_ART_DIR + img.dataset.cls + ext
        : CARD_ART_DIR + img.dataset.id + ext;
}

// 読み込めた URL を覚える（一覧が無い時だけ使う）
function cardArtLoaded(img) {
    if (img.dataset.final) return;
    const key = img.dataset.stage === "class" ? `class:${img.dataset.cls}` : `card:${img.dataset.id}`;
    CardArtCache.resolved.set(key, img.getAttribute("src"));
}

// 読み込みに失敗したら次の候補へ。個別画像 → クラス画像 → 画像なし
function cardArtFallback(img) {
    if (img.dataset.final) { img.remove(); return; }
    let next = Number(img.dataset.ext || 0) + 1;
    if (next >= CARD_ART_EXTS.length) {
        // この段階の画像は無かった、と覚える
        const key = img.dataset.stage === "class" ? `class:${img.dataset.cls}` : `card:${img.dataset.id}`;
        CardArtCache.resolved.set(key, "");
        if (img.dataset.stage !== "class" && img.dataset.cls) {
            const known = CardArtCache.resolved.get(`class:${img.dataset.cls}`);
            if (known === "") { img.remove(); return; }
            if (known) { img.dataset.final = "1"; img.src = known; return; }
            img.dataset.stage = "class";
            next = 0;
        } else {
            img.remove();
            return;
        }
    }
    img.dataset.ext = next;
    img.src = cardArtSrc(img);
}

// 一度使った画像は Image として持っておく（作り直しても読み込み直さず、すぐ表示できる）
const CardArtPool = new Map();
function keepCardArt(src) {
    if (CardArtPool.has(src) || CardArtPool.size > 800) return;
    const im = new Image();
    im.decoding = "async";
    im.src = src;
    CardArtPool.set(src, im);
}

// lazy: 一覧画面（図鑑など）では true、対戦中は false（すぐ表示する）
function cardArtImg(card, className = "art-img", lazy = null) {
    if (!card) return "";
    const pick = cardArtUrl(card);
    if (!pick) return "";
    const cls = CLASS_ART_FILES[card.class] || "";
    const useLazy = lazy == null ? !document.getElementById("board") : lazy;
    if (pick.final && !useLazy) keepCardArt(pick.src);
    return `<img class="${className}" src="${pick.src}" data-stage="${pick.stage || ""}" data-final="${pick.final ? "1" : ""}" data-id="${card.isToken || card.id == null ? "" : card.id}" data-cls="${cls}" alt="" ${useLazy ? 'loading="lazy"' : ""} decoding="async" draggable="false" onload="cardArtLoaded(this)" onerror="cardArtFallback(this)">`;
}

// デッキの見た目：クラスの代用画像を背景に、その上にリーダースキンの立ち絵
// （画像が無いものは出さない）。親要素は position:relative; overflow:hidden にしておく
// 立ち絵ごとの顔の高さ（画像の高さに対する割合）
const DECK_LEADER_FACE_Y = { leader_noble: 0.21, leader_monster: 0.2, leader_ghost: 0.2, leader_witch: 0.2, leader_puppet: 0.17, leader_hunter: 0.19, leader_pirate: 0.17,
    leader_noble2: 0.12, leader_monster2: 0.13, leader_ghost2: 0.12, leader_witch2: 0.12, leader_puppet2: 0.12, leader_hunter2: 0.11, leader_pirate2: 0.12 };
function deckArtHtml(cls) {
    const key = CLASS_ART_FILES[cls] || "";
    let bg = "";
    if (key) {
        const v = HAS_ART_MANIFEST ? ART_MANIFEST.classes[key] : ".webp";
        if (v) bg = `<img class="deck-art-bg" src="${CLASS_ART_DIR}${key}${v}" alt="" onerror="this.remove()">`;
    }
    const leaderId = typeof Cosmetics !== "undefined" ? Cosmetics.leaderFor(cls) : "";
    let leader = "";
    if (leaderId) {
        const v = HAS_ART_MANIFEST && ART_MANIFEST.leaders ? ART_MANIFEST.leaders[leaderId] : ".webp";
        // 顔（立ち絵の上からの位置 fy）が枠の高さの 38% あたりに来るように上下をずらす
        const fy = DECK_LEADER_FACE_Y[leaderId] ?? 0.2;
        const top = 38 - fy * 160;
        if (v) leader = `<img class="deck-art-leader" src="img/leaders/${leaderId}${v}" alt="" style="top:${top.toFixed(1)}%" onerror="this.remove()">`;
    }
    return `<div class="deck-art">${bg}${leader}</div>`;
}
if (typeof document !== "undefined" && !document.getElementById("deck-art-style")) {
    const st = document.createElement("style");
    st.id = "deck-art-style";
    st.textContent = `
        img.cls-logo { width: 1em; height: 1em; object-fit: contain; vertical-align: -0.12em; filter: drop-shadow(0 0 2px rgba(0,0,0,.9)); pointer-events: none; }
        .cv-emblem img.cls-logo { width: 78%; height: 78%; vertical-align: middle; }
        .deck-art { position: absolute; inset: 0; z-index: 0; pointer-events: none; overflow: hidden; border-radius: inherit; }
        .deck-art-bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 40%; filter: brightness(.75); }
        .deck-art-leader { position: absolute; right: 2%; top: 0; height: 160%; width: auto; max-width: none; object-fit: contain;
            filter: drop-shadow(0 0 10px rgba(0,0,0,.7)); }
        .deck-art::after { content: ""; position: absolute; inset: 0; background: linear-gradient(90deg, rgba(0,0,0,.75), rgba(0,0,0,.25) 55%, transparent); }`;
    (document.head || document.documentElement).appendChild(st);
}

// レアリティ（シャドバと同じ4段階）→ カードの枠の色に使うクラス名
const RARITY_CLASS = { "ブロンズ": "r-bronze", "シルバー": "r-silver", "ゴールド": "r-gold", "レジェンド": "r-legend" };
function rarityClass(card) { return (card && RARITY_CLASS[card.rarity]) || ""; }


// コスト・攻撃力・体力の丸（img/gems/{cost,atk,hp}_N.webp）。画像がある数字なら画像にする
// 戻り値は class 属性の続きに入れる文字列（例: ` img-gem" style="--gem:url(...)`）。無い数字は空文字（CSS の丸のまま）
const GEM_RANGE = { cost: [1, 10], atk: [0, 17], hp: [1, 15] };
function gemImg(kind, v) {
    const n = Number(v), r = GEM_RANGE[kind];
    if (!r || !Number.isInteger(n) || n < r[0] || n > r[1]) return "";
    return ` img-gem" style="--gem:url('/img/gems/${kind}_${n}.webp')`;
}
// 丸の中身: 画像の丸がある数字はそのまま（文字は隠れる）、無い数字は基本の数字の画像（img/digits/0〜9）を並べる
function gemNum(kind, v) {
    if (gemImg(kind, v)) return String(v);
    const t = String(v);
    if (!/^\d+$/.test(t)) return t;
    return `<span class="gem-dig">${t.split("").map((d) => `<img src="/img/digits/${d}.webp" alt="${d}">`).join("")}</span>`;
}

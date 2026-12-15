// js/battle.js
// シャドバ風の対戦画面（描画・操作・演出・CPU）
// 読み込み順: effects.js → cards.js → battle.js
//
// <body data-mode="..."> で画面の種類を切り替える
//   （なし）  battle.html     … CPU戦（保存デッキ。?class=魔女 でお試しデッキ）
//   stage     solo.html       … ソロのステージ戦（currentSoloStage のステージ）
//   rank      rank_match.html … ランクマッチ（対人。待ち時間中に CPU 戦も選べる）
// ランクマッチ:  <body data-mode="rank"> にして match.js と rank-match.js も読み込むと、
//               ログイン中の user と保存デッキでマッチングを始める（startRank）

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// クラスごとの記号と色（カード絵の代わり）
const CLASS_STYLE = {
    [CLASS.NOBLE]:   { sigil: "♛", hue: 345, sat: 55 },
    [CLASS.MONSTER]: { sigil: "☠", hue: 12,  sat: 60 },
    [CLASS.GHOST]:   { sigil: "☾", hue: 200, sat: 35 },
    [CLASS.WITCH]:   { sigil: "✶", hue: 280, sat: 50 },
    [CLASS.PUPPET]:  { sigil: "♟", hue: 35,  sat: 40 },
    [CLASS.HUNTER]:  { sigil: "✚", hue: 140, sat: 35 },
    [CLASS.PIRATE]:  { sigil: "⚓", hue: 215, sat: 55 },
    [CLASS.NEUTRAL]: { sigil: "✦", hue: 48,  sat: 25 },
};

// ソロのステージ（今の solo.html の設定を引き継ぎ、相手のクラスを追加）
const STAGE_CONFIGS = {
    1: { name: "ステージ 1", opponent: "見習い従者", emblem: "🕯️", aiHp: 15, difficulty: "easy", cpuClass: CLASS.NOBLE },
    2: { name: "ステージ 2", opponent: "墓場の獣", emblem: "🐺", aiHp: 20, difficulty: "normal", cpuClass: CLASS.MONSTER },
    3: { name: "ステージ 3", opponent: "嘆きの亡霊", emblem: "👻", aiHp: 25, difficulty: "normal", cpuClass: CLASS.GHOST },
    4: { name: "ステージ 4", opponent: "見習い魔女", emblem: "🔮", aiHp: 30, difficulty: "hard", cpuClass: CLASS.WITCH },
    5: { name: "ステージ 5", opponent: "深紅の女王 カリスタ", emblem: "👑", aiHp: 40, difficulty: "hard", cpuClass: CLASS.NOBLE },
};

const TURN_SECONDS = 90; // ランクマッチ（対人）の1ターンの制限時間

const KW_SHORT = {
    [KEYWORD.STORM]: "疾走",
    [KEYWORD.RUSH]: "突進",
    [KEYWORD.DRAIN]: "吸収",
    [KEYWORD.SHIELD]: "盾",
    [KEYWORD.WARD]: "守護",
};

// ===================================================================
// 効果音（Web Audio で鳴らすので音声ファイルは不要）
// ===================================================================
const GothicSoundManager = {
    audioCtx: null,
    init() {
        if (!this.audioCtx) this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    },
    tone(type, from, to, gain, dur) {
        try {
            this.init();
            const t = this.audioCtx.currentTime;
            const o = this.audioCtx.createOscillator();
            const g = this.audioCtx.createGain();
            o.type = type;
            o.frequency.setValueAtTime(from, t);
            o.frequency.exponentialRampToValueAtTime(to, t + dur);
            g.gain.setValueAtTime(gain, t);
            g.gain.exponentialRampToValueAtTime(0.01, t + dur);
            o.connect(g);
            g.connect(this.audioCtx.destination);
            o.start();
            o.stop(t + dur);
        } catch (e) { /* 音が鳴らせない環境では何もしない */ }
    },
    playCard() { this.tone("sine", 400, 800, 0.3, 0.1); },
    playAttack() { this.tone("triangle", 150, 40, 0.5, 0.2); },
    playEvolve() { this.tone("sine", 300, 1200, 0.3, 0.35); },
    playGothicVictoryAnthem() {
        try {
            this.init();
            const now = this.audioCtx.currentTime;
            [130.81, 261.63, 392.0].forEach((freq) => {
                const bell = this.audioCtx.createOscillator();
                const gain = this.audioCtx.createGain();
                bell.type = "sine";
                bell.frequency.setValueAtTime(freq, now);
                gain.gain.setValueAtTime(0.5, now);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.5);
                bell.connect(gain);
                gain.connect(this.audioCtx.destination);
                bell.start(now);
                bell.stop(now + 2.5);
            });
            [440.0, 554.37, 659.25, 880.0, 1108.73].forEach((freq, idx) => {
                const st = now + 0.4 + idx * 0.18;
                const o = this.audioCtx.createOscillator();
                const g = this.audioCtx.createGain();
                o.type = "triangle";
                o.frequency.setValueAtTime(freq, st);
                g.gain.setValueAtTime(0.35, st);
                g.gain.exponentialRampToValueAtTime(0.001, st + 1.2);
                o.connect(g);
                g.connect(this.audioCtx.destination);
                o.start(st);
                o.stop(st + 1.2);
            });
        } catch (e) { /* 何もしない */ }
    },
};

function esc(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function hashStr(s) {
    let h = 0;
    for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0;
    return Math.abs(h);
}

function artOf(card) {
    const st = CLASS_STYLE[card.class] || CLASS_STYLE[CLASS.NEUTRAL];
    const seed = card.id || hashStr(card.name);
    const h = (st.hue + ((seed * 37) % 40) - 20 + 360) % 360;
    const s = st.sat;
    return `radial-gradient(circle at 50% 28%, hsl(${h} ${s}% 40%), hsl(${h} ${s}% 15%) 58%, hsl(${h} ${s}% 5%))`;
}

// ===================================================================
// 画面の状態
// ===================================================================
const UI = {
    game: null,
    me: null,
    opp: null,
    ctrl: null,          // play / attack / evolve / activate / endTurn / canAct を持つもの
    selectedUid: null,   // クリックで選んだ自分のカード（進化ボタン表示用）
    targeting: null,     // 対象選択中: { keys:Set, resolve }
    drag: null,
    snap: null,          // 前回描画時の体力（ダメージ表示用）
    rects: new Map(),    // 前回描画時のカード位置（破壊演出用）
    flashUid: null,
    logs: [],
    allLogs: [],
    ended: false,
    timerEnabled: false, // ランクマッチ（対人）だけ制限時間あり
    timerKey: null,
    timerId: null,
    lastTurnKey: null,
    mulliganOpen: false,
};

const BattleUI = {
    // ctrl: MatchClient でも SoloController でもよい
    attach(ctrl) {
        UI.ctrl = ctrl;
        UI.game = ctrl.game;
        UI.me = ctrl.me;
        UI.opp = UI.game.getOpponent(UI.me);
        // リーダーの見た目用に、デッキの中身からクラスを決める
        for (const p of UI.game.players) {
            if (p.deckClass) continue;
            const c = [...p.deck, ...p.hand, ...p.field].find((x) => x.class !== CLASS.NEUTRAL);
            p.deckClass = c ? c.class : CLASS.NEUTRAL;
        }
        UI.lastCurrent = UI.game.current;
        // ゲーム側の記録（プレイ・攻撃・進化）をバトルログへ。対人戦でも相手の行動が残るようにここで差し替える
        UI.game.log = (msg, meta) => addLog(msg, meta);
        // カードが出された時の大きな表示（相手のカードと、自分の魔法）
        UI.followersPlayed = 0;
        // 新カードの仕組み（魔法を使うたび・場に出るたび・財宝など）もここで動くので、元の処理を先に呼ぶ
        const ruleOnCardPlayed = UI.game.onCardPlayed;
        UI.game.onCardPlayed = (player, card) => {
            if (ruleOnCardPlayed) ruleOnCardPlayed.call(UI.game, player, card);
            if (player === UI.me && card.type === TYPE.FOLLOWER) UI.followersPlayed++;
            if (player !== UI.me || card.type === TYPE.SPELL) showCutin(card, player !== UI.me);
        };
        // 自分の見た目（スリーブ・称号）。相手は対人戦ならサーバーから届いた値、CPU 戦なら既定
        if (typeof Cosmetics !== "undefined") {
            const eq = Cosmetics.equipped();
            UI.me.sleeve = UI.me.sleeve || eq.sleeve;
            UI.me.title = UI.me.title || Cosmetics.titleName();
            // リーダースキン: 自分は選んだもの、相手は対人戦ならサーバーの値、CPU ならクラスの既定
            UI.me.leaderSkin = UI.me.leaderSkin || Cosmetics.leaderFor(UI.me.deckClass);
            const oppDefault = (COSMETICS.find((c) => c.kind === "leader" && c.cls === UI.opp.deckClass) || {}).id || "";
            if (!UI.opp.leaderSkin) UI.opp.leaderSkin = oppDefault;
        }
        const nameHtml = (p) => `${esc(p.name)}${p.title ? `<small class="leader-title">${esc(p.title)}</small>` : ""}`;
        $("opp-name").innerHTML = nameHtml(UI.opp);
        $("my-name").innerHTML = nameHtml(UI.me);
        render();
    },
    render: () => render(),
    showResult: (isWin) => showResult(isWin),
    banner: (text, enemy) => banner(text, enemy),
    reveal: (viewer, cards) => reveal(viewer, cards),
    log: (msg) => addLog(msg),
};

// ===================================================================
// 描画
// ===================================================================
function render() {
    const { game, me, opp } = UI;
    if (!game) return;

    // 前回の位置を記録（破壊されたカードの演出に使う）
    const oldRects = new Map();
    document.querySelectorAll(".field .card").forEach((el) => {
        oldRects.set(Number(el.dataset.uid), { rect: el.getBoundingClientRect(), html: el.outerHTML });
    });
    const prevFieldUids = new Set(oldRects.keys());

    renderLeader(opp, "opp");
    renderLeader(me, "my");
    renderField(opp, $("opp-field"), false, prevFieldUids);
    renderField(me, $("my-field"), true, prevFieldUids);
    renderHand();
    renderOppHand();
    renderInfo(me, "my");
    renderInfo(opp, "opp");
    renderEndTurn();
    renderTargeting();
    $("turn-count").textContent = Math.max(1, me.turnCount);

    // ランクマッチ: 手番が替わったらバナー（ソロは SoloController が出す）
    const turnKey = game.phase === "play" ? `${game.current.id}-${game.current.turnCount}` : null;
    if (!(UI.ctrl instanceof SoloController) && turnKey && UI.lastTurnKey !== turnKey && !UI.ended) {
        banner(game.current === me ? "YOUR TURN" : "ENEMY TURN", game.current !== me);
    }
    UI.lastTurnKey = turnKey;

    // ランクマッチのマリガン
    if (UI.ctrl && UI.ctrl.needsMulligan && !UI.ended) {
        if (UI.ctrl.needsMulligan() && !UI.mulliganOpen && !UI.introPlaying) {
            openMulligan((cards) => UI.ctrl.mulligan(cards));
        } else if (game.phase === "play" && UI.mulliganOpen) {
            closeMulligan();
        } else if (game.phase === "mulligan" && me.mulliganDone) {
            $("mulligan-sub").textContent = "相手の入れ替えを待っています…"; $("mulligan-sub").classList.add("show");
        }
    }
    updateTimer();

    // 破壊・消滅したカードの演出
    const alive = new Set([...me.field, ...opp.field].map((c) => c.uid));
    oldRects.forEach((v, uid) => {
        if (alive.has(uid)) return;
        const holder = document.createElement("div");
        holder.innerHTML = v.html;
        const ghost = holder.firstElementChild;
        ghost.classList.remove("can-attack", "selected", "targetable", "enter");
        ghost.classList.add("dying");
        ghost.style.left = v.rect.left + "px";
        ghost.style.top = v.rect.top + "px";
        ghost.style.width = v.rect.width + "px";
        ghost.querySelectorAll(".card-action").forEach((b) => b.remove());
        $("fx-layer").appendChild(ghost);
        setTimeout(() => ghost.remove(), 600);
    });

    showDamageNumbers();
    // 固定表示中の詳細パネルを最新の状態に（攻撃力・体力・進化ボタン）
    if (UI.detailPinned && UI.pinnedCard && !UI.drag) showPinned();
}

function renderLeader(player, side) {
    $(`${side}-hp`).textContent = player.leader.hp;
    const el = $(`${side}-leader`);
    el.classList.toggle("low", player.leader.hp <= 10);
    const portrait = el.querySelector(".leader-portrait");
    const cls = player.deckClass || CLASS.NEUTRAL;
    const st = CLASS_STYLE[cls] || CLASS_STYLE[CLASS.NEUTRAL];
    portrait.style.setProperty("--art", `radial-gradient(circle at 50% 35%, hsl(${st.hue} ${st.sat}% 30%), hsl(${st.hue} ${st.sat}% 8%) 70%)`);
    // リーダースキンの画像（無ければ紋章の文字）。毎回作り直すとちらつくので、変わった時だけ
    const skin = player.leaderSkin || "";
    setLeaderFrame(el, cls, skin);
    // 飾り枠があるときは、枠の内側いっぱいに立ち絵（胸から上）を出す
    const art = el.querySelector(".lo-art");
    if (art && art.dataset.skin !== skin + "|" + cls) {
        art.dataset.skin = skin + "|" + cls;
        art.style.setProperty("--art", `radial-gradient(circle at 50% 35%, hsl(${st.hue} ${st.sat}% 30%), hsl(${st.hue} ${st.sat}% 8%) 75%)`);
        art.innerHTML = `<span class="lo-sigil">${player.portrait ? esc(player.portrait) : classLogoHtml(cls, st.sigil)}</span>`;
        // 立ち絵の透けた部分には、クラスの代表画像を暗めに敷く（単色のグラデーションだと浮いて見えるため）
        const ck = typeof CLASS_ART_FILES !== "undefined" && CLASS_ART_FILES[cls];
        const cv = ck && typeof ART_MANIFEST !== "undefined" && ART_MANIFEST.classes && ART_MANIFEST.classes[ck];
        if (skin && cv) art.style.setProperty("--art", `linear-gradient(rgba(6, 4, 12, 0.55), rgba(6, 4, 12, 0.7)), url("img/classes/${ck}${cv}") center 30% / cover`);
        if (skin) {
            const im = document.createElement("img");
            im.alt = "";
            im.draggable = false;
            im.dataset.skin = skin;
            im.onload = () => { art.classList.add("has-art"); placeLeaderArt(el); };
            im.onerror = () => im.remove();
            im.src = `img/leaders/${skin}.webp`;
            art.appendChild(im);
        }
    }
    placeLeaderArt(el);
    if (portrait.dataset.skin !== skin || !portrait.dataset.ready) {
        portrait.dataset.skin = skin;
        portrait.dataset.ready = "1";
        portrait.classList.remove("has-icon");
        portrait.innerHTML = `<span class="leader-sigil">${player.portrait ? esc(player.portrait) : classLogoHtml(cls, st.sigil)}</span>`;
        if (skin) {
            // 枠付きのアイコン（{id}_icon.webp）があればそれを、無ければ立ち絵の顔の部分を丸く切り抜いて使う
            const img = document.createElement("img");
            img.className = "leader-icon";
            img.alt = "";
            img.draggable = false;
            img.onload = () => portrait.classList.add("has-icon");
            img.onerror = () => {
                img.remove();
                if (typeof leaderImgHtml === "function") portrait.insertAdjacentHTML("beforeend", leaderImgHtml(skin, "leader-skin"));
            };
            img.src = `img/leaders/${skin}_icon.webp`;
            portrait.appendChild(img);
        }
    }
}

function cardEl(card, where) {
    const el = document.createElement("div");
    el.className = "card";
    el.dataset.uid = card.uid;
    const st = CLASS_STYLE[card.class] || CLASS_STYLE[CLASS.NEUTRAL];
    const isSpell = card.type === TYPE.SPELL;
    if (isSpell) el.classList.add("spell");
    if (typeof rarityClass === "function" && rarityClass(card)) el.classList.add(rarityClass(card));

    let gems = "";
    if (where === "hand") {
        const cost = Rules.costOf(UI.game, UI.me, card);
        gems += `<div class="gem cost${(typeof gemImg === "function" ? gemImg("cost", cost) : "")}">${(typeof gemNum === "function" ? gemNum("cost", cost) : cost)}</div>`;
    } else if (where === "peek") {
        gems += `<div class="gem cost${(typeof gemImg === "function" ? gemImg("cost", card.cost) : "")}">${(typeof gemNum === "function" ? gemNum("cost", card.cost) : card.cost)}</div>`;
    }
    if (!isSpell) {
        const base = CARD_MAP.get(card.id);
        const atk = where === "field" ? Rules.attackOf(UI.game, card) : card.attack;
        const atkCls = base && atk > base.attack ? "buffed" : base && atk < base.attack ? "damaged" : "";
        const hpCls = card.hp < card.maxHp ? "damaged" : base && card.hp > base.hp ? "buffed" : "";
        gems += `<div class="gem atk ${atkCls}${(typeof gemImg === "function" ? gemImg("atk", atk) : "")}">${(typeof gemNum === "function" ? gemNum("atk", atk) : atk)}</div><div class="gem hp ${hpCls}${(typeof gemImg === "function" ? gemImg("hp", card.hp) : "")}">${(typeof gemNum === "function" ? gemNum("hp", card.hp) : card.hp)}</div>`;
    }

    let badges = "";
    if (where === "field") {
        // キーワード（突進・疾走など）は文字で出さず、タップした時の詳細パネルで確認する（シャドバと同じ）
        const icons = effectIcons(card);
        if (card.statuses.some((s) => s.type === "CURSE")) icons.push(["☠", "呪い"]);
        if (card.statuses.some((s) => s.type === "SILENCE")) icons.push(["⊘", "能力を失っている"]);
        if (icons.length) badges += `<div class="icons">${icons.map(([i, t, k]) => k ? `<span class="icon kw-img" title="${t}"><img src="img/ui/kw_${k}.webp" alt="${t}"></span>` : `<span class="icon" title="${t}">${i}</span>`).join("")}</div>`;
    }

    let kf = "";
    if (where === "field") {
        const k = card.keywords;
        if (k.has(KEYWORD.STORM)) kf += `<div class="kf-layer storm"></div>`;
        else if (k.has(KEYWORD.RUSH)) kf += `<div class="kf-layer rush"></div>`;
        if (k.has(KEYWORD.AURA)) kf += `<div class="kf-layer aura"></div>`;
        if (k.has(KEYWORD.INTIMIDATE)) kf += `<div class="kf-layer intim"></div>`;
        if (k.has(KEYWORD.SHIELD)) kf += `<div class="kf-layer shield"></div>`;
    }
    el.innerHTML = `${kf}
        <div class="art" style="--art:${artOf(card)}">
            <div class="glyph">${esc(card.name[0])}</div>
            <div class="sigil">${typeof classLogoHtml === "function" ? classLogoHtml(card.class, st.sigil) : st.sigil}</div>
            ${typeof cardArtImg === "function" ? cardArtImg(card) : ""}
        </div>
        <div class="name">${esc(card.name)}</div>
        ${gems}${badges}`;
    return el;
}

// 場のカードの下に出す効果アイコン（シャドバのラストワード・交戦アイコンのようなもの）
function effectIcons(card) {
    const icons = [];
    if (card.onDestroy) icons.push(["✠", "ラストワード（破壊された時）", "lastword"]);
    if (card.onAttack || card.onAttackSuccess) icons.push(["⚔", "攻撃時"]);
    if (card.onKill || card.onAllyKill) icons.push(["✦", "撃破時"]);
    if (card.onTurnEnd || card.onTurnStart) icons.push(["☾", "ターン開始・終了時"]);
    if (card.onEnemyPlay || card.onAttacked || card.onAllyAttacked || card.onAllyDestroyed || card.onAllySacrificed ||
        card.rushAttackAura || card.wardAttackAura || card.enemyAttackAura || card.attackBonus || card.hpBonus || card.wardShieldAura || card.wardDamageReductionAura ||
        card.leaderDamageReduction || card.damageReduction || card.preventDestroy || card.noDamageWhenAttacking) {
        icons.push(["◎", "常時効果"]);
    }
    if (card.activate) icons.push(["◈", "起動"]);
    // シャドバと同じく、ドレイン・複数回攻撃はアイコンで示す（突進・疾走・守護は出さない）
    if (card.keywords && card.keywords.has(KEYWORD.DRAIN)) icons.push(["♥", "ドレイン", "drain"]);
    if (card.keywords && card.keywords.has(KEYWORD.BANE)) icons.push(["✝", "必殺", "bane"]);
    if (card.attacksPerTurn > 1) icons.push(["»", `1ターンに${card.attacksPerTurn}回攻撃できる`, "multi"]);
    // 新しい特質（道連れ・死にたがり・正義の心・守る意思）。説明文の書き出しで見分ける
    const d = card.desc || "";
    if (/^道連れ/.test(d)) icons.push(["⚖", "道連れ", "dragdown"]);
    if (/^死にたがり/.test(d)) icons.push(["☠", "死にたがり", "deathwish"]);
    if (/^正義の心/.test(d)) icons.push(["†", "正義の心", "justice"]);
    if (/^守る意思/.test(d)) icons.push(["⛨", "守る意思", "protect"]);
    return icons;
}

function hasAttackTarget(card) {
    if (!Rules.canAttack(card)) return false;
    if (Rules.canAttackLeader(UI.game, card)) return true;
    return UI.opp.field.some((d) => Rules.canAttackFollower(UI.game, card, d));
}

function renderField(player, box, mine, prevUids) {
    // 並びが変わった時（破壊・新しく出た時）に、残ったカードが今の位置からすべるように動かす
    const oldPos = new Map();
    box.querySelectorAll(":scope > .card").forEach((c) => oldPos.set(c.dataset.uid, c.getBoundingClientRect().left));
    box.innerHTML = "";
    const myTurn = UI.ctrl && UI.ctrl.canAct();
    for (const card of player.field) {
        const el = cardEl(card, "field");
        if (card.keywords.has(KEYWORD.WARD)) el.classList.add("ward");
        // 突進・疾走・オーラ・威圧はカードの周りの光の枠で示す（疾走が突進より優先）
        if (card.keywords.has(KEYWORD.STORM)) el.classList.add("kf-storm");
        else if (card.keywords.has(KEYWORD.RUSH)) el.classList.add("kf-rush");
        if (card.keywords.has(KEYWORD.AURA)) el.classList.add("kf-aura");
        if (card.keywords.has(KEYWORD.INTIMIDATE)) el.classList.add("kf-intim");
        if (card.keywords.has(KEYWORD.SHIELD)) el.classList.add("shield");
        if (Fx.isStunned(card)) el.classList.add("stunned");
        if (card.evolved) el.classList.add("evolved");
        if (card.superEvolved) el.classList.add("super-evolved");
        if (!prevUids.has(card.uid)) el.classList.add("enter");
        if (UI.adviceUid === card.uid) el.classList.add("advice");
        if (UI.flashUid === card.uid) el.classList.add("evolve-flash");

        if (mine && myTurn && !UI.targeting && hasAttackTarget(card)) {
            el.classList.add("can-attack");
            if (card.summonedThisTurn && card.keywords.has(KEYWORD.STORM)) el.classList.add("ready-storm");
        }
        if (mine && UI.selectedUid === card.uid && myTurn && !UI.targeting) {
            el.classList.add("selected");
            // 進化・超進化・起動のボタンは、シャドバと同じく画面左の詳細パネルに出す（showDetail）
        }
        box.appendChild(el);
    }
    if (oldPos.size) {
        box.querySelectorAll(":scope > .card").forEach((c) => {
            const was = oldPos.get(c.dataset.uid);
            if (was == null) return;
            const dx = was - c.getBoundingClientRect().left;
            if (Math.abs(dx) < 2) return;
            c.animate([{ translate: `${dx}px 0` }, { translate: "0 0" }], { duration: 320, easing: "cubic-bezier(.25,.8,.3,1)" });
        });
    }
}

function renderHand() {
    const box = $("hand");
    box.innerHTML = "";
    const hand = UI.me.hand;
    const n = hand.length;
    const canAct = UI.ctrl && UI.ctrl.canAct() && !UI.targeting;
    // カードの実際の幅（CSS の --hw）を測って、手札の枠に収まる間隔にする
    const probe = document.createElement("div");
    probe.style.cssText = "position:absolute;visibility:hidden;width:var(--hw)";
    box.appendChild(probe);
    const cardW = probe.offsetWidth || box.clientWidth / 6.2;
    probe.remove();
    // シャドバWBと同じく、手札は傾けずに横一列。収まらない時だけ重ねて詰める
    const spacing = Math.min(cardW * 1.04, (box.clientWidth - cardW) / Math.max(n - 1, 1));
    // 前回の表示から新しく増えたカード（ドロー）は、右端に山札の方からすべり込ませる
    const prev = UI.handSeen || new Set();
    const fresh = UI.handSeen ? hand.filter((c) => !prev.has(c.uid)).map((c) => c.uid) : [];
    UI.handSeen = new Set(hand.map((c) => c.uid));
    hand.forEach((card, i) => {
        const el = cardEl(card, "hand");
        if (fresh.includes(card.uid)) { el.classList.add("drawn"); el.style.animationDelay = `${fresh.indexOf(card.uid) * 0.12}s`; }
        // 左詰め（自分のリーダーのすぐ右から並べる）
        el.style.setProperty("--x", `${i * spacing + cardW / 2 - box.clientWidth / 2}px`);
        el.style.setProperty("--y", "0px");
        el.style.setProperty("--r", "0deg");
        el.style.zIndex = 10 + i;
        if (canAct && Rules.canPlay(UI.game, UI.me, card)) el.classList.add("playable");
        if (UI.adviceUid === card.uid) el.classList.add("advice");
        if (UI.drag && UI.drag.card === card && UI.drag.moved) el.classList.add("dragging");
        box.appendChild(el);
    });
}

function renderOppHand() {
    const box = $("opp-hand");
    box.innerHTML = "";
    for (let i = 0; i < UI.opp.hand.length; i++) {
        const b = document.createElement("div");
        b.className = "card-back";
        if (UI.opp.sleeve && typeof Cosmetics !== "undefined") {
            const sl = Cosmetics.sleeveStyle(UI.opp.sleeve);
            b.style.background = sl.background;
            b.dataset.mark = sl.mark;
        }
        box.appendChild(b);
    }
}

function evolveOpen(player) {
    const startTurn = player.isFirst ? EVOLVE_TURN.first : EVOLVE_TURN.second;
    return player.evolvePoints > 0 && !player.evolvedThisTurn && player.turnCount >= startTurn;
}

function superEvolveOpen(player) {
    const startTurn = player.isFirst ? SUPER_EVOLVE_TURN.first : SUPER_EVOLVE_TURN.second;
    return player.superEvolvePoints > 0 && !player.evolvedThisTurn && player.turnCount >= startTurn;
}

function renderInfo(player, side) {
    $(`${side}-deck`).textContent = player.deck.length;
    // 山札の絵は、その人のスリーブ
    const pile = $(`${side}-deck`).parentElement.querySelector(".deck-icon");
    if (pile) { const bg = sleeveBg(player); if (pile.dataset.bg !== bg) { pile.style.background = bg; pile.dataset.bg = bg; } }
    $(`${side}-grave`).textContent = player.graveyard.length;
    $(`${side}-pp`).textContent = `${player.pp}/${player.maxPp}`;
    const ep = $(`${side}-ep`);
    ep.innerHTML = `<span class="ep-label">EP</span>` +
        Array.from({ length: EVOLVE_POINTS }, (_, i) => `<span class="ep-orb ${i < player.evolvePoints ? "on" : ""}"></span>`).join("") +
        `<span class="ep-label sep">SEP</span>` +
        Array.from({ length: SUPER_EVOLVE_POINTS }, (_, i) => `<span class="ep-orb sep ${i < player.superEvolvePoints ? "on" : ""}"></span>`).join("");
    const mine = UI.game.current === player;
    ep.classList.toggle("active", mine && evolveOpen(player));
    ep.classList.toggle("super-active", mine && superEvolveOpen(player));
    renderCrests(player, side);
    const leaderEl = $(`${side}-leader`);
    const loPp = leaderEl && leaderEl.querySelector(".lo-pp");
    const loEp = leaderEl && leaderEl.querySelector(".lo-ep");
    // 枠の丸（シャドバと同じ）: 金＝進化ポイント、紫＝超進化ポイント。使えるターンは光る
    // 使えるターンになると翼が生えて光る（シャドバと同じ）。まだ使えない・使い切った時は暗い色
    const evoTurn = player.isFirst ? EVOLVE_TURN.first : EVOLVE_TURN.second;
    const supTurn = player.isFirst ? SUPER_EVOLVE_TURN.first : SUPER_EVOLVE_TURN.second;
    const evoReady = player.evolvePoints > 0 && player.turnCount >= evoTurn;
    const supReady = player.superEvolvePoints > 0 && player.turnCount >= supTurn;
    if (loPp) {
        loPp.innerHTML = epGems(player.evolvePoints, EVOLVE_POINTS, "EP");
        loPp.classList.toggle("ready", evoReady);
        loPp.classList.toggle("locked", !evoReady);
        loPp.classList.toggle("active", mine && evolveOpen(player));
        loPp.title = evoReady ? "進化できます" : `進化は${evoTurn}ターン目から`;
    }
    if (loEp) {
        loEp.innerHTML = epGems(player.superEvolvePoints, SUPER_EVOLVE_POINTS, "SEP");
        loEp.classList.toggle("ready", supReady);
        loEp.classList.toggle("locked", !supReady);
        loEp.classList.toggle("active", mine && superEvolveOpen(player));
        loEp.title = supReady ? "超進化できます" : `超進化は${supTurn}ターン目から`;
    }
    if (side === "my") {
        $("my-pp-orbs").innerHTML = Array.from({ length: MAX_PP }, (_, i) =>
            `<span class="pp-orb ${i < player.maxPp ? "max" : ""} ${i < player.pp ? "on" : ""}"></span>`).join("");
        renderExtraPp(player);
    }
}

// クレスト（リーダーに付いている効果）をリーダーの横に並べる
// 紋章の中の宝石：残っているポイントは白い宝石、使った分は黒い宝石
function epGems(left, max, label) {
    const total = Math.max(max, left);
    return `<span class="ep-gems" title="${label} 残り${left}">${Array.from({ length: total }, (_, i) => `<i class="${i < left ? "on" : ""}"></i>`).join("")}</span>`;
}

// リーダーの下に並べる印: クレスト（◈）と、場に置いた魔法（✦・新カード）
function leaderMarks(player) {
    const list = Rules.crestsOf(player).map((c) => ({ ...c, glyph: "◈" }));
    for (const a of player.amulets || []) list.push({ name: a.name, text: a.text || "", turns: a.cd > 0 ? a.cd : Infinity, glyph: "✦", amulet: true });
    return list;
}

function renderCrests(player, side) {
    const box = $(`${side}-crests`);
    if (!box) return;
    const list = leaderMarks(player);
    box.innerHTML = list.map((c, i) =>
        `<span class="crest${c.amulet ? " amulet" : ""}" data-i="${i}" title="${esc(c.name)}：${esc(c.text)}">${c.glyph}<span class="crest-tip"><b>${esc(c.name)}</b>${esc(c.text)}${c.turns !== Infinity ? `（残り${c.turns}ターン）` : ""}</span></span>`).join("");
}

// 後攻だけのエクストラPPボタン（5ターン目までに1回、6ターン目以降に1回）
function renderExtraPp(player) {
    const btn = $("extra-pp");
    if (!btn) return;
    const show = !player.isFirst;
    btn.classList.toggle("hidden", !show);
    if (!show) return;
    const used = (player.extraPp.early ? 1 : 0) + (player.extraPp.late ? 1 : 0);
    btn.querySelector(".xpp-count").textContent = `${2 - used}`;
    btn.disabled = !(UI.ctrl && UI.ctrl.canAct() && !UI.targeting && Rules.canUseExtraPp(UI.game, player));
    btn.classList.toggle("used-now", player.extraPp.usedThisTurn);
}

function renderEndTurn() {
    const btn = $("end-turn");
    const canAct = UI.ctrl && UI.ctrl.canAct() && !UI.targeting;
    btn.disabled = !canAct;
    const enemyTurn = UI.game.current !== UI.me;
    btn.querySelector(".end-turn-label").innerHTML = enemyTurn ? "ENEMY<br>TURN" : "ターン終了";
    btn.classList.toggle("enemy-turn", enemyTurn);
    const nothingLeft = canAct &&
        !UI.me.hand.some((c) => Rules.canPlay(UI.game, UI.me, c)) &&
        !UI.me.field.some((c) => hasAttackTarget(c));
    btn.classList.toggle("done", nothingLeft);
}

function renderTargeting() {
    const t = UI.targeting;
    $("target-hint").classList.toggle("hidden", !t);
    $("opp-leader").classList.toggle("targetable", !!t && t.keys.has("opp-leader"));
    $("my-leader").classList.toggle("targetable", !!t && t.keys.has("my-leader"));
    if (!t) return;
    $("target-hint-text").textContent = t.hint;
    document.querySelectorAll(".field .card").forEach((el) => {
        el.classList.toggle("targetable", t.keys.has(Number(el.dataset.uid)));
    });
}

// ダメージ・回復の数字を出す
function showDamageNumbers() {
    const { me, opp } = UI;
    const now = new Map();
    [...me.field, ...opp.field].forEach((c) => now.set(c.uid, c.hp));
    now.set("my-leader", me.leader.hp);
    now.set("opp-leader", opp.leader.hp);

    if (UI.snap) {
        now.forEach((hp, key) => {
            if (!UI.snap.has(key)) return;
            const diff = hp - UI.snap.get(key);
            if (diff === 0) return;
            const el = typeof key === "number"
                ? document.querySelector(`.field .card[data-uid="${key}"]`)
                : $(key).querySelector(".leader-frame");
            if (!el) return;
            floatNum(el, diff);
            if (typeof key === "string" && diff < 0) {
                const leader = $(key);
                leader.classList.remove("shake");
                void leader.offsetWidth;
                leader.classList.add("shake");
            }
        });
        // 破壊されたカードは最後の体力からのダメージを出す
        UI.snap.forEach((hp, key) => {
            if (typeof key !== "number" || now.has(key)) return;
            const r = UI.rects.get(key);
            if (r) floatNumAt(r.left + r.width / 2, r.top + r.height / 2, -Math.max(hp, 1));
        });
    }
    UI.snap = now;
    UI.rects = new Map();
    document.querySelectorAll(".field .card").forEach((el) => UI.rects.set(Number(el.dataset.uid), el.getBoundingClientRect()));
}

function floatNum(el, diff) {
    const r = el.getBoundingClientRect();
    floatNumAt(r.left + r.width / 2, r.top + r.height / 2, diff);
}

function floatNumAt(x, y, diff) {
    const n = document.createElement("div");
    n.className = `float-num ${diff < 0 ? "dmg" : "heal"}`;
    n.textContent = diff < 0 ? diff : `+${diff}`;
    n.style.left = x + "px";
    n.style.top = y + "px";
    $("fx-layer").appendChild(n);
    setTimeout(() => n.remove(), 1000);
}

// ===================================================================
// カード詳細
// ===================================================================
// キーワードの説明（詳細パネルのチップに添える）
const KW_HELP = {
    "必殺": "攻撃でダメージを与えた相手のカードを破壊する",
    "オーラ": "相手の効果の対象に選ばれない",
    "威圧": "相手のカードに攻撃されない",
    "突進": "出たターンからフォロワーを攻撃できる",
    "疾走": "出たターンからリーダーも攻撃できる",
    "守護": "相手はこれ以外のフォロワーやリーダーを攻撃できない",
    "ドレイン": "攻撃でダメージを与えた分、自分のリーダーを回復",
    "シールド": "1度だけ攻撃のダメージを受けない",
    "必殺": "ダメージを与えたフォロワーを破壊する",
    "潜伏": "攻撃するまで相手から選ばれない",
    "道連れ": "このクリーチャーが破壊された時、相手のクリーチャーを1体破壊する",
    "死にたがり": "場に出た時、相手のクリーチャー2体を破壊し、そのターンで消えるゴースト（疾走 2/2）を出す",
    "正義の心": "場に出た時、自分の守護を持つクリーチャー全体にシールドを付与する",
    "守る意思": "場に出た時、自分の場のクリーチャー全体の攻撃力+1・体力+3",
    "鎖状態": "行動不能。1ターン経過すると解除される",
};

// シャドバのように、タップしたカードの能力を画面左に出す
function showDetail(card) {
    const d = $("detail");
    const isSpell = card.type === TYPE.SPELL;
    const kws = card.keywords ? [...card.keywords] : [];
    const onField = UI.game && UI.me.field.concat(UI.opp.field).includes(card);
    const atk = isSpell ? "" : (onField ? Rules.attackOf(UI.game, card) : card.attack);
    const owner = onField ? (UI.me.field.includes(card) ? "me" : "opp") : (UI.me && UI.me.hand.includes(card) ? "me" : "");
    let img = "";
    try { const el = cardEl(card, "peek"); el.classList.add("d-cardimg"); img = el.outerHTML; } catch (e) { img = ""; }
    const st = [];
    if (card.evolved) st.push(card.superEvolved ? "超進化済み" : "進化済み");
    if (card.statuses && card.statuses.some((x) => x.type === "CURSE")) st.push("呪い");
    if (card.statuses && card.statuses.some((x) => x.type === "SILENCE")) st.push("能力なし");
    d.className = `detail ${owner ? "own-" + owner : ""}`;
    d.innerHTML = `
        <div class="d-top">
            <div class="d-pic">${img}</div>
            <div class="d-headtxt">
                <div class="d-name">${esc(card.name)}</div>
                <div class="d-sub">${typeof classLogoHtml === "function" ? classLogoHtml(card.class, "") : ""}${esc(card.class)} ・ ${isSpell ? "スペル" : "フォロワー"}${card.rarity && !card.isToken ? ` ・ ${esc(card.rarity)}` : ""}${card.isToken ? " ・ トークン" : ""}</div>
                <div class="d-stats"><span class="c">◆ ${card.cost}</span>${isSpell ? "" : `<span class="a">⚔ ${atk}</span><span class="h">❤ ${card.hp}${card.maxHp != null && card.hp !== card.maxHp ? `/${card.maxHp}` : ""}</span>`}</div>
                ${st.length ? `<div class="d-state">${st.map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : ""}
            </div>
        </div>
        ${kws.length ? `<div class="d-kw">${kws.map((k) => `<span title="${esc(KW_HELP[k] || "")}"><b>${esc(k)}</b>${KW_HELP[k] ? `<small>${esc(KW_HELP[k])}</small>` : ""}</span>`).join("")}</div>` : ""}
        <div class="d-text">${esc(card.desc || "（能力なし）")}</div>
        ${card.evolveDesc ? `<div class="d-evolve"><b>進化後</b>${esc(card.evolveDesc)}</div>` : ""}
        ${card.implemented === false ? `<div class="d-todo">※この効果は未実装です</div>` : ""}
        ${detailActions(card)}`;
    d.classList.toggle("has-actions", !!d.querySelector(".d-actions"));
    d.classList.remove("hidden");
}

// 選んだ自分のフォロワーの進化・超進化・起動ボタン（シャドバ：フォロワーをタップ→画面左のボタン）
function detailActions(card) {
    if (!UI.game || UI.ended || UI.targeting || !UI.me.field.includes(card)) return "";
    if (UI.game.current !== UI.me || !UI.ctrl || !UI.ctrl.canAct()) return "";
    const btns = [];
    if (Rules.canEvolve(UI.me, card)) btns.push(`<button class="card-action evolve" data-action="evolve" data-uid="${card.uid}" type="button">進化する</button>`);
    if (Rules.canSuperEvolve(UI.me, card)) btns.push(`<button class="card-action super" data-action="super" data-uid="${card.uid}" type="button">超進化する</button>`);
    if (card.activate) btns.push(`<button class="card-action activate" data-action="activate" data-uid="${card.uid}" type="button">起動</button>`);
    return btns.length ? `<div class="d-actions">${btns.join("")}</div>` : "";
}

function hideDetail() {
    if (UI.detailPinned) {
        // ホバーで別のカードを見ていた時は、タップで固定したカードに戻す
        if (UI.pinnedCard && $("detail").dataset.uid !== String(UI.pinnedCard.uid)) showPinned();
        else if (!UI.pinnedCard && $("detail").dataset.uid !== "leader") $("detail").classList.add("hidden");
        return;
    }
    $("detail").classList.add("hidden");
}

function showPinned() {
    showDetail(UI.pinnedCard);
    $("detail").dataset.uid = String(UI.pinnedCard.uid);
}

// リーダーエリア（クレスト）をタップした時：リーダーの状態と、付いている能力を左に出す
function showLeaderDetail(player) {
    const d = $("detail");
    const mine = player === UI.me;
    const list = leaderMarks(player);
    d.className = `detail own-${mine ? "me" : "opp"}`;
    d.innerHTML = `
        <div class="d-name">${esc(player.name)}</div>
        <div class="d-sub">${typeof classLogoHtml === "function" ? classLogoHtml(player.deckClass, "") : ""}${esc(player.deckClass || "")} ・ ${mine ? "あなた" : "相手"}のリーダー</div>
        <div class="d-stats"><span class="h">❤ ${player.leader.hp}/${player.leader.maxHp}</span><span class="c">EP ${player.evolvePoints}</span><span class="a" style="color:#d49bff">SEP ${player.superEvolvePoints}</span></div>
        <div class="d-sub" style="margin-top:4px">手札 ${player.hand.length}　デッキ ${player.deck.length}　墓地 ${player.graveyard.length}</div>
        <div class="d-text">${list.length ? list.map((c) => `<div class="d-crest"><b>${c.glyph} ${esc(c.name)}</b>${c.turns !== Infinity ? `<small>残り${c.turns}ターン</small>` : ""}<div>${esc(c.text)}</div></div>`).join("")
            : "クレスト・場に置いた魔法はありません"}</div>`;
    d.classList.remove("hidden");
    UI.detailPinned = true;
    UI.pinnedCard = null;
    d.dataset.uid = "leader";
}

// タップでカードの詳細を固定表示する（もう一度タップ or 何もない所で閉じる）
function pinDetail(card) {
    if (!card) return unpinDetail();
    UI.detailPinned = true;
    UI.pinnedCard = card;
    showPinned();
}

function unpinDetail() {
    UI.detailPinned = false;
    UI.pinnedCard = null;
    $("detail").dataset.uid = "";
    $("detail").classList.add("hidden");
}

function findCard(uid) {
    for (const p of [UI.me, UI.opp]) {
        for (const zone of [p.field, p.hand]) {
            const c = zone.find((x) => x.uid === uid);
            if (c) return c;
        }
    }
    return null;
}

// ===================================================================
// 対象選択・選択肢
// ===================================================================
function keyOf(obj) {
    if (obj === UI.opp.leader) return "opp-leader";
    if (obj === UI.me.leader) return "my-leader";
    return obj.uid;
}

function objOf(key) {
    if (key === "opp-leader") return UI.opp.leader;
    if (key === "my-leader") return UI.me.leader;
    return findCard(key);
}

function validTargets(spec, filter, self) {
    const f = filter || (() => true);
    switch (spec) {
        case TARGET.ALLY_FOLLOWER: return UI.me.field.filter(f);
        case TARGET.ALLY_FOLLOWER_OTHER: return UI.me.field.filter((c) => c !== self).filter(f);
        case TARGET.ENEMY_FOLLOWER: return UI.opp.field.filter(noAura).filter(f);
        case TARGET.ENEMY_ANY: return [...UI.opp.field.filter(noAura).filter(f), UI.opp.leader];
        default: return [];
    }
}
// オーラを持つ相手のカードは効果の対象に選べない
const noAura = (c) => !(c.keywords && c.keywords.has(KEYWORD.AURA));

function pickTarget(list, hint) {
    return new Promise((resolve) => {
        UI.targeting = { keys: new Set(list.map(keyOf)), resolve, hint };
        render();
    });
}

function endTargeting(result) {
    const t = UI.targeting;
    UI.targeting = null;
    render();
    if (t) t.resolve(result);
}

// モードの選択（シャドバと同じ形）: 左にカードを大きく、右に効果の札を縦に並べ、上に「モードを1つ選択してください。」
// 札を押すとそのモード、外側を押すとキャンセル
function modePicker(card, choices) {
    return new Promise((resolve) => {
        const text = (c) => (card.choiceText && card.choiceText[c])
            || (KW_HELP && KW_HELP[c] ? `自身に${c}を付与する。（${KW_HELP[c]}）` : c);
        const ov = document.createElement("div");
        ov.className = "mode-pick";
        ov.innerHTML = `
            <div class="mp-ask">モードを1つ選択してください。</div>
            <div class="mp-body">
                <div class="mp-card"></div>
                <div class="mp-list">${choices.map((c, i) => `<button type="button" class="mp-opt" data-i="${i}" style="--i:${i}"><span>${esc(text(c))}</span></button>`).join("")}</div>
            </div>
            <div class="mp-cancel">外側をタップしてキャンセル</div>`;
        const big = cardEl(card, "peek");
        big.classList.remove("playable", "selected");
        ov.querySelector(".mp-card").appendChild(big);
        ($("board") || document.body).appendChild(ov);
        const done = (v) => { ov.classList.add("out"); setTimeout(() => ov.remove(), 200); resolve(v); };
        ov.onclick = (e) => {
            const b = e.target.closest(".mp-opt");
            if (b) return done(choices[Number(b.dataset.i)]);
            if (!e.target.closest(".mp-card")) done(null);
        };
    });
}

function chooseModal(title, choices) {
    return new Promise((resolve) => {
        const box = $("modal-box");
        box.innerHTML = `<h3>${esc(title)}</h3><div class="choices">${choices.map((c, i) => `<button type="button" data-i="${i}">${esc(c)}</button>`).join("")}</div>
            <div style="margin-top:2vh"><button type="button" data-i="-1">キャンセル</button></div>`;
        $("modal").classList.remove("hidden");
        box.onclick = (e) => {
            const b = e.target.closest("button");
            if (!b) return;
            $("modal").classList.add("hidden");
            const i = Number(b.dataset.i);
            resolve(i < 0 ? null : choices[i]);
        };
    });
}

// 「相手の手札を見る」などの効果
function reveal(viewer, cards) {
    if (viewer !== UI.me || !cards.length) return;
    const box = $("modal-box");
    box.innerHTML = `<h3>カードを確認</h3><div class="peek-row"></div><button type="button">閉じる</button>`;
    const row = box.querySelector(".peek-row");
    cards.forEach((c) => row.appendChild(cardEl(c, "peek")));
    $("modal").classList.remove("hidden");
    box.onclick = (e) => {
        if (e.target.closest("button")) $("modal").classList.add("hidden");
    };
}

// ===================================================================
// 操作
// ===================================================================
async function beginPlay(card) {
    let choice;
    // 覚醒モードで両方使える時（新カード）は選ばせない
    if (card.choices && !(card.modeBoth && card.modeBoth(UI.me))) {
        choice = await modePicker(card, card.choices);
        if (choice == null) return;
    }
    let target, targets;
    const skipTarget = choice === "回復";
    if (card.target && !card.targetCount && !skipTarget) {
        const list = validTargets(card.target, card.targetFilter, null);
        if (list.length) {
            target = await pickTarget(list, `${card.name}：対象を選んでください`);
            if (target === undefined) return;
        }
    }
    // 「3体選び」のカード: 選べる数だけ1体ずつ選ぶ（途中でやめるとプレイしない）
    if (card.target && card.targetCount && !skipTarget) {
        targets = [];
        for (let i = 0; i < card.targetCount; i++) {
            const list = validTargets(card.target, card.targetFilter, null).filter((x) => !targets.includes(x));
            if (!list.length) break;
            const t = await pickTarget(list, `${card.name}：対象を選んでください（${i + 1}/${Math.min(card.targetCount, list.length + targets.length)}）`);
            if (t === undefined) return;
            targets.push(t);
        }
    }
    if (UI.ctrl.play(card, { target, targets, choice }) !== false) GothicSoundManager.playCard();
    afterAction();
}

async function beginEvolve(card) {
    let target;
    if (card.evolveTarget) {
        const list = validTargets(card.evolveTarget, card.evolveTargetFilter, card);
        if (list.length) {
            target = await pickTarget(list, `${card.name}：進化時の対象を選んでください`);
            if (target === undefined) return;
        }
    }
    UI.selectedUid = null;
    UI.flashUid = card.uid;
    GothicSoundManager.playEvolve();
    UI.ctrl.evolve(card, { target });
    afterAction();
    setTimeout(() => { UI.flashUid = null; }, 900);
}

async function beginSuperEvolve(card) {
    let target;
    // 超進化時に対象を選ぶカード（新カード）は超進化の対象、まだ進化していなければ進化時の対象
    const superSpec = card.superEvolveTarget || (!card.evolved && card.evolveTarget);
    if (superSpec) {
        const list = validTargets(superSpec, card.superEvolveTarget ? card.superEvolveTargetFilter : card.evolveTargetFilter, card);
        if (list.length) {
            target = await pickTarget(list, `${card.name}：${card.superEvolveTarget ? "超進化" : "進化"}時の対象を選んでください`);
            if (target === undefined) return;
        }
    }
    UI.selectedUid = null;
    UI.flashUid = card.uid;
    GothicSoundManager.playEvolve();
    showCutin({ ...card, name: `超進化 ${card.name}` }, false);
    if (UI.ctrl.superEvolve(card, { target }) !== false && typeof Missions !== "undefined") Missions.add("super_evolve");
    afterAction();
    setTimeout(() => { UI.flashUid = null; }, 1100);
}

function useExtraPp() {
    if (!UI.ctrl || !UI.ctrl.extraPp) return;
    if (UI.ctrl.extraPp() !== false) GothicSoundManager.playEvolve();
    afterAction();
}

async function doAttack(attacker, defender) {
    UI.selectedUid = null;
    await animateAttack(attacker, defender);
    GothicSoundManager.playAttack();
    UI.ctrl.attack(attacker, defender);
    afterAction();
}

function afterAction() {
    UI.adviceUid = null;
    if (!$("advice-panel").classList.contains("hidden")) showAdvice();
    render();
    checkEnd();
}

// ===== AIアドバイス（CPU戦だけ）=====
// 今の盤面から「おすすめの手」を文章で返す。CPU の思考（hard）と同じ考え方を自分側に当てはめる
function computeAdvice(game, me, opp) {
    const tips = [];
    let focus = null;
    if (game.phase !== "play" || game.current !== me) return { tips: ["相手のターンです。相手の動きを見て、次のターンの作戦を考えましょう。"], focus };

    const name = (c) => `「${c.name}」`;
    const faceAttackers = me.field.filter((c) => Rules.canAttackLeader(game, c));
    const facePower = faceAttackers.reduce((n, c) => n + Rules.attackOf(game, c), 0);
    if (facePower >= opp.leader.hp && faceAttackers.length) {
        tips.push(`リーサル（とどめ）です！ ${faceAttackers.map(name).join("・")} で相手リーダーを攻撃しましょう（合計 ${facePower} ダメージ）。`);
        return { tips, focus: faceAttackers[0] };
    }

    // カードを出す: 今の PP でできるだけ多く使える組み合わせ（コストの高い順に詰める）
    const playable = me.hand.filter((c) => Rules.canPlay(game, me, c))
        .sort((a, b) => Rules.costOf(game, me, b) - Rules.costOf(game, me, a));
    let pp = me.pp;
    const plan = [];
    for (const c of playable) {
        const cost = Rules.costOf(game, me, c);
        if (cost <= pp) {
            plan.push(c);
            pp -= cost;
        }
    }
    if (Rules.canUseExtraPp(game, me)) {
        const withExtra = me.hand.find((c) => Rules.costOf(game, me, c) === me.pp + 1);
        if (withExtra) tips.push(`エクストラPPを使うと ${name(withExtra)}（コスト${Rules.costOf(game, me, withExtra)}）を出せます。`);
    }
    if (plan.length) {
        tips.push(`${plan.map(name).join(" → ")} をプレイすると、PPを${me.pp - pp}使えて効率的です。`);
        focus = plan[0];
    } else if (me.hand.length) {
        tips.push("今出せるカードはありません。次のターンに備えましょう。");
    }

    // 超進化・進化
    const byAtk = (a, b) => Rules.attackOf(game, b) - Rules.attackOf(game, a);
    const sev = me.field.filter((c) => Rules.canSuperEvolve(me, c)).sort(byAtk)[0];
    const ev = me.field.filter((c) => Rules.canEvolve(me, c)).sort(byAtk)[0];
    if (sev) {
        tips.push(`${name(sev)} を超進化しましょう。自分のターン中は無敵で、相手のカードを倒すと相手リーダーにも1ダメージ入ります。`);
        focus = focus || sev;
    } else if (ev && (opp.field.length || ev.evolveTarget || opp.leader.hp <= 10)) {
        tips.push(`${name(ev)} を進化させると +2/+2 と突進で、相手のカードを倒しやすくなります。`);
        focus = focus || ev;
    }

    // 攻撃先
    const saved = UI.difficulty;
    UI.difficulty = "hard";
    const planned = new Map(); // 同じ相手を何体もで狙わないように、予定ダメージを数える
    me.field.filter((c) => Rules.canAttack(c)).sort(byAtk).forEach((atk) => {
        let t = cpuChooseAttack(game, atk, me, opp);
        if (t && !t.isLeader && (planned.get(t.uid) || 0) >= t.hp) {
            t = Rules.canAttackLeader(game, atk) ? opp.leader : null;
        }
        if (!t) return;
        if (!t.isLeader) planned.set(t.uid, (planned.get(t.uid) || 0) + Rules.attackOf(game, atk));
        tips.push(t.isLeader ? `${name(atk)} は相手リーダーを攻撃。` : `${name(atk)} で ${name(t)} を攻撃すると有利な交換になります。`);
        focus = focus || atk;
    });
    UI.difficulty = saved;

    if (Rules.hasWard(opp)) tips.push("相手の場に守護がいます。先に守護を倒さないとリーダーを攻撃できません。");
    if (!tips.length) tips.push("できることはありません。ターンを終了しましょう。");
    return { tips, focus };
}

function showAdvice() {
    if (!UI.game) return;
    const { tips, focus } = computeAdvice(UI.game, UI.me, UI.opp);
    $("advice-list").innerHTML = tips.map((t) => `<li>${esc(t)}</li>`).join("");
    $("advice-panel").classList.remove("hidden");
    UI.adviceUid = focus ? focus.uid : null;
}

async function animateAttack(attacker, defender) {
    const a = document.querySelector(`.field .card[data-uid="${attacker.uid}"]`);
    const d = defender.isLeader
        ? (defender === UI.opp.leader ? $("opp-leader") : $("my-leader")).querySelector(".leader-frame")
        : document.querySelector(`.field .card[data-uid="${defender.uid}"]`);
    if (!a || !d) return;
    const ra = a.getBoundingClientRect();
    const rd = d.getBoundingClientRect();
    const dx = (rd.left + rd.width / 2) - (ra.left + ra.width / 2);
    const dy = (rd.top + rd.height / 2) - (ra.top + ra.height / 2);
    a.style.zIndex = 30;
    a.animate([
        { transform: "none" },
        { transform: `translate(${dx * 0.75}px, ${dy * 0.75}px) scale(1.12)`, offset: 0.55 },
        { transform: "none" },
    ], { duration: 420, easing: "ease-in-out" });
    await sleep(240);
}

// ----- ポインター操作（ドラッグでプレイ・矢印で攻撃） -----
function boardPoint(e) {
    return { x: e.clientX, y: e.clientY };
}

function centerOf(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function onPointerDown(e) {
    if (UI.ended || e.button > 0) return;
    // タップ判定用（自分のターンでなくても、カードをタップすれば詳細が見られる）
    const tapEl = e.target.closest(".card");
    UI.tap = tapEl && !tapEl.closest("#drag-layer, #fx-layer, .modal, .cutin, #mulligan, .mulligan, #detail") && !e.target.closest(".card-action")
        ? { x: e.clientX, y: e.clientY, uid: Number(tapEl.dataset.uid) } : null;
    if (e.target.closest(".card-action, #end-turn, .modal, .target-hint")) return;
    if (UI.targeting) return; // 対象選択はクリックで処理
    // リーダーの上の EP / SEP からフォロワーへドラッグして進化（シャドバと同じ）
    // （EP/SEP の丸は pointer-events:none の重ね絵なので、位置で判定する）
    const evoBtn = [...document.querySelectorAll("#my-leader .lo-pp, #my-leader .lo-ep")].find((x) => {
        const r = x.getBoundingClientRect();
        return r.width && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    });
    if (evoBtn && UI.ctrl.canAct()) {
        const sup = evoBtn.classList.contains("lo-ep");
        if (sup ? superEvolveOpen(UI.me) : evolveOpen(UI.me)) {
            UI.drag = { kind: sup ? "super" : "evo", el: evoBtn, start: boardPoint(e), moved: false, card: null };
            e.preventDefault();
        }
        return;
    }
    const el = e.target.closest(".card");
    if (!el || !UI.ctrl.canAct()) return;
    const uid = Number(el.dataset.uid);

    if (el.parentElement.id === "hand") {
        const card = UI.me.hand.find((c) => c.uid === uid);
        if (card && Rules.canPlay(UI.game, UI.me, card)) {
            UI.drag = { kind: "play", card, el, start: boardPoint(e), moved: false };
        }
    } else if (el.parentElement.id === "my-field") {
        const card = UI.me.field.find((c) => c.uid === uid);
        if (!card) return;
        UI.drag = { kind: hasAttackTarget(card) ? "attack" : "click", card, el, start: boardPoint(e), moved: false };
    }
    if (UI.drag) e.preventDefault();
}

function onPointerMove(e) {
    const drag = UI.drag;
    if (!drag) return;
    const p = boardPoint(e);
    if (!drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > 8) {
        drag.moved = true;
        if (drag.kind === "play") {
            drag.ghost = cardEl(drag.card, "hand");
            $("drag-layer").appendChild(drag.ghost);
            drag.el.classList.add("dragging");
            unpinDetail();
        }
        if (drag.kind === "evo" || drag.kind === "super") {
            // 紋章の中の白い宝石を1つ持ち上げて、指（マウス）について動かす
            const gems = [...drag.el.querySelectorAll(".ep-gems i.on")];
            drag.gem = gems[gems.length - 1] || null;
            if (drag.gem) drag.gem.classList.add("lifted");
            drag.ghost = document.createElement("img");
            drag.ghost.className = `ep-ghost ${drag.kind}`;
            drag.ghost.src = "img/ui/pp_on.webp";
            drag.ghost.draggable = false;
            $("drag-layer").appendChild(drag.ghost);
            unpinDetail();
        }
    }
    if (!drag.moved) return;

    if (drag.kind === "play") {
        drag.ghost.style.left = p.x + "px";
        drag.ghost.style.top = p.y + "px";
        $("my-field").classList.toggle("drop-ok", p.y < window.innerHeight * 0.78);
    } else if (drag.kind === "evo" || drag.kind === "super") {
        if (drag.ghost) { drag.ghost.style.left = p.x + "px"; drag.ghost.style.top = p.y + "px"; }
        document.querySelectorAll(".target-hover").forEach((x) => x.classList.remove("target-hover"));
        const t = evolveTargetAt(p, drag.kind === "super");
        if (t) t.el.classList.add("target-hover");
    } else if (drag.kind === "attack") {
        drawArrow(centerOf(drag.el), p);
        document.querySelectorAll(".target-hover").forEach((x) => x.classList.remove("target-hover"));
        const t = attackTargetAt(p, drag.card);
        if (t) t.el.classList.add("target-hover");
    }
}

// 攻撃の矢印（少し弧を描く）
function drawArrow(from, to) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const bend = Math.min(80, len * 0.25);
    const cx = (from.x + to.x) / 2 - (dy / len) * bend;
    const cy = (from.y + to.y) / 2 + (dx / len) * bend * 0.3 - bend * 0.5;
    const path = $("arrow-path");
    path.setAttribute("d", `M${from.x},${from.y} Q${cx},${cy} ${to.x},${to.y}`);
    path.setAttribute("stroke-width", Math.max(6, window.innerHeight * 0.011));
}

function attackTargetAt(p, attacker) {
    const under = document.elementFromPoint(p.x, p.y);
    if (!under) return null;
    const leaderEl = under.closest("#opp-leader");
    if (leaderEl && Rules.canAttackLeader(UI.game, attacker)) return { el: leaderEl.querySelector(".leader-frame"), obj: UI.opp.leader };
    const cardEl = under.closest("#opp-field .card");
    if (cardEl) {
        const def = UI.opp.field.find((c) => c.uid === Number(cardEl.dataset.uid));
        if (def && Rules.canAttackFollower(UI.game, attacker, def)) return { el: cardEl, obj: def };
    }
    return null;
}

function evolveTargetAt(p, sup) {
    const under = document.elementFromPoint(p.x, p.y);
    const el = under && under.closest("#my-field .card");
    if (!el) return null;
    const card = UI.me.field.find((c) => c.uid === Number(el.dataset.uid));
    if (!card || !(sup ? Rules.canSuperEvolve(UI.me, card) : Rules.canEvolve(UI.me, card))) return null;
    return { el, card };
}

function cancelDrag() {
    const drag = UI.drag;
    if (!drag) return;
    UI.drag = null;
    $("arrow-path").setAttribute("d", "");
    $("my-field").classList.remove("drop-ok");
    document.querySelectorAll(".target-hover").forEach((x) => x.classList.remove("target-hover"));
    if (drag.ghost) drag.ghost.remove();
    if (drag.gem) drag.gem.classList.remove("lifted");
    drag.el.classList.remove("dragging");
    render();
}

function onPointerUp(e) {
    const tap = UI.tap;
    UI.tap = null;
    if (tap && !UI.targeting && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 10) {
        const card = findCard(tap.uid);
        if (card) {
            if (UI.detailPinned && UI.pinnedCard === card) unpinDetail();
            else pinDetail(card);
        }
    }
    const drag = UI.drag;
    if (!drag) return;
    UI.drag = null;
    const p = boardPoint(e);
    $("arrow-path").setAttribute("d", "");
    $("my-field").classList.remove("drop-ok");
    document.querySelectorAll(".target-hover").forEach((x) => x.classList.remove("target-hover"));
    if (drag.ghost) drag.ghost.remove();
    if (drag.gem) drag.gem.classList.remove("lifted");
    drag.el.classList.remove("dragging");

    if (drag.kind === "play") {
        if (drag.moved && p.y < window.innerHeight * 0.78) beginPlay(drag.card);
        else render();
        return;
    }
    if (drag.kind === "evo" || drag.kind === "super") {
        const t = drag.moved && evolveTargetAt(p, drag.kind === "super");
        if (t) (drag.kind === "super" ? beginSuperEvolve : beginEvolve)(t.card);
        else render();
        return;
    }
    if (drag.kind === "attack" && drag.moved) {
        const t = attackTargetAt(p, drag.card);
        if (t) doAttack(drag.card, t.obj);
        return;
    }
    // クリック: 選択の切り替え（進化ボタンを出す）
    UI.selectedUid = UI.selectedUid === drag.card.uid ? null : drag.card.uid;
    render();
}

function onClick(e) {
    // 進化・起動ボタン
    const action = e.target.closest(".card-action");
    if (action) {
        const uid = Number(action.dataset.uid || action.closest(".card").dataset.uid);
        const card = UI.me.field.find((c) => c.uid === uid);
        if (!card) return;
        if (action.dataset.action === "evolve") beginEvolve(card);
        if (action.dataset.action === "super") beginSuperEvolve(card);
        unpinDetail();
        if (action.dataset.action === "activate") {
            UI.selectedUid = null;
            UI.ctrl.activate(card, {});
            afterAction();
        }
        return;
    }
    // 対象選択中
    if (UI.targeting) {
        const leader = e.target.closest(".leader");
        const cardEl = e.target.closest(".field .card");
        let key = null;
        if (leader) key = leader.id === "opp-leader" ? "opp-leader" : "my-leader";
        else if (cardEl) key = Number(cardEl.dataset.uid);
        if (key != null && UI.targeting.keys.has(key)) endTargeting(objOf(key));
        return;
    }
    if (e.target.closest("#detail")) return; // 詳細パネルの中のタップでは閉じない
    // リーダーエリア（クレスト・リーダー）をタップしたら、リーダーの能力を左に出す
    const leaderEl = e.target.closest(".leader");
    if (leaderEl && !e.target.closest(".card")) {
        const pl = leaderEl.id === "my-leader" ? UI.me : UI.opp;
        if (UI.detailPinned && $("detail").dataset.uid === "leader" && UI.leaderShown === pl) { unpinDetail(); UI.leaderShown = null; }
        else { showLeaderDetail(pl); UI.leaderShown = pl; }
        return;
    }
    // 何もない所をクリックしたら詳細を閉じ、選択も解除
    if (!e.target.closest(".card") && UI.detailPinned) unpinDetail();
    if (!e.target.closest(".card") && UI.selectedUid != null) {
        UI.selectedUid = null;
        render();
    }
}

function onPointerOver(e) {
    if (UI.drag && UI.drag.moved) return;
    const el = e.target.closest(".card");
    if (!el || el.closest("#drag-layer, #fx-layer, .modal, #detail")) return;
    const card = findCard(Number(el.dataset.uid));
    if (card) { showDetail(card); $("detail").dataset.uid = String(card.uid); }
}

function onPointerOut(e) {
    const el = e.target.closest(".card");
    if (el && !el.contains(e.relatedTarget)) hideDetail();
}

// ===================================================================
// バナー・ログ・勝敗
// ===================================================================
// シャドバWBのターン開始演出：大きな「YOUR TURN / ENEMY TURN」と、その下に進化できるまでの残りターン
function evolveCountdownText(player) {
    if (!player) return "";
    const evoTurn = player.isFirst ? EVOLVE_TURN.first : EVOLVE_TURN.second;
    const supTurn = player.isFirst ? SUPER_EVOLVE_TURN.first : SUPER_EVOLVE_TURN.second;
    const t = Math.max(1, player.turnCount);
    if (t <= evoTurn) return `進化可能まで残り<b>${evoTurn - t}</b>ターン`;
    if (t <= supTurn) return `超進化可能まで残り<b>${supTurn - t}</b>ターン`;
    return "";
}

function banner(text, enemy = false) {
    const b = $("banner");
    $("banner-text").textContent = text;
    const turnBanner = /TURN$/.test(text) && UI.game;
    if ($("banner-sub")) $("banner-sub").innerHTML = turnBanner ? evolveCountdownText(enemy ? UI.opp : UI.me) : "";
    b.classList.toggle("enemy", enemy);
    b.classList.remove("hidden");
    b.style.animation = "none";
    void b.offsetWidth;
    b.style.animation = "";
    return sleep(1300).then(() => {
        b.classList.add("hidden");
        // 進化／超進化が今ターンから使えるようになった時は、大きく知らせる
        if (!turnBanner) return;
        const pl = enemy ? UI.opp : UI.me;
        const evoTurn = pl.isFirst ? EVOLVE_TURN.first : EVOLVE_TURN.second;
        const supTurn = pl.isFirst ? SUPER_EVOLVE_TURN.first : SUPER_EVOLVE_TURN.second;
        const t = pl.turnCount;
        if (t === supTurn && pl.superEvolvePoints > 0) return unlockSplash("超進化可能", "sup");
        if (t === evoTurn && pl.evolvePoints > 0) return unlockSplash("進化可能", "evo");
    });
}

function unlockSplash(text, kind) {
    const el = document.createElement("div");
    el.className = `unlock-splash ${kind}`;
    el.innerHTML = `<img src="img/ui/banner_${kind === "sup" ? "super" : "evolve"}_ok.webp" alt="${text}" draggable="false">`;
    ($("board") || document.body).appendChild(el);
    return sleep(1400).then(() => el.remove());
}

// バトルログ（シャドバのように「ターンごと・誰が何をしたか」で残す）
// entry: { who: "me" | "opp" | "sys", turn, kind, text, card, target }
function addLog(msg, meta) {
    const g = UI.game;
    const actor = meta && meta.player ? meta.player : null;
    const who = actor ? (actor === UI.me ? "me" : "opp") : (meta && meta.who) || "sys";
    // どのターンの出来事か（破壊などは「起きた時の手番」で分ける）
    const turnOwner = g && g.phase === "play" ? g.current : (meta && meta.kind === "mulligan" ? null : actor);
    const entry = {
        who,
        turn: turnOwner ? Math.max(1, turnOwner.turnCount) : 0,
        turnWho: turnOwner ? (turnOwner === UI.me ? "me" : "opp") : "sys",
        kind: (meta && meta.kind) || "info",
        text: msg,
        card: meta && meta.card ? logCardSnap(meta.card) : null,
        target: meta && meta.target ? (meta.target.isLeader ? { leader: true, mine: meta.target === UI.me?.leader } : logCardSnap(meta.target)) : null,
    };
    UI.allLogs.push(entry);
    if (meta && meta.card && (entry.kind === "play" || entry.kind === "evolve" || entry.kind === "super")) {
        const c = meta.card;
        const txt = entry.kind === "play" ? c.desc : (c.evolveDesc || "");
        try { effectNotice(c, txt, who); } catch (e) { /* 表示だけなので失敗しても続ける */ }
    }
    if (UI.allLogs.length > 300) UI.allLogs.shift();
    if (!$("log-panel").classList.contains("hidden")) renderLogPanel();
    // 画面左の小さな速報（直近だけ）
    UI.logs.push(logLine(entry));
    if (UI.logs.length > 5) UI.logs.shift();
    $("log").innerHTML = UI.logs.map((m) => `<div>${m}</div>`).join("");
}

// その時点のカードの姿を残す（後で破壊されても詳細を見られるように）
function logCardSnap(c) {
    if (!c || !c.name) return null;
    return {
        uid: c.uid, id: c.id, name: c.name, class: c.class, type: c.type, cost: c.cost,
        attack: c.attack, hp: c.hp, maxHp: c.maxHp, rarity: c.rarity, isToken: c.isToken,
        desc: c.desc, evolveDesc: c.evolveDesc, evolved: c.evolved, superEvolved: c.superEvolved,
        keywords: new Set(c.keywords ? [...c.keywords] : []), implemented: c.implemented,
    };
}

const LOG_VERB = { play: "プレイ", evolve: "進化", super: "超進化", attack: "攻撃", extrapp: "エクストラPP", "super-hit": "超進化の一撃", destroy: "破壊" };

function logTargetName(t) {
    if (!t) return "";
    if (t.leader) return t.mine ? "あなたのリーダー" : "相手リーダー";
    return t.name;
}

// 速報用の1行
function logLine(e) {
    const whoTxt = e.who === "me" ? "あなた" : e.who === "opp" ? "相手" : "";
    if (!e.card || !LOG_VERB[e.kind]) return esc(e.text);
    const tgt = e.target ? ` → ${esc(logTargetName(e.target))}` : "";
    return `<b class="lg-${e.who}">${whoTxt}</b> ${esc(LOG_VERB[e.kind])}：${esc(e.card.name)}${tgt}`;
}

function checkEnd() {
    const winner = Rules.winner(UI.game);
    if (!winner || UI.ended) return !!winner;
    if (!(UI.ctrl instanceof SoloController)) return true; // ランクマッチは MatchClient の onGameOver で表示
    showResult(winner === UI.me);
    return true;
}

function showResult(isWin) {
    if (UI.ended) return;
    UI.ended = true;
    clearInterval(UI.timerId);
    closeMulligan();
    $("modal").classList.add("hidden");
    if (UI.targeting) endTargeting(undefined);

    const conf = window.BATTLE_CONFIG || {};
    const data = conf.onResult
        ? conf.onResult(isWin, UI.game)
        : UI.mode === "2pick" || UI.mode === "2pick-cpu"
        ? handleTwoPickResult(isWin)
        : UI.mode === "stage"
        ? (isWin ? handleStageVictory() : handleStageDefeat())
        : UI.mode === "free"
            ? handleFreeResult(isWin)
            : (isWin ? handleBattleVictory() : handleBattleDefeat());
    // デイリーミッションの進み具合
    if (typeof Missions !== "undefined") {
        Missions.add("battle_play");
        if (isWin) Missions.add("battle_win");
        if (UI.mode === "rank" || UI.mode === "rank-cpu") Missions.add("rank_play");
        if (UI.mode === "2pick" || UI.mode === "2pick-cpu") Missions.add("twopick_play");
        if (isWin && (UI.mode === "rank" || UI.mode === "rank-cpu")) Missions.add("rank_win");
        Missions.add("cards_played", UI.me.stats.playedCount);
        Missions.add("followers", UI.followersPlayed || 0);
    }
    // バトルパスのポイント
    if (typeof BattlePass !== "undefined" && UI.mode !== "puzzle") {
        const type = UI.mode === "rank" || UI.mode === "rank-cpu" ? "rank"
            : UI.mode === "2pick" || UI.mode === "2pick-cpu" ? "twopick" : "free";
        const bp = BattlePass.add(`${type}_${isWin ? "win" : "lose"}`);
        data.bpText = `バトルパス +${bp.gained}pt（Lv.${bp.level}${bp.levelUp ? " レベルアップ！" : ""}）`;
    }

    // サーバーにも結果を送りたい場合は window.onBattleEnd を定義する
    if (typeof window.onBattleEnd === "function") window.onBattleEnd(isWin, UI.game, data);

    if (isWin) {
        GothicSoundManager.playGothicVictoryAnthem();
        setTimeout(() => {
            $("gothic-cross").classList.remove("hidden");
            setTimeout(() => {
                $("gothic-cross").classList.add("hidden");
                showResultModal(true, data);
            }, 2800);
        }, 700);
    } else {
        setTimeout(() => showResultModal(false, data), 900);
    }
}

// ランクマッチの戦績更新（localStorage の user）
// グループは対人戦（mode "rank"）の直近10試合の勝率で上がる。CPU 戦（"rank-cpu"）は数えない。
function updateRankGroup(user, isWin) {
    const pvp = UI.mode === "rank";
    if (pvp && typeof recordPvpResult === "function") return recordPvpResult(user, isWin);
    const group = typeof getGroupInfo === "function" ? getGroupInfo(user) : { name: "エメラルド", mpBonus: 100 };
    return { group, promoted: false, winRate: typeof getRecentWinRate === "function" ? getRecentWinRate(user) : 0 };
}

function groupText(user, result) {
    const wins = (user.recentPvp || []).filter(Boolean).length;
    const head = result.promoted ? `${result.group.name} に昇格！` : result.group.name;
    const tail = UI.mode === "rank" ? `直近10戦 ${wins}勝` : "CPU戦はグループに影響しません";
    return `${head}（${tail}）`;
}

function handleBattleVictory() {
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    const oldMp = user.mp || 0;
    const oldRank = typeof getRankInfo === "function" ? getRankInfo(oldMp) : { name: "Beginner 0" };

    user.totalBattles = (user.totalBattles || 0) + 1;
    user.wins = (user.wins || 0) + 1;
    user.winStreak = (user.winStreak || 0) + 1;
    if (!user.classWins) user.classWins = { noble: 0, monster: 0, ghost: 0, witch: 0, doll: 0, hunter: 0, pirate: 0 };
    user.classWins[UI.deckClassKey] = (user.classWins[UI.deckClassKey] || 0) + 1;

    // 獲得MPは「試合前のグループ」のボーナス
    const beforeGroup = typeof getGroupInfo === "function" ? getGroupInfo(user) : { mpBonus: 100 };
    const mpGain = beforeGroup.mpBonus || 100;
    const result = updateRankGroup(user, true);
    const coinGain = 150;
    const rp = typeof applyRankMp === "function" ? applyRankMp(user, mpGain, true) : (user.mp = oldMp + mpGain, { event: null, mpGain });
    user.coin = (user.coin || 0) + coinGain;
    localStorage.setItem("user", JSON.stringify(user));
    if (typeof isMasterRank === "function" && isMasterRank(user.mp) && typeof Cosmetics !== "undefined") Cosmetics.grant("title_master");

    const newRank = typeof getRankInfo === "function" ? getRankInfo(user.mp) : { name: "Beginner 0" };
    return {
        mpGain: rp.mpGain,
        promoEvent: rp.event,
        promo: rp.promo || null,
        coinGain,
        groupName: rp.event && rp.event !== "start" ? "" : beforeGroup.name,
        streakLabel: "グループ",
        streakText: groupText(user, result),
        winStreak: user.winStreak,
        groupMult: beforeGroup.mult || 1,
        promotedGroup: result.promoted ? result.group : null,
        isRankUp: oldRank.name !== newRank.name,
        newRankName: newRank.name,
    };
}

function handleBattleDefeat() {
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    const mpLoss = Math.min(30, user.mp || 0);
    user.totalBattles = (user.totalBattles || 0) + 1;
    user.losses = (user.losses || 0) + 1;
    user.winStreak = 0;
    const rp = typeof applyRankMp === "function" ? applyRankMp(user, -mpLoss, false) : (user.mp = Math.max(0, (user.mp || 0) - 30), { event: null, mpGain: -mpLoss });
    const result = updateRankGroup(user, false);
    localStorage.setItem("user", JSON.stringify(user));
    return {
        mpGain: rp.mpGain, promoEvent: rp.event, promo: rp.promo || null,
        coinGain: 0, groupName: result.group.name, isRankUp: false, newRankName: "",
        streakLabel: "グループ", streakText: groupText(user, result),
    };
}

// 2Pick: 勝敗を記録（MP は変わらない）
function handleTwoPickResult(isWin) {
    const run = typeof TwoPick !== "undefined" ? TwoPick.record(isWin) : null;
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    user.totalBattles = (user.totalBattles || 0) + 1;
    if (isWin) user.wins = (user.wins || 0) + 1; else user.losses = (user.losses || 0) + 1;
    localStorage.setItem("user", JSON.stringify(user));
    return {
        mpGain: 0, coinGain: 0, groupName: "", isRankUp: false, newRankName: "",
        streakLabel: "2Pick",
        streakText: run ? `${run.wins}勝 ${run.losses}敗${run.state === "done" ? "（終了）" : ""}` : "",
    };
}

// フリーマッチ: シャドバと同じく MP・連勝は変わらない（勝敗数とクラス勝利数だけ記録、勝てばコイン +50）
function handleFreeResult(isWin) {
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    user.totalBattles = (user.totalBattles || 0) + 1;
    if (isWin) {
        user.wins = (user.wins || 0) + 1;
        if (!user.classWins) user.classWins = { noble: 0, monster: 0, ghost: 0, witch: 0, doll: 0, hunter: 0, pirate: 0 };
        user.classWins[UI.deckClassKey] = (user.classWins[UI.deckClassKey] || 0) + 1;
        user.coin = (user.coin || 0) + 50;
    } else {
        user.losses = (user.losses || 0) + 1;
    }
    localStorage.setItem("user", JSON.stringify(user));
    return {
        mpGain: 0, coinGain: isWin ? 50 : 0, groupName: "", isRankUp: false, newRankName: "",
        streakLabel: "フリーマッチ", streakText: "MPは変動しません",
    };
}

// ステージ勝利: コイン +200、MP +100、クリア済みステージを更新（今の solo.html と同じ）
function handleStageVictory() {
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    const oldRank = typeof getRankInfo === "function" ? getRankInfo(user.mp || 0) : { name: "" };
    user.coin = (user.coin || 0) + 200;
    const rp = typeof applyRankMp === "function" ? applyRankMp(user, 100, true, { countsForPromo: false }) : (user.mp = (user.mp || 0) + 100, { event: null, mpGain: 100 });
    user.clearedStage = Math.max(typeof user.clearedStage === "number" ? user.clearedStage : 0, UI.stageId);
    localStorage.setItem("user", JSON.stringify(user));
    const newRank = typeof getRankInfo === "function" ? getRankInfo(user.mp) : { name: "" };
    return {
        mpGain: rp.mpGain, promoEvent: rp.event, promo: rp.promo || null, coinGain: 200, groupName: "",
        isRankUp: oldRank.name !== newRank.name, newRankName: newRank.name,
        streakLabel: "ステージ", streakText: `${UI.stage.name} クリア`,
    };
}

// ステージ敗北: ペナルティなし
function handleStageDefeat() {
    return {
        mpGain: 0, coinGain: 0, groupName: "", isRankUp: false, newRankName: "",
        streakLabel: "ステージ", streakText: "何度でも挑戦できます",
    };
}

function showResultModal(isWin, data) {
    const r = $("result");
    const stage = UI.mode === "stage";
    r.classList.toggle("lose", !isWin);
    $("result-title").textContent = isWin
        ? (data.isRankUp ? "RANK UP!" : stage ? "STAGE CLEAR!" : "VICTORY")
        : "DEFEAT";
    // 自分のリーダーの立ち絵（画像があるときだけ）
    let lead = $("result-leader");
    if (!lead) {
        lead = document.createElement("img");
        lead.id = "result-leader";
        lead.className = "result-leader";
        lead.alt = "";
        lead.onerror = () => lead.classList.add("hidden");
        lead.onload = () => lead.classList.remove("hidden");
        r.insertBefore(lead, r.firstChild);
    }
    // 勝利時の動く絵（img/leaders/{スキン}_win.webp）があれば、立ち絵の代わりにそれを1回再生する
    const skin = UI.me && UI.me.leaderSkin;
    const winKey = skin && `${skin}_win`;
    const hasWin = isWin && winKey && typeof ART_MANIFEST !== "undefined" && ART_MANIFEST.leaders && ART_MANIFEST.leaders[winKey];
    lead.classList.toggle("win-art", !!hasWin);
    if (hasWin) lead.src = `img/leaders/${winKey}${ART_MANIFEST.leaders[winKey]}`;
    else if (skin) lead.src = `img/leaders/${skin}.webp`;
    else lead.classList.add("hidden");
    // シャドバのように WIN の下へ「N連勝中」の帯（ランクマッチで2連勝以上のとき）
    let ribbon = $("result-streak");
    if (!ribbon) {
        ribbon = document.createElement("div");
        ribbon.id = "result-streak";
        ribbon.className = "result-streak";
        $("result-title").after(ribbon);
    }
    const streak = isWin ? Number(data.winStreak || 0) : 0;
    ribbon.textContent = streak >= 2 ? `${streak}連勝中` : "";
    ribbon.classList.toggle("hidden", streak < 2);
    $("result-sub").textContent = isWin
        ? (data.isRankUp ? "新たな高みへ到達しました" : stage ? "強敵を打ち破りました" : "栄光の凱旋")
        : "闇に呑まれた…";
    if (!isWin && UI.me.deckOut) $("result-sub").textContent = "山札が尽きました…";
    if (isWin && UI.opp.deckOut) $("result-sub").textContent = "相手の山札が尽きました";
    $("res-streak-label").textContent = data.streakLabel || "連勝";
    // 2Pick・パズルは開始時に自分の戻り先ボタン名を入れているので、そのままにする
    if (!(window.BATTLE_CONFIG || {}).backTo) $("btn-home").textContent = "ホームへ戻る";
    const mp = $("res-mp");
    mp.textContent = data.promoEvent === "continue" || data.promoEvent === "success"
        ? "昇格戦中（変動なし）"
        : data.mpGain >= 0
        ? `+${data.mpGain} MP${data.groupName ? ` (${data.groupName}${data.groupMult ? ` ×${Number(data.groupMult).toFixed(1)}` : ""})` : ""}`
        : `${data.mpGain} MP`;
    mp.classList.toggle("minus", data.mpGain < 0);
    $("res-coin").textContent = `+${data.coinGain}`;
    $("res-streak").textContent = data.streakText || (isWin ? `${data.winStreak} 連勝中` : "連勝リセット");
    let bpRow = $("res-bp-row");
    if (!bpRow) {
        bpRow = document.createElement("div");
        bpRow.className = "reward-row";
        bpRow.id = "res-bp-row";
        bpRow.innerHTML = `<span>バトルパス</span><span class="reward-val" id="res-bp"></span>`;
        $("res-streak").closest(".reward-row").after(bpRow);
    }
    bpRow.classList.toggle("hidden", !data.bpText);
    $("res-bp").textContent = (data.bpText || "").replace("バトルパス ", "");
    $("res-rank-row").classList.toggle("hidden", !data.isRankUp);
    $("res-rank").textContent = data.newRankName;
    renderPromoPanel(data);
    // シャドバWBのように、まず大きな「WIN / LOSE」を出してからリザルトを開く
    const promo = () => { if (isWin && data.promotedGroup) showGroupPromotion(data.promotedGroup); };
    const note = isWin && UI.opp.leader.hp > 0 ? "対戦相手がリタイアしました。" : (!isWin && UI.me.leader.hp > 0 && UI.me.deck.length > 0 ? "リタイアしました。" : "");
    const rankUp = () => {
        if (isWin && data.isRankUp && data.newRankName) showRankUp(data.newRankName, promo);
        else promo();
    };
    winSplash(isWin, note).then(() => {
        r.classList.remove("hidden");
        const ev = data.promoEvent;
        if (ev === "start") promoCutin("start").then(rankUp);
        else if (ev === "success") promoCutin("success").then(rankUp);
        else if (ev === "fail") promoCutin("fail").then(promo);
        else rankUp();
    });
}

// リザルトの「昇格戦」欄（今のランク → ●●● → 昇格先のランク、3戦中2勝で昇格）
function renderPromoPanel(data) {
    let el = $("res-promo");
    if (!el) {
        el = document.createElement("div");
        el.id = "res-promo";
        el.className = "res-promo";
        $("result").querySelector(".reward-grid").after(el);
    }
    const p = data.promo;
    if (!p || !data.promoEvent) { el.classList.add("hidden"); el.innerHTML = ""; return; }
    const results = p.results || [];
    const dots = [];
    for (let i = 0; i < PROMO_GAMES; i++) {
        const r = results[i];
        dots.push(`<i class="pr-dot ${r === true ? "win" : r === false ? "lose" : ""}${i === results.length - 1 && data.promoEvent !== "start" ? " now" : ""}">${r === true ? "WIN" : r === false ? "LOSE" : ""}</i>`);
    }
    const state = data.promoEvent === "success" ? `<b class="pr-state ok">昇格成功</b>`
        : data.promoEvent === "fail" ? `<b class="pr-state ng">昇格失敗</b>`
        : `<span class="pr-rule">${PROMO_GAMES}戦中${PROMO_WINS}勝で昇格</span>`;
    const icon = (name, size) => typeof rankIconHtml === "function" ? rankIconHtml(name, size) : "";
    el.innerHTML = `
        <div class="pr-head"><b class="pr-label">昇格戦</b><span class="pr-from">${esc(p.from)}</span>${state}</div>
        <div class="pr-track">
            <span class="pr-emb">${icon(p.from, 46)}</span>
            <span class="pr-arrow">›</span>${dots.join('<span class="pr-arrow">›</span>')}<span class="pr-arrow">›</span>
            <span class="pr-emb target">${icon(p.target, 54)}<small>${esc(p.target)}</small></span>
        </div>`;
    el.classList.remove("hidden");
}

// 画像があるものは画像で出す（img/ui/banner_promo_*.webp）。突破は画像が無いので文字で描く
const PROMO_BANNER = { start: "banner_promo_start", fail: "banner_promo_fail" };

// 「昇格戦突入」「昇格戦突破」「昇格戦失敗」の演出（炎と金の飾り枠。タップで早送り）
function promoCutin(kind) {
    const text = kind === "success" ? "昇格戦突破" : kind === "fail" ? "昇格失敗" : "昇格戦突入";
    const el = document.createElement("div");
    el.className = `promo-cutin ${kind}`;
    el.innerHTML = `
        <div class="pc-fire l"></div><div class="pc-fire r"></div>
        <div class="pc-glow"></div>
        ${PROMO_BANNER[kind] ? `<img class="pc-banner" src="img/ui/${PROMO_BANNER[kind]}.webp" alt="${text}" draggable="false">` : `
        <div class="pc-frame">
            <div class="pc-orn top"><i></i><b></b><i></i></div>
            <div class="pc-text">${text.split("").map((c, i) => `<span style="--i:${i}">${c}</span>`).join("")}</div>
            <div class="pc-orn bottom"><i></i><b></b><i></i></div>
        </div>`}
        <div class="pc-sparks">${Array.from({ length: 18 }, (_, i) => `<em style="--x:${Math.round(Math.random() * 100)}%;--d:${(Math.random() * 1.2).toFixed(2)}s;--s:${(0.6 + Math.random() * 0.9).toFixed(2)}"></em>`).join("")}</div>`;
    ($("result") || document.body).appendChild(el);
    if (kind !== "fail" && typeof GothicSoundManager !== "undefined" && GothicSoundManager.playGothicVictoryAnthem) {
        try { GothicSoundManager.playGothicVictoryAnthem(); } catch (e) { /* 音が鳴らなくても続ける */ }
    }
    return new Promise((resolve) => {
        let done = false;
        const close = () => {
            if (done) return;
            done = true;
            el.classList.add("out");
            setTimeout(() => { el.remove(); resolve(); }, 450);
        };
        el.onclick = close;
        setTimeout(close, kind === "fail" ? 2400 : 3000);
    });
}

function winSplash(isWin, note) {
    const el = document.createElement("div");
    el.className = `win-splash ${isWin ? "win" : "lose"}`;
    el.innerHTML = `${note ? `<p>${esc(note)}</p>` : ""}<img src="img/ui/banner_${isWin ? "win" : "lose"}.webp" alt="${isWin ? "WIN" : "LOSE"}" draggable="false">`;
    ($("board") || document.body).appendChild(el);
    return sleep(2200).then(() => { el.classList.add("out"); return sleep(350); }).then(() => el.remove());
}

// カードの能力が働いた時、画面左に「カード名＋効果」を出す（シャドバWB）
function effectNotice(card, text, who) {
    if (!card || !text || /^(特になし|なし|（能力なし）)/.test(text.trim())) return;
    let box = $("fx-notices");
    if (!box) {
        box = document.createElement("div");
        box.id = "fx-notices";
        box.className = "fx-notices";
        ($("board") || document.body).appendChild(box);
    }
    const n = document.createElement("div");
    n.className = `fx-notice ${who === "opp" ? "opp" : "me"}`;
    n.innerHTML = `<div class="fn-head"><span>${esc(card.name)}</span><i style="--art:${artOf(card)}">${typeof cardArtImg === "function" ? cardArtImg(card, "fn-img", false) : ""}</i></div><div class="fn-text">${esc(text)}</div>`;
    box.appendChild(n);
    while (box.children.length > 2) box.firstElementChild.remove();
    setTimeout(() => { n.classList.add("out"); setTimeout(() => n.remove(), 400); }, 3200);
}

// ランクアップの演出（img/bg/rankup.webp の金の枠の真ん中に新しいランクの紋章が降りてくる。タップで閉じる）
function showRankUp(rankName, onClose) {
    let el = $("rank-up");
    if (!el) {
        el = document.createElement("div");
        el.id = "rank-up";
        el.className = "rankup-fx";
        $("result").appendChild(el);
    }
    const icon = typeof rankIconHtml === "function" ? rankIconHtml(rankName, 260) : "";
    el.innerHTML = `
        <div class="ru-bg"></div>
        <div class="ru-burst"></div>
        <div class="ru-emblem">${icon}</div>
        <div class="ru-text"><div class="ru-title">RANK UP</div><div class="ru-name">${esc(rankName)}</div></div>
        <div class="gp-tap">タップで閉じる</div>`;
    el.classList.remove("hidden", "out");
    if (typeof GothicSoundManager !== "undefined" && GothicSoundManager.playGothicVictoryAnthem) {
        try { GothicSoundManager.playGothicVictoryAnthem(); } catch (e) { /* 音が鳴らなくても続ける */ }
    }
    let done = false;
    const close = () => {
        if (done) return;
        done = true;
        clearTimeout(el._t);
        el.classList.add("out");
        setTimeout(() => { el.classList.add("hidden"); if (onClose) onClose(); }, 400);
    };
    el.onclick = close;
    clearTimeout(el._t);
    el._t = setTimeout(close, 5000);
}

// グループ昇格の演出（結果画面の上に、金の枠と新しいグループの紋章を出す。タップで閉じる）
function showGroupPromotion(group) {
    let el = $("group-promo");
    if (!el) {
        el = document.createElement("div");
        el.id = "group-promo";
        el.className = "group-promo";
        $("result").appendChild(el);
    }
    const icon = typeof groupIconHtml === "function" ? groupIconHtml(group, 170) : group.icon;
    // 背景の一枚絵（img/bg/group_up.webp：「GROUP RANK UP」「グループ昇格」の文字と真ん中の輪）に、紋章とグループ名を重ねる
    el.innerHTML = `
        <div class="gp-stage" style="--gc:${group.color}">
            <div class="gp-bg"></div>
            <div class="gp-ring-glow"></div>
            <div class="gp-gem">${icon}</div>
            <div class="gp-sub"><b style="color:${group.color}">${esc(group.name)}</b><span>グループボーナス ×${Number(group.mult || 1).toFixed(1)}</span></div>
        </div>
        <div class="gp-tap">タップで閉じる</div>`;
    el.classList.remove("hidden", "out");
    if (typeof GothicSoundManager !== "undefined" && GothicSoundManager.playGothicVictoryAnthem) {
        try { GothicSoundManager.playGothicVictoryAnthem(); } catch (e) { /* 音が鳴らなくても続ける */ }
    }
    const close = () => {
        el.classList.add("out");
        setTimeout(() => el.classList.add("hidden"), 350);
    };
    el.onclick = close;
    clearTimeout(el._t);
    el._t = setTimeout(close, 4500);
}

// ===================================================================
// ソロ（CPU戦）
// ===================================================================
class SoloController {
    constructor(game, me, cpu) {
        this.game = game;
        this.me = me;
        this.cpu = cpu;
        this.busy = false;
    }

    canAct() {
        return !this.busy && !UI.ended && this.game.phase === "play" && !Rules.winner(this.game) && this.game.current === this.me;
    }

    surrender() {
        Rules.surrender(this.game, this.me);
        afterAction();
    }

    play(card, opts) {
        return this.canAct() && Rules.playCard(this.game, this.me, card, opts);
    }

    attack(attacker, defender) {
        return this.canAct() && Rules.attack(this.game, attacker, defender);
    }

    evolve(card, opts) {
        if (!this.canAct()) return false;
        const ok = Rules.evolve(this.game, this.me, card, opts);
        return ok;
    }

    superEvolve(card, opts) {
        if (!this.canAct()) return false;
        const ok = Rules.superEvolve(this.game, this.me, card, opts);
        return ok;
    }

    extraPp() {
        return this.canAct() && Rules.useExtraPp(this.game, this.me);
    }

    activate(card, opts) {
        return this.canAct() && Rules.activate(this.game, this.me, card, opts);
    }

    async endTurn() {
        if (!this.canAct()) return;
        this.busy = true;
        UI.selectedUid = null;
        Rules.endTurn(this.game, this.me);
        render();
        if (checkEnd()) return;
        await this.cpuTurn();
        if (checkEnd()) return;
        Rules.startTurn(this.game, this.me);
        render();
        if (checkEnd()) return; // 山札切れ
        await banner("YOUR TURN");
        this.busy = false;
        render();
    }

    async cpuTurn() {
        const { game, cpu } = this;
        Rules.startTurn(game, cpu);
        render();
        await banner("ENEMY TURN", true);
        await runCpu(game, cpu, this.me);
        if (Rules.winner(game)) return;
        Rules.endTurn(game, cpu);
        render();
        await sleep(300);
    }
}

// ----- CPU の思考 -----
// 相手の場のカードにしか効かないスペルを、相手の場が空の時に使わない
function cpuWastedSpell(card, enemy) {
    return card.type === TYPE.SPELL && !enemy.field.length &&
        /相手(カード|の場)/.test(card.desc || "") && !/リーダー|ドロー/.test(card.desc || "");
}
function cpuPickTarget(spec, filter, game, cpu, enemy, self) {
    const f0 = filter || (() => true); const f = (c) => !(c.keywords && c.keywords.has(KEYWORD.AURA) && enemy.field.includes(c)) && f0(c);
    const byThreat = (a, b) => Rules.attackOf(game, b) - Rules.attackOf(game, a);
    switch (spec) {
        case TARGET.ENEMY_FOLLOWER: return enemy.field.filter(f).sort(byThreat)[0];
        case TARGET.ENEMY_ANY: return enemy.field.filter(f).sort(byThreat)[0] || enemy.leader;
        case TARGET.ALLY_FOLLOWER: return cpu.field.filter(f).sort(byThreat)[0];
        case TARGET.ALLY_FOLLOWER_OTHER: return cpu.field.filter((c) => c !== self).filter(f).sort(byThreat)[0];
        default: return undefined;
    }
}

// 難易度: ステージ戦はステージの設定、それ以外は localStorage の aiDifficulty（"easy" / "normal" / "hard"）
function aiDifficulty() {
    return UI.difficulty || localStorage.getItem("aiDifficulty") || "normal";
}

// 攻撃先をランダムにする確率（easy 5割、normal 3割、hard なし）
function aiRandomRate() {
    return { easy: 0.5, normal: 0.3, hard: 0 }[aiDifficulty()] ?? 0.3;
}

function cpuChooseAttack(game, atk, cpu, enemy) {
    const power = Rules.attackOf(game, atk);
    // normal は3割くらいの確率で、狙いをランダムにする（hard は常に最善手）
    if (Math.random() < aiRandomRate()) {
        const options = [
            ...(Rules.canAttackLeader(game, atk) ? [enemy.leader] : []),
            ...enemy.field.filter((d) => Rules.canAttackFollower(game, atk, d)),
        ];
        if (options.length) return options[Math.floor(Math.random() * options.length)];
    }
    const leaderOk = Rules.canAttackLeader(game, atk);
    const foes = enemy.field.filter((d) => Rules.canAttackFollower(game, atk, d));

    // とどめを刺せるならリーダーへ
    if (leaderOk) {
        const total = cpu.field.filter((c) => Rules.canAttackLeader(game, c)).reduce((s, c) => s + Rules.attackOf(game, c), 0);
        if (total >= enemy.leader.hp) return enemy.leader;
    }
    // 倒せて生き残れる相手を優先
    const goodTrade = foes
        .filter((d) => power >= d.hp && (Rules.attackOf(game, d) < atk.hp || atk.noDamageWhenAttacking))
        .sort((a, b) => Rules.attackOf(game, b) - Rules.attackOf(game, a))[0];
    if (goodTrade) return goodTrade;
    if (leaderOk) return enemy.leader;
    // リーダーを狙えない（守護など）なら倒せる相手 → 一番脅威の相手
    const killable = foes.filter((d) => power >= d.hp).sort((a, b) => Rules.attackOf(game, b) - Rules.attackOf(game, a))[0];
    return killable || foes.sort((a, b) => Rules.attackOf(game, b) - Rules.attackOf(game, a))[0] || null;
}

async function runCpu(game, cpu, enemy) {
    // 後攻ならエクストラPP: PPが1足りずに出せないカードがある時に使う
    if (Rules.canUseExtraPp(game, cpu)) {
        const needOne = cpu.hand.some((c) => Rules.costOf(game, cpu, c) === cpu.pp + 1);
        if (needOne || (cpu.turnCount >= 8 && Math.random() < 0.5)) {
            Rules.useExtraPp(game, cpu);
        }
    }
    // カードを出す（コストの高い順）
    for (let i = 0; i < 10; i++) {
        if (Rules.winner(game)) return;
        // hard はコストの高い順、normal は手札の順に出す
        const playable = cpu.hand.filter((c) => Rules.canPlay(game, cpu, c) && !cpuWastedSpell(c, enemy));
        if (aiDifficulty() === "hard") playable.sort((a, b) => Rules.costOf(game, cpu, b) - Rules.costOf(game, cpu, a));
        if (!playable.length) break;
        const card = playable[0];
        const opts = {};
        if (card.choices && !card.cpuAutoChoice) opts.choice = card.choices.includes("破壊") ? (enemy.field.length ? "破壊" : "回復") : Fx.randomOf(card.choices);
        if (card.target && opts.choice !== "回復") opts.target = cpuPickTarget(card.target, card.targetFilter, game, cpu, enemy, null);

        Rules.playCard(game, cpu, card, opts); // onCardPlayed でカットインが出る
        GothicSoundManager.playCard();
        await sleep(350);
        render();
        await sleep(900);
    }

    // 超進化（使えるなら一番攻撃力の高いカード。easy は使わないこともある）
    const sev = cpu.field.filter((c) => Rules.canSuperEvolve(cpu, c)).sort((a, b) => b.attack - a.attack)[0];
    const superRate = { easy: 0.4, normal: 0.8, hard: 1 }[aiDifficulty()] ?? 0.8;
    if (sev && Math.random() < superRate && !Rules.winner(game)) {
        const target = sev.superEvolveTarget ? cpuPickTarget(sev.superEvolveTarget, sev.superEvolveTargetFilter, game, cpu, enemy, sev)
            : !sev.evolved && sev.evolveTarget ? cpuPickTarget(sev.evolveTarget, sev.evolveTargetFilter, game, cpu, enemy, sev) : undefined;
        UI.flashUid = sev.uid;
        Rules.superEvolve(game, cpu, sev, { target });
        render();
        UI.flashUid = null;
        await sleep(800);
    }

    // 進化（normal は6割の確率。相手リーダーの体力が10以下なら必ず）
    const ev = cpu.field.filter((c) => Rules.canEvolve(cpu, c)).sort((a, b) => b.attack - a.attack)[0];
    const evolveRate = { easy: 0.3, normal: 0.6, hard: 1 }[aiDifficulty()] ?? 0.6;
    const wantEvolve = Math.random() < evolveRate || enemy.leader.hp <= 10;
    if (ev && wantEvolve && !Rules.winner(game)) {
        const target = ev.evolveTarget ? cpuPickTarget(ev.evolveTarget, ev.evolveTargetFilter, game, cpu, enemy, ev) : undefined;
        UI.flashUid = ev.uid;
        Rules.evolve(game, cpu, ev, { target });
        render();
        UI.flashUid = null;
        await sleep(700);
    }

    // 攻撃
    for (const atk of [...cpu.field]) {
        let guard = 0;
        while (guard++ < 4 && !Rules.winner(game) && Fx.onField(cpu, atk) && Rules.canAttack(atk)) {
            const target = cpuChooseAttack(game, atk, cpu, enemy);
            if (!target) break;
            await animateAttack(atk, target);
            GothicSoundManager.playAttack();
            Rules.attack(game, atk, target);
            render();
            await sleep(480);
        }
    }
}

// ----- デッキ（サーバーから取得するまでの仮） -----
function buildDeck(cls) {
    const pool = CARD_DATABASE.filter((c) => !c.isToken && canAddToDeck(cls, c.id) && c.implemented !== false);
    const low = pool.filter((c) => c.cost <= 3);
    const mid = pool.filter((c) => c.cost >= 4 && c.cost <= 6);
    const high = pool.filter((c) => c.cost >= 7);
    return [
        ...Fx.pickRandom(low, 18),
        ...Fx.pickRandom(mid, 16),
        ...Fx.pickRandom(high, 6),
    ].map((c) => c.id);
}

const CLASS_KEY = {
    [CLASS.NOBLE]: "noble", [CLASS.MONSTER]: "monster", [CLASS.GHOST]: "ghost", [CLASS.WITCH]: "witch",
    [CLASS.PUPPET]: "doll", [CLASS.HUNTER]: "hunter", [CLASS.PIRATE]: "pirate",
};

// デッキ編成画面で保存したデッキを読む（userDecksList / activeDeckIndex）
// 戻り値: { name, cls, ids } / 読めない・40枚でない場合は { error }
function loadUserDeck() {
    const saved = localStorage.getItem("userDecksList");
    const activeIdx = parseInt(localStorage.getItem("activeDeckIndex") || "0", 10);
    if (!saved) return { error: "デッキが保存されていません" };

    let decks;
    try {
        decks = JSON.parse(saved);
    } catch (e) {
        return { error: "デッキの読み込みに失敗しました" };
    }
    let deck = decks[activeIdx];
    if (!deck || !deck.cards || deck.cards.length === 0) deck = decks.find((d) => d && d.cards && d.cards.length > 0);
    if (!deck) return { error: "デッキが保存されていません" };

    // 保存されているカードを cards.js のカードIDに変換（id があれば id、なければ名前で探す）
    const ids = [];
    const missing = [];
    for (const c of deck.cards) {
        const data = (c.id != null && CARD_MAP.get(Number(c.id))) || CARD_DATABASE.find((d) => d.name === c.name);
        const count = Number(c.count) || 1;
        if (!data) {
            missing.push(c.name);
            continue;
        }
        for (let i = 0; i < count; i++) ids.push(data.id);
    }
    if (missing.length) console.warn("cards.js に見つからないカード:", missing);

    // クラス: 無所属以外で最初に見つかったカードのクラス
    const first = ids.map((id) => CARD_MAP.get(id)).find((c) => c.class !== CLASS.NEUTRAL);
    const cls = first ? first.class : CLASS.NOBLE;
    const name = deck.name || `デッキ ${activeIdx + 1}`;

    if (ids.length !== 40) {
        return { error: `デッキ枚数が 40 枚ではありません（現在 ${ids.length} 枚${missing.length ? `、見つからないカード ${missing.length} 種` : ""}）` };
    }
    return { name, cls, ids };
}

// 自分のデッキを決める: BATTLE_CONFIG → ?class=（お試しのランダムデッキ）→ 保存デッキ の順
// 保存デッキが使えない場合は deck.html に戻して null を返す
function resolveMyDeck() {
    const params = new URLSearchParams(location.search);
    const classes = [CLASS.NOBLE, CLASS.MONSTER, CLASS.GHOST, CLASS.WITCH, CLASS.PUPPET, CLASS.HUNTER, CLASS.PIRATE];
    const conf = window.BATTLE_CONFIG || {};
    if (conf.deck) return { name: conf.deckName || "デッキ", cls: conf.deckClass || CLASS.NOBLE, ids: conf.deck };
    if (classes.includes(params.get("class"))) {
        const cls = params.get("class");
        return { name: `${cls}（お試し）`, cls, ids: buildDeck(cls) };
    }
    const deck = loadUserDeck();
    if (deck.error) {
        alert(`${deck.error}。デッキ編成画面に戻ります。`);
        location.href = "deck.html";
        return null;
    }
    return deck;
}

// パズル（詰めシャドバ）: 決められた盤面から、このターン中に相手リーダーを倒せばクリア
function startPuzzle(conf, myDeck, user) {
    const game = Rules.startMatch({
        seed: 12345,
        players: [
            { id: 1, name: user.username || "あなた", deck: myDeck.ids },
            { id: 2, name: conf.cpuName || "パズル", deck: conf.cpuDeck || buildDeck(conf.cpuClass || CLASS.NOBLE) },
        ],
        isCPU: [false, true],
        mulligan: false,
        reveal: (viewer, cards) => reveal(viewer, cards),
        log: (msg) => addLog(msg),
    });
    const [me, cpu] = game.players;
    me.deckClass = myDeck.cls;
    cpu.deckClass = conf.cpuClass || CLASS.NOBLE;
    conf.puzzle.setup(game, me, cpu);
    const ctrl = new SoloController(game, me, cpu);
    // ターン終了 = 失敗
    ctrl.endTurn = async function () {
        if (!this.canAct()) return;
        UI.ended = false;
        showResult(false);
    };
    BattleUI.attach(ctrl);
    addLog(`パズル「${conf.puzzle.title}」：${conf.puzzle.goal}`);
    $("advice-btn").classList.remove("hidden");
    render();
    banner("PUZZLE");
}

// CPU 戦を始める
// mode: "free"（battle.html）/ "stage"（solo.html）/ "rank-cpu"（ランクマッチの CPU 戦）
function startCpuBattle(mode, presetDeck) {
    UI.mode = mode;
    const params = new URLSearchParams(location.search);
    const classes = [CLASS.NOBLE, CLASS.MONSTER, CLASS.GHOST, CLASS.WITCH, CLASS.PUPPET, CLASS.HUNTER, CLASS.PIRATE];
    const conf = window.BATTLE_CONFIG || {};

    const myDeck = presetDeck || conf.myDeck || resolveMyDeck();
    if (!myDeck) return;
    if (conf.mode) UI.mode = conf.mode;
    $("deck-name").textContent = `デッキ: ${myDeck.name} (${myDeck.ids.length}枚)`;
    UI.deckClassKey = CLASS_KEY[myDeck.cls] || "noble";

    // 相手
    let cpuClass = classes.includes(params.get("cpu")) ? params.get("cpu") : classes[Math.floor(Math.random() * classes.length)];
    let cpuName = conf.cpuName || "CPU";
    if (conf.cpuClass) cpuClass = conf.cpuClass;
    let stage = null;
    if (mode === "stage") {
        UI.stageId = parseInt(localStorage.getItem("currentSoloStage") || "1", 10);
        stage = STAGE_CONFIGS[UI.stageId] || STAGE_CONFIGS[1];
        if (!STAGE_CONFIGS[UI.stageId]) UI.stageId = 1;
        UI.stage = stage;
        UI.difficulty = stage.difficulty;
        cpuClass = stage.cpuClass;
        cpuName = stage.opponent;
    }

    const user = JSON.parse(localStorage.getItem("user") || "{}");
    if (conf.puzzle) return startPuzzle(conf, myDeck, user);
    const game = Rules.startSolo({
        mulligan: true,
        me: { id: 1, name: conf.myName || user.username || "あなた", deck: myDeck.ids },
        cpu: { id: 2, name: cpuName, deck: conf.cpuDeck || buildDeck(cpuClass) },
        reveal: (viewer, cards) => reveal(viewer, cards),
        log: (msg) => addLog(msg),
    });
    const me = game.players.find((p) => p.id === 1);
    const cpu = game.players.find((p) => p.id === 2);
    me.deckClass = myDeck.cls;
    cpu.deckClass = cpuClass;
    if (stage) {
        cpu.leader.hp = cpu.leader.maxHp = stage.aiHp;
        cpu.portrait = stage.emblem;
    }

    const ctrl = new SoloController(game, me, cpu);
    BattleUI.attach(ctrl);
    if (conf.setup) conf.setup(game, me, cpu);
    $("advice-btn").classList.toggle("hidden", mode === "rank-cpu");
    addLog(stage ? `${stage.name}（${stage.opponent}）との戦闘開始！` : "バトルが開始しました");

    (async () => {
        ctrl.busy = true;
        render();
        await playMatchIntro();
        // マリガン: 自分は選んで入れ替え、CPU はコスト5以上を入れ替える
        const swap = await new Promise((resolve) => openMulligan(resolve));
        closeMulligan();
        Rules.mulligan(game, me, swap);
        Rules.mulligan(game, cpu, cpu.hand.filter((c) => c.cost >= 5));
        render();
        if (game.current === cpu) {
            await banner("ENEMY TURN", true);
            await runCpu(game, cpu, me);
            if (checkEnd()) return;
            Rules.endTurn(game, cpu);
            Rules.startTurn(game, me);
            render();
            if (checkEnd()) return;
            await banner("YOUR TURN");
        } else {
            await banner("YOUR TURN");
        }
        ctrl.busy = false;
        render();
    })();
}

// ソロのステージ選択（クリア済みの次のステージまで選べる）
function chooseStage() {
    return new Promise((resolve) => {
        const user = JSON.parse(localStorage.getItem("user") || "{}");
        const cleared = typeof user.clearedStage === "number" ? user.clearedStage : 0;
        const diff = { easy: "やさしい", normal: "ふつう", hard: "むずかしい" };
        const rows = Object.entries(STAGE_CONFIGS).map(([id, st]) => {
            const n = Number(id);
            const locked = n > cleared + 1;
            return `<button type="button" class="stage-row ${n <= cleared ? "cleared" : ""}" data-id="${n}" ${locked ? "disabled" : ""}>
                <span class="st-emblem">${locked ? "🔒" : st.emblem}</span>
                <span><span class="st-name">${st.name}</span><br><span class="st-opp">${locked ? "？？？" : esc(st.opponent)}</span></span>
                <span class="st-meta">${st.cpuClass} ・ ${diff[st.difficulty]}<br>相手の体力 ${st.aiHp}</span>
            </button>`;
        }).join("");
        const box = $("modal-box");
        box.innerHTML = `<h3>SOLO ─ ステージを選ぶ</h3><div class="stage-list">${rows}</div>
            <button type="button" id="stage-back">ホームへ戻る</button>`;
        $("modal").classList.remove("hidden");
        box.onclick = (e) => {
            if (e.target.closest("#stage-back")) { location.href = "home.html"; return; }
            const row = e.target.closest(".stage-row");
            if (!row || row.disabled) return;
            localStorage.setItem("currentSoloStage", row.dataset.id);
            $("modal").classList.add("hidden");
            box.onclick = null;
            resolve(Number(row.dataset.id));
        };
    });
}

// ===================================================================
// マリガン・カットイン・メニュー・制限時間
// ===================================================================
// onDone(入れ替えるカードの配列) を呼ぶ
// マッチング待ちの画面
function showMatchWait(deck, user, label, onCancel, onCpu) {
    hideMatchWait();
    const skin = typeof Cosmetics !== "undefined" ? Cosmetics.leaderFor(deck.cls) : "";
    const rank = typeof getRankInfo === "function" ? getRankInfo(user.mp || 0) : null;
    const group = typeof getGroupInfo === "function" ? getGroupInfo(user) : null;
    const stageBg = getComputedStyle($("board") || document.body).backgroundImage;
    const el = document.createElement("div");
    el.id = "match-wait";
    el.className = "match-wait";
    if (stageBg && stageBg !== "none") el.style.setProperty("--mw-bg", stageBg);
    el.innerHTML = `
        <div class="mw-inner">
            <div class="mw-panel">
                <div class="mw-art">${skin ? `<img src="img/leaders/${skin}.webp" alt="" draggable="false" onerror="this.remove()">` : ""}</div>
                <div class="mw-head">${esc(label)}</div>
                <div class="mw-deck">${typeof classLogoHtml === "function" ? classLogoHtml(deck.cls, "") : ""}<span>${esc(deck.name)}</span></div>
                <div class="mw-rank">${rank && typeof rankIconHtml === "function" ? rankIconHtml(rank.name, 150, "") : ""}
                    <b>${rank ? esc(rank.name) : ""}</b>
                    <span class="mw-mp">MP <em>${Number(user.mp || 0).toLocaleString()}</em></span>
                    ${group && typeof groupIconHtml === "function" ? `<span class="mw-group">${groupIconHtml(group, 46)}<i>グループ<br>${esc(group.name)}</i></span>` : ""}</div>
                <div class="mw-btnwrap">
                    <div class="mw-ring"></div><div class="mw-ring r2"></div>
                    <div class="mw-plate">マッチング中</div>
                    <button type="button" class="mw-cancel" id="match-cancel"><img src="img/ui/btn_cancel_round.webp" alt="キャンセル" draggable="false"></button>
                </div>
                <button type="button" class="mw-cpu" id="match-cpu">CPU と対戦する</button>
                <div class="mw-dots">対戦相手を探しています<span>.</span><span>.</span><span>.</span></div>
            </div>
        </div>`;
    ($("board") || document.body).appendChild(el);
    el.querySelector("#match-cancel").onclick = onCancel;
    el.querySelector("#match-cpu").onclick = onCpu;
}
function hideMatchWait() {
    const el = $("match-wait");
    if (el) el.remove();
}

// ===================================================================
// 対戦開始の演出（シャドバWB）
//  マッチングしました → 魔法陣のワープ → 左右にリーダーが並ぶ VS → 2枚のカードがめくれて先攻/後攻 → 盤面へ
//  画面のどこかをタップすると飛ばせる
// ===================================================================
function playMatchIntro(opts = {}) {
    const me = UI.me, opp = UI.opp;
    if (!me || !opp) return Promise.resolve();
    UI.introPlaying = true;
    const meFirst = UI.game.players[0] === me;
    let user = {};
    try { user = JSON.parse(localStorage.getItem("user") || "{}"); } catch (e) { /* なし */ }
    // ランクとグループの紋章（自分は手元の値、対人戦の相手はサーバーから届いた値。CPU は出さない）
    // ランク・グループ・MP の欄（見出し付き）。相手側は並びを逆に
    const stats = (mp, group, mine) => {
        if (mp == null || typeof getRankInfo !== "function") return "";
        const rank = getRankInfo(mp).name;
        const cells = [
            `<span class="mi-st"><small>ランク</small>${typeof rankIconHtml === "function" ? rankIconHtml(rank, 64, "") : ""}</span>`,
            `<span class="mi-st"><small>グループ</small>${group && typeof groupIconHtml === "function" ? groupIconHtml(getGroupInfo(group), 64) : ""}</span>`,
            `<span class="mi-st mp"><small>MP</small><b>${Number(mp).toLocaleString()}</b></span>`,
        ];
        return (mine ? cells : cells.reverse()).join("");
    };
    const TITLE_IMG = { "2Pick王者": "img/ui/title_2pick.webp" };
    const side = (p, mine) => {
        const skin = p.leaderSkin || "";
        const skinItem = typeof Cosmetics !== "undefined" && skin ? Cosmetics.get(skin) : null;
        const leaderName = skinItem ? skinItem.name.split(/\s+/).pop() : "";
        const turn = (p === me) === meFirst ? "先攻" : "後攻";
        // アイコン：自分はプロフィールで選んだもの、対人戦の相手は相手が選んだもの、CPU はそのリーダーの丸アイコン
        const iconImg = (id) => id ? `<img src="img/leaders/${id}_icon.webp" alt="" draggable="false" onerror="this.remove()">` : "";
        const icon = iconImg(mine ? (typeof Cosmetics !== "undefined" && Cosmetics.emblemId ? Cosmetics.emblemId() : skin) : (p.isCPU ? skin : (p.emblem || skin)))
            || `<span class="mi-emb-def">${typeof classLogoHtml === "function" ? classLogoHtml(p.deckClass, "✦") : "✦"}</span>`;
        const st = mine ? stats(user.mp, user.group || (typeof GROUP_TABLE !== "undefined" ? GROUP_TABLE[0].name : ""), true)
            : (!p.isCPU ? stats(p.mp, p.group, false) : "");
        const plate = p.title ? (TITLE_IMG[p.title] ? `<img class="mi-title-img" src="${TITLE_IMG[p.title]}" alt="${esc(p.title)}">` : `<span class="mi-title">${esc(p.title)}</span>`) : "";
        return `<div class="mi-side ${mine ? "left" : "right"}">
            <div class="mi-art">${skin ? `<img src="img/leaders/${skin}.webp" alt="" draggable="false" onerror="this.remove()">` : ""}</div>
            <div class="mi-cls">${typeof classLogoHtml === "function" ? classLogoHtml(p.deckClass, "") : ""}<span class="mi-cls-txt"><span>${esc(p.deckClass || "")}</span>${leaderName ? `<small>${esc(leaderName)}</small>` : ""}</span><b class="mi-turn img"><img src="img/ui/badge_${turn === "先攻" ? "first" : "second"}.webp" alt="${turn}" draggable="false"></b></div>
            <div class="mi-bar2">
                <span class="mi-icon">${icon}</span>
                <div class="mi-info">
                    <div class="mi-nm">${esc(p.name || "")}</div>
                    <div class="mi-row">${plate}<span class="mi-stats">${st}</span></div>
                </div>
            </div>
        </div>`;
    };
    const back = (p) => `<div class="mi-card ${p === me ? "l" : "r"}"><div class="mi-cback" style="background:${sleeveBg(p)}"></div><div class="mi-cface img"><img src="img/ui/card_${(p === me) === meFirst ? "first" : "second"}.webp" alt="" draggable="false"></div></div>`;
    const el = document.createElement("div");
    el.className = "match-intro";
    el.innerHTML = `
        <div class="mi-found"><div class="mi-found-glow"></div><img src="img/ui/banner_matched.webp" alt="マッチングしました" draggable="false"></div>
        <div class="mi-warp"><div class="mi-circle"><i></i><i></i><i></i></div></div>
        <div class="mi-vs">${side(me, true)}${side(opp, false)}<div class="mi-beam"></div><div class="mi-vs-text">VS</div>${back(me)}${back(opp)}</div>
        <div class="mi-flash"></div>`;
    // VS の背景はステージの絵（左は青、右は赤みがかる）
    const stageBg = getComputedStyle($("board") || document.body).backgroundImage;
    if (stageBg && stageBg !== "none") el.style.setProperty("--mi-stage", stageBg);
    ($("board") || document.body).appendChild(el);
    const wait = $("match-wait");
    if (wait) wait.classList.add("found"); // 待ち画面をぼかして、その上に「マッチングしました」
    return new Promise((resolve) => {
        let done = false;
        const timers = [];
        let at = (ms, fn) => timers.push(setTimeout(fn, ms));
        const finish = () => {
            if (done) return;
            done = true;
            timers.forEach(clearTimeout);
            el.classList.add("out");
            // リーダーに光が降りてくる
            document.querySelectorAll(".leader").forEach((l) => { l.classList.remove("mi-arrive"); void l.offsetWidth; l.classList.add("mi-arrive"); });
            setTimeout(() => { el.remove(); hideMatchWait(); UI.introPlaying = false; resolve(); }, 450);
        };
        el.addEventListener("pointerdown", finish);
        // ランダムマッチ画面で「マッチングしました」を見せてから来た時は、ワープから
        const t0 = opts.skipFound ? -1300 : 0;
        if (!opts.skipFound) at(0, () => el.classList.add("p-found"));
        const _at = at;
        at = (ms, fn) => _at(Math.max(0, ms + t0), fn);
        at(1300, () => { el.classList.add("p-warp"); hideMatchWait(); });
        at(2200, () => el.classList.add("p-vs"));
        at(3300, () => el.classList.add("p-cards"));
        at(3800, () => el.classList.add("p-flip"));
        at(5100, () => el.classList.add("p-labels"));
        at(6400, finish);
    });
}

function openMulligan(onDone) {
    UI.mulliganOpen = true;
    const root = $("mulligan");
    const hand = UI.me.hand.slice();
    const n = hand.length;
    const slots = (id) => Array.from({ length: n }, (_, i) => `<div class="mg-slot" data-col="${i}"></div>`).join("");
    root.innerHTML = `
        <div class="mg-wrap">
            <div class="mg-row change"><div class="mg-label">CHANGE</div><div class="mg-slots" id="mg-change">${slots()}</div></div>
            <div class="mulligan-sub" id="mulligan-sub">交換したいカードを上の枠に移動させてください。</div>
            <div class="mg-row keep"><div class="mg-slots" id="mg-keep">${slots()}</div><div class="mg-label">KEEP</div></div>
        </div>
        <div class="mg-side">
            <div class="mg-box mg-img" id="mg-opp"><img src="img/ui/mg_wait.webp" alt="対戦相手が選択しています。" draggable="false"></div>
            <button type="button" id="mulligan-ok" class="mg-ok mg-img"><img src="img/ui/mg_ok.webp" alt="決定" draggable="false"></button>
            <div class="mg-box mg-turn mg-img"><img src="img/ui/mg_${UI.me.isFirst ? "first" : "second"}.webp" alt="あなたの手番は${UI.me.isFirst ? "先攻" : "後攻"}" draggable="false"></div>
        </div>`;
    const chosen = new Set();
    const els = hand.map((card, col) => {
        const el = cardEl(card, "peek");
        el.classList.add("mg-card");
        el.insertAdjacentHTML("beforeend", `<div class="mg-swap-ic">⟳</div>`);
        // 最初は裏向き（自分のスリーブ）で配られ、順番にめくれる
        const back = document.createElement("div");
        back.className = "mg-back";
        back.style.background = sleeveBg(UI.me);
        back.style.animationDelay = `${0.25 + col * 0.15}s`;
        back.addEventListener("animationend", () => back.remove()); // 枠を移動した時にもう一度めくれないように
        el.appendChild(back);
        let downY = null;
        el.addEventListener("pointerdown", (e) => { downY = e.clientY; });
        el.addEventListener("pointerup", (e) => {
            if (downY == null) return;
            const dy = e.clientY - downY;
            downY = null;
            // 上へドラッグで CHANGE、下へドラッグで KEEP、タップで入れ替え
            if (dy < -20) chosen.add(card);
            else if (dy > 20) chosen.delete(card);
            else if (chosen.has(card)) chosen.delete(card);
            else chosen.add(card);
            place();
        });
        el.addEventListener("pointerenter", () => showDetail(card));
        el.addEventListener("pointerleave", () => hideDetail());
        return el;
    });
    function place() {
        hand.forEach((card, col) => {
            const up = chosen.has(card);
            const target = $(up ? "mg-change" : "mg-keep").children[col];
            const other = $(up ? "mg-keep" : "mg-change").children[col];
            other.innerHTML = up ? "" : `<div class="mg-empty-ic">⟳</div>`;
            other.classList.add("empty");
            target.classList.remove("empty");
            if (els[col].parentElement !== target) { target.innerHTML = ""; target.appendChild(els[col]); }
            els[col].classList.toggle("swap", up);
        });
    }
    place();
    const ok = $("mulligan-ok");
    ok.disabled = false;
    ok.onclick = () => {
        ok.disabled = true;
        $("mulligan-sub").textContent = "相手の入れ替えを待っています…"; $("mulligan-sub").classList.add("show");
        $("mg-opp").classList.add("waiting");
        hideDetail();
        onDone([...chosen]);
    };
    root.classList.remove("hidden");
}

// スリーブの背景（未設定ならノーマルの「夜の紋章」）
function sleeveBg(player) {
    if (typeof Cosmetics === "undefined") return "";
    return Cosmetics.sleeveStyle((player && player.sleeve) || "sleeve_default").background;
}

function closeMulligan() {
    UI.mulliganOpen = false;
    $("mulligan").classList.add("hidden");
}

function showCutin(card, enemy) {
    const layer = $("cutin");
    layer.innerHTML = "";
    layer.appendChild(cardEl(card, "peek"));
    layer.insertAdjacentHTML("beforeend", `<div class="cutin-text">
        <div class="ct-who">${enemy ? esc(UI.opp.name) + " がプレイ" : "あなたがプレイ"}</div>
        <div class="ct-name">${esc(card.name)}</div>
        <div class="ct-desc">${esc(card.desc || "")}</div></div>`);
    layer.className = `cutin ${enemy ? "enemy" : "mine"}`;
    void layer.offsetWidth;
    clearTimeout(UI.cutinTimer);
    UI.cutinTimer = setTimeout(() => layer.classList.add("hidden"), 1100);
}

function logThumb(c) {
    if (!c) return "";
    return `<span class="lg-thumb" style="--art:${artOf(c)}">${typeof cardArtImg === "function" ? cardArtImg(c, "lg-img", false) : ""}<i>${c.cost ?? ""}</i></span>`;
}

// シャドバWBのバトルログ：タブ「ログ / プレイ / 破壊 / 詳細情報」
function logBannerText(e) {
    const n = e.card ? esc(e.card.name) : "";
    const t = e.target ? esc(logTargetName(e.target)) : "";
    switch (e.kind) {
        case "play": return `${n}をプレイした`;
        case "evolve": return `${n}を進化させた`;
        case "super": return `${n}を超進化させた`;
        case "attack": return `${n}で${t}を攻撃した`;
        case "destroy": return `${n}が破壊された`;
        case "extrapp": return "エクストラPPを使用した";
        case "mulligan": return esc(e.text);
        case "super-hit": return `${n}の超進化の一撃`;
        default: return esc(e.text);
    }
}

function logArt(c) {
    if (!c) return "";
    return `<span class="lb-art" style="--art:${artOf(c)}">${typeof cardArtImg === "function" ? cardArtImg(c, "lb-img", false) : ""}</span>`;
}

function renderLogPanel() {
    const body = $("log-panel-body");
    const tab = UI.logTab || "log";
    const side = UI.logSide || "me";
    document.querySelectorAll("#log-tabs [data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    const sub = (tab === "play" || tab === "destroy" || tab === "info") ? `<div class="lb-sub">
        <button type="button" data-side="me" class="${side === "me" ? "on" : ""}">${tab === "info" ? "自分の詳細情報" : tab === "play" ? "自分がプレイしたカード" : "自分の破壊されたカード"}</button>
        <button type="button" data-side="opp" class="${side === "opp" ? "on" : ""}">${tab === "info" ? "相手の詳細情報" : tab === "play" ? "相手がプレイしたカード" : "相手の破壊されたカード"}</button></div>` : "";
    let html = "";
    if (tab === "log") {
        let lastKey = null;
        UI.allLogs.forEach((e, i) => {
            if (e.kind === "info" && !e.card) return; // 「戦闘開始」などの案内文は出さない
            if (e.turn > 0) {
                const key = `${e.turn}-${e.turnWho}`;
                if (key !== lastKey) {
                    html += `<div class="lb-turn ${e.turnWho}">${e.turnWho === "me" ? "YOUR" : "ENEMY"} TURN(${e.turn})</div>`;
                    lastKey = key;
                }
            }
            const leaderArt = e.who === "me" ? UI.me : UI.opp;
            html += `<div class="lb-row ${e.who === "opp" ? "opp" : "me"} k-${e.kind}" data-li="${i}">
                <span class="lb-txt">${logBannerText(e)}</span>${e.card ? logArt(e.card) : `<span class="lb-art lb-leader">${typeof leaderImgHtml === "function" ? (leaderImgHtml(leaderArt.leaderSkin || "", "lb-img") || "") : ""}</span>`}</div>`;
        });
        if (!html) html = `<div class="lb-empty">まだ記録はありません。</div>`;
    } else if (tab === "play" || tab === "destroy") {
        const list = UI.allLogs.filter((e) => e.kind === tab && e.card && e.who === side);
        const groups = new Map();
        for (const e of list) {
            const cost = e.card.cost ?? 0;
            if (!groups.has(cost)) groups.set(cost, new Map());
            const g = groups.get(cost);
            const k = e.card.name;
            if (!g.has(k)) g.set(k, { e, n: 0, i: UI.allLogs.indexOf(e) });
            g.get(k).n++;
        }
        [...groups.keys()].sort((a, b) => a - b).forEach((cost) => {
            html += `<div class="lb-cost">COST ${cost}</div>`;
            groups.get(cost).forEach((v) => {
                html += `<div class="lb-row ${side} lb-count" data-li="${v.i}"><span class="lb-txt">${esc(v.e.card.name)}</span>${logArt(v.e.card)}<b class="lb-n">×${v.n}</b></div>`;
            });
        });
        if (!html) html = `<div class="lb-empty">${tab === "play" ? "プレイしたカードがありません。" : "破壊されたカードはありません。"}</div>`;
    } else {
        const mine = UI.allLogs.filter((e) => e.who === side);
        const played = mine.filter((e) => e.kind === "play" && e.card);
        const costs = new Set(played.map((e) => Math.min(8, Math.max(1, e.card.cost || 1))));
        const pl = side === "me" ? UI.me : UI.opp;
        const rows = [
            ["プレイしたカードの元のコストの種類数（1〜8）", costs.size, `<div class="lb-dots">${[1,2,3,4,5,6,7,8].map((c) => `<i class="${costs.has(c) ? "on" : ""}">${c}</i>`).join("")}</div>`],
            ["プレイしたカードの枚数", played.length, ""],
            ["プレイしたスペルの枚数", played.filter((e) => e.card.type === TYPE.SPELL).length, ""],
            ["進化・超進化した回数", mine.filter((e) => e.kind === "evolve" || e.kind === "super").length, ""],
            ["破壊された自分のフォロワー", mine.filter((e) => e.kind === "destroy").length, ""],
            ["墓場の枚数", pl ? pl.graveyard.length : 0, ""],
        ];
        html = rows.map(([k, v, extra]) => `<div class="lb-info"><span>${k}</span><b>${v}</b>${extra}</div>`).join("");
    }
    body.innerHTML = sub + `<div class="lb-list">${html}</div>`;
    const list = body.querySelector(".lb-list");
    if (tab === "log") list.scrollTop = list.scrollHeight;
}

function openMenu() {
    if (UI.ended || !UI.game) return;
    const box = $("modal-box");
    box.innerHTML = `<h3>MENU</h3><div class="menu-list">
        <button type="button" data-m="surrender" class="img-mbtn"><img src="img/ui/btn_retire.webp" alt="リタイア" draggable="false"></button>
        <button type="button" data-m="close" class="img-mbtn"><img src="img/ui/btn_back_battle.webp" alt="バトルに戻る" draggable="false"></button></div>`;
    $("modal").classList.remove("hidden");
    box.onclick = (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        const m = b.dataset.m;
        if (m === "close") $("modal").classList.add("hidden");
        if (m === "log") {
            $("modal").classList.add("hidden");
            $("log-panel").classList.remove("hidden");
            renderLogPanel();
        }
        if (m === "surrender") {
            box.innerHTML = `<h3>リタイアしますか？</h3><p class="menu-note">リタイアすると負けになります</p><div class="choices">
                <button type="button" data-m="yes" class="img-mbtn"><img src="img/ui/btn_retire_confirm.webp" alt="リタイアする" draggable="false"></button>
                <button type="button" data-m="close" class="img-mbtn"><img src="img/ui/btn_back_battle.webp" alt="バトルに戻る" draggable="false"></button></div>`;
        }
        if (m === "yes") {
            $("modal").classList.add("hidden");
            addLog("リタイアしました");
            if (UI.ctrl.surrender) UI.ctrl.surrender();
        }
    };
}

// ランクマッチの制限時間（自分のターンだけ数える。0秒で自動的にターン終了）
function updateTimer() {
    const btn = $("end-turn");
    if (!UI.timerEnabled || UI.ended) {
        btn.classList.remove("timed", "hurry");
        $("turn-timer").textContent = "";
        return;
    }
    const myTurn = UI.game.phase === "play" && UI.game.current === UI.me;
    const key = myTurn ? UI.me.turnCount : null;
    if (key === UI.timerKey) return;
    UI.timerKey = key;
    clearInterval(UI.timerId);
    btn.classList.toggle("timed", myTurn);
    $("turn-timer").textContent = "";
    if (!myTurn) return;
    UI.timerEnd = Date.now() + TURN_SECONDS * 1000;
    const tick = () => {
        const left = Math.max(0, (UI.timerEnd - Date.now()) / 1000);
        btn.style.setProperty("--p", (left / TURN_SECONDS).toFixed(3));
        btn.classList.toggle("hurry", left <= 20);
        $("turn-timer").textContent = left <= 20 ? Math.ceil(left) : "";
        if (left <= 0 && !UI.drag) {
            if (UI.targeting) endTargeting(undefined);
            $("modal").classList.add("hidden");
            if (UI.ctrl.canAct()) {
                addLog("時間切れでターン終了");
                UI.ctrl.endTurn();
            }
        }
    };
    tick();
    UI.timerId = setInterval(tick, 250);
}

// ===================================================================
// ランクマッチ
// ===================================================================
// 対戦相手のスリーブ・称号（サーバーの START に入っている）
function applyPlayerInfo(client, startMsg) {
    const list = (startMsg && startMsg.players) || [];
    client.game.players.forEach((p) => {
        const info = list.find((x) => Number(x.id) === Number(p.id)) || {};
        p.sleeve = info.sleeve || "sleeve_default";
        p.title = info.title || "";
        p.leaderSkin = info.leader || "";
        p.mp = info.mp != null ? Number(info.mp) : null;
        p.group = info.group || "";
        p.emblem = info.emblem || "";
    });
}

// 2Pick の対戦
function startTwoPick() {
    const run = typeof TwoPick !== "undefined" ? TwoPick.load() : null;
    if (!run || run.state !== "battle") {
        location.href = "twopick.html";
        return;
    }
    $("modal-box").innerHTML = "";
    window.BATTLE_CONFIG = Object.assign(window.BATTLE_CONFIG || {}, { backTo: "twopick.html" });
    $("btn-home").textContent = "2Pickへ戻る";
    startRank({ mode: "2pick", label: "2Pick", deck: { name: `2Pick（${run.cls}）`, cls: run.cls, ids: run.deck } });
}

// opts: { mode: "rank" | "2pick", deck: { name, cls, ids }（省略時は使用中のデッキ）, label }
function startRank(opts = {}) {
    const mode = opts.mode || "rank";
    const label = opts.label || "ランクマッチ";
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    if (user.id == null) {
        alert("ログインしてください。");
        location.href = "login.html";
        return;
    }
    const myDeck = opts.deck || loadUserDeck();
    if (myDeck.error) {
        alert(`${myDeck.error}。デッキ編成画面に戻ります。`);
        location.href = "deck.html";
        return;
    }
    $("deck-name").textContent = `デッキ: ${myDeck.name} (${myDeck.ids.length}枚)`;
    UI.deckClassKey = CLASS_KEY[myDeck.cls] || "noble";
    const me = { id: user.id, name: user.username || "あなた" };

    // ランダムマッチ画面の「CPU と対戦する」から来た時
    if (new URLSearchParams(location.search).get("cpu") === "1" && (mode === "rank" || mode === "2pick")) {
        startCpuBattle(mode === "2pick" ? "2pick-cpu" : "rank-cpu", myDeck);
        return;
    }
    // ランダムマッチ画面でマッチ済みなら、待たずにその試合を始める
    let pending = null;
    try { pending = JSON.parse(sessionStorage.getItem("pendingMatch") || "null"); } catch (e) { pending = null; }
    sessionStorage.removeItem("pendingMatch");
    const resumeMsg = pending && pending.mode === mode && Date.now() - (pending.at || 0) < 60000 ? pending.msg : null;

    // マッチング待ちの表示（シャドバWB：バトルボタンが「キャンセル」になり、周りに光の輪が広がる）
    const openWait = () => showMatchWait(myDeck, user, label, () => {
        RankMatch.cancel(me);
        location.href = mode === "2pick" ? "twopick.html" : (mode === "rank" ? "battle_select.html?mode=rank" : "home.html");
    }, () => {
        // 相手が見つからない時は CPU 戦に切り替えられる（MP は増減するが、グループの判定には数えない）
        RankMatch.cancel(me);
        hideMatchWait();
        startCpuBattle(mode === "2pick" ? "2pick-cpu" : "rank-cpu", myDeck);
    });
    if (!resumeMsg) openWait();

    const eq = typeof Cosmetics !== "undefined" ? Cosmetics.equipped() : {};
    (resumeMsg ? (ids, ui) => RankMatch.resume(me, resumeMsg, ui) : (ids, ui) => RankMatch.start(me, ids, ui))(myDeck.ids, {
        mode,
        sleeve: eq.sleeve,
        title: typeof Cosmetics !== "undefined" ? Cosmetics.titleName() : "",
        leader: typeof Cosmetics !== "undefined" ? Cosmetics.leaderFor(myDeck.cls) : "",
        emblem: typeof Cosmetics !== "undefined" && Cosmetics.emblemId ? Cosmetics.emblemId() : "",
        group: (() => { try { return JSON.parse(localStorage.getItem("user") || "{}").group || ""; } catch (e) { return ""; } })(),
        onStart: (client, startMsg) => {
            $("modal").classList.add("hidden");
            client.me.deckClass = myDeck.cls;
            UI.matchedFromWait = true;
            UI.mode = mode; // 対人戦（ランクはグループ判定の対象）
            UI.timerEnabled = true;
            applyPlayerInfo(client, startMsg);
            UI.introPlaying = true; // 演出の間はマリガンを開かない
            BattleUI.attach(client);
            addLog(`${label}が開始しました`);
            playMatchIntro({ skipFound: !!resumeMsg }).then(() => render());
        },
        onUpdate: () => render(),
        onGameOver: (winner, game, isWin) => showResult(isWin),
        onDesync: () => addLog("通信エラー：盤面がずれました"),
        onDisconnect: () => showDisconnected(),
        onError: (msg) => {
            if (UI.mode === "rank-cpu" || UI.mode === "2pick-cpu") return; // CPU 戦に切り替え済み
            // 待ち画面のまま、メッセージだけ差し替える（CPU 戦ボタンはそのまま使える）
            if (!$("match-wait")) openWait();
            const dots = document.querySelector("#match-wait .mw-dots");
            if (dots) { dots.textContent = msg; dots.classList.add("err"); }
            const plate = document.querySelector("#match-wait .mw-plate");
            if (plate) plate.textContent = "接続できません";
        },
        reveal: (viewer, cards) => reveal(viewer, cards),
    });
}

// 対戦中にサーバーとの接続が切れた時の案内（固まったままにしない）
function showDisconnected() {
    if (UI.ended) return;
    UI.ended = true;
    clearInterval(UI.timerId);
    if (UI.ctrl) UI.ctrl.finished = true;
    addLog("サーバーとの接続が切れました");
    const box = $("modal-box");
    box.innerHTML = `<img class="dc-banner" src="img/ui/banner_disconnected.webp" alt="接続が切れました" draggable="false">
        <p class="menu-note">サーバーとの通信が切れたため、この対戦は続けられません。<br>（サーバーの更新中や、通信が不安定な時に起こります）</p>
        <div class="choices"><button type="button" id="dc-home">ホームへ戻る</button></div>`;
    $("modal").classList.remove("hidden");
    $("dc-home").onclick = () => { location.href = "home.html"; };
}

// ===================================================================
// 初期化
// ===================================================================
// 枠の穴の形（絵を切り抜く形）。クラス専用の枠なら専用の形を使う
function setFrameMask(box, key) {
    const art = box && box.querySelector(".lo-art");
    if (!art) return;
    const url = `url("img/ui/leader_frame${key ? "_" + key : ""}_mask.png")`;
    art.style.webkitMaskImage = url;
    art.style.maskImage = url;
}

// クラス専用の枠ごとの丸（金＝EP、右＝SEP）と盾の位置（%）
const LEADER_FRAME_SLOTS = {
    "": { pp: [25.1, 14.2], ep: [74.8, 14.2], sh: [87.8, 31.2], hole: [15.8, 10.4, 68.3, 77.6] },
    monster: { pp: [24.8, 16.4], ep: [75.2, 16.4], sh: [87.8, 33.0], hole: [16.8, 11.9, 66.1, 72.6] },
    ghost: { pp: [24.6, 15.5], ep: [74.2, 15.5], sh: [86.1, 32.7], hole: [20.1, 13.9, 59.0, 69.1] },
    witch: { pp: [24.8, 15.5], ep: [75.5, 15.5], sh: [87.2, 32.4], hole: [19.7, 13.7, 59.9, 65.2] },
    puppet: { pp: [24.7, 15.6], ep: [73.6, 15.6], sh: [86.2, 31.6], hole: [17.9, 13.7, 62.8, 67.0] },
    hunter: { pp: [25.2, 15.3], ep: [73.8, 15.3], sh: [86.0, 31.5], hole: [19.0, 13.5, 60.1, 67.8] },
    pirate: { pp: [25.0, 15.2], ep: [74.0, 15.2], sh: [86.3, 31.5], hole: [19.3, 13.5, 60.3, 64.8] },
    noble2: { pp: [28.5, 15.9], ep: [71.7, 15.9], sh: [78.6, 29.8], hole: [21.1, 14.4, 57.9, 68.7] },
    monster2: { pp: [28.8, 15.5], ep: [71.1, 15.5], sh: [78.2, 29.4], hole: [21.0, 13.5, 58.5, 69.8] },
    ghost2: { pp: [29.6, 15.8], ep: [70.3, 15.8], sh: [77.4, 29.5], hole: [22.1, 14.1, 56.5, 69.6] },
    witch2: { pp: [29.4, 16.1], ep: [70.3, 16.1], sh: [77.2, 29.9], hole: [21.9, 15.2, 56.2, 66.3] },
    puppet2: { pp: [29.9, 15.4], ep: [70.2, 15.4], sh: [77.1, 29.1], hole: [22.2, 14.6, 56.4, 66.7] },
    hunter2: { pp: [30.0, 16.1], ep: [70.3, 16.1], sh: [77.4, 29.9], hole: [22.1, 15.4, 56.4, 63.9] },
    pirate2: { pp: [30.3, 15.8], ep: [69.7, 15.8], sh: [77.0, 29.4], hole: [22.4, 15.0, 56.0, 65.7] },
};
// 立ち絵の顔の位置（画像の幅・高さに対する割合）と、穴に対する絵の大きさ（穴の幅の何倍か）
const LEADER_FACE = {
    leader_noble: { fx: 0.50, fy: 0.24, zoom: 1.25 },
    leader_monster: { fx: 0.48, fy: 0.23, zoom: 1.25 },
    leader_ghost: { fx: 0.44, fy: 0.22, zoom: 1.35 },
    leader_witch: { fx: 0.43, fy: 0.22, zoom: 1.35 },
    leader_puppet: { fx: 0.53, fy: 0.19, zoom: 1.4 },
    leader_hunter: { fx: 0.51, fy: 0.21, zoom: 1.5 },
    leader_pirate: { fx: 0.53, fy: 0.19, zoom: 1.45 },
    leader_noble2: { fx: 0.53, fy: 0.12, zoom: 1.2 },
    leader_monster2: { fx: 0.48, fy: 0.13, zoom: 1.2 },
    leader_ghost2: { fx: 0.55, fy: 0.12, zoom: 1.2 },
    leader_witch2: { fx: 0.5, fy: 0.12, zoom: 1.2 },
    leader_puppet2: { fx: 0.6, fy: 0.12, zoom: 1.2 },
    leader_hunter2: { fx: 0.5, fy: 0.11, zoom: 1.2 },
    leader_pirate2: { fx: 0.6, fy: 0.12, zoom: 1.2 },
};
// 枠の穴の中で、顔が穴の真ん中より少し上に来るように立ち絵を置く。
// 自分の枠は左右、相手の枠は上下に反転しているので、その分も計算で戻す
function placeLeaderArt(leaderEl) {
    const box = leaderEl && leaderEl.querySelector(".leader-ornament");
    const im = box && box.querySelector(".lo-art img");
    if (!im || !im.naturalWidth) return;
    const slot = LEADER_FRAME_SLOTS[box.dataset.frameKey || ""] || LEADER_FRAME_SLOTS[""];
    const [hx, hy, hw, hh] = slot.hole;
    const face = LEADER_FACE[im.dataset.skin] || { fx: 0.5, fy: 0.12, zoom: 1.25 };
    const big = document.body.classList.contains("big-leaders");
    const mx = big && leaderEl.classList.contains("mine");
    const my = big && leaderEl.classList.contains("opp");
    const fx = mx ? 1 - face.fx : face.fx;
    const fy = my ? 1 - face.fy : face.fy;
    const ty = my ? 0.54 : 0.46;
    const w = hw * face.zoom; // 枠の幅に対する %
    const h = (w * im.naturalHeight / im.naturalWidth) / 0.75; // 枠は 4:3 なので高さの % に直す
    let left = hx + hw / 2 - fx * w;
    let top = hy + hh * ty - fy * h;
    left = Math.min(hx, Math.max(hx + hw - w, left)); // 穴に隙間ができないように
    top = Math.min(hy, Math.max(hy + hh - h, top));
    Object.assign(im.style, { left: left + "%", top: top + "%", width: w + "%", height: h + "%" });
}
function setFrameSlots(box, key) {
    box.dataset.frameKey = key || "";
    const leaderEl = box.closest(".leader");
    if (leaderEl) placeLeaderArt(leaderEl);
    const s = LEADER_FRAME_SLOTS[key] || LEADER_FRAME_SLOTS[""];
    box.style.setProperty("--pp-x", s.pp[0] + "%");
    box.style.setProperty("--pp-y", s.pp[1] + "%");
    box.style.setProperty("--ep-x", s.ep[0] + "%");
    box.style.setProperty("--sh-x", s.sh[0] + "%");
    box.style.setProperty("--sh-y", s.sh[1] + "%");
}

// クラス専用のリーダー枠 img/ui/leader_frame_{クラス}.webp（無ければ共通の枠）
// スキン専用の枠があるスキン（leader_noble2 → leader_frame_noble2.webp）は、そのスキンの枠を使う
function setLeaderFrame(leaderEl, cls, skin) {
    const box = leaderEl && leaderEl.querySelector(".leader-ornament");
    const img = box && box.querySelector(":scope > img");
    if (!img) return;
    const ck = (typeof CLASS_ART_FILES !== "undefined" && CLASS_ART_FILES[cls]) || "";
    const sk = skin ? skin.replace(/^leader_/, "") : "";
    const key = sk && sk !== ck && LEADER_FRAME_SLOTS[sk] ? sk : ck;
    if (img.dataset.want === key) return;
    img.dataset.want = key;
    img.dataset.cls = key;
    img.src = key ? `img/ui/leader_frame_${key}.webp` : "img/ui/leader_frame.webp";
    setFrameMask(box, key);
    setFrameSlots(box, key);
}

// リーダーのまわりの飾り枠（img/ui/leader_frame.webp）。金の丸=PP、紫の丸=進化ポイント、盾=体力
function setupLeaderOrnaments() {
    document.querySelectorAll(".leader").forEach((leader) => {
        const box = document.createElement("div");
        box.className = "leader-ornament";
        const img = document.createElement("img");
        img.alt = "";
        img.draggable = false;
        img.onload = () => {
            if (leader.classList.contains("framed")) return;
            leader.classList.add("framed");
            document.body.classList.add("big-leaders");
            document.querySelectorAll(".leader").forEach(placeLeaderArt);
            box.appendChild(leader.querySelector(".leader-hp")); // 体力を盾の上へ
        };
        img.onerror = () => {
            // クラス専用の枠が無ければ共通の枠に戻す。共通の枠も無ければ枠なし
            if (img.dataset.cls) { img.dataset.cls = ""; img.src = "img/ui/leader_frame.webp"; setFrameMask(box, ""); setFrameSlots(box, ""); return; }
            if (!leader.classList.contains("framed")) box.remove();
        };
        img.src = "img/ui/leader_frame.webp";
        // 枠の内側いっぱいにリーダーの絵を出す（lo-art）。枠の穴の形で切り抜く
        box.innerHTML = `<div class="lo-art"></div><div class="lo-slot lo-pp"></div><div class="lo-slot lo-ep"></div>`;
        box.prepend(img);
        leader.prepend(box);
    });
}

document.addEventListener("DOMContentLoaded", () => {
    setupLeaderOrnaments();
    const board = $("board");
    // 選んだステージ（盤面の背景）
    if (typeof Stages !== "undefined") {
        const stage = Stages.resolve();
        board.style.background = Stages.background(stage);
        board.dataset.stage = stage.id;
    }
    board.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    // iPhone の Safari などで、指の動きがスクロールとして扱われると pointerup が来ずに pointercancel になる。
    // そのとき掴んでいたカードが「ドラッグ中（非表示）」のまま残り、手札が消えたようになっていたので、元に戻す
    window.addEventListener("pointercancel", cancelDrag);
    window.addEventListener("blur", cancelDrag);
    board.addEventListener("click", onClick);
    board.addEventListener("pointerover", onPointerOver);
    board.addEventListener("pointerout", onPointerOut);
    $("end-turn").addEventListener("click", () => {
        if (UI.ctrl && UI.ctrl.canAct()) {
            UI.selectedUid = null;
            UI.ctrl.endTurn();
            render();
        }
    });
    $("target-cancel").addEventListener("click", () => endTargeting(undefined));
    $("menu-btn").addEventListener("click", openMenu);
    // バトルログは左側のボタンから（メニューはリタイアとバトルに戻るだけ）
    const logBtn = document.createElement("button");
    logBtn.type = "button";
    logBtn.id = "log-btn";
    logBtn.className = "log-btn";
    logBtn.title = "バトルログ";
    logBtn.setAttribute("aria-label", "バトルログ");
    logBtn.innerHTML = `<img src="img/ui/btn_log.webp" alt="ログ" draggable="false">`;
    logBtn.addEventListener("click", () => {
        $("log-panel").classList.remove("hidden");
        renderLogPanel();
    });
    $("board").appendChild(logBtn);
    $("extra-pp").addEventListener("click", useExtraPp);
    $("advice-btn").addEventListener("click", showAdvice);
    $("advice-close").addEventListener("click", () => {
        $("advice-panel").classList.add("hidden");
        UI.adviceUid = null;
        render();
    });
    $("log-close").addEventListener("click", () => $("log-panel").classList.add("hidden"));
    // ログの行をタップすると、そのカードの詳細を左に出す
    $("log-tabs") && $("log-tabs").addEventListener("click", (e) => {
        const b = e.target.closest("[data-tab]");
        if (!b) return;
        UI.logTab = b.dataset.tab;
        renderLogPanel();
        e.stopPropagation();
    });
    $("log-panel-body").addEventListener("click", (e) => {
        const sd = e.target.closest("[data-side]");
        if (sd) { UI.logSide = sd.dataset.side; renderLogPanel(); e.stopPropagation(); return; }
        const nm = e.target.closest("[data-li]");
        if (!nm) return;
        const entry = UI.allLogs[Number(nm.dataset.li)];
        const c = entry && (nm.dataset.t ? entry.target : entry.card);
        if (c && !c.leader) { UI.detailPinned = true; UI.pinnedCard = c; showPinned(); }
        e.stopPropagation();
    });
    $("btn-retry").addEventListener("click", () => location.reload());
    $("btn-home").addEventListener("click", () => {
        const conf = window.BATTLE_CONFIG || {};
        location.href = conf.backTo || "home.html";
    });
    window.addEventListener("resize", () => render());
    // PC: スペースキーでターン終了（シャドバと同じ）
    window.addEventListener("keydown", (e) => {
        if (e.code !== "Space" || e.repeat || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) return;
        const btn = $("end-turn");
        if (!btn || UI.ended || UI.targeting || !UI.ctrl || !UI.ctrl.canAct()) return;
        if (!$("modal").classList.contains("hidden") || !$("mulligan").classList.contains("hidden")) return;
        e.preventDefault();
        btn.click();
    });

    const mode = document.body.dataset.mode;
    if (mode === "rank") startRank();
    else if (mode === "2pick") startTwoPick();
    else if (mode === "stage") chooseStage().then(() => startCpuBattle("stage"));
    else if (mode === "custom") { /* 2Pick・パズルのページが BATTLE_CONFIG を用意して startCpuBattle を呼ぶ */ }
    else startCpuBattle("free");
});

// ===== リーダーの進化演出（img/leaders/{スキン}_evolve.webp があるとき） =====
// シャドバのように、進化は画面中央を横切る帯、超進化は画面いっぱいでリーダーのカットインを流す。
// 同じ動く画像を毎回最初から流すため、1回だけ読み込んで Blob にし、再生のたびに新しい URL を作る
const EvolveCutin = {
    // 超進化は {スキン}_super.webp があればそれを、無ければ進化と同じ {スキン}_evolve.webp を使う
    blobs: {},
    key(skin, isSuper) {
        const has = (k) => typeof ART_MANIFEST !== "undefined" && ART_MANIFEST.leaders && ART_MANIFEST.leaders[k];
        if (isSuper && has(`${skin}_super`)) return `${skin}_super`;
        return has(`${skin}_evolve`) ? `${skin}_evolve` : null;
    },
    preload(skin, isSuper) {
        const k = skin && this.key(skin, isSuper);
        if (!k || this.blobs[k]) return;
        this.blobs[k] = fetch(`img/leaders/${k}${ART_MANIFEST.leaders[k]}`).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
    },
    async play(player, isSuper) {
        const skin = player && player.leaderSkin;
        const k = skin && this.key(skin, isSuper);
        if (!k) return;
        this.preload(skin, isSuper);
        const blob = await this.blobs[k];
        if (!blob) return;
        let layer = document.getElementById("evo-cutin");
        if (!layer) {
            layer = document.createElement("div");
            layer.id = "evo-cutin";
            document.body.appendChild(layer);
        }
        const src = URL.createObjectURL(blob);
        const enemy = UI.opp && player === UI.opp;
        layer.className = `evo-cutin ${isSuper ? "super" : "normal"} ${enemy ? "enemy" : "mine"}`;
        layer.innerHTML = `<div class="ec-band"><img alt="" src="${src}"><div class="ec-text">${isSuper ? "SUPER EVOLVE" : "EVOLVE"}</div></div>`;
        void layer.offsetWidth;
        layer.classList.add("show");
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
            layer.classList.remove("show");
            layer.classList.add("out");
            setTimeout(() => { layer.className = "evo-cutin hidden"; layer.innerHTML = ""; URL.revokeObjectURL(src); }, 400);
        }, isSuper ? 2400 : 2100);
    },
};
(function hookEvolveCutin() {
    if (typeof Rules === "undefined") return;
    const ev = Rules.evolve, sev = Rules.superEvolve;
    Rules.evolve = function (game, player, card, opts) {
        const ok = ev.apply(this, arguments);
        if (ok !== false && game && game === UI.game) EvolveCutin.play(player, false);
        return ok;
    };
    Rules.superEvolve = function (game, player, card, opts) {
        const ok = sev.apply(this, arguments);
        if (ok !== false && game && game === UI.game) EvolveCutin.play(player, true);
        return ok;
    };
    // 対戦が始まったら両リーダーの演出を先に読み込んでおく
    const t = setInterval(() => {
        if (!UI.game) return;
        clearInterval(t);
        for (const pl of [UI.me, UI.opp]) {
            EvolveCutin.preload(pl && pl.leaderSkin, false);
            EvolveCutin.preload(pl && pl.leaderSkin, true);
        }
    }, 500);
})();

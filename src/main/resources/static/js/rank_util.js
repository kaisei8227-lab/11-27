// ===================================================
// 1. MPに応じたランクデータ定義（0 MPスタート対応）
// ===================================================
const RANK_TABLE = [
    { name: "Beginner 0", minMp: 0, maxMp: 199, icon: "🟢" },
    { name: "Beginner 1", minMp: 200, maxMp: 499, icon: "🟢" },
    { name: "Beginner 2", minMp: 500, maxMp: 999, icon: "🟢" },
    { name: "Beginner 3", minMp: 1000, maxMp: 1999, icon: "🟢" },
    { name: "D0", minMp: 2000, maxMp: 3499, icon: "🟠" },
    { name: "D1", minMp: 3500, maxMp: 4999, icon: "🟠" },
    { name: "D2", minMp: 5000, maxMp: 6999, icon: "🟠" },
    { name: "D3", minMp: 7000, maxMp: 8999, icon: "🟠" },
    { name: "C0", minMp: 9000, maxMp: 11499, icon: "🔴" },
    { name: "C1", minMp: 11500, maxMp: 13999, icon: "🔴" },
    { name: "C2", minMp: 14000, maxMp: 16999, icon: "🔴" },
    { name: "C3", minMp: 17000, maxMp: 19999, icon: "🔴" },
    { name: "B0", minMp: 20000, maxMp: 23999, icon: "💎" },
    { name: "B1", minMp: 24000, maxMp: 27999, icon: "💎" },
    { name: "B2", minMp: 28000, maxMp: 31999, icon: "💎" },
    { name: "B3", minMp: 32000, maxMp: 37999, icon: "💎" },
    { name: "A0", minMp: 38000, maxMp: 43499, icon: "🟣" },
    { name: "A1", minMp: 43500, maxMp: 49399, icon: "🟣" },
    { name: "A2", minMp: 49400, maxMp: 55999, icon: "🟣" },
    { name: "A3", minMp: 56000, maxMp: 62999, icon: "🟣" },
    { name: "AA0", minMp: 63000, maxMp: 70999, icon: "🔵" },
    { name: "AA1", minMp: 71000, maxMp: 79999, icon: "🔵" },
    { name: "AA2", minMp: 80000, maxMp: 89999, icon: "🔵" },
    { name: "AA3", minMp: 90000, maxMp: 99999, icon: "🔵" },
    { name: "Master", minMp: 100000, maxMp: 150000, icon: "🏆" },
    { name: "Grand Master 1", minMp: 150001, maxMp: 199999, icon: "👑" },
    { name: "Grand Master 2", minMp: 200000, maxMp: 249999, icon: "👑" },
    { name: "Grand Master 3", minMp: 250000, maxMp: 999999999, icon: "👑" }
];

// ランク帯ごとの紋章画像 img/ranks/{key}.webp
//   beginner / d / c / b / a / aa / master / grandmaster
function rankTierKey(rankName = "") {
    if (rankName.startsWith("Grand")) return "grandmaster";
    if (rankName.startsWith("Master")) return "master";
    if (rankName.startsWith("Beginner")) return "beginner";
    return rankName.replace(/\d/g, "").trim().toLowerCase(); // D0 → d, AA2 → aa
}

// ランクの紋章（画像が無ければ fallbackHtml、省略時は絵文字）
function rankIconHtml(rankName, size = 40, fallbackHtml = null) {
    const row = RANK_TABLE.find((r) => r.name === rankName) || RANK_TABLE[0];
    const fb = fallbackHtml != null ? fallbackHtml : `<span style="font-size:${Math.round(size * 0.8)}px;line-height:1">${row.icon}</span>`;
    const holder = `rk${Math.random().toString(36).slice(2, 9)}`;
    // 画像が読めなかったら代わりの表示に差し替える（HTML を data 属性に入れられないので、隣に隠しておく）
    return `<span class="rank-icon" style="display:inline-flex;align-items:center;justify-content:center">`
        + `<img src="img/ranks/${rankTierKey(rankName)}.webp" alt="${rankName}" width="${size}" height="${size}" style="object-fit:contain;filter:drop-shadow(0 4px 10px rgba(0,0,0,.5))" `
        + `onerror="var t=document.getElementById('${holder}'); if(t){t.style.display='';} this.remove();">`
        + `<span id="${holder}" style="display:none">${fb}</span></span>`;
}

// マスター以上か（マスター = 100,000MP 以上）
function isMasterRank(mp = 0) {
    return mp >= 100000;
}

// MPから現在のランク情報を計算するユーティリティ関数
function getRankInfo(mp = 0) {
    let rank = RANK_TABLE.find(r => mp >= r.minMp && mp <= r.maxMp);
    if (!rank) {
        rank = RANK_TABLE[RANK_TABLE.length - 1]; // 最大値超過時はGrand Master
    }
    const nextMp = rank.maxMp + 1 - mp;
    return {
        name: rank.name,
        icon: rank.icon,
        currentMp: mp,
        nextMp: Math.max(0, nextMp)
    };
}


// ===================================================
// 2. グループ＆獲得MPボーナス定義
// ===================================================
// 勝利時の MP は「基本 100 × グループボーナス」（エメラルド×1.0 / トパーズ×1.1 / ルビー×1.3 / サファイア×1.5 / ダイヤモンド×2.0）
// グループは「直近10試合（AI戦を除く）の勝率」で1段階ずつ上がる。
//   エメラルド → トパーズ    : 勝率 20% 以上
//   トパーズ   → ルビー      : 勝率 40% 以上
//   ルビー     → サファイア  : 勝率 60% 以上
//   サファイア → ダイヤモンド: 勝率 80% 以上
// 勝率は「直近10試合の勝ち数 ÷ 10」（10試合に満たない間は、足りない分を負け扱い）。
// グループが下がることはない。
const GROUP_TABLE = [
    { key: "emerald",  name: "エメラルド",   promoteRate: 0,    mult: 1.0, mpBonus: 100, icon: "🟢", color: "#48bb78" },
    { key: "topaz",    name: "トパーズ",     promoteRate: 0.2,  mult: 1.1, mpBonus: 110, icon: "🟠", color: "#ed8936" },
    { key: "ruby",     name: "ルビー",       promoteRate: 0.4,  mult: 1.3, mpBonus: 130, icon: "🔴", color: "#e53e3e" },
    { key: "sapphire", name: "サファイア",   promoteRate: 0.6,  mult: 1.5, mpBonus: 150, icon: "🔵", color: "#3182ce" },
    { key: "diamond",  name: "ダイヤモンド", promoteRate: 0.8,  mult: 2.0, mpBonus: 200, icon: "💎", color: "#00f0ff" }
];
const GROUP_RECENT_MATCHES = 10;

// グループの紋章画像 img/groups/{key}.webp。画像が無ければ絵文字を表示する
function groupIconHtml(group, size = 40) {
    const g = group || GROUP_TABLE[0];
    const emoji = `<span style="font-size:${Math.round(size * 0.8)}px;line-height:1">${g.icon}</span>`;
    return `<img src="img/groups/${g.key}.webp" alt="${g.name}" width="${size}" height="${size}" style="object-fit:contain;vertical-align:middle;filter:drop-shadow(0 0 6px rgba(255,255,255,.25))" onerror="this.outerHTML=this.dataset.fb" data-fb='${emoji}'>`;
}

// グループ情報を返す（引数は user オブジェクト または グループ名）
function getGroupInfo(userOrName) {
    const name = typeof userOrName === "string" ? userOrName : (userOrName && userOrName.group);
    return GROUP_TABLE.find(g => g.name === name) || GROUP_TABLE[0];
}

// 直近10試合（対人戦のみ）の勝率 0〜1
function getRecentWinRate(user) {
    const recent = (user && Array.isArray(user.recentPvp)) ? user.recentPvp.slice(-GROUP_RECENT_MATCHES) : [];
    return recent.filter(Boolean).length / GROUP_RECENT_MATCHES;
}

// 対人戦の結果を記録してグループを判定する（AI 戦では呼ばない）
// 戻り値: { group, promoted, winRate }
function recordPvpResult(user, isWin) {
    user.recentPvp = Array.isArray(user.recentPvp) ? user.recentPvp : [];
    user.recentPvp.push(!!isWin);
    user.recentPvp = user.recentPvp.slice(-GROUP_RECENT_MATCHES);

    const current = getGroupInfo(user);
    const index = GROUP_TABLE.indexOf(current);
    const next = GROUP_TABLE[index + 1];
    const winRate = getRecentWinRate(user);
    let promoted = false;
    if (next && winRate >= next.promoteRate) {
        user.group = next.name;
        promoted = true;
    } else {
        user.group = current.name;
    }
    return { group: getGroupInfo(user), promoted, winRate };
}


// ===================================================
// 3. 昇格戦（シャドバWB）
// ===================================================
// ランク帯が変わるところ（Beginner 3 → D0、D3 → C0 … AA3 → Master、Master → Grand Master 1）に MP が届くと「昇格戦」になる。
// 昇格戦は 3戦中2勝で昇格、2敗で失敗。昇格戦の間は MP が増減しない。
// 失敗すると MP が少し戻る（次の昇格戦まで、もう一度 MP を貯め直す）。
// 状態は localStorage の rankPromo_{ユーザー} に { from, target, results: [true,false,…] } で持つ。
const PROMO_WINS = 2;
const PROMO_GAMES = 3;
const PROMO_FAIL_BACK = 500;

function promoStorageKey(user) {
    const id = user && (user.id || user.username);
    return `rankPromo_${id || "guest"}`;
}

function getRankPromo(user) {
    try {
        const p = JSON.parse(localStorage.getItem(promoStorageKey(user)) || "null");
        return p && p.target ? p : null;
    } catch (e) {
        return null;
    }
}

function setRankPromo(user, promo) {
    try {
        if (promo) localStorage.setItem(promoStorageKey(user), JSON.stringify(promo));
        else localStorage.removeItem(promoStorageKey(user));
    } catch (e) { /* 保存できなくても続ける */ }
}

// 今のランクの次の「ランク帯の入り口」（同じ帯の中なら null を返さず、次の帯の最初のランク）
function nextTierRank(rankName) {
    const i = RANK_TABLE.findIndex(r => r.name === rankName);
    if (i < 0) return null;
    const tier = rankTierKey(rankName);
    for (let j = i + 1; j < RANK_TABLE.length; j++) {
        if (rankTierKey(RANK_TABLE[j].name) !== tier) return RANK_TABLE[j];
    }
    return null;
}

// 昇格戦の勝ち数・負け数
function promoCount(promo) {
    const r = (promo && promo.results) || [];
    return { wins: r.filter(Boolean).length, losses: r.filter(x => !x).length };
}

// MP の増減と昇格戦をまとめて処理する（user.mp を書き換える）。
//   gain: 獲得 MP（負けたときは負の値）
//   countsForPromo: この試合を昇格戦として数えるか（ランクマッチ = true、ステージ = false）
// 戻り値: { event: null|"start"|"continue"|"success"|"fail", promo, mpGain, oldRank, newRank }
function applyRankMp(user, gain, isWin, { countsForPromo = true } = {}) {
    const oldMp = user.mp || 0;
    const oldRank = getRankInfo(oldMp).name;
    let promo = getRankPromo(user);
    let event = null;

    if (promo) {
        if (!countsForPromo) return { event: null, promo, mpGain: 0, oldRank, newRank: oldRank };
        promo.results = (promo.results || []).concat([!!isWin]).slice(0, PROMO_GAMES);
        const { wins, losses } = promoCount(promo);
        const target = RANK_TABLE.find(r => r.name === promo.target);
        if (wins >= PROMO_WINS && target) {
            user.mp = target.minMp;
            event = "success";
            setRankPromo(user, null);
        } else if (losses > PROMO_GAMES - PROMO_WINS && target) {
            const from = RANK_TABLE.find(r => r.name === promo.from) || RANK_TABLE[0];
            user.mp = Math.max(from.minMp, target.minMp - PROMO_FAIL_BACK);
            event = "fail";
            setRankPromo(user, null);
        } else {
            event = "continue";
            setRankPromo(user, promo);
        }
        return { event, promo, mpGain: (user.mp || 0) - oldMp, oldRank, newRank: getRankInfo(user.mp || 0).name };
    }

    let newMp = Math.max(0, oldMp + gain);
    const next = gain > 0 ? nextTierRank(oldRank) : null;
    if (next && newMp >= next.minMp) {
        // 帯の入り口の手前で止めて、昇格戦を始める
        newMp = next.minMp - 1;
        promo = { from: oldRank, target: next.name, results: [] };
        setRankPromo(user, promo);
        event = "start";
    }
    user.mp = newMp;
    return { event, promo, mpGain: newMp - oldMp, oldRank, newRank: getRankInfo(newMp).name };
}

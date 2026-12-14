// デッキの自動作成（自動編成・おまかせ編成）
// - カードの強さを数値にして、強い順に選ぶ
// - コストごとに目安の枚数を決めて、低コストに偏らないようにする
// - 自分で入れたカードがあれば、それを残して相性の良いカードを優先する
const DeckBuilder = (() => {
    const DECK = 40, SAME = 3;
    // コストごとの目安枚数（合計40）。8は8コスト以上
    const CURVE = { 1: 3, 2: 7, 3: 7, 4: 7, 5: 5, 6: 4, 7: 4, 8: 3 };
    const MAX_SPELL = 10, MAX_NEUTRAL = 10;
    const NO_AUTO = ["福島柊也"];

    const RARITY = { "ブロンズ": 0.6, "シルバー": 1.2, "ゴールド": 2.0, "レジェンド": 3.0 };
    const KW = { "守護": 0.6, "疾走": 1.8, "突進": 1.0, "ドレイン": 1.0, "シールド": 1.2, "必殺": 1.2, "威圧": 0.6, "オーラ": 0.6 };
    // 説明文に出てくる言葉ごとの強さ
    const WORDS = [["ドロー", 1.0], ["全体", 1.0], ["破壊", 1.0], ["消滅", 1.5], ["割り振る", 1.2], ["ダメージ", 0.4], ["回復", 0.3],
        ["召喚", 0.6], ["トークン", 0.4], ["ラストワード", 0.4], ["+", 0.3], ["自分のリーダーに", -1.5]];
    // 相性を見るための特徴
    const TAGS = { lastword: /ラストワード/, guard: /守護/, heal: /回復/, token: /トークン|人形|召喚/,
        grave: /墓地/, hand: /手札|捨て/, destroy: /破壊/, draw: /ドロー|引く/, aoe: /全体/,
        leader: /リーダー/, turnEnd: /ターン終了/, attack: /攻撃時|攻撃する/, buff: /強化|攻撃力\+|体力\+/,
        rush: /突進|疾走/, dmg: /ダメージ/, debuff: /攻撃力-|体力-/, steal: /奪|略奪|支配/, drain: /ドレイン/, banish: /消滅/ };

    // クラスごとの特色（優先する特徴・コスト配分・スペルの上限）
    // 同じ強さのカードなら、そのクラスらしいカードが入るようにする
    const CLASS_STYLE = {
        "貴族": { tags: { buff: 1.2, debuff: 1.2, drain: 1.0, aoe: 0.6 } },
        "怪物": { tags: { rush: 1.5, dmg: 1.0, attack: 0.8 },  // 速攻型: 低〜中コスト多め
            curve: { 1: 4, 2: 8, 3: 8, 4: 7, 5: 5, 6: 3, 7: 3, 8: 2 } },
        "幽霊": { tags: { lastword: 1.5, grave: 1.2, heal: 0.6, debuff: 0.6 } },
        "魔女": { tags: { hand: 1.0, draw: 1.0, dmg: 0.8, aoe: 1.0, banish: 1.2 }, spell: 1.5, maxSpell: 16 },
        "人形": { tags: { token: 1.8, buff: 0.8 },              // 横に並べる型
            curve: { 1: 4, 2: 8, 3: 7, 4: 7, 5: 5, 6: 4, 7: 3, 8: 2 } },
        "狩人": { tags: { guard: 1.8, lastword: 0.6, heal: 0.6 }, // 守り型: 中〜高コスト多め
            curve: { 1: 2, 2: 6, 3: 7, 4: 7, 5: 6, 6: 5, 7: 4, 8: 3 } },
        "海賊": { tags: { steal: 1.8, destroy: 1.0, grave: 0.8, draw: 0.6 } },
    };

    const bucket = (c) => Math.max(1, Math.min(8, c.cost || 1));
    const isSpell = (c) => c.type === TYPE.SPELL;
    const text = (c) => `${c.desc || ""} ${(c.keywords || []).join(" ")}`;

    function score(c) {
        let s = RARITY[c.rarity] || 0.6;
        if (isSpell(c)) s += 1.5;
        else s += (c.attack * 1.2 + Math.min(c.hp, c.cost + 3) * 0.8) - (2 * c.cost + 1) * 0.9; // コストに対してステータスが高いほど強い（攻撃力を重く、体力は多すぎる分を数えない）
        (c.keywords || []).forEach((k) => { s += KW[k] || 0.4; });
        const d = c.desc || "";
        WORDS.forEach(([w, v]) => { if (d.includes(w)) s += v; });
        // 傀儡トークン（3/3）を出すカードは、出す数だけ強い
        const pup = d.match(/(?:傀儡トークン|「操り人形」)を(\d)体(?!手札)/);
        if (pup) s += 0.35 * Number(pup[1]);
        if (c.implemented === false) s -= 5;
        return s;
    }
    const tagsOf = (c) => Object.keys(TAGS).filter((t) => TAGS[t].test(text(c)));

    // opts: { cls, pool, locked: Map(id→枚数), noise: 0〜 }
    // 戻り値: Map(id→枚数)
    function build({ cls, pool, locked = new Map(), noise = 0 }) {
        const deck = new Map(locked);
        const total = () => [...deck.values()].reduce((a, b) => a + b, 0);
        const style = CLASS_STYLE[cls] || { tags: {} };
        const maxSpell = style.maxSpell || MAX_SPELL;
        // 自動では入れないカード（自分で入れたものは残す）
        const cards = pool.filter((c) => (c.class === cls || c.class === CLASS.NEUTRAL) &&
            (!NO_AUTO.includes(c.name) || locked.has(c.id)));
        const byId = new Map(cards.map((c) => [c.id, c]));

        // 入れてあるカードの特徴を数える
        const want = {};
        locked.forEach((n, id) => {
            const c = byId.get(id);
            if (c) tagsOf(c).forEach((t) => { want[t] = (want[t] || 0) + n; });
        });
        const lockedN = [...locked.values()].reduce((a, b) => a + b, 0) || 1;

        const value = (c) => {
            let v = score(c);
            if (c.class === CLASS.NEUTRAL) v -= 0.6; // クラスカードを少し優先
            let own = 0; // クラスの特色に合うか
            tagsOf(c).forEach((t) => { own += style.tags[t] || 0; });
            v += Math.min(own, 2.5);
            if (isSpell(c) && style.spell) v += style.spell;
            let syn = 0;
            tagsOf(c).forEach((t) => { if (want[t]) syn += 1.5 * Math.min(1, want[t] / Math.min(lockedN, 6)); });
            v += Math.min(syn, 3);
            if (noise) v += (Math.random() - 0.5) * noise;
            return v;
        };
        const ranked = cards.map((c) => ({ c, v: value(c) })).sort((a, b) => b.v - a.v);

        const need = { ...(style.curve || CURVE) };
        let spells = 0, neutral = 0;
        deck.forEach((n, id) => {
            const c = byId.get(id); if (!c) return;
            need[bucket(c)] -= n;
            if (isSpell(c)) spells += n;
            if (c.class === CLASS.NEUTRAL) neutral += n;
        });

        const add = (c, max) => {
            const have = deck.get(c.id) || 0;
            let n = Math.min(SAME - have, max, DECK - total());
            if (isSpell(c)) n = Math.min(n, maxSpell - spells);
            if (c.class === CLASS.NEUTRAL) n = Math.min(n, MAX_NEUTRAL - neutral);
            if (n <= 0) return 0;
            deck.set(c.id, have + n);
            if (isSpell(c)) spells += n;
            if (c.class === CLASS.NEUTRAL) neutral += n;
            need[bucket(c)] -= n;
            return n;
        };

        // 1) コストごとの目安が埋まるまで、そのコストの強いカードから入れる
        for (const { c } of ranked) {
            if (total() >= DECK) break;
            const b = bucket(c);
            if (need[b] <= 0) continue;
            // 残り1〜2枠なら、その枚数だけ入れる
            add(c, need[b]);
        }
        // 2) 目安が埋められなかった分は、近いコストの強いカードで埋める
        for (const { c } of ranked) {
            if (total() >= DECK) break;
            add(c, SAME);
        }
        return deck;
    }

    return { build, score, CURVE, CLASS_STYLE };
})();

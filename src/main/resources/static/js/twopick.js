// js/twopick.js
// 2Pick（シャドバ ワールズビヨンドのルールに合わせる）
//  1. 7クラス全部から選べる。各クラスには「そのクラスのレジェンド＋もう1枚」が提示され、選んだクラスの2枚が最初の2枚になる
//  2. そのあと2枚1組を2つ提示 → どちらかの組を選ぶ、を14回（合計30枚）
//     提示されるレアリティは回ごとに決まっている（ブロンズ／シルバー中心、6回目と14回目に強いカード）
//  3. 引き直しは1回の挑戦で2回まで（引き直した提示はレアリティがランダム）
//  4. 7勝するか2敗するまで対戦。勝ち数に応じてコイン
// 保存先: localStorage の twoPickRun

const TwoPick = {
    ROUNDS: 14,            // クラス選択のあとの選択回数
    DECK_SIZE: 30,
    MAX_WINS: 7,
    MAX_LOSSES: 2,
    REROLLS: 2,
    KEY: "twoPickRun",
    // 何回目に何のレアリティを出すか（1〜14回目）。14回目は「ゴールドかレジェンド（レジェンドを必ず含む）」
    RARITY_BY_ROUND: ["ブロンズ", "シルバー", "ブロンズ", "シルバー", "ブロンズ", "ゴールド", "ブロンズ",
        "シルバー", "ブロンズ", "シルバー", "ブロンズ", "シルバー", "ブロンズ", "ゴールド/レジェンド"],
    // 勝ち数ごとの報酬コイン（0〜7勝）。7勝で 1000 コイン＋称号「2Pick王者」
    REWARD_COIN: [0, 50, 100, 150, 250, 350, 500, 1000],
    CLASSES: () => [CLASS.NOBLE, CLASS.MONSTER, CLASS.GHOST, CLASS.WITCH, CLASS.PUPPET, CLASS.HUNTER, CLASS.PIRATE],

    load() {
        try { return JSON.parse(localStorage.getItem(TwoPick.KEY) || "null"); } catch (e) { return null; }
    },
    save(run) { localStorage.setItem(TwoPick.KEY, JSON.stringify(run)); },
    clear() { localStorage.removeItem(TwoPick.KEY); },

    pool(cls) {
        return CARD_DATABASE.filter((c) => !c.isToken && c.implemented !== false && (c.class === cls || c.class === CLASS.NEUTRAL));
    },
    rand(list) { return list[Math.floor(Math.random() * list.length)]; },

    // 無所属のカードが出る割合（クラスのカードと同じ確率だと半分近くが無所属になってしまうので抑える）
    NEUTRAL_RATE: 0.15,

    // レアリティを指定して1枚（そのレアリティが無ければ全体から）
    // neutralOk=false ならクラスのカードだけ。true でも NEUTRAL_RATE の確率でしか無所属は出さない
    drawOne(cls, rarity, exclude, neutralOk = true) {
        const useNeutral = neutralOk && Math.random() < TwoPick.NEUTRAL_RATE;
        const base = TwoPick.pool(cls).filter((c) => !exclude.has(c.id));
        const side = base.filter((c) => (c.class === CLASS.NEUTRAL) === useNeutral);
        const all = side.length ? side : base;
        const list = rarity ? all.filter((c) => c.rarity === rarity) : all;
        return TwoPick.rand(list.length ? list : all);
    },

    // 回ごとの提示：2枚1組を2つ（4枚とも別のカード）
    offer(cls, round, random = false) {
        const used = new Set();
        const take = (r) => { const c = TwoPick.drawOne(cls, r, used); used.add(c.id); return c.id; };
        const spec = TwoPick.RARITY_BY_ROUND[round - 1];
        if (random) return [[take(null), take(null)], [take(null), take(null)]];
        if (spec === "ゴールド/レジェンド") {
            // 少なくとも1枚はレジェンド
            const legendPair = Math.random() < 0.5 ? 0 : 1;
            return [0, 1].map((i) => i === legendPair
                ? [take("レジェンド"), take(Math.random() < 0.5 ? "レジェンド" : "ゴールド")]
                : [take(Math.random() < 0.3 ? "レジェンド" : "ゴールド"), take("ゴールド")]);
        }
        return [[take(spec), take(spec)], [take(spec), take(spec)]];
    },

    // 新しく始める：7クラスそれぞれに「レジェンド＋もう1枚」を提示
    start() {
        const run = {
            state: "class",
            classOptions: TwoPick.CLASSES().map((cls) => {
                const legends = CARD_DATABASE.filter((c) => c.class === cls && c.rarity === "レジェンド" && !c.isToken);
                const legend = TwoPick.rand(legends);
                // もう1枚は「レジェンド」か「ゴールド」（半々）
                const other = TwoPick.drawOne(cls, Math.random() < 0.5 ? "レジェンド" : "ゴールド", new Set([legend.id]), false);
                return { cls, cards: [legend.id, other.id] };
            }),
            cls: null, deck: [], round: 0, offer: null, rerolls: TwoPick.REROLLS, rerolled: false,
            wins: 0, losses: 0, results: [], startedAt: Date.now(),
        };
        TwoPick.save(run);
        return run;
    },

    chooseClass(run, cls) {
        const opt = run.classOptions.find((o) => o.cls === cls);
        run.cls = cls;
        run.deck = opt ? [...opt.cards] : [];
        run.state = "pick";
        run.round = 1;
        run.rerolled = false;
        run.offer = TwoPick.offer(cls, run.round);
        TwoPick.save(run);
        return run;
    },

    pick(run, index) {
        run.deck.push(...run.offer[index]);
        if (run.deck.length >= TwoPick.DECK_SIZE || run.round >= TwoPick.ROUNDS) {
            run.deck = run.deck.slice(0, TwoPick.DECK_SIZE);
            run.state = "battle";
            run.offer = null;
        } else {
            run.round++;
            run.rerolled = false;
            run.offer = TwoPick.offer(run.cls, run.round);
        }
        TwoPick.save(run);
        return run;
    },

    // 引き直し（引き直した提示はレアリティがランダム）
    reroll(run) {
        if (run.rerolls <= 0 || run.state !== "pick") return run;
        run.rerolls--;
        run.rerolled = true;
        run.offer = TwoPick.offer(run.cls, run.round, true);
        TwoPick.save(run);
        return run;
    },

    record(isWin) {
        const run = TwoPick.load();
        if (!run || run.state !== "battle") return null;
        if (isWin) run.wins++; else run.losses++;
        run.results.push(isWin ? "W" : "L");
        if (run.wins >= TwoPick.MAX_WINS || run.losses >= TwoPick.MAX_LOSSES) run.state = "done";
        TwoPick.save(run);
        return run;
    },

    reward(run) {
        const w = Math.min(TwoPick.MAX_WINS, run.wins);
        return { coin: TwoPick.REWARD_COIN[w], title: w >= TwoPick.MAX_WINS };
    },

    claimReward() {
        const run = TwoPick.load();
        if (!run || run.state !== "done" || run.rewarded) return null;
        const r = TwoPick.reward(run);
        const user = JSON.parse(localStorage.getItem("user") || "{}");
        user.coin = (user.coin || 0) + r.coin;
        user.twoPickBest = Math.max(user.twoPickBest || 0, run.wins);
        localStorage.setItem("user", JSON.stringify(user));
        if (r.title && typeof Cosmetics !== "undefined") Cosmetics.grant("title_2pick");
        run.rewarded = true;
        TwoPick.save(run);
        return r;
    },
};

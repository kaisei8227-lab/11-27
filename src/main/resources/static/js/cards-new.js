// Gothic Duel 新カード（No.592〜1288）の効果と、新しい仕組み（場に置く魔法・操り人形・財宝・常在効果など）
// effects.js と cards.js の後に読み込む。cards-new-data.js が先に要る
// 対戦シミュレーターで全クラスのバランスを確かめた設定（操り人形はコスト2以下だけ破壊・財宝は1ダメージ）をそのまま使う
(function () {
// シミュレーター用に作った部分の設定を、本番の値に固定する
const process = { env: { MARI_EVO: "1", MARI_VAR: "destroy,cost2", TREASURE_DMG: "1" } };
// ----- 新カード 300枚（No.592〜891）: 効果文から効果を組み立てる -----
const NEW_RAW = window.GD_NEW_CARDS.set300;
const CLS_MAP = {"貴族":CLASS.NOBLE,"怪物":CLASS.MONSTER,"幽霊":CLASS.GHOST,"魔女":CLASS.WITCH,"人形":CLASS.PUPPET,"狩人":CLASS.HUNTER,"海賊":CLASS.PIRATE,"無所属":CLASS.NEUTRAL};
const KW_MAP = {"道連れ":null,"死にたがり":null,"正義の心":null,"守る意思":null,"威圧":KEYWORD.INTIMIDATE,"突進":KEYWORD.RUSH,"守護":KEYWORD.WARD,"疾走":KEYWORD.STORM,"ドレイン":KEYWORD.DRAIN,"シールド":KEYWORD.SHIELD};
const UNPARSED = {};
const PUPPET_ID = 99001, TREASURE_ID = 99002;
const num = (s) => Number(s);
const threat = (game) => (a, b) => Rules.attackOf(game, b) - Rules.attackOf(game, a);
// プレイヤーが選んだ対象（c.target）: その効果で最初に「1体」を選ぶところで使う。選べない対象なら自動で選ぶ
function takeChosen(c, side, f) {
  const t = c && c.target;
  if (!t || t.isLeader || c.__chosenUsed) return null;
  const field = side === "foe" ? c.opponent.field : c.player.field;
  if (!field.includes(t) || (f && !f(t))) return null;
  if (side === "foe" && t.keywords && t.keywords.has(KEYWORD.AURA)) return null;
  c.__chosenUsed = true;
  return t;
}
// 相手をN体: 選んだ対象があれば1体目にする
function pickN(c, n) { const first = n === 1 ? takeChosen(c, "foe") : null; const rest = [...c.opponent.field].filter((x) => x !== first).sort(threat(c.game)).slice(0, n - (first ? 1 : 0)); return first ? [first, ...rest] : rest; }
function pickEnemy(ctx, f = () => true) { return takeChosen(ctx, "foe", f) || ctx.opponent.field.filter(f).sort(threat(ctx.game))[0]; }
function addPuppetsToHand(p, n) { for (let i = 0; i < n; i++) Fx.addToHand(p, createCardInstance(PUPPET_ID)); }
// 操り人形: 場に出た時に自動で進化（+2/+2・突進）し、相手の場で一番コストの低いカードを消滅
function marionetteEvolve(t, game, p) {
  if (process.env.MARI_EVO !== "1") return;
  t.evolved = true; Fx.buff(t, 2, 2); Fx.giveKeyword(t, KEYWORD.RUSH);
  const opp = game.getOpponent(p); const low = [...opp.field].sort((a, b) => (a.cost || 0) - (b.cost || 0))[0];
  const V = (process.env.MARI_VAR || "").split(",");
  if (V.includes("cost2") && low && (low.cost || 0) > 2) return;
  if (V.includes("once")) { if (p.flags_mariTurn === p.turnCount) return; p.flags_mariTurn = p.turnCount; }
  if (V.includes("noban")) return;
  if (low) { if (V.includes("destroy")) Fx.destroy(low, game); else Fx.banish(low, game); }
}
function summonMarionettes(p, n, game) { const r=[]; for (let i = 0; i < n; i++) { const t = Fx.summonToken(p, "操り人形", 1, 1, { class: CLASS.PUPPET, keywords: [KEYWORD.RUSH] }); if (t) { t.isMarionette = true; r.push(t); if (game) { marionetteEvolve(t, game, p); emit(game, p, "marionetteEnter", { subject: t }); } } } return r; }
const marionettes = (p) => p.field.filter((c) => c.isMarionette);
// ===== 「〜するたび」の仕組み（シミュレーション用） =====
function emit(game, player, event, extra = {}) {
  if (!player) return;
  for (const card of [...player.field, ...(player.amulets || [])]) {
    const ps = card.passives; if (!ps) continue;
    for (const pv of ps) {
      if (pv.event !== event) continue;
      if (pv.once) { const key = player.turnCount + ":" + game.players.indexOf(game.current); if (card.flags["pv_" + event] === key) continue; card.flags["pv_" + event] = key; }
      if (!Fx.onField(player, card) && !(card.isAmulet && (player.amulets || []).includes(card))) continue;
      pv.fn({ game, player, opponent: game.getOpponent(player), self: card, ...extra });
    }
  }
}
let HEAL_DEPTH = 0;
(function patchEngine() {
  const origDestroy = Fx.destroy.bind(Fx);
  Fx.destroy = function (card, game, opts) {
    if (!card) return;
    const owner = game.getOwner(card); if (!owner) return origDestroy(card, game, opts);
    const hadWard = card.keywords && card.keywords.has(KEYWORD.WARD);
    origDestroy(card, game, opts);
    if (Fx.onField(owner, card)) return; // 破壊されなかった
    if (card.type === TYPE.FOLLOWER) emit(game, owner, "allyDestroyed", { subject: card });
    if (card.isMarionette) emit(game, owner, "marionetteDestroyed", { subject: card });
    if (hadWard) emit(game, owner, "wardDestroyed", { subject: card });
    if (card.hasLW) emit(game, owner, "lastword", { subject: card });
  };
  const origHeal = Fx.healLeader.bind(Fx);
  Fx.healLeader = function (player, amount) {
    const before = player.leader.hp; origHeal(player, amount);
    if (player.leader.hp > before && HEAL_DEPTH < 3 && player.__game) { HEAL_DEPTH++; try { emit(player.__game, player, "leaderHeal"); } finally { HEAL_DEPTH--; } }
  };
  const origAttack = Rules.attack.bind(Rules);
  Rules.attack = function (game, attacker, defender) {
    const owner = game.getOwner(attacker);
    if (attacker && attacker.isMarionette && owner) emit(game, owner, "marionetteAttack", { subject: attacker });
    // 「攻撃するたび」の効果（破壊→ラストワードなど）で攻撃したカードや攻撃先がいなくなったら、攻撃は止まる
    if (owner && !game.getOwner(attacker)) return true;
    if (!defender.isLeader && !game.getOwner(defender)) { attacker.attacksUsed++; return true; }
    return origAttack(game, attacker, defender);
  };
  const origEndTurn = Rules.endTurn.bind(Rules);
  Rules.endTurn = function (game, player) {
    origEndTurn(game, player);
    for (const p of game.players) for (let i = 0; i < 3 * (p.miraMagic || 0); i++) p.graveyard.push(createToken("魂", 0, 0, { class: CLASS.GHOST }));
  };
  const origCreateGame = Rules.createGame.bind(Rules);
  Rules.createGame = function (p1, p2, opts) {
    const g = origCreateGame(p1, p2, opts);
    p1.__game = g; p2.__game = g;
    g.onCardPlayed = onCardPlayedHook;
    return g;
  };
})();
function onCardPlayedHook(player, card) {
  const game = this;
  if (card.type === TYPE.SPELL) {
    if (player.spellTurn !== player.turnCount) { player.spellTurn = player.turnCount; player.spellsThisTurn = 0; }
    player.spellsThisTurn++;
    emit(game, player, "spell", { subject: card });
  }
  if (card.id === TREASURE_ID) emit(game, player, "treasure", { subject: card });
  if (card.isMode) emit(game, player, "mode", { subject: card });
  if (card.type === TYPE.FOLLOWER && player.playBuffTurn === player.turnCount) Fx.buff(card, player.playBuffAmt || 1, 0);
}

// 1つの効果（句）を関数に
const RULES = [
  [/^自分のリーダーの体力が(\d+)以下なら(.+)$/, (m) => { const f = compile(m[2]); return f ? (c) => { if (c.player.leader.hp <= num(m[1])) f(c); } : null; }],
  [/^自分の手札が(\d)枚以下なら(.+)$/, (m) => { const f = compile(m[2]); return f ? (c) => { if (c.player.hand.length <= num(m[1])) f(c); } : null; }],
  [/^このターン中、手札から出したクリーチャーの攻撃力\+(\d)$/, (m) => (c) => { c.player.playBuffTurn = c.player.turnCount; c.player.playBuffAmt = num(m[1]); }],
  [/^相手のリーダーにこのターン使った魔法の数×(\d)ダメージ$/, (m) => (c) => Fx.damageLeader(c.opponent, (c.player.spellTurn === c.player.turnCount ? c.player.spellsThisTurn : 0) * num(m[1]))],
  [/^このターン中、次に使う魔法のコスト-(\d)$/, (m) => (c) => c.player.hand.filter((x) => x.type === TYPE.SPELL).forEach((x) => { x.cost = Math.max(0, x.cost - num(m[1])); x.costDownTurns = 1; })],
  [/^手札の魔法のコストをすべて0にする（このターン）$/, () => (c) => c.player.hand.filter((x) => x.type === TYPE.SPELL).forEach((x) => { x.cost = 0; x.costDownTurns = 1; })],
  [/^手札の人形のカードのコストをすべて-(\d)$/, (m) => (c) => c.player.hand.filter((x) => x.class === CLASS.PUPPET).forEach((x) => { x.cost = Math.max(0, x.cost - num(m[1])); })],
  [/^自分のPP\+(\d)（このターン）$/, (m) => (c) => { c.player.pp += num(m[1]); }],
  [/^自分の「操り人形」1体を破壊$/, () => (c) => { const t = marionettes(c.player)[0]; if (t) Fx.destroy(t, c.game); }],
  [/^自分の「操り人形」をすべて破壊$/, () => (c) => { const ms = marionettes(c.player); c.killedOwn = ms.length; ms.forEach((x) => Fx.destroy(x, c.game)); }],
  [/^破壊した数×(\d)ダメージを相手のリーダーに与える$/, (m) => (c) => Fx.damageLeader(c.opponent, (c.killedOwn || 0) * num(m[1]))],
  [/^それらの攻撃力\+(\d)$/, (m) => (c) => (c.lastSummoned || []).forEach((x) => Fx.buff(x, num(m[1]), 0))],
  [/^その攻撃力\+(\d)$/, (m) => (c) => { if (c.subject) Fx.buff(c.subject, num(m[1]), 0); }],
  [/^攻撃力\+(\d)$/, (m) => (c) => Fx.buff(c.self, num(m[1]), 0)],
  [/^攻撃力\+(\d)・体力\+(\d)$/, (m) => (c) => Fx.buff(c.self, num(m[1]), num(m[2]))],
  [/^自分の「操り人形」全体が疾走を得る$/, () => (c) => marionettes(c.player).forEach((x) => Fx.giveKeyword(x, KEYWORD.STORM))],
  [/^このカードのコピーを1枚手札に加える$/, () => (c) => Fx.addToHand(c.player, createCardInstance(c.self.id))],
  [/^このカードのコピーを1体場に出す$/, () => (c) => Fx.summon(c.player, c.self.id)],
  [/^自分のリーダーを破壊した数×(\d)回復$/, (m) => (c) => Fx.healLeader(c.player, (c.killed || 0) * num(m[1]))],
  [/^相手のリーダーに破壊した数×(\d)ダメージ$/, (m) => (c) => Fx.damageLeader(c.opponent, (c.killed || 0) * num(m[1]))],
  [/^相手のリーダーに手札の「財宝」の数×(\d)ダメージ$/, (m) => (c) => Fx.damageLeader(c.opponent, c.player.hand.filter((x) => x.id === TREASURE_ID).length * num(m[1]))],
  [/^自分のリーダーを手札の「操り人形」の数×(\d)回復$/, (m) => (c) => Fx.healLeader(c.player, c.player.hand.filter((x) => x.id === PUPPET_ID).length * num(m[1]))],
  [/^破壊したら相手のカード1体に(\d)ダメージ$/, (m) => (c) => { if (c.killed) { const t = pickEnemy(c); if (t) Fx.damage(t, num(m[1]), c.game); } }],
  [/^墓地にカードが(\d)枚以上あればさらに相手のカード1体に(\d)ダメージ$/, (m) => (c) => { if (c.player.graveyard.length >= num(m[1])) { const t = pickEnemy(c); if (t) Fx.damage(t, num(m[2]), c.game); } }],
  [/^墓地のカード(\d)枚ごとに自分のリーダーを(\d)回復（最大(\d+)）$/, (m) => (c) => Fx.healLeader(c.player, Math.min(num(m[3]), Math.floor(c.player.graveyard.length / num(m[1])) * num(m[2])))],
  [/^カードを(\d)枚引き、手札を(\d)枚捨てる$/, (m) => (c) => { Fx.draw(c.player, num(m[1])); for (let i=0;i<num(m[2]);i++) Fx.discardLowestCost(c.player); }],
  [/^カードを(\d)枚引き、自分のリーダーを(\d+)回復$/, (m) => (c) => { Fx.draw(c.player, num(m[1])); Fx.healLeader(c.player, num(m[2])); }],
  [/^カードを(\d)枚引き、「財宝」を(\d)枚手札に加える$/, (m) => (c) => { Fx.draw(c.player, num(m[1])); for (let i=0;i<num(m[2]);i++) Fx.addToHand(c.player, createCardInstance(TREASURE_ID)); }],
  [/^カードを(\d)枚引き、相手のリーダーに(\d+)ダメージ$/, (m) => (c) => { Fx.draw(c.player, num(m[1])); Fx.damageLeader(c.opponent, num(m[2])); }],
  [/^カードを(\d)枚引き、自分のPP\+(\d)（このターン）$/, (m) => (c) => { Fx.draw(c.player, num(m[1])); c.player.pp += num(m[2]); }],
  [/^カードを(\d)枚引(く|き)/, (m) => (c) => Fx.draw(c.player, num(m[1]))],
  [/^手札を(\d)枚捨てる$/, (m) => (c) => { for (let i=0;i<num(m[1]);i++) Fx.discardLowestCost(c.player); }],
  [/^自分のリーダーを最大まで回復/, () => (c) => Fx.healLeader(c.player, 99)],
  [/^自分のリーダーを(\d+)回復し、?カードを(\d)枚引く$/, (m) => (c) => { Fx.healLeader(c.player, num(m[1])); Fx.draw(c.player, num(m[2])); }],
  [/^自分のリーダーを(\d+)回復/, (m) => (c) => Fx.healLeader(c.player, num(m[1]))],
  [/^自分のリーダーを相手のカードの数×(\d)回復$/, (m) => (c) => Fx.healLeader(c.player, num(m[1]) * c.opponent.field.length)],
  [/^自分のリーダーに(\d+)ダメージ$/, (m) => (c) => Fx.damageLeader(c.player, num(m[1]))],
  [/^相手のリーダーに(\d+)ダメージ$/, (m) => (c) => Fx.damageLeader(c.opponent, num(m[1]))],
  [/^相手のリーダーと相手のカード全体に(\d)ダメージ$/, (m) => (c) => { Fx.damageAll(c.opponent, num(m[1]), c.game); Fx.damageLeader(c.opponent, num(m[1])); }],
  [/^相手のカード全体に(\d)ダメージ$/, (m) => (c) => { const n0=c.opponent.field.length; Fx.damageAll(c.opponent, num(m[1]), c.game); c.killed = n0 - c.opponent.field.length; }],
  [/^破壊した数だけカードを引く$/, () => (c) => Fx.draw(c.player, c.killed || 0)],
  [/^破壊したらカードを(\d)枚引く$/, (m) => (c) => { if (c.killed) Fx.draw(c.player, num(m[1])); }],
  [/^相手のカード1体に(\d)ダメージ$/, (m) => (c) => { const t = pickEnemy(c); if (t) { Fx.damage(t, num(m[1]), c.game); c.killed = t.hp <= 0 ? 1 : 0; } }],
  [/^相手のカードかリーダー1つに(\d)ダメージ$/, (m) => (c) => Fx.damage(c.target && c.target.isLeader ? c.opponent.leader : (pickEnemy(c) || c.opponent.leader), num(m[1]), c.game)],
  [/^相手のカード(?:かリーダー)?にランダムに1ダメージを(\d)回$|^相手のカードに1ダメージを(\d)回ランダムに与える$/, (m) => (c) => Fx.splitDamage(c.opponent, num(m[1]||m[2]), c.game)],
  [/^相手のカード全体を破壊（攻撃力(\d)以上）$/, (m) => (c) => [...c.opponent.field].filter(x=>x.attack>=num(m[1])).forEach(x=>Fx.destroy(x,c.game))],
  [/^相手のカード全体を破壊$/, () => (c) => [...c.opponent.field].forEach((x) => Fx.destroy(x, c.game))],
  [/^相手のカード全体を消滅$/, () => (c) => [...c.opponent.field].forEach((x) => Fx.banish(x, c.game))],
  [/^攻撃力(\d)以上の相手のカード1体を破壊$/, (m) => (c) => Fx.destroy(pickEnemy(c, (x) => x.attack >= num(m[1])), c.game)],
  [/^相手の攻撃力が最も高いカード1体を破壊$/, () => (c) => Fx.destroy(pickEnemy(c), c.game)],
  [/^相手のカード(\d)体を破壊/, (m) => (c) => pickN(c, num(m[1])).forEach((x) => Fx.destroy(x, c.game))],
  [/^相手の体力(\d)以下のカード1体を消滅$|^相手のカード1体を消滅させる（体力(\d)以下）$/, (m) => (c) => Fx.banish(pickEnemy(c, (x) => x.hp <= num(m[1]||m[2])), c.game)],
  [/^相手のコストが最も低いカード1体を消滅$/, () => (c) => Fx.banish([...c.opponent.field].sort((a, b) => a.cost - b.cost)[0], c.game)],
  [/^相手のカード(\d)体を消滅$/, (m) => (c) => pickN(c, num(m[1])).forEach((x) => Fx.banish(x, c.game))],
  [/^相手のカード1体を消滅/, () => (c) => Fx.banish(pickEnemy(c), c.game)],
  [/^相手のカード1体を自分の場に移す（体力(\d)以下）$/, (m) => (c) => { const t = pickEnemy(c, (x) => x.hp <= num(m[1])); if (t) Fx.takeControl(t, c.game, c.player); }],
  [/^相手のカード全体を(\d)ターン行動不能にする$/, (m) => (c) => Fx.stunAll(c.opponent, num(m[1]))],
  [/^相手のカード1体を(\d)ターン行動不能にする$/, (m) => (c) => Fx.stun(pickEnemy(c), num(m[1]))],
  [/^相手のカード全体の攻撃力-(\d)$/, (m) => (c) => c.opponent.field.forEach((x) => Fx.tempAttack(x, -num(m[1]), 1))],
  [/^相手のカード1体の攻撃力-(\d)$/, (m) => (c) => { const t = pickEnemy(c); if (t) Fx.buff(t, -num(m[1]), 0); }],
  [/^自分の場のカード全体の攻撃力\+(\d)・体力\+(\d)$/, (m) => (c) => Fx.buffAll(c.player, num(m[1]), num(m[2]))],
  [/^自分の場のカード全体の攻撃力\+(\d)（このターンのみ）$/, (m) => (c) => c.player.field.forEach((x) => Fx.tempAttack(x, num(m[1]), 1))],
  [/^自分の場のカード全体の攻撃力\+(\d)$/, (m) => (c) => Fx.buffAll(c.player, num(m[1]), 0)],
  [/^自分の場のカード全体の体力\+(\d)$/, (m) => (c) => Fx.buffAll(c.player, 0, num(m[1]))],
  [/^自分の場の他のカード全体の(攻撃力|体力)\+(\d)$/, (m) => (c) => Fx.others(c.player, c.self).forEach((x) => Fx.buff(x, m[1] === "攻撃力" ? num(m[2]) : 0, m[1] === "体力" ? num(m[2]) : 0))],
  [/^自分の場の他のカード1体の攻撃力\+(\d)$/, (m) => (c) => { const t = takeChosen(c, "ally", (x) => x !== c.self) || Fx.others(c.player, c.self)[0]; if (t) Fx.buff(t, num(m[1]), 0); }],
  [/^自分の場のカード1体の(攻撃力|体力)\+(\d)$/, (m) => (c) => { const t = takeChosen(c, "ally") || c.player.field[0]; if (t) Fx.buff(t, m[1] === "攻撃力" ? num(m[2]) : 0, m[1] === "体力" ? num(m[2]) : 0); }],
  [/^自分の場のカード全体にシールドと守護を付与$/, () => (c) => c.player.field.forEach((x) => { Fx.giveKeyword(x, KEYWORD.SHIELD); Fx.giveKeyword(x, KEYWORD.WARD); })],
  [/^自分の場のカード全体にシールドを付与$/, () => (c) => c.player.field.forEach((x) => Fx.giveKeyword(x, KEYWORD.SHIELD))],
  [/^「操り人形」を場がいっぱいになるまで出す$/, () => (c) => summonMarionettes(c.player, MAX_FIELD, c.game)],
  [/^「操り人形」を(\d)体場に出し、それらの攻撃力\+(\d)$/, (m) => (c) => summonMarionettes(c.player, num(m[1]), c.game).forEach((x) => Fx.buff(x, num(m[2]), 0))],
  [/^「操り人形」を(\d)体場に出す$/, (m) => (c) => { c.lastSummoned = summonMarionettes(c.player, num(m[1]), c.game); }],
  [/^「操り人形(?:（1\/1 突進）)?」を(\d)体手札に加え(る|、カードを(\d)枚引く)$/, (m) => (c) => { addPuppetsToHand(c.player, num(m[1])); if (m[3]) Fx.draw(c.player, num(m[3])); }],
  [/^自分の「操り人形」全体の攻撃力\+(\d)$/, (m) => (c) => marionettes(c.player).forEach((x) => Fx.buff(x, num(m[1]), 0))],
  [/^自分の場の「操り人形」全体の攻撃力\+(\d)・体力\+(\d)$/, (m) => (c) => marionettes(c.player).forEach((x) => Fx.buff(x, num(m[1]), num(m[2])))],
  [/^相手のカード1体に「操り人形」の数×(\d)ダメージ$/, (m) => (c) => { const t = pickEnemy(c); if (t) Fx.damage(t, num(m[1]) * marionettes(c.player).length, c.game); }],
  [/^自分の「操り人形」をすべて破壊し、破壊した数×(\d)ダメージを相手のリーダーに与える$/, (m) => (c) => { const ms = marionettes(c.player); ms.forEach((x) => Fx.destroy(x, c.game)); Fx.damageLeader(c.opponent, num(m[1]) * ms.length); }],
  [/^自分の「操り人形」1体を破壊し、カードを(\d)枚引く$/, (m) => (c) => { const t = marionettes(c.player)[0]; if (t) { Fx.destroy(t, c.game); Fx.draw(c.player, num(m[1])); } }],
  [/^「財宝」を(\d)枚手札に加え(る|、カードを(\d)枚引く)$/, (m) => (c) => { for (let i=0;i<num(m[1]);i++) Fx.addToHand(c.player, createCardInstance(TREASURE_ID)); if (m[3]) Fx.draw(c.player, num(m[3])); }],
  [/^「財宝（コスト0の魔法：カードを1枚引く）」を1枚手札に加える$/, () => (c) => Fx.addToHand(c.player, createCardInstance(TREASURE_ID))],
  [/^手札の「財宝」をすべて使う$/, () => (c) => { const ts = c.player.hand.filter((x) => x.id === TREASURE_ID); c.player.hand = c.player.hand.filter((x) => x.id !== TREASURE_ID); Fx.draw(c.player, ts.length); }],
  [/^手札の「(財宝|操り人形)」の数だけカードを引く$/, (m) => (c) => Fx.draw(c.player, c.player.hand.filter((x) => x.id === (m[1] === "財宝" ? TREASURE_ID : PUPPET_ID)).length)],
  [/^自分の墓地のクリーチャー(\d)体を場に出す$|^自分の墓地からランダムにクリーチャー(\d)体を場に出す$/, (m) => (c) => { for (let i = 0; i < num(m[1]||m[2]); i++) Fx.revive(c.player, Fx.randomOf(c.player.graveyard.filter((x) => x.type === TYPE.FOLLOWER && !x.isToken)), null, c.game); }],
  [/^山札から魔法を(\d)枚手札に加える$/, (m) => (c) => Fx.addSpellFromDeck(c.player, num(m[1]))],
  [/^(突進|疾走|守護|シールド)を得る$/, (m) => (c) => Fx.giveKeyword(c.self, KW_MAP[m[1]])],
  [/^攻撃力\+(\d)$/, (m) => (c) => Fx.buff(c.self, num(m[1]), 0)],
  [/^体力\+(\d)$/, (m) => (c) => Fx.buff(c.self, 0, num(m[1]))],
  [/^自分の手札が(\d)枚になるまでカードを引く$/, (m) => (c) => { const n = Math.max(0, num(m[1]) - c.player.hand.length); Fx.draw(c.player, n); c.drawn = n; }],
  [/^自分のリーダーに引いた枚数×(\d)ダメージ$/, (m) => (c) => Fx.damageLeader(c.player, (c.drawn || 0) * num(m[1]))],
  [/^自分の手札が(\d)枚以下ならカードを(\d)枚引く$/, (m) => (c) => { if (c.player.hand.length <= num(m[1])) Fx.draw(c.player, num(m[2])); }],
  [/^自分のリーダーの体力が(\d+)以下ならカードを(\d)枚引く$/, (m) => (c) => { if (c.player.leader.hp <= num(m[1])) Fx.draw(c.player, num(m[2])); }],
  [/^自分のリーダーの体力が(\d+)以下なら攻撃力\+(\d)・体力\+(\d)$/, (m) => (c) => { if (c.player.leader.hp <= num(m[1])) Fx.buff(c.self, num(m[2]), num(m[3])); }],
  [/^墓地にカードが(\d+)枚以上あれば攻撃力\+(\d)$/, (m) => (c) => { if (c.player.graveyard.length >= num(m[1])) Fx.buff(c.self, num(m[2]), 0); }],
  [/^墓地にカードが(\d+)枚以上あれば相手のカード全体に(\d)ダメージ$/, (m) => (c) => { if (c.player.graveyard.length >= num(m[1])) Fx.damageAll(c.opponent, num(m[2]), c.game); }],
  [/^墓地にカードが(\d)枚以上あればさらに(\d)枚引く$/, (m) => (c) => { if (c.player.graveyard.length >= num(m[1])) Fx.draw(c.player, num(m[2])); }],
  [/^墓地のカード(\d)枚ごとにカードを1枚引く（最大(\d)枚）$/, (m) => (c) => Fx.draw(c.player, Math.min(num(m[2]), Math.floor(c.player.graveyard.length / num(m[1]))))],
  [/^墓地のカード10枚を消費して、相手のカード全体を消滅$/, () => (c) => { if (c.player.graveyard.length >= 10) { c.player.graveyard.splice(0, 10); [...c.opponent.field].forEach((x) => Fx.banish(x, c.game)); } }],
  [/^相手の手札をランダムに1枚捨てさせる$/, () => (c) => Fx.discardRandom(c.opponent, 1)],
  [/^お互いの手札をすべて捨て、(\d)枚ずつ引く$/, (m) => (c) => { [c.player, c.opponent].forEach((p) => { p.graveyard.push(...p.hand); p.hand = []; Fx.draw(p, num(m[1])); }); }],
  [/^このターン中、自分のPP\+(\d)$/, (m) => (c) => { c.player.pp += num(m[1]); }],
  [/^このターン中、自分のPPを全回復$/, () => (c) => { c.player.pp = c.player.maxPp; }],
  [/^山札の上から3枚を見て、1枚を手札に加える$/, () => (c) => Fx.draw(c.player, 1)],
  [/^山札からレジェンドのカードを1枚手札に加える$/, () => (c) => { const i = c.player.deck.findIndex((x) => x.rarity === "レジェンド"); if (i >= 0) Fx.addToHand(c.player, c.player.deck.splice(i, 1)[0]); }],
  [/^ラストワード「相手のリーダーに(\d)ダメージ」を得る$/, (m) => (c) => { c.self.extraLW = (x) => Fx.damageLeader(x.opponent, num(m[1])); }],
  [/^(1ターンに2回攻撃できる|このカードは1ターンに2回攻撃できる)$/, () => (c) => { c.self.attacksPerTurn = 2; }],
];
function compile(text) {
  const t = text.trim().replace(/。$/, "");
  if (!t) return () => {};
  for (const [re, mk] of RULES) { const m = t.match(re); if (m) { const f = mk(m); return f; } }
  UNPARSED[t] = (UNPARSED[t] || 0) + 1;
  return null;
}
function compileSeq(text) {
  text = text.replace(/ダメージを与え、/g, "ダメージ。").replace(/回復し、/g, "回復。").replace(/破壊し、/g, "破壊。").replace(/手札に加え、/g, "手札に加える。").replace(/場に出し、/g, "場に出す。");
  const parts = text.split("。").map((s) => s.trim()).filter(Boolean);
  const fns = parts.map(compile);
  if (fns.some((f) => f === null)) return { fn: (c) => fns.forEach((f) => f && f(c)), partial: true };
  return { fn: (c) => fns.forEach((f) => f(c)), partial: false };
}
let NEW_STATS = { full: 0, partial: 0, vanilla: 0 };
function buildCard(r) {
  const card = {
    id: num(r["No."]), name: r["カード名"], class: CLS_MAP[r["クラス"]],
    type: r["種類"] === "魔法" ? TYPE.SPELL : TYPE.FOLLOWER, rarity: r["レアリティ"], cost: num(r["コスト"]),
    attack: r["攻撃力"] === "-" ? undefined : num(r["攻撃力"]), hp: r["体力"] === "-" ? undefined : num(r["体力"]),
    desc: r["効果"], keywords: r["キーワード"] === "-" ? [] : r["キーワード"].split("・").map((k) => KW_MAP[k]).filter(Boolean), isNew: true,
  };
  let e = r["効果"]; let partial = false;
  // 自分のNターン目以降に出たら自動で超進化
  let autoSuper = null;
  { const mm = e.match(/。自分の(\d+)ターン目以降に場に出た時、自動で超進化する$/); if (mm) { autoSuper = num(mm[1]); e = e.replace(mm[0], ""); } }
  // 嗅覚の鋭い魔犬ガルフ: 突進3体を破壊して黒竜を特殊召喚（鎖状態）
  if (/^場に出た時、自分の場に突進を持つクリーチャーが3体以上いるなら/.test(e)) {
    card.onPlay = (c) => {
      const rush = c.player.field.filter((x) => x.keywords.has(KEYWORD.RUSH));
      if (rush.length < 3) return;
      rush.forEach((x) => Fx.destroy(x, c.game, { force: true }));
      const d = Fx.summon(c.player, 667);
      if (d) Fx.stun(d, 1);
    };
    NEW_STATS.full++; return card;
  }
  // 霊媒師の少女ミラ: 進化時に「ミラの魔法」を置く
  if (/。進化時：「ミラの魔法」を場に置く/.test(e)) {
    e = e.replace(/。進化時：「ミラの魔法」を場に置く.*$/, "");
    card.onEvolve = (c) => { c.player.miraMagic = (c.player.miraMagic || 0) + 1; };
  }
  // 冥府の女王ペルセポネ: 墓地20枚以上で手札のコスト-5
  let persephone = null;
  if (/。場に出た時、自分の墓地が(\d+)枚以上なら、手札の(?:「[^」]+」以外の)?カードすべてのコスト-(\d)$/.test(e)) {
    const mm = e.match(/。場に出た時、自分の墓地が(\d+)枚以上なら、手札の(?:「[^」]+」以外の)?カードすべてのコスト-(\d)$/);
    persephone = { th: num(mm[1]), n: num(mm[2]) };
    e = e.replace(mm[0], "");
  }
  const wrapPersephone = () => { if (!persephone) return; const f = card.onPlay; card.onPlay = (c) => { if (f) f(c); if (c.player.graveyard.length >= persephone.th) c.player.hand.filter((x) => x.name !== card.name).forEach((x) => { x.cost = Math.max(0, x.cost - persephone.n); }); }; };
  if (/ラストワード|道連れ/.test(e)) card.hasLW = true;
  // 新しい特質（道連れ・死にたがり・正義の心）
  let m2;
  if (/^道連れ/.test(e)) { const rnd = /ランダム/.test(e); card.onDestroy = (c) => { const t = rnd ? Fx.randomOf(c.opponent.field) : pickEnemy(c); if (t) Fx.destroy(t, c.game); }; NEW_STATS.full++; return card; }
  if ((m2 = e.match(/^死にたがり（ゴースト(\d)体）/))) { const n = num(m2[1]); card.onPlay = (c) => { const ts = c.targets && c.targets.length ? c.targets : [...c.opponent.field].sort(threat(c.game)).slice(0, 2); ts.forEach((x) => Fx.destroy(x, c.game)); for (let i = 0; i < n; i++) { const g = Fx.summonToken(c.player, "ゴースト", 2, 2, { class: CLASS.GHOST, keywords: /必殺/.test(e) ? [KEYWORD.STORM, KEYWORD.BANE] : [KEYWORD.STORM] }); if (g) g.onTurnEnd = (cc) => { Fx.banish(cc.self, cc.game, { force: true }); if (/スケルトン/.test(e)) Fx.summonToken(cc.player, "スケルトン", 3, 5, { class: CLASS.GHOST, keywords: [KEYWORD.WARD] }); }; } }; NEW_STATS.full++; return card; }
  if (/^守る意思/.test(e)) { const atkUp = /攻撃力\+1/.test(e) ? 1 : 0; card.onPlay = (c) => Fx.buffAll(c.player, atkUp, 3); NEW_STATS.full++; return card; }
  if (/^正義の心/.test(e)) { const rest = e.split("。").slice(1).join("。"); const s2 = rest ? compileSeq(rest.replace(/^ラストワード：/, "")) : null; const isLW = /ラストワード/.test(rest);
    card.onPlay = (c) => { c.player.field.filter((x) => x.keywords.has(KEYWORD.WARD)).forEach((x) => Fx.giveKeyword(x, KEYWORD.SHIELD)); if (s2 && !isLW) s2.fn(c); };
    if (s2 && isLW) card.onDestroy = s2.fn; NEW_STATS.full++; return card; }
  // 「〜するたび」（常に働く効果）
  const EVENTS = [["自分が魔法を使う", "spell"], ["「財宝」を使う", "treasure"], ["自分の「操り人形」が場に出る", "marionetteEnter"], ["自分の「操り人形」が破壊される", "marionetteDestroyed"],
    ["自分の「操り人形」が攻撃する", "marionetteAttack"], ["自分のクリーチャーが破壊される", "allyDestroyed"], ["自分のクリーチャーのラストワードが発動する", "lastword"],
    ["自分のリーダーが回復する", "leaderHeal"], ["自分の守護を持つカードが破壊される", "wardDestroyed"], ["自分がモードのカードを使う", "mode"]];
  const pm = e.match(/^(.+?)たび、(.+?)(（1ターン1回）)?$/);
  if (pm) { const ev = EVENTS.find(([t]) => t === pm[1]); const f = ev && compileSeq(pm[2]);
    if (ev && f && !f.partial) { card.passives = [{ event: ev[1], fn: f.fn, once: !!pm[3] }]; NEW_STATS.full++; return card; }
    UNPARSED[e] = (UNPARSED[e] || 0) + 1; NEW_STATS.partial++; return card; }
  if (e === "自分のリーダーが受けるダメージを1減らす") { card.leaderDamageReduction = 1; NEW_STATS.full++; return card; }
  if (/^自分のモードのカードは常に覚醒モード/.test(e)) { card.alwaysAwaken = true; NEW_STATS.full++; return card; }
  if (e === "自分の「操り人形」全体が疾走を得る") { card.onPlay = (c) => marionettes(c.player).forEach((x) => Fx.giveKeyword(x, KEYWORD.STORM)); card.passives = [{ event: "marionetteEnter", fn: (c) => Fx.giveKeyword(c.subject, KEYWORD.STORM) }]; NEW_STATS.full++; return card; }
  if ((m2 = e.match(/^自分のリーダーの体力が(\d+)以下なら疾走を得る$/))) { const th = num(m2[1]); const f = (c) => { if (c.player.leader.hp <= th) Fx.giveKeyword(c.self, KEYWORD.STORM); }; card.onPlay = f; card.onTurnStart = f; NEW_STATS.full++; return card; }
  if (e === "特になし" || ["シールド"].includes(e)) { if (e === "シールド") card.keywords.push(KEYWORD.SHIELD); NEW_STATS.vanilla++; return card; }
  const mode = e.match(/^(覚醒)?モード(?:（[^）]*）)?：①(.*)／②(.*)$/);
  if (mode) {
    const a = compileSeq(mode[2]), b = compileSeq(mode[3]); partial = a.partial || b.partial;
    const aggressive = /ダメージ|破壊|消滅|行動不能|攻撃力-/.test(mode[2]);
    card.isMode = true; card.modeAwaken = !!mode[1];
    card.onPlay = (c) => {
      const both = (mode[1] && c.player.maxPp >= 7) || c.player.field.some((x) => x.alwaysAwaken);
      if (both) { a.fn(c); b.fn(c); return; }
      if (c.choice === "1") return a.fn(c);
      if (c.choice === "2") return b.fn(c);
      if (aggressive && c.opponent.field.length) a.fn(c); else b.fn(c);
    };
  } else {
    const trig = [[/^場に出た時、/, "onPlay"], [/^ラストワード：/, "onDestroy"], [/^攻撃時、/, "onAttack"], [/^攻撃して相手のカードを破壊した時、/, "onKill"], [/^自分のターン終了時、/, "onTurnEnd"]];
    let hook = "onPlay", body = e;
    // 「場に出た時、A。ラストワード：B」
    const lw = e.match(/^(.*?)。?ラストワード：(.*)$/);
    if (lw && lw[1]) { const a = compileSeq(lw[1].replace(/^場に出た時、/, "")); const b = compileSeq(lw[2]); card.onPlay = a.fn; card.onDestroy = b.fn; partial = a.partial || b.partial; }
    else {
      for (const [re, h] of trig) if (re.test(e)) { hook = h; body = e.replace(re, ""); break; }
      if (/たび|常に|受けるダメージ|コスト|引いた魔法/.test(e) && hook === "onPlay" && !/^場に出た時/.test(e) && card.type === TYPE.FOLLOWER) { UNPARSED[e] = (UNPARSED[e]||0)+1; NEW_STATS.partial++; return card; }
      const s = compileSeq(body); partial = s.partial;
      card[hook] = hook === "onDestroy" ? s.fn : s.fn;
    }
  }
  if (!card.onDestroy) card.onDestroy = (c) => { if (c.self.extraLW) c.self.extraLW(c); };
  wrapPersephone();
  if (autoSuper) { const f = card.onPlay; card.onPlay = (c) => { if (f) f(c); if (c.player.turnCount >= autoSuper && Fx.onField(c.player, c.self) && !c.self.evolved) {
    const s2 = c.self; Fx.buff(s2, 3, 3); s2.evolved = true; s2.superEvolved = true; Fx.giveKeyword(s2, KEYWORD.RUSH);
    Rules.callHook(c.game, s2, "onEvolve", { player: c.player }); Rules.callHook(c.game, s2, "onSuperEvolve", { player: c.player }); } }; }
  if (partial) NEW_STATS.partial++; else NEW_STATS.full++;
  return card;
}
function installNewCards() {
  const extra = [
    { id: PUPPET_ID, name: "操り人形", class: CLASS.PUPPET, type: TYPE.FOLLOWER, rarity: "ブロンズ", cost: 1, attack: 1, hp: 1, desc: "突進", keywords: [KEYWORD.RUSH], isToken: true, isMarionette: true, onPlay: (c) => { marionetteEvolve(c.self, c.game, c.player); emit(c.game, c.player, "marionetteEnter", { subject: c.self }); } },
    { id: TREASURE_ID, name: "財宝", class: CLASS.PIRATE, type: TYPE.SPELL, rarity: "ブロンズ", cost: 0, desc: process.env.TREASURE_DMG ? "相手のカード1体に1ダメージ" : "カードを1枚引く", keywords: [], isToken: true, onPlay: (c) => { if (process.env.TREASURE_DMG) { const t = pickEnemy(c); if (t) Fx.damage(t, 1, c.game); } else Fx.draw(c.player, 1); } },
  ];
  const cards = NEW_RAW.map(buildCard);
  [...extra, ...cards].forEach((c) => { CARD_DATABASE.push(c); CARD_MAP.set(c.id, c); });
  return cards;
}

// 追加の350枚（No.892〜1241）と、新しい仕組み（アミュレット・山札の下に置いて引く・交戦時・守護無視ほか）
// シミュレーション用。ゲーム本体には入れない。newcards.js の後に読み込む。
const N350_RAW = window.GD_NEW_CARDS.set350.concat(window.GD_NEW_CARDS.set30);
const AMU_MAX = 3;
let IN_COMBAT = 0, LDMG_DEPTH = 0;
const N350_STATS = { impl: 0, missing: [] };
const RUNYAS = { p: 0, f: 0, s: 0 };

// ===== 便利な関数 =====
const H = {
  tk(c) { return c.game.players.indexOf(c.game.current) + ":" + c.game.current.turnCount; },
  my(c) { return c.game.current === c.player; },
  once(c, key, n = 1) { const f = c.self.flags || (c.self.flags = {}); const t = H.tk(c); if (f["t_" + key] !== t) { f["t_" + key] = t; f["n_" + key] = 0; } if (f["n_" + key] >= n) return false; f["n_" + key]++; return true; },
  targetable(c, x) { return !(x.keywords && x.keywords.has(KEYWORD.AURA)); },
  foes(c, f = () => true) { return c.opponent.field.filter((x) => H.targetable(c, x) && f(x)); },
  foe(c, f) { return takeChosen(c, "foe", f) || H.foes(c, f).sort(threat(c.game))[0] || null; },
  // 相手をN体（選んだ対象があれば1体目にする）
  foesN(c, n) { if (n <= 0) return []; const t0 = takeChosen(c, "foe"); const rest = H.foes(c).filter((x) => x !== t0).sort(threat(c.game)).slice(0, n - (t0 ? 1 : 0)); return t0 ? [t0, ...rest] : rest; },
  foeRand(c, f) { return Fx.randomOf(H.foes(c, f)); },
  pow(c) { return (c.self && c.self.type === TYPE.SPELL && c.self.power) || 0; },
  killable(c, n) { const chosen = takeChosen(c, "foe"); if (chosen) return chosen; const fs = H.foes(c); return fs.filter((x) => x.hp <= n).sort(threat(c.game))[0] || fs.sort(threat(c.game))[0] || null; },
  dmg(c, t, n) { if (t) Fx.damage(t, n + H.pow(c), c.game); },
  dmgBest(c, n) { H.dmg(c, H.killable(c, n + H.pow(c)), n); },
  dmgAll(c, n) { Fx.damageAll(c.opponent, n + H.pow(c), c.game); },
  heal(c, n) { Fx.healLeader(c.player, n + H.pow(c)); },
  selfDmg(c, n) { Fx.damageLeader(c.player, n); },
  face(c, n) { if (n > 0) Fx.damageLeader(c.opponent, n); },
  draw(c, n) { Fx.draw(c.player, n); },
  worst(p) { const big = p.hand.filter((x) => x.cost > p.maxPp + 2).sort((a, b) => b.cost - a.cost)[0]; return big || [...p.hand].sort((a, b) => a.cost - b.cost)[0]; },
  bottom(c) { const p = c.player; if (!p.hand.length) return false; const w = H.worst(p); p.hand = p.hand.filter((x) => x.uid !== w.uid); p.deck.push(w); return true; },
  // 手札1枚を山札の一番下に置き、カードを1枚引く
  cycle(c) { const p = c.player; if (!p.hand.length || !p.deck.length) return; H.bottom(c); Fx.draw(p, 1); },
  others(c) { return Fx.others(c.player, c.self); },
  ally(c, f = () => true) { return takeChosen(c, "ally", (x) => x !== c.self && f(x)) || H.others(c).filter(f).sort(threat(c.game))[0] || null; },
  allyAny(c, f = () => true) { return takeChosen(c, "ally", f) || c.player.field.filter(f).sort(threat(c.game))[0] || null; },
  buff(c, t, a, h) { if (!t) return; const p = H.pow(c); Fx.buff(t, a ? a + p : 0, h ? h + p : 0); if (H.my(c) && t !== c.self) emit(c.game, c.player, "buffed", { subject: t }); },
  buffAll(c, a, h, list) { (list || [...c.player.field]).forEach((t) => H.buff(c, t, a, h)); },
  kwAll(c, kw, list) { (list || c.player.field).forEach((t) => Fx.giveKeyword(t, kw)); },
  tAtk(t, a, turns = 1) { if (t) Fx.tempAttack(t, a, turns); },
  stun(t) { if (t) Fx.stun(t, 1); },
  gy(c, n) { for (let i = 0; i < n; i++) c.player.graveyard.push(createToken("魂", 0, 0, { class: CLASS.GHOST })); },
  gyN(c) { return c.player.graveyard.length; },
  revive(c, maxCost, n = 1, hp = null) { const r = []; for (let i = 0; i < n; i++) { const cand = c.player.graveyard.filter((x) => x.type === TYPE.FOLLOWER && !x.isToken && x.cost <= maxCost).sort((a, b) => b.cost - a.cost); if (!cand[0]) break; const v = Fx.revive(c.player, cand[0], hp, c.game); if (v) r.push(v); else break; } return r; },
  tutor(c, f) { const p = c.player; const i = p.deck.findIndex(f); if (i >= 0) Fx.addToHand(p, p.deck.splice(i, 1)[0]); },
  handCre(p) { return p.hand.filter((x) => x.type === TYPE.FOLLOWER); },
  handSpells(p) { return p.hand.filter((x) => x.type === TYPE.SPELL && !x.isToken); },
  costDown(x, n, temp = true) { if (!x) return; x.cost = Math.max(0, x.cost - n); if (temp) x.costDownTurns = Math.max(x.costDownTurns || 0, temp === true ? 1 : temp); },
  treasure(c, n) { for (let i = 0; i < n; i++) Fx.addToHand(c.player, createCardInstance(TREASURE_ID)); },
  trInHand(p) { return p.hand.filter((x) => x.id === TREASURE_ID).length; },
  trThis(c) { return c.player.trTurn === c.player.turnCount ? c.player.trCount : 0; },
  spThis(c) { return c.player.spellTurn === c.player.turnCount ? c.player.spellsThisTurn : 0; },
  marioHand(c, n) { addPuppetsToHand(c.player, n); },
  puppet(c, n, a = 2, h = 3) { for (let i = 0; i < n; i++) Fx.summonToken(c.player, "傀儡", a, h, { class: CLASS.PUPPET, puppet: true }); },
  ward(c, name, a, h, n = 1) { for (let i = 0; i < n; i++) Fx.summonToken(c.player, name, a, h, { class: c.self.class || CLASS.HUNTER, keywords: [KEYWORD.WARD] }); },
  doll(x) { return Fx.isPuppet(x) || x.isMarionette || x.class === CLASS.PUPPET; },
  val(c, x) { return Rules.attackOf(c.game, x) + x.hp + (x.isToken ? -2 : 0); },
  weakest(c, f = () => true) { return H.others(c).filter(f).sort((a, b) => H.val(c, a) - H.val(c, b))[0] || null; },
  sac(c, x) { if (!x) return false; Fx.destroy(x, c.game, { force: true }); return true; },
  sacN(c, n, f = () => true) { const xs = H.others(c).filter(f).sort((a, b) => H.val(c, a) - H.val(c, b)).slice(0, n); xs.forEach((x) => Fx.destroy(x, c.game, { force: true })); return xs.length; },
  cheap(c, x) { return x && (x.isToken || H.val(c, x) <= 4); },
  wards(p) { return p.field.filter((x) => x.keywords.has(KEYWORD.WARD)); },
  destroyBest(c, f) { const t = H.foe(c, f); if (t) Fx.destroy(t, c.game); },
  banishBest(c, f) { const t = H.foe(c, f); if (t) Fx.banish(t, c.game); },
  extraAttack(c, limit) { if (H.once(c, "extra", limit)) c.self.attacksUsed = Math.max(0, c.self.attacksUsed - 1); },
  ghosts(c, n) {
    for (let i = 0; i < n; i++) {
      const g = Fx.summonToken(c.player, "ゴースト", 2, 2, { class: CLASS.GHOST, keywords: [KEYWORD.STORM, KEYWORD.BANE] });
      if (g) g.onTurnEnd = (cc) => { Fx.banish(cc.self, cc.game, { force: true }); Fx.summonToken(cc.player, "スケルトン", 3, 5, { class: CLASS.GHOST, keywords: [KEYWORD.WARD] }); };
    }
  },
  steal(c, card) { if (card) Fx.addToHand(c.player, card); return card; },
};
const pv = (event, fn, opts = {}) => ({ event, fn: opts.my ? (c) => { if (H.my(c)) fn(c); } : fn, once: false, max: opts.max || 0, key: opts.key });
// 1ターンにN回まで
const pvN = (event, n, fn, opts = {}) => pv(event, (c) => { if (H.once(c, "pv_" + event, n)) fn(c); }, opts);

// ===== アミュレット =====
function placeAmulet(c, def) {
  const p = c.player; p.amulets = p.amulets || [];
  if (p.amulets.length >= AMU_MAX) return;
  if (def.unique && p.amulets.some((a) => a.name === def.name)) return;
  const amuName = def.name || c.self.name; const amuSrc = CARD_DATABASE.find((x) => x.name === amuName) || c.self;
  p.amulets.push({ uid: ++uidCounter, isAmulet: true, name: amuName, text: def.text || amuSrc.desc || "", cd: def.cd || 0, passives: (def.passives || []).map((x) => ({ ...x })), turnEnd: def.turnEnd, lw: def.lw, flags: {}, keywords: new Set(), class: c.self.class });
}
function breakAmulet(game, p, a) {
  p.amulets = (p.amulets || []).filter((x) => x.uid !== a.uid);
  if (a.lw) a.lw({ game, player: p, opponent: game.getOpponent(p), self: a });
}
function advance(c) { const a = c.self; if (!a.isAmulet || !a.cd) return; a.cd--; if (a.cd <= 0) breakAmulet(c.game, c.player, a); }

// ===== ゲームの仕組みへの追加 =====
(function patch350() {
  // 攻撃先の制限（守護を無視・リーダーを攻撃できない・他にいないと攻撃できない）
  const oCAL = Rules.canAttackLeader.bind(Rules), oCAF = Rules.canAttackFollower.bind(Rules);
  const ownerOf = (game, card) => game.getOwner(card);
  Rules.canAttackLeader = function (game, card) {
    const o = ownerOf(game, card);
    if (card.noLeaderAttack) return false;
    if (card.needsAlly && o && !Fx.others(o, card).length) return false;
    if (card.ignoreWardIf && o && card.ignoreWardIf(game, o, card)) {
      if (!Rules.canAttack(card)) return false;
      return !(card.summonedThisTurn && !card.keywords.has(KEYWORD.STORM));
    }
    return oCAL(game, card);
  };
  Rules.canAttackFollower = function (game, card, d) {
    const o = ownerOf(game, card);
    if (card.needsAlly && o && !Fx.others(o, card).length) return false;
    if (card.ignoreWardIf && o && card.ignoreWardIf(game, o, card)) {
      if (!Rules.canAttack(card)) return false;
      return !(d.keywords && d.keywords.has(KEYWORD.INTIMIDATE));
    }
    return oCAF(game, card, d);
  };
  // 攻撃: 交戦時・攻撃するたび・守護が攻撃されるたび・相手を倒すたび
  const oAtt = Rules.attack.bind(Rules);
  Rules.attack = function (game, attacker, defender) {
    const own = game.getOwner(attacker);
    if (!own) return false; // 場にいないカードは攻撃できない
    if (!defender.isLeader && !game.getOwner(defender)) return false;
    const opp = game.getOpponent(own);
    const ok = defender.isLeader ? Rules.canAttackLeader(game, attacker) : Rules.canAttackFollower(game, attacker, defender);
    if (!ok) return false;
    emit(game, own, "allyAttack", { subject: attacker });
    emit(game, opp, "enemyAttack", { subject: attacker });
    if (!Fx.onField(own, attacker)) { attacker.attacksUsed++; Rules.refreshAuras(game); return true; }
    if (!defender.isLeader) {
      if (defender.keywords.has(KEYWORD.WARD)) {
        emit(game, opp, "wardAttacked", { subject: defender, attacker });
        opp.wardHitSince = true;
        if (opp.gawain) { Fx.damageLeader(own, 2 * opp.gawain); Fx.healLeader(opp, opp.gawain); }
      }
      if (attacker.onClash) attacker.onClash({ game, player: own, opponent: opp, self: attacker, other: defender });
      if (defender.onClash && Fx.onField(opp, defender)) defender.onClash({ game, player: opp, opponent: own, self: defender, other: attacker });
      if (!Fx.onField(own, attacker) || !Fx.onField(opp, defender)) { attacker.attacksUsed++; Rules.refreshAuras(game); return true; }
    }
    IN_COMBAT++;
    let r; try { r = oAtt(game, attacker, defender); } finally { IN_COMBAT--; }
    if (r && !defender.isLeader && !Fx.onField(opp, defender)) {
      emit(game, own, "killFoe", { subject: attacker, defender });
      if (own.killDrawTurn === own.turnCount) Fx.draw(own, 1);
    }
    return r;
  };
  // 被ダメージ: 条件つき軽減・能力ダメージ無効・このターンの軽減
  const oDmg = Fx.damage.bind(Fx);
  Fx.damage = function (card, amount, game) {
    if (card && !card.isLeader && game && amount > 0) {
      const o = game.getOwner(card);
      if (o) {
        if (card.noEffectDamage && !IN_COMBAT) return 0;
        let red = 0;
        if (card.condReduce) red += card.condReduce(game, o, card);
        if (o.allyReduceTurn === o.turnCount && game.current === o) red += 1;
        amount -= red; if (amount <= 0) return 0;
      }
    }
    return oDmg(card, amount, game);
  };
  // リーダーへのダメージ: 神盾アストレア、ダメージを受けるたび
  const oDL = Fx.damageLeader.bind(Fx);
  Fx.damageLeader = function (player, amount) {
    if (player.field.some((c) => c.leaderImmuneWithWard && !Fx.isSilenced(c)) && player.field.some((c) => c.keywords.has(KEYWORD.WARD))) return 0;
    const d = oDL(player, amount);
    if (d > 0 && player.__game) {
      if (player.__game.current === player) player.dmgTurn = player.turnCount;
      if (LDMG_DEPTH < 3) { LDMG_DEPTH++; try { emit(player.__game, player, "leaderDamaged", { amount: d }); } finally { LDMG_DEPTH--; } }
    }
    return d;
  };
  const oHL = Fx.healLeader.bind(Fx);
  Fx.healLeader = function (player, amount) {
    const before = player.leader.hp; oHL(player, amount);
    if (player.leader.hp > before && player.__game && player.__game.current === player) player.healTurn = player.turnCount;
  };
  // 効果で破壊されない
  const oDes = Fx.destroy;
  Fx.destroy = function (card, game, opts) {
    if (card && card.hp > 0 && !(opts && opts.force) && card.flags && card.flags.protectUntil) {
      const o = game.getOwner(card); if (o && o.turnCount <= card.flags.protectUntil) return;
    }
    return oDes(card, game, opts);
  };
  // 相手の能力で選択されない（条件つき）: 条件を満たす間はオーラを持たせる
  const oRA = Rules.refreshAuras.bind(Rules);
  Rules.refreshAuras = function (game) {
    oRA(game);
    for (const p of game.players) {
      const hosp = (p.amulets || []).some((a) => a.name === "ノアの病院");
      const storm = p.field.some((c) => c.noahStormOn && !Fx.isSilenced(c));
      for (const c of [...p.field]) {
        const doll = c.class === CLASS.PUPPET;
        if (doll && hosp && !c.flags.hosp) { c.flags.hosp = 1; c.maxHp += 1; c.hp += 1; }
        if (c.flags.hosp && !(doll && hosp)) { c.flags.hosp = 0; c.maxHp -= 1; c.hp = Math.min(c.hp, c.maxHp); if (c.hp <= 0) Fx.destroy(c, game, { force: true }); }
        if (doll && storm && !c.keywords.has(KEYWORD.STORM)) { c.keywords.add(KEYWORD.STORM); c.flags.noahStorm = 1; }
        if (c.flags.noahStorm && !(doll && storm)) { c.keywords.delete(KEYWORD.STORM); c.flags.noahStorm = 0; }
      }
    }
    for (const p of game.players) for (const c of p.field) if (c.untargetableIf) {
      if (c.untargetableIf(game, p, c)) { if (!c.keywords.has(KEYWORD.AURA)) { c.keywords.add(KEYWORD.AURA); c.flags.auraBy = true; } }
      else if (c.flags.auraBy) { c.keywords.delete(KEYWORD.AURA); c.flags.auraBy = false; }
    }
  };
  // 自分のターン中、守護の攻撃力+1（守る意思の旗手）
  const oAO = Rules.attackOf.bind(Rules);
  Rules.attackOf = function (game, card) {
    let a = oAO(game, card);
    const o = game.getOwner(card);
    if (o && game.current === o && card.keywords && card.keywords.has(KEYWORD.WARD)) a += o.field.filter((x) => x.myTurnWardAtk && !Fx.isSilenced(x)).length;
    return a;
  };
  // ターン開始: アミュレットのカウントダウン
  const oST = Rules.startTurn.bind(Rules);
  Rules.startTurn = function (game, player) {
    oST(game, player);
    for (const a of [...(player.amulets || [])]) if (a.cd) { a.cd--; if (a.cd <= 0) breakAmulet(game, player, a); }
    Rules.refreshAuras(game);
  };
  // ターン終了: アミュレットの「自分のターン終了時」
  const oET = Rules.endTurn.bind(Rules);
  Rules.endTurn = function (game, player) {
    for (const a of [...(player.amulets || [])]) if (a.turnEnd && (player.amulets || []).includes(a)) a.turnEnd({ game, player, opponent: game.getOpponent(player), self: a });
    oET(game, player);
  };
  // カードを出した時: 財宝を使った数、場に出るたび、海賊神
  const oCG = Rules.createGame.bind(Rules);
  Rules.createGame = function (p1, p2, opts) {
    const g = oCG(p1, p2, opts);
    const base = g.onCardPlayed;
    g.onCardPlayed = function (player, card) {
      if (card.id === TREASURE_ID) { if (player.trTurn !== player.turnCount) { player.trTurn = player.turnCount; player.trCount = 0; } player.trCount++; }
      if (base) base.call(this, player, card);
      if (card.type === TYPE.SPELL && player.godTurn === player.turnCount) { const op = this.getOpponent(player); Fx.damageLeader(op, 1); if (player.godFoe) { const e = Fx.randomOf(op.field.filter((x) => !x.keywords.has(KEYWORD.AURA))); if (e) Fx.damage(e, 1, this); } }
      if (card.type === TYPE.FOLLOWER) emit(this, player, "summoned", { subject: card });
    };
    return g;
  };
})();

// ===== 350枚の効果 =====
const AMU = (def) => (k) => { k.isAmulet = true; k.onPlay = (c) => placeAmulet(c, { ...def, cd: k.cd }); };
const MODE = (a, b, aggressive = 1, awaken = true) => (k) => {
  k.isMode = true; k.modeAwaken = awaken;
  k.onPlay = (c) => {
    const both = (awaken && c.player.maxPp >= 7) || c.player.field.some((x) => x.alwaysAwaken);
    if (both) { a(c); b(c); return; }
    if (c.choice === "1") return a(c);
    if (c.choice === "2") return b(c);
    return (aggressive === 1 ? (c.opponent.field.length ? a : b) : aggressive === 2 ? (c.opponent.field.length ? b : a) : a)(c);
  };
};
const IMPL = {
  // ---------- 貴族 ----------
  "近衛の剣士": { onPlay: (c) => H.buff(c, H.ally(c), 1, 0) },
  "宮廷の従者": { onPlay: (c) => H.cycle(c) },
  "白銀の斥候": { attackBonus: ({ player, self }) => (Fx.others(player, self).length ? 1 : 0) },
  "祈りの侍女": { onPlay: (c) => H.heal(c, 1) },
  "城壁の見張り": { onTurnEnd: (c) => H.buff(c, Fx.randomOf(H.others(c)), 0, 1) },
  "紋章の騎士": { onPlay: (c) => H.buffAll(c, 0, 1) },
  "王家の弓兵": { onPlay: (c) => H.tAtk(H.foe(c), -1) },
  "慈愛の司祭": { onTurnEnd: (c) => H.heal(c, 1) },
  "誓いの槍兵": { attackBonus: ({ player, self }) => (Fx.others(player, self).length >= 2 ? 1 : 0), hpBonus: ({ player, self }) => (Fx.others(player, self).length >= 2 ? 1 : 0) },
  "礼儀の令嬢": { onPlay: (c) => Fx.buff(H.handCre(c.player).sort((a, b) => b.cost - a.cost)[0], 1, 1) },
  "隊列の鼓手": { onAttack: (c) => H.buff(c, H.ally(c), 1, 0) },
  "銀盾の衛士": { onPlay: (c) => Fx.buff(H.foe(c), -1, 0) },
  "王都の薬師": { onPlay: (c) => Fx.healCard(c.player.field.filter((x) => x.hp < x.maxHp).sort((a, b) => (b.maxHp - b.hp) - (a.maxHp - a.hp))[0], 2) },
  "儀式の魔導士": { onPlay: (c) => H.costDown(H.handCre(c.player).sort((a, b) => b.cost - a.cost)[0], 1) },
  "騎士道の訓練生": { passives: [pv("buffed", (c) => { if (H.my(c) && c.subject !== c.self && H.once(c, "kn")) Fx.buff(c.self, 1, 0); })] },
  "宮廷の調停者": { onPlay: (c) => H.stun(H.foe(c, (x) => Rules.attackOf(c.game, x) <= 2)) },
  "白薔薇の護衛": { attackBonus: ({ player }) => (player.healTurn === player.turnCount ? 1 : 0) },
  "王家の伝令": { onPlay: (c) => H.tutor(c, (x) => x.class === CLASS.NOBLE && x.type === TYPE.FOLLOWER && x.cost <= 2) },
  "貴族の護符": AMU({ turnEnd: (c) => H.buffAll(c, 0, 1), lw: (c) => H.draw(c, 1) }),
  "整然たる号令": { onPlay: (c) => { H.buffAll(c, 1, 0); if (c.player.field.length >= 3) H.buffAll(c, 0, 1); } },
  "王国の重騎兵": { needsAlly: true },
  "聖堂の癒やし手": { onPlay: (c) => { H.heal(c, 2); H.buff(c, H.ally(c), 0, 2); } },
  "城塞の番人": { onTurnEnd: (c) => H.buff(c, H.allyAny(c), 1, 1) },
  "宮廷の策士": { onPlay: (c) => { H.cycle(c); if (H.others(c).length >= 2) H.draw(c, 1); } },
  "鉄壁の騎士団長": { onPlay: (c) => H.buffAll(c, 0, 2, H.others(c)) },
  "高潔なる女騎士": { untargetableIf: (g, p, s) => Fx.others(p, s).length > 0 },
  "禁衛の執行官": { onPlay: (c) => H.stun(H.foe(c)) },
  "王家の紋章官": { onTurnEnd: (c) => H.buffAll(c, 1, 0) },
  "慈悲の聖女": { onPlay: (c) => { H.heal(c, 3); c.player.allyReduceTurn = c.player.turnCount; } },
  "誇り高き決闘士": { onKill: (c) => { H.heal(c, 1); Fx.buff(c.self, 1, 1); } },
  "貴族の評議会": MODE((c) => H.buffAll(c, 1, 1), (c) => H.stun(H.foe(c)), 0),
  "聖域の守護者": { onTurnEnd: (c) => H.heal(c, 2) },
  "王都の陣形": AMU({ passives: [pvN("summoned", 1, (c) => Fx.buff(c.subject, 0, 1))], lw: (c) => H.buffAll(c, 1, 0) }),
  "束縛の結界": { onPlay: (c) => { H.foes(c).sort(threat(c.game)).slice(0, 2).forEach(H.stun); H.heal(c, 1); } },
  "王家の祝宴": { onPlay: (c) => { H.buffAll(c, 1, 2); H.cycle(c); } },
  "紅蓮の近衛隊長": { onPlay: (c) => { const a = H.ally(c); if (a) { const d = Rules.attackOf(c.game, a) - c.self.attack; if (d > 0) H.tAtk(c.self, d); } } },
  "白銀の聖騎士": { onPlay: (c) => H.buffAll(c, 1, 1, H.others(c)) },
  "宮廷の封鎖者": { onPlay: (c) => { c.opponent.field.forEach((x) => H.tAtk(x, -2)); H.stun(H.foe(c)); } },
  "王国の栄光": { onTurnEnd: (c) => { H.buffAll(c, 1, 1); H.heal(c, 2); } },
  "不屈の重装騎士": { onPlay: (c) => c.player.field.forEach((x) => { x.flags.protectUntil = c.player.turnCount + 1; }) },
  "王家の審判官": { onPlay: (c) => { H.stun(H.foe(c, (x) => Rules.attackOf(c.game, x) >= 4)); H.buffAll(c, 1, 0); } },
  "聖なる大司教": { onPlay: (c) => { H.heal(c, 4); c.player.field.forEach((x) => { x.hp = x.maxHp; }); } },
  "誇りある先陣": { ignoreWardIf: (g, p, s) => Fx.others(p, s).length >= 3 },
  "王宮の勅令": { onPlay: (c) => { H.buffAll(c, 2, 1); H.heal(c, 2); } },
  "荘厳なる王冠": AMU({ turnEnd: (c) => { const xs = [...c.player.field].sort(threat(c.game)); H.buff(c, xs[0], 2, 1); if (c.player.field.length >= 4) H.buff(c, xs[1], 2, 1); } }),
  "燦然たる女王セレスティア": { onPlay: (c) => { H.buffAll(c, 2, 2); H.kwAll(c, KEYWORD.DRAIN); H.heal(c, 3); } },
  "永劫の城塞主ヴァルハルト": { onTurnEnd: (c) => { c.opponent.field.forEach((x) => H.tAtk(x, -2)); H.buffAll(c, 0, 2); } },
  "天上の軍師アウグスト": MODE((c) => { H.buffAll(c, 2, 2); H.kwAll(c, KEYWORD.STORM); }, (c) => { H.foes(c).sort(threat(c.game)).slice(0, 2).forEach(H.stun); H.heal(c, 4); }, 0),
  "聖光の盟約者リリアーナ": { passives: [pvN("leaderHeal", 2, (c) => H.buffAll(c, 1, 1))] },
  "黄金の覇王アルカディア": { onPlay: (c) => { H.buffAll(c, 3, 2); if (c.player.field.length >= 3) Fx.stunAll(c.opponent, 1); } },
  // ---------- 怪物 ----------
  "牙剥きのゴブリン": { onPlay: (c) => H.selfDmg(c, 1) },
  "血走りの狂犬": { onKill: (c) => Fx.buff(c.self, 1, 0) },
  "尖角の獣人": { onPlay: (c) => H.cycle(c) },
  "棘皮の魔物": { onPlay: (c) => H.dmgBest(c, 1) },
  "飢えた野良鬼": { onTurnEnd: (c) => { H.selfDmg(c, 1); Fx.buff(c.self, 1, 0); } },
  "突撃する小悪魔": { onPlay: (c) => H.buff(c, H.ally(c), 1, 0) },
  "裂爪の狼男": { onAttack: (c) => H.tAtk(c.self, 1) },
  "血祭りの司祭": { onPlay: (c) => { H.selfDmg(c, 2); H.dmgBest(c, 2); } },
  "乱暴な角牛": { onKill: (c) => H.cycle(c) },
  "瘴気のインプ": { attackBonus: ({ player }) => (player.dmgTurn === player.turnCount ? 1 : 0), onPlay: (c) => { if (c.player.dmgTurn === c.player.turnCount) Fx.giveKeyword(c.self, KEYWORD.RUSH); }, passives: [pv("leaderDamaged", (c) => Fx.giveKeyword(c.self, KEYWORD.RUSH), { my: true })] },
  "荒ぶる山賊獣": { needsAlly: true },
  "毒牙のコボルト": { onPlay: (c) => H.selfDmg(c, 1) },
  "咆哮する子鬼": { onPlay: (c) => Fx.giveKeyword(takeChosen(c, "ally", (x) => x !== c.self) || H.others(c).filter((x) => x.summonedThisTurn).sort(threat(c.game))[0] || H.ally(c), KEYWORD.RUSH) },
  "砕岩のオーガ": { onAttack: (c) => { if (c.defender && !c.defender.isLeader) Fx.damage(c.defender, 1, c.game); } },
  "血塗られた刃": { onPlay: (c) => H.selfDmg(c, 2) },
  "狩猟者の狂戦士": { onAllyKill: (c) => { if (H.my(c)) Fx.buff(c.self, 1, 0); } },
  "焦土の魔犬": { noLeaderAttack: true },
  "群れの先導者": { onPlay: (c) => H.tutor(c, (x) => x.class === CLASS.MONSTER && x.type === TYPE.FOLLOWER && x.attack >= 4) },
  "血潮の祭壇": AMU({ passives: [pv("killFoe", (c) => H.buff(c, Fx.randomOf(c.player.field), 1, 0))], lw: (c) => H.selfDmg(c, 1) }),
  "猛攻の咆哮": { onPlay: (c) => { H.selfDmg(c, 1); const t = H.allyAny(c); H.buff(c, t, 2, 0); Fx.giveKeyword(t, KEYWORD.RUSH); } },
  "暴虐のミノタウロス": { onKill: (c) => Fx.buff(Fx.randomOf(H.handCre(c.player)), 1, 0) },
  "深淵の血鬼": { onPlay: (c) => { H.selfDmg(c, 2); H.dmgBest(c, 3); } },
  "群狼の突撃兵": { onPlay: (c) => { H.cycle(c); H.tAtk(H.ally(c), 1); } },
  "怒涛のサイクロプス": { onClash: (c) => H.tAtk(c.other, -1) },
  "血盟の狂信者": { passives: [pv("leaderDamaged", (c) => Fx.buff(c.self, 1, 1))] },
  "破滅の牙獣": { onPlay: (c) => H.selfDmg(c, 2) },
  "屠殺の魔人": { onKill: (c) => { if (H.once(c, "k")) H.draw(c, 1); } },
  "焼灼のワイバーン": { onPlay: (c) => H.dmgAll(c, 1) },
  "狂気の血潮使い": { onTurnEnd: (c) => { H.selfDmg(c, 2); H.dmgBest(c, 2); } },
  "剛腕のトロル": { untargetableIf: (g, p, s) => Fx.others(p, s).length > 0 },
  "死線の追撃者": { onKill: (c) => H.extraAttack(c, 1) },
  "血肉を喰らう者": { onPlay: (c) => { const x = H.others(c).sort((a, b) => (Rules.attackOf(c.game, b) - H.val(c, b) / 2) - (Rules.attackOf(c.game, a) - H.val(c, a) / 2))[0]; if (!x || !c.opponent.field.length) return; const n = Rules.attackOf(c.game, x); H.sac(c, x); H.dmgBest(c, n); } },
  "蛮族の戦旗": AMU({ passives: [pv("allyAttack", (c) => { const p = c.player; if (p.hand.some((x) => x.cost > p.maxPp + 2) && p.deck.length) H.cycle(c); })] }),
  "鮮血の斬撃": { onPlay: (c) => { H.selfDmg(c, 2); H.dmgBest(c, 4); } },
  "群れを成す襲撃": { onPlay: (c) => { H.buffAll(c, 1, 0); H.kwAll(c, KEYWORD.RUSH); } },
  "業火の魔神アザゼル": { onPlay: (c) => { H.selfDmg(c, 3); H.dmgAll(c, 2); } },
  "血染めの君主": { passives: [pv("killFoe", (c) => { H.heal(c, 1); Fx.buff(c.self, 1, 0); })] },
  "破砕の巨獣": { ignoreWardIf: () => true },
  "狂乱の戦神": { onPlay: (c) => { H.buffAll(c, 2, 0); H.kwAll(c, KEYWORD.RUSH); } },
  "深紅の略奪鬼": { onKill: (c) => { H.bottom(c); H.draw(c, 2); } },
  "奈落の破壊者": { onPlay: (c) => { H.selfDmg(c, 2); H.destroyBest(c); } },
  "血湧き肉躍る獣王": { passives: [pv("killFoe", (c) => H.buff(c, H.allyAny(c), 2, 0))] },
  "焦熱の竜騎兵": { attackBonus: ({ player }) => (player.dmgTurn === player.turnCount ? 2 : 0) },
  "血の契約の祭壇": AMU({ passives: [pv("leaderDamaged", (c) => advance(c))], lw: (c) => { H.buffAll(c, 2, 1); H.kwAll(c, KEYWORD.RUSH); } }),
  "狂気の血祭": { onPlay: (c) => { H.selfDmg(c, 3); H.buffAll(c, 2, 0); c.player.killDrawTurn = c.player.turnCount; } },
  "煉獄の魔王ベルゼブブ": { onPlay: (c) => { H.selfDmg(c, 4); H.dmgAll(c, 3); H.buffAll(c, 2, 0); } },
  "終末の狂獣フェンリル": { onKill: (c) => { H.selfDmg(c, 2); H.extraAttack(c, 2); } },
  "血嵐の覇王ヴァルザーク": { onPlay: (c) => H.kwAll(c, KEYWORD.RUSH), passives: [pv("summoned", (c) => Fx.giveKeyword(c.subject, KEYWORD.RUSH)), pv("killFoe", (c) => H.costDown(H.handCre(c.player).sort((a, b) => b.cost - a.cost)[0], 1))] },
  "万象を喰らう混沌の獣": { onPlay: (c) => { const n = H.sacN(c, 5); for (let i = 0; i < n; i++) { H.dmgBest(c, 3); Fx.buff(c.self, 1, 1); } } },
  "紅蓮の終焉者ラグナロク": { onPlay: (c) => { H.selfDmg(c, 5); H.buffAll(c, 3, 0); [...c.opponent.field].filter((x) => x.keywords.has(KEYWORD.WARD)).forEach((x) => Fx.destroy(x, c.game)); } },
  // ---------- 幽霊 ----------
  "彷徨う魂": { onDestroy: (c) => H.heal(c, 1) },
  "墓守の鴉": { onDestroy: (c) => H.cycle(c) },
  "未練の灯火": { onTurnEnd: (c) => H.gy(c, 1), onDestroy: (c) => H.draw(c, 1) },
  "怨みの囁き": { onPlay: (c) => H.tAtk(H.foe(c), -1) },
  "白骨の従者": { onDestroy: (c) => H.gy(c, 2) },
  "涙の精霊": { onDestroy: (c) => H.heal(c, 2) },
  "縛鎖の亡霊": { onPlay: (c) => H.stun(H.foe(c, (x) => Rules.attackOf(c.game, x) <= 2)) },
  "霧の徘徊者": { onDestroy: (c) => H.tAtk(H.foeRand(c), -1) },
  "慰めの墓標": { onTurnEnd: (c) => H.heal(c, 1) },
  "呪詛の傀儡": { noTrait: true, onDestroy: (c) => { if (H.gyN(c) >= 6) H.destroyBest(c); } },
  "残響の歌い手": { onDestroy: (c) => Fx.buff(Fx.randomOf(H.handCre(c.player)), 0, 2) },
  "黄泉の案内人": { onPlay: (c) => { H.cycle(c); if (H.gyN(c) >= 5) H.heal(c, 1); } },
  "冷気の幽鬼": { passives: [pv("allyDestroyed", (c) => { if (H.once(c, "cg")) H.tAtk(H.foe(c), -1); }, { my: true })] },
  "嘆きの骸骨": { onDestroy: (c) => { const x = c.player.graveyard.find((g) => g.type === TYPE.FOLLOWER && !g.isToken && g.cost === 1); if (x) { c.player.graveyard = c.player.graveyard.filter((g) => g !== x); Fx.addToHand(c.player, createCardInstance(x.baseId || x.id)); } } },
  "宵闇の監視者": { passives: [pv("allyDestroyed", (c) => { if (H.once(c, "yw")) H.heal(c, 1); }, { my: true })] },
  "封じの霊媒師": { onPlay: (c) => { const t = H.foe(c); if (t) Fx.setAttackZero(t, 1); } },
  "薄命の令嬢": { onDestroy: (c) => { H.heal(c, 2); H.draw(c, 1); } },
  "墓場の呼び声": { onDestroy: (c) => H.tutor(c, (x) => x.class === CLASS.GHOST && x.type === TYPE.FOLLOWER && x.cost <= 2) },
  "鎮魂の蝋燭": AMU({ passives: [pv("allyDestroyed", (c) => H.heal(c, 1))], lw: (c) => H.draw(c, 1) }),
  "安息の霧": { onPlay: (c) => { H.heal(c, 2); H.tAtk(H.foe(c), -2); } },
  "深淵の縛め手": { onPlay: (c) => { H.stun(H.foe(c)); H.heal(c, 1); } },
  "甦る怨念": { onDestroy: (c) => H.revive(c, 2) },
  "冥界の紡ぎ手": { onPlay: (c) => { H.cycle(c); if (H.gyN(c) >= 8) H.draw(c, 1); } },
  "鏡界の亡霊": { onDestroy: (c) => H.heal(c, 2) },
  "悲嘆の女公爵": { passives: [pv("allyDestroyed", (c) => { const t = H.foe(c); if (t) { H.tAtk(t, -1); Fx.reduceHp(t, 1, c.game); } }, { my: true })] },
  "忘却の呪い師": { onPlay: (c) => { const t0 = takeChosen(c, "foe"); const fs = H.foes(c).filter((x) => x !== t0).sort(threat(c.game)); if (t0) fs.unshift(t0); H.stun(fs[0]); if (H.gyN(c) >= 10) H.stun(fs[1]); } },
  "永眠の守り手": { onDestroy: (c) => { H.buffAll(c, 0, 2); H.heal(c, 2); } },
  "魂喰らいの影": { onPlay: (c) => { if (H.sac(c, H.weakest(c))) H.draw(c, 2); } },
  "黄昏の鎮魂歌": { onTurnEnd: (c) => { H.heal(c, 2); H.gy(c, 2); } },
  "死霊の調律者": MODE((c) => H.revive(c, 3), (c) => c.opponent.field.forEach((x) => H.tAtk(x, -2)), 2),
  "道連れの魔弾手": { onPlay: (c) => H.stun(H.foe(c)) },
  "夜帳の墓所": AMU({ passives: [pv("allyDestroyed", (c) => advance(c))], lw: (c) => H.revive(c, 2) }),
  "黄泉の鎖": { onPlay: (c) => { H.stun(H.foe(c)); if (H.gyN(c) >= 7) H.draw(c, 1); } },
  "未練の蘇生": { onPlay: (c) => { H.revive(c, 3); H.heal(c, 2); } },
  "死にたがりの葬送姫": { onDestroy: (c) => H.heal(c, 3) },
  "深淵の奪命者": { onPlay: (c) => { const n = H.sacN(c, 5); H.foesN(c, n).forEach(H.stun); } },
  "月下の死霊術師": { onDestroy: (c) => { H.revive(c, 4); H.heal(c, 2); } },
  "呪縛の女伯爵": { onTurnEnd: (c) => { c.opponent.field.forEach((x) => H.tAtk(x, -2)); H.heal(c, 2); } },
  "冥府の門番": { onDestroy: (c) => { c.opponent.field.forEach((x) => { H.tAtk(x, -2); H.stun(x); }); } },
  "魂の収穫者": { passives: [pvN("allyDestroyed", 2, (c) => { H.heal(c, 1); H.draw(c, 1); })] },
  "絶望の死神": { onPlay: (c) => { H.destroyBest(c); H.heal(c, 2); } },
  "白き葬送の歌": { onPlay: (c) => { H.heal(c, 4); if (H.gyN(c) >= 12) H.revive(c, 3); } },
  "黄泉返りの儀式": { onPlay: (c) => { const x = H.weakest(c); if (!x) return; H.sac(c, x); H.destroyBest(c); H.heal(c, 2); } },
  "冥界の揺り籠": AMU({ passives: [pvN("allyDestroyed", 2, (c) => H.costDown(Fx.randomOf(H.handCre(c.player)), 1))] }),
  "永劫の死霊女王モルテ": { onDestroy: (c) => { H.revive(c, 99, 2, 1); H.heal(c, 3); } },
  "深淵の裁定者ニュクス": MODE((c) => c.opponent.field.forEach((x) => { H.tAtk(x, -3); H.stun(x); }), (c) => H.revive(c, 99, 2), 1),
  "万象の葬送神タナトス": { onPlay: (c) => { const n = H.sacN(c, 5); H.heal(c, 2 * n); H.foes(c).sort(threat(c.game)).slice(0, n).forEach((x) => Fx.destroy(x, c.game)); } },
  "終焉を告げる白骨の皇": { onTurnEnd: (c) => { c.opponent.field.forEach((x) => Fx.setAttackZero(x, 1)); H.heal(c, 4); } },
  // ---------- 狩人 ----------
  "聖域の盾兵": { onAttacked: (c) => H.face(c, 1) },
  "番人の見習い": { onPlay: (c) => H.cycle(c) },
  "小盾の衛士": { condReduce: (g, p) => (p.leader.hp >= 15 ? 1 : 0) },
  "守りの祈り手": { onTurnEnd: (c) => H.heal(c, 1) },
  "結界の斥候": { onPlay: (c) => H.buff(c, H.ally(c, (x) => x.keywords.has(KEYWORD.WARD)), 0, 2) },
  "鉄壁の歩哨": { onAttacked: (c) => Fx.damage(c.attacker, 1, c.game) },
  "聖堂の槍兵": { onTurnEnd: (c) => H.tAtk(H.allyAny(c, (x) => x.keywords.has(KEYWORD.WARD)), 1, 2) },
  "護衛の弓手": { onPlay: (c) => { H.dmgBest(c, 1); if (H.wards(c.player).length) H.face(c, 1); } },
  "防壁の修道士": { onAllyAttacked: (c) => { if (c.defender && c.defender.keywords.has(KEYWORD.WARD) && H.once(c, "mk")) H.heal(c, 1); } },
  "盾持ちの司祭": { onPlay: (c) => H.heal(c, 1) },
  "聖域の門番": {},
  "堅陣の剣士": { onTurnEnd: (c) => { if (c.player.wardHitSince) H.face(c, 1); c.player.wardHitSince = false; } },
  "光盾の従者": { onPlay: (c) => Fx.giveKeyword(H.ally(c, (x) => !x.keywords.has(KEYWORD.WARD)), KEYWORD.WARD) },
  "防陣の魔導士": { onPlay: (c) => Fx.buff(Fx.randomOf(H.handCre(c.player).filter((x) => x.keywords.has(KEYWORD.WARD))), 0, 2) },
  "聖なる壁守": { noEffectDamage: true },
  "反撃の盾騎士": { onAttacked: (c) => { H.face(c, 1); Fx.buff(c.self, 1, 0); } },
  "祈願の番人": { onTurnEnd: (c) => H.wards(c.player).forEach((x) => Fx.healCard(x, 1)) },
  "聖域の呼び手": { onPlay: (c) => H.tutor(c, (x) => x.class === CLASS.HUNTER && x.type === TYPE.FOLLOWER && x.cost <= 2 && x.keywords.has(KEYWORD.WARD)) },
  "番人の盾壁": AMU({ turnEnd: (c) => H.buff(c, H.allyAny(c, (x) => x.keywords.has(KEYWORD.WARD)), 1, 1), lw: (c) => H.ward(c, "防壁", 0, 3) }),
  "正義の鉄槌": { onPlay: (c) => { H.tAtk(H.allyAny(c, (x) => x.keywords.has(KEYWORD.WARD)), 2); if (H.wards(c.player).length >= 2) H.face(c, 1); } },
  "聖域の重装兵": { damageReduction: 1 },
  "反射の盾使い": { onAttacked: (c) => { Fx.damage(c.attacker, 2, c.game); H.face(c, 1); } },
  "防壁の戦術家": { onPlay: (c) => { H.cycle(c); if (H.wards(c.player).length >= 2) H.draw(c, 1); } },
  "聖堂の執行官": { onTurnEnd: (c) => H.face(c, Math.min(2, H.wards(c.player).length)) },
  "不屈の番人": { onDestroy: (c) => H.face(c, 2) },
  "光輝の盾騎士": {},
  "聖域の癒やし手": { onPlay: (c) => { H.heal(c, 2); H.wards(c.player).forEach((x) => H.buff(c, x, 0, 2)); } },
  "番人の決断": MODE((c) => H.wards(c.player).forEach((x) => H.buff(c, x, 1, 1)), (c) => { H.dmgBest(c, 3); H.face(c, 2); }, 1),
  "防陣の騎士長": { onTurnEnd: (c) => H.wards(c.player).forEach((x) => H.buff(c, x, 1, 0)) },
  "聖域の防壁": AMU({ passives: [pv("wardAttacked", (c) => H.face(c, 1))], lw: (c) => H.ward(c, "聖域の盾", 0, 4) }),
  "反撃の号令": { onPlay: (c) => { const a = H.allyAny(c, (x) => x.keywords.has(KEYWORD.WARD)); if (!a) return; const t = H.killable(c, Rules.attackOf(c.game, a)); if (t) Fx.damage(t, Rules.attackOf(c.game, a), c.game); } },
  "聖なる庇護": { onPlay: (c) => H.wards(c.player).forEach((x) => { H.buff(c, x, 1, 2); Fx.giveKeyword(x, KEYWORD.SHIELD); }) },
  "不動の聖壁騎士": { onAttacked: (c) => { H.face(c, 2); H.heal(c, 1); } },
  "正義の守護長": { onTurnEnd: (c) => H.face(c, H.wards(c.player).length) },
  "守る意思の旗手": { myTurnWardAtk: true },
  "聖域の破砕者": { onClash: (c) => Fx.damage(c.other, c.self.hp, c.game) },
  "鉄壁の聖堂騎士": { damageReduction: 1 },
  "反撃の聖女": { onAllyAttacked: (c) => { if (c.defender && c.defender.keywords.has(KEYWORD.WARD)) { Fx.damageAll(c.opponent, 1, c.game); H.face(c, 2); } } },
  "防壁の巨像": { onTurnEnd: (c) => { if (H.wards(c.player).length >= 3) H.face(c, 3); } },
  "聖なる大盾使い": { onPlay: (c) => { H.ward(c, "聖域の盾", 0, 4, 5); H.wards(c.player).forEach((x) => H.buff(c, x, 1, 1)); } },
  "聖域の裁き": { onPlay: (c) => { H.dmgAll(c, 2); if (H.wards(c.player).length >= 2) H.face(c, 3); } },
  "不滅の聖域": AMU({ passives: [pv("wardDestroyed", (c) => { H.face(c, 2); Fx.buff(Fx.randomOf(H.handCre(c.player).filter((x) => x.keywords.has(KEYWORD.WARD))), 1, 1); })] }),
  "聖域の絶対防壁アイギス": { damageReduction: 2, onTurnEnd: (c) => H.face(c, 3) },
  "正義の太陽騎士ソフィア": {},
  "守る意思の大賢者": MODE((c) => H.wards(c.player).forEach((x) => { H.buff(c, x, 2, 2); Fx.giveKeyword(x, KEYWORD.SHIELD); }), (c) => { H.dmgAll(c, 3); H.face(c, 3); }, 2),
  "不滅の番人皇ガウェイン": { onPlay: (c) => { c.player.gawain = (c.player.gawain || 0) + 1; } },
  "聖域を統べる神盾アストレア": { leaderImmuneWithWard: true, onTurnEnd: (c) => H.face(c, 2 * H.wards(c.player).length) },
  // ---------- 人形 ----------
  "糸操りの見習い": { onPlay: (c) => H.cycle(c) },
  "木偶の歩哨": { onTurnEnd: (c) => H.puppet(c, 1, 1, 1) },
  "糸巻きの従者": { onPlay: (c) => H.puppet(c, 1) },
  "小さな人形使い": { passives: [pv("allyDestroyed", (c) => { if (H.once(c, "sp")) Fx.buff(c.self, 1, 0); }, { my: true })] },
  "破片の魔導士": { onPlay: (c) => H.marioHand(c, 1) },
  "針仕事の職工": { onPlay: (c) => H.buff(c, H.ally(c, H.doll), 1, 1) },
  "糸切りの斥候": { onPlay: (c) => H.puppet(c, 1) },
  "影縫いの人形": { needsAlly: true },
  "歯車の番人": { passives: [pv("allyDestroyed", (c) => { if (H.once(c, "gb")) H.heal(c, 1); }, { my: true })] },
  "仮面の道化師": { onPlay: (c) => { const x = H.weakest(c, (y) => y.isToken); if (x && H.sac(c, x)) H.draw(c, 1); } },
  "操糸の術士": { onPlay: (c) => H.marioHand(c, 1) },
  "木偶の槍兵": { onPlay: (c) => { const x = H.weakest(c, (y) => Fx.isPuppet(y)); if (x && H.sac(c, x)) Fx.buff(c.self, 2, 1); } },
  "絡み糸の罠師": { onPlay: (c) => H.tAtk(H.foe(c, (x) => Rules.attackOf(c.game, x) <= 2), -1) },
  "骨組みの工作員": { onDestroy: (c) => H.puppet(c, 1, 1, 1) },
  "工房の案内人": { onPlay: (c) => H.tutor(c, (x) => x.class === CLASS.PUPPET && x.type === TYPE.FOLLOWER && x.cost <= 2) },
  "生け贄の祈祷師": { onPlay: (c) => { const x = H.weakest(c); if (H.cheap(c, x) && c.opponent.field.length && H.sac(c, x)) H.dmgBest(c, 3); } },
  "舞踏する傀儡師": { onTurnEnd: (c) => { if (H.others(c).some(H.doll)) H.draw(c, 1); } },
  "ガラスの踊り子": { onAttack: (c) => H.buff(c, H.ally(c), 1, 0) },
  "人形工房の歯車": AMU({ turnEnd: (c) => H.puppet(c, 1), lw: (c) => H.marioHand(c, 1) }),
  "糸の操縦": { onPlay: (c) => { const x = takeChosen(c, "ally") || H.weakest(c); if (!x) return; H.sac(c, x); H.marioHand(c, 1); } },
  "傀儡の軍団長": { onPlay: (c) => H.puppet(c, 2) },
  "糸操りの大工": { onPlay: (c) => H.others(c).filter(H.doll).forEach((x) => H.buff(c, x, 1, 1)) },
  "仮面の刺客": { passives: [pv("allyDestroyed", (c) => Fx.buff(c.self, 1, 1), { my: true })] },
  "生け贄の司祭": { onPlay: (c) => { const x = H.weakest(c); if (H.cheap(c, x) && H.sac(c, x)) { H.heal(c, 2); H.draw(c, 1); } } },
  "操り師の番人": { onPlay: (c) => H.puppet(c, 1) },
  "糸縛りの魔導士": { onPlay: (c) => { const x = H.weakest(c); if (H.cheap(c, x) && c.opponent.field.length && H.sac(c, x)) H.stun(H.foe(c)); } },
  "傀儡の突撃兵": { onPlay: (c) => H.marioHand(c, 2) },
  "魂縫い師": { passives: [pv("allyDestroyed", (c) => { if (H.once(c, "tn")) H.cycle(c); }, { my: true })] },
  "漆黒の道化師": { attackBonus: ({ player, self }) => (Fx.others(player, self).length >= 2 ? 1 : 0), hpBonus: ({ player, self }) => (Fx.others(player, self).length >= 2 ? 1 : 0) },
  "歯車仕掛けの重騎士": { onDestroy: (c) => H.puppet(c, 1) },
  "工房の巨匠": MODE((c) => H.puppet(c, 2), (c) => H.marioHand(c, 2), 0),
  "生け贄の執行者": { onPlay: (c) => { const x = H.weakest(c); if (x && c.opponent.field.length && H.sac(c, x)) H.destroyBest(c); } },
  "糸操りの舞台": AMU({ passives: [pv("allyDestroyed", (c) => advance(c))], lw: (c) => H.puppet(c, 2) }),
  "傀儡の進軍": { onPlay: (c) => { H.puppet(c, 1); c.player.field.filter(H.doll).forEach((x) => H.buff(c, x, 1, 0)); } },
  "糸切りの一撃": { onPlay: (c) => { const x = H.weakest(c); if (!x) return; H.sac(c, x); H.dmgBest(c, 4); } },
  "傀儡の総帥": { onPlay: (c) => { H.puppet(c, 2); c.player.field.filter(H.doll).forEach((x) => H.buff(c, x, 1, 1)); } },
  "影縫い師の貴公子": { onPlay: (c) => H.marioHand(c, 2), onTurnEnd: (c) => H.costDown(c.player.hand.find((x) => x.id === PUPPET_ID), 1, 2) },
  "生け贄の魔王": { onPlay: (c) => { const k = Math.min(2, c.opponent.field.length); let n = 0; for (let i = 0; i < k; i++) if (H.sac(c, H.weakest(c))) n++; H.foesN(c, n).forEach((x) => Fx.destroy(x, c.game)); Fx.buff(c.self, 2 * n, 2 * n); } },
  "糸操りの大公": { onTurnEnd: (c) => { H.puppet(c, 1); H.buff(c, H.ally(c), 2, 1); } },
  "無慈悲な人形使い": { onPlay: (c) => { const x = H.weakest(c, H.doll); if (x && H.sac(c, x)) H.handCre(c.player).filter((y) => y.cost >= 5).forEach((y) => H.costDown(y, 2)); } },
  "鉄仮面の守護者": { onTurnEnd: (c) => H.puppet(c, 2, 1, 1), onEvolve: (c) => { c.self.keywords.delete(KEYWORD.WARD); Fx.giveKeyword(c.self, KEYWORD.INTIMIDATE); } },
  "操糸の狂気": { passives: [pv("allyDestroyed", (c) => H.dmgBest(c, 2), { my: true })] },
  "大工房の番長": { onPlay: (c) => { H.puppet(c, 2); H.marioHand(c, 1); } },
  "傀儡の饗宴": { onPlay: (c) => { const xs = H.others(c).filter((x) => H.val(c, x) < 5).sort((a, b) => H.val(c, a) - H.val(c, b)).slice(0, 2); xs.forEach((x) => H.sac(c, x)); H.puppet(c, xs.length); } },
  "糸車の祭壇": AMU({ passives: [pvN("allyDestroyed", 2, (c) => { Fx.buff(Fx.randomOf(H.handCre(c.player)), 1, 1); H.heal(c, 1); })] }),
  "万象の操り師ゼペット": { onPlay: (c) => H.puppet(c, 5), onTurnEnd: (c) => c.player.field.filter(H.doll).forEach((x) => H.buff(c, x, 1, 1)) },
  "生け贄の覇王バアル": { onPlay: (c) => { const n = H.sacN(c, 5); Fx.pickRandom(H.foes(c), n).forEach((x) => Fx.destroy(x, c.game)); } },
  "影界の傀儡姫ノクターン": MODE((c) => { const x = H.weakest(c); if (!x) return; H.sac(c, x); const i = c.player.deck.findIndex((y) => y.type === TYPE.FOLLOWER && y.cost >= 6); if (i >= 0 && c.player.field.length < MAX_FIELD) { const y = c.player.deck.splice(i, 1)[0]; y.summonedThisTurn = true; c.player.field.push(y); } }, (c) => H.marioHand(c, 3), 0),
  "歯車仕掛けの皇帝クロノス": { passives: [pvN("allyDestroyed", 2, (c) => { H.heal(c, 1); H.draw(c, 1); }, { my: true })] },
  "終末の糸操り神アラクネ": { onPlay: (c) => { H.puppet(c, 2); H.marioHand(c, 2); }, onTurnEnd: (c) => H.buffAll(c, 2, 2) },
  // ---------- 魔女 ----------
  "見習い魔導士": { onPlay: (c) => H.draw(c, 1) },
  "火花詠みの生徒": { onPlay: (c) => H.dmgBest(c, 1) },
  "書庫の助手": { passives: [pv("spell", (c) => { if (H.once(c, "sh")) H.costDown(Fx.randomOf(H.handSpells(c.player)), 1); })] },
  "霧散の術士": { onPlay: (c) => H.banishBest(c, (x) => Rules.attackOf(c.game, x) <= 1) },
  "星詠みの小娘": { onPlay: (c) => { if (c.player.hand.length <= 3) Fx.addSpellFromDeck(c.player, 1); } },
  "魔力の閃光": { onPlay: (c) => H.dmgBest(c, 2) },
  "書物の翻読": { onPlay: (c) => { H.draw(c, 1); H.bottom(c); } },
  "小火の呪文": { onPlay: (c) => H.dmgAll(c, 1) },
  "霊火の浄化": { onPlay: (c) => { const t = H.foe(c, (x) => x.hp <= 1 + H.pow(c)) || H.foe(c); if (t) Fx.reduceHp(t, 1 + H.pow(c), c.game); } },
  "魔導の盾呪文": { onPlay: (c) => H.buff(c, H.allyAny(c), 0, 2) },
  "秘術の学徒": { attackBonus: ({ player }) => ((player.spellTurn === player.turnCount && player.spellsThisTurn > 0) ? 1 : 0) },
  "灰燼の魔導士": { onPlay: (c) => H.banishBest(c, (x) => x.hp < x.maxHp) },
  "知恵の探求者": { onPlay: (c) => { if (H.spThis(c) >= 2) H.draw(c, 1); } },
  "氷結の術士": { onPlay: (c) => H.stun(H.foe(c)) },
  "魔導書の番人": { onPlay: (c) => { const s = H.handSpells(c.player).sort((a, b) => b.cost - a.cost)[0]; if (s) s.power = (s.power || 0) + 1; } },
  "雷撃の呪文": { onPlay: (c) => H.dmgBest(c, 3) },
  "魔力の還流": { onPlay: (c) => { H.draw(c, 1); if (H.spThis(c) >= 2) H.draw(c, 1); } },
  "追放の呪文": { onPlay: (c) => H.banishBest(c, (x) => x.cost <= 2) },
  "魔導の祭壇": AMU({ passives: [pv("spell", (c) => advance(c))], lw: (c) => H.draw(c, 1) }),
  "星辰の導き": { onPlay: (c) => { H.costDown(H.handSpells(c.player).sort((a, b) => b.cost - a.cost)[0], 1, false); H.heal(c, 1); } },
  "深淵の呪術師": { onPlay: (c) => { H.dmgBest(c, 2); H.banishBest(c, (x) => x.cost <= 2); } },
  "魔導の紡ぎ手": { passives: [pv("spell", (c) => { if (H.once(c, "tm")) { H.draw(c, 1); H.bottom(c); } })] },
  "業火の詠唱者": { onPlay: (c) => H.dmgAll(c, 1) },
  "封魔の魔導士": { onPlay: (c) => { const t = H.foe(c); if (t) { H.stun(t); Fx.silence(t, 1); } } },
  "知識の収集家": { onPlay: (c) => Fx.addSpellFromDeck(c.player, 1) },
  "魔力吸収の術士": { passives: [pv("spell", (c) => { if (H.once(c, "mk")) H.heal(c, 1); })] },
  "天象の魔導士": MODE((c) => H.dmgBest(c, 3), (c) => H.banishBest(c, (x) => x.cost <= 3), 0),
  "星界の語り部": { onPlay: (c) => H.handSpells(c.player).forEach((s) => { s.power = (s.power || 0) + 1; }) },
  "虚無の術士": { onPlay: (c) => { H.banishBest(c); if (c.player.hand.length <= 4) H.draw(c, 1); } },
  "魔導の嵐使い": { onPlay: (c) => { if (H.spThis(c) >= 3) H.dmgAll(c, 2); } },
  "禁書の番人": { passives: [pvN("spell", 2, (c) => Fx.buff(c.self, 1, 1))] },
  "大書庫の司書": { onTurnEnd: (c) => { if (c.player.hand.length <= 3) H.draw(c, 2); } },
  "灼熱の奔流": { onPlay: (c) => H.dmgAll(c, 2) },
  "次元の追放": { onPlay: (c) => { H.banishBest(c); H.cycle(c); } },
  "魔導の連鎖": { onPlay: (c) => { H.draw(c, 2); H.bottom(c); } },
  "星辰の大魔導士": { onPlay: (c) => { H.costDown(H.handSpells(c.player).sort((a, b) => b.cost - a.cost)[0], 2, false); H.draw(c, 1); } },
  "滅却の呪術師": { onPlay: (c) => { H.banishBest(c); H.dmgAll(c, 2); } },
  "深淵の知識王": { passives: [pvN("spell", 2, (c) => { H.dmgBest(c, 1); H.heal(c, 1); })] },
  "霜華の女帝": { onPlay: (c) => { Fx.stunAll(c.opponent, 1); H.dmgAll(c, 2); } },
  "万象の詠唱者": { onPlay: (c) => { const p = c.player; const i = p.deck.findIndex((x) => x.type === TYPE.SPELL && x.cost >= 4); if (i >= 0) { const s = p.deck.splice(i, 1)[0]; H.costDown(s, 1, false); Fx.addToHand(p, s); } } },
  "虚空の裁定者": { onPlay: (c) => [...c.opponent.field].filter((x) => Rules.attackOf(c.game, x) <= 3).forEach((x) => Fx.banish(x, c.game)) },
  "魔導の奔流使い": { onPlay: (c) => { if (H.spThis(c) >= 2) { H.buffAll(c, 2, 2); H.kwAll(c, KEYWORD.RUSH); } } },
  "星界の魔導書": AMU({ passives: [pvN("spell", 2, (c) => { Fx.buff(Fx.randomOf(H.handCre(c.player)), 1, 1); c.player.pp = Math.min(c.player.maxPp, c.player.pp + 1); })] }),
  "天罰の雷霆": { onPlay: (c) => H.dmgAll(c, 3) },
  "次元の断裂": { onPlay: (c) => H.foes(c).sort(threat(c.game)).slice(0, 2).forEach((x) => Fx.banish(x, c.game)) },
  "万象を統べる大魔女エレオノーラ": { onPlay: (c) => { H.handSpells(c.player).forEach((s) => H.costDown(s, 1, false)); H.draw(c, 2); } },
  "星界の終焉者アストリア": { onPlay: (c) => { H.dmgAll(c, 3); H.banishBest(c); } },
  "深淵の真理者ソロモン": MODE((c) => [...c.opponent.field].filter((x) => x.cost <= 4).forEach((x) => Fx.banish(x, c.game)), (c) => { H.draw(c, 3); H.handSpells(c.player).forEach((s) => H.costDown(s, 1, false)); }, 1),
  "魔導の極致アルカナ": { passives: [pv("spell", (c) => { H.dmgBest(c, 2); H.buff(c, H.allyAny(c), 1, 1); })] },
  "世界を紡ぐ魔導神": { onPlay: (c) => { const p = c.player; const s = H.handSpells(p).filter((x) => x.onPlay && !x.isAmulet).sort((a, b) => b.cost - a.cost)[0]; if (!s) return; p.hand = p.hand.filter((x) => x.uid !== s.uid); const ctx = { game: c.game, player: p, opponent: c.opponent, self: s }; s.onPlay(ctx); s.onPlay(ctx); p.graveyard.push(s); } },
  // ---------- 海賊 ----------
  "甲板の斥候": { onPlay: (c) => H.cycle(c) },
  "宝探しの小僧": { onPlay: (c) => H.treasure(c, 1) },
  "潮風の剣士": { onKill: (c) => { if (H.once(c, "sk")) H.draw(c, 1); } },
  "密偵のネズミ": {},
  "小舟の漕ぎ手": { needsAlly: true },
  "財宝の運び屋": { onPlay: (c) => H.treasure(c, 1) },
  "略奪の見習い": { onAttack: (c) => { if (H.trThis(c) > 0) H.draw(c, 1); } },
  "荒波の銃士": { onPlay: (c) => H.dmgBest(c, 1 + (H.trInHand(c.player) ? 1 : 0)) },
  "宝図の解読者": { onPlay: (c) => { H.cycle(c); if (c.player.hand.length <= 3) H.draw(c, 1); } },
  "隠れ蓑の盗賊": {},
  "砲撃手の見習い": { passives: [pv("treasure", (c) => { if (H.once(c, "hg")) H.dmgBest(c, 1); }, { my: true })] },
  "潮騒の略奪者": { onKill: (c) => H.treasure(c, 1) },
  "船倉の番人": { onPlay: (c) => { const g = c.opponent.graveyard; if (g.length) g.splice(Math.floor(nextRandom() * g.length), 1); H.draw(c, 1); } },
  "風読みの航海士": { onPlay: (c) => H.tutor(c, (x) => x.class === CLASS.PIRATE && x.type === TYPE.FOLLOWER && x.cost <= 2) },
  "黒曜の短剣使い": { onKill: (c) => { if (H.once(c, "kt")) { Fx.buff(c.self, 1, 0); H.draw(c, 1); } } },
  "宝物庫の監視者": { attackBonus: ({ player }) => ((player.trTurn === player.turnCount && player.trCount >= 2) ? 1 : 0) },
  "沈没船の漁師": { onDestroy: (c) => H.treasure(c, 2) },
  "海図の略奪者": { onPlay: (c) => H.steal(c, c.opponent.deck.shift()) },
  "財宝の隠し場所": AMU({ turnEnd: (c) => H.treasure(c, 1), lw: (c) => H.draw(c, 1) }),
  "潮風の奇襲": { onPlay: (c) => { H.dmgBest(c, 2); H.treasure(c, 1); } },
  "財宝の収集家": { onPlay: (c) => H.treasure(c, 2) },
  "略奪の剣豪": { onKill: (c) => { H.draw(c, 1); if (H.trThis(c) > 0) H.draw(c, 1); } },
  "霧隠れの海賊": { onAttack: (c) => H.dmgBest(c, 1) },
  "宝船の操舵手": { onPlay: (c) => { H.cycle(c); H.treasure(c, 1); } },
  "大砲の砲撃手": { onPlay: (c) => H.dmgAll(c, 1 + (H.trInHand(c.player) ? 1 : 0)) },
  "略奪の魔導士": { onPlay: (c) => { const x = H.steal(c, c.opponent.deck.shift()); if (x) H.costDown(x, 1, false); } },
  "黄金の狙撃手": { attackBonus: ({ player }) => (H.trInHand(player) >= 2 ? 1 : 0) },
  "幽霊船の船員": { onAllyKill: (c) => { if (H.my(c) && H.once(c, "yf")) H.draw(c, 1); } },
  "宝庫の鍵守": { onPlay: (c) => H.treasure(c, 2), onTurnEnd: (c) => Fx.buff(c.self, 0, Math.min(2, H.trInHand(c.player))) },
  "海賊の交渉人": MODE((c) => H.treasure(c, 2), (c) => { if (H.trThis(c) >= 2) H.destroyBest(c); }, 0),
  "暴風の航海士": { passives: [pv("treasure", (c) => Fx.buff(c.self, 1, 0), { my: true })] },
  "略奪の奇襲隊": { onPlay: (c) => { const h = c.opponent.hand; if (h.length) H.steal(c, h.splice(Math.floor(nextRandom() * h.length), 1)[0]); } },
  "宝島への航路": AMU({ passives: [pv("treasure", (c) => advance(c))], lw: (c) => H.draw(c, 2) }),
  "砲弾の雨": { onPlay: (c) => { H.dmgAll(c, 2); H.treasure(c, 1); } },
  "略奪の宣告": { onPlay: (c) => { H.destroyBest(c); H.draw(c, 1); } },
  "黄金の海賊王": { onPlay: (c) => H.treasure(c, 2), passives: [pv("treasure", (c) => H.face(c, 1), { my: true })] },
  "深海の略奪姫": { onAttack: (c) => { H.steal(c, c.opponent.deck.shift()); H.draw(c, 1); } },
  "大砲の提督": { onPlay: (c) => { H.dmgAll(c, 2); H.treasure(c, 2); } },
  "宝物庫の支配者": { onTurnEnd: (c) => H.buffAll(c, Math.min(3, H.trInHand(c.player)), 0) },
  "略奪の鬼神": { onKill: (c) => H.treasure(c, 2) },
  "幽霊船の船長": { onKill: (c) => { H.heal(c, 1); H.draw(c, 1); } },
  "秘宝の守護者": { onPlay: (c) => { const p = c.player; const ts = p.hand.filter((x) => x.id === TREASURE_ID); for (const t of ts) { p.hand = p.hand.filter((x) => x.uid !== t.uid); if (c.game.onCardPlayed) c.game.onCardPlayed(p, t); const e = H.foeRand(c); if (e) Fx.damage(e, 1, c.game); p.graveyard.push(t); Fx.buff(c.self, 1, 1); } } },
  "大海原の略奪者": { onPlay: (c) => { const t = H.foe(c); if (t) Fx.takeControl(t, c.game, c.player); H.draw(c, 2); } },
  "海賊の祝砲": { onPlay: (c) => { H.treasure(c, 2); if (H.trThis(c) >= 3) H.face(c, 3); } },
  "黄金の羅針盤": AMU({ passives: [pv("treasure", (c) => { if (H.once(c, "rs")) { H.draw(c, 1); H.bottom(c); } }, { my: true })] }),
  "大海賊の皇女エレナ": { onPlay: (c) => H.treasure(c, 3), passives: [pv("treasure", (c) => { H.dmgBest(c, 1); H.heal(c, 1); }, { my: true })] },
  "深淵の略奪皇ダゴン": { onAttack: (c) => { H.destroyBest(c, (x) => x !== c.defender); H.draw(c, 2); } },
  "黄金郷の君主エルドラド": MODE((c) => H.treasure(c, 3), (c) => { H.dmgAll(c, 3); H.draw(c, 2); }, 2),
  "幽霊船団の提督カロン": { passives: [pv("killFoe", (c) => H.treasure(c, 1))] },
  "万象を奪う海賊神": { onPlay: (c) => { H.treasure(c, 3); c.player.godTurn = c.player.turnCount; } },
  // ---------- 追加の30枚（No.1242〜1271） ----------
  "疾走する牙獣": { onPlay: (c) => H.selfDmg(c, 1) },
  "毒針のインプ": { onPlay: (c) => H.buff(c, H.ally(c), 1, 0) },
  "突撃の角鬼": { needsAlly: true },
  "猛毒のバジリスク": { onClash: (c) => H.tAtk(c.other, -1) },
  "血走りの疾走鬼": { onKill: (c) => H.cycle(c) },
  "死神の鎌使い": { onPlay: (c) => H.selfDmg(c, 1) },
  "業火の飛竜": { attackBonus: ({ player }) => (player.dmgTurn === player.turnCount ? 1 : 0) },
  "蛇眼の処刑人": { onKill: (c) => Fx.buff(c.self, 1, 0) },
  "狂乱の疾風獣": { onKill: (c) => H.extraAttack(c, 1) },
  "暴虐の滅殺王": { onPlay: (c) => { H.selfDmg(c, 3); H.dmgBest(c, 2); } },
  "吸血の聖盾兵": {},
  "血誓の番人": { onTurnEnd: (c) => H.buff(c, H.ally(c, (x) => x.keywords.has(KEYWORD.WARD)), 0, 2) },
  "不死鳥の盾騎士": { onAttacked: (c) => H.face(c, 1) },
  "聖域の吸収者": { damageReduction: 1 },
  "深淵の防壁使い": { onPlay: (c) => H.heal(c, 2) },
  "慈愛の巨盾": { untargetableIf: (g, p, s) => Fx.others(p, s).some((x) => x.keywords.has(KEYWORD.WARD)) },
  "不滅の血盾騎士": { onTurnEnd: (c) => H.wards(c.player).forEach((x) => Fx.healCard(x, 1)) },
  "聖堂の吸血鬼将": { onClash: (c) => Fx.damage(c.other, c.self.hp, c.game) },
  "神盾の吸命王": { onAttacked: (c) => H.face(c, 2) },
  "永劫の聖壁神": { leaderImmuneWithWard: true },
  "怨嗟の毒蜘蛛": { onDestroy: (c) => H.gy(c, 1) },
  "吸魂の灯火": { noLeaderAttack: true },
  "呪いの小鬼": { onDestroy: (c) => H.heal(c, 1) },
  "血涙の亡霊": { onDestroy: (c) => H.draw(c, 1) },
  "死霊の毒牙使い": { onPlay: (c) => H.cycle(c) },
  "魂吸いの徘徊者": { onTurnEnd: (c) => H.gy(c, 1) },
  "冥界の処刑者": { onDestroy: (c) => H.tAtk(H.foeRand(c), -1) },
  "悲嘆の吸血霊": { passives: [pv("allyDestroyed", (c) => { if (H.once(c, "kk")) Fx.buff(c.self, 1, 0); }, { my: true })] },
  "墓守の必殺騎士": { onDestroy: (c) => { const x = c.player.graveyard.filter((g) => g.type === TYPE.FOLLOWER && !g.isToken && g.cost <= 2).sort((a, b) => b.cost - a.cost)[0]; if (x) { c.player.graveyard = c.player.graveyard.filter((g) => g !== x); Fx.addToHand(c.player, createCardInstance(x.baseId || x.id)); } } },
  "黄泉の吸命姫": { onDestroy: (c) => H.heal(c, 2) },
  "大魔界の獣騎士シハク": { attacksPerTurn: 2, onPlay: (c) => H.dmgAll(c, 3) },
  "ドールドクター・ノア": (k) => {
    MODE((c) => { const before = new Set(c.player.field); H.puppet(c, 3); c.player.field.filter((x) => !before.has(x)).forEach((x) => Fx.giveKeyword(x, KEYWORD.STORM)); }, (c) => { c.player.evolvePoints = (c.player.evolvePoints || 0) + 1; }, 0, false)(k);
    k.onSuperEvolve = (c) => {
      const has = (c.player.amulets || []).some((a) => a.name === "ノアの病院");
      if (!has) placeAmulet(c, { name: "ノアの病院", cd: 2, unique: true }); else c.self.noahStormOn = true;
      Rules.refreshAuras(c.game);
    };
  },
  "狡猾な貴族・バラサイト": {
    onPlay: (c) => { for (let i = 0; i < 2; i++) Fx.summonToken(c.player, "騎士", 2, 3, { class: CLASS.NOBLE }); H.buffAll(c, 1, +((typeof process !== "undefined" && process.env.BARA_HP) || 1)); },
    onSuperEvolve: (c) => { H.destroyBest(c); placeAmulet(c, { name: "バラサイトの日記", cd: 3, unique: true,
      passives: [pv("summoned", (cc) => { if (H.my(cc) && H.once(cc, "diary")) Fx.evolveFree(cc.subject, cc.game); })] }); },
  },
  "狂気の神権人・アラ": {
    onPlay: (c) => { const ids = [1282, 1283, 1284, 1285, 1286, 1287, 1288]; const deck = []; ids.forEach((i) => { deck.push(createCardInstance(i)); deck.push(createCardInstance(i)); }); c.player.deck = Fx.pickRandom(deck, deck.length); const h0 = new Set(c.player.hand); Fx.draw(c.player, 2); c.player.hand.filter((x) => !h0.has(x)).forEach((x) => H.costDown(x, 1)); H.dmgAll(c, 2); },
    onSuperEvolve: (c) => { c.player.graveyard.push(...c.player.hand); c.player.hand = []; Fx.draw(c.player, 4); },
  },
  "水を司る霊体リオ": {
    onPlay: (c) => { H.revive(c, 2).forEach((x) => Fx.evolveFree(x, c.game)); H.revive(c, 1).forEach((x) => Fx.evolveFree(x, c.game)); [...c.opponent.field].forEach((x) => { Fx.buff(x, -2, 0); Fx.reduceHp(x, 2, c.game); }); },
    onTurnEnd: (c) => [...c.opponent.field].forEach((x) => { Fx.buff(x, -2, 0); Fx.reduceHp(x, 2, c.game); }),
    onSuperEvolve: (c) => placeAmulet(c, { name: "水の宴", cd: 3, unique: true, turnEnd: (cc) => {
      const lw = cc.player.field.filter((x) => x.onDestroy && x.hasLW !== false).sort((a, b) => H.val(cc, a) - H.val(cc, b))[0];
      if (!lw) return; Fx.destroy(lw, cc.game); H.destroyBest(cc); } }),
  },
  "狂獣形態・アラ": { attacksPerTurn: 2, onPlay: (c) => H.selfDmg(c, 3), onAttack: (c) => H.dmg(c, H.foeRand(c), 2) },
  "赤獣形態・アラ": { onPlay: (c) => { H.selfDmg(c, 2); H.buffAll(c, 2, 0); H.dmgAll(c, 3); } },
  "修羅獣・アラ": { passives: [pv("enemyAttack", (c) => Fx.damage(c.subject, 2, c.game))], onTurnEnd: (c) => H.stun(H.foe(c)) },
  "荒神獣・アラ": { onPlay: (c) => { H.destroyBest(c); const am = Fx.randomOf(c.opponent.amulets || []); if (am) breakAmulet(c.game, c.opponent, am); },
    onAttack: (c) => { c.self.flags.pre = c.defender && !c.defender.isLeader ? c.defender.hp : null; }, onKill: (c) => { if (c.self.flags.pre != null) H.face(c, Rules.attackOf(c.game, c.self) - c.self.flags.pre); } },
  "獣神形態・アラ": { onPlay: (c) => { c.player.hand.filter((x) => x.type === TYPE.FOLLOWER && /アラ/.test(x.name)).forEach((x) => Fx.buff(x, 1, 1)); H.dmgAll(c, 3); } },
  "神権の覚醒・変転": { onPlay: (c) => { H.draw(c, 2); H.heal(c, 3); H.handCre(c.player).forEach((x) => H.costDown(x, 1)); } },
  "神槍・荒壊滅界": { onPlay: (c) => { H.dmgAll(c, 5); if (c.player.field.some((x) => /アラ/.test(x.name))) H.face(c, 5); } },
  "ノアの病院": {}, "バラサイトの日記": {}, "水の宴": {},
  "海の戦火・ルーニャス": {
    onPlay: (c) => {
      RUNYAS.p++;
      RUNYAS.f++; // 条件なし（確定）
      const picked = (c.targets || []).filter((t) => c.opponent.field.includes(t)); (picked.length ? picked : H.foes(c).sort(threat(c.game)).slice(0, +((typeof process !== "undefined" && process.env.RUNYAS_N) || 3))).forEach((t) => { if (Fx.takeControl(t, c.game, c.player)) RUNYAS.s++; });
    },
    onSuperEvolve: (c) => { c.self.attacksPerTurn = 3; Fx.giveKeyword(c.self, KEYWORD.DRAIN); Fx.giveKeyword(c.self, KEYWORD.BANE); },
  },
  "守護者アリマ": {
    onPlay: (c) => {
      const pool = c.player.deck.filter((x) => x.type === TYPE.FOLLOWER && x.name !== "守護者アリマ" && (x.keywords instanceof Set ? x.keywords.has(KEYWORD.WARD) : (x.keywords || []).includes(KEYWORD.WARD)));
      const av = ARIMA_V(); Fx.pickRandom(pool, av.n).forEach((x) => { const t = Fx.summon(c.player, x.baseId || x.id); if (t && av.buff) { Fx.buff(t, 1, 2); Fx.giveKeyword(t, KEYWORD.AURA); } });
    },
    onSuperEvolve: (c) => H.kwAll(c, KEYWORD.RUSH),
  },
};

function ARIMA_V() { const v = (typeof process !== "undefined" && process.env.ARIMA) || ""; return v ? { n: 1, buff: v !== "b" } : { n: 2, buff: true }; }
// ===== 強化版（貴族・怪物・海賊の150枚を差し替え。V2=0 で元の版） =====
const IMPL_V2 = {
  // 貴族
  "近衛の剣士": { onPlay: (c) => H.buff(c, H.ally(c), 1, 1) },
  "宮廷の従者": { onPlay: (c) => { H.cycle(c); if (H.others(c).length) H.draw(c, 1); } },
  "白銀の斥候": { attackBonus: ({ player, self }) => (Fx.others(player, self).length ? 1 : 0), hpBonus: ({ player, self }) => (Fx.others(player, self).length ? 1 : 0) },
  "祈りの侍女": { onPlay: (c) => H.heal(c, 2) },
  "城壁の見張り": { onTurnEnd: (c) => H.buff(c, Fx.randomOf(H.others(c)), 1, 1) },
  "紋章の騎士": { onPlay: (c) => H.buffAll(c, 1, 1), onDestroy: (c) => H.draw(c, 1) },
  "王家の弓兵": { onPlay: (c) => H.tAtk(H.foe(c), -2) },
  "慈愛の司祭": { onTurnEnd: (c) => H.heal(c, 2) },
  "誓いの槍兵": { attackBonus: ({ player, self }) => (Fx.others(player, self).length ? 1 : 0), hpBonus: ({ player, self }) => (Fx.others(player, self).length ? 1 : 0) },
  "礼儀の令嬢": { onPlay: (c) => H.handCre(c.player).forEach((x) => Fx.buff(x, 1, 1)) },
  "隊列の鼓手": { onAttack: (c) => H.buffAll(c, 1, 0) },
  "銀盾の衛士": { onPlay: (c) => H.tAtk(H.foe(c), -2) },
  "王都の薬師": { onPlay: (c) => { H.heal(c, 2); Fx.healCard(c.player.field.filter((x) => x.hp < x.maxHp).sort((a, b) => (b.maxHp - b.hp) - (a.maxHp - a.hp))[0], 2); } },
  "儀式の魔導士": { onPlay: (c) => H.costDown(H.handCre(c.player).sort((a, b) => b.cost - a.cost)[0], 1, false) },
  "騎士道の訓練生": { passives: [pv("buffed", (c) => { if (H.my(c) && c.subject !== c.self) Fx.buff(c.self, 1, 1); })] },
  "宮廷の調停者": { onPlay: (c) => H.stun(H.foe(c)) },
  "白薔薇の護衛": { attackBonus: ({ player }) => (player.healTurn === player.turnCount ? 2 : 0), hpBonus: ({ player }) => (player.healTurn === player.turnCount ? 1 : 0) },
  "王家の伝令": { onPlay: (c) => { const p = c.player; const i = p.deck.findIndex((x) => x.class === CLASS.NOBLE && x.type === TYPE.FOLLOWER); if (i >= 0) { const x = p.deck.splice(i, 1)[0]; Fx.buff(x, 1, 1); Fx.addToHand(p, x); } } },
  "貴族の護符": AMU({ turnEnd: (c) => H.buffAll(c, 1, 1), lw: (c) => H.draw(c, 1) }),
  "整然たる号令": { onPlay: (c) => { H.buffAll(c, 1, 2); if (c.player.field.length >= 2) H.draw(c, 1); } },
  "王国の重騎兵": { needsAlly: false, attackBonus: ({ player, self }) => (Fx.others(player, self).length ? 1 : 0), hpBonus: ({ player, self }) => (Fx.others(player, self).length ? 1 : 0), onDestroy: (c) => H.draw(c, 1) },
  "聖堂の癒やし手": { onPlay: (c) => { H.heal(c, 2); H.buffAll(c, 0, 2); } },
  "城塞の番人": { onTurnEnd: (c) => H.buffAll(c, 1, 1), onDestroy: (c) => H.draw(c, 1) },
  "宮廷の策士": { onPlay: (c) => { H.cycle(c); if (H.others(c).length >= 1) H.draw(c, 1); } },
  "鉄壁の騎士団長": { onPlay: (c) => H.buffAll(c, 1, 2) },
  "禁衛の執行官": { onPlay: (c) => H.foes(c).sort(threat(c.game)).slice(0, 2).forEach(H.stun) },
  "王家の紋章官": { onTurnEnd: (c) => H.buffAll(c, 1, 1) },
  "慈悲の聖女": { onPlay: (c) => { H.heal(c, 3); H.buffAll(c, 0, 2); } },
  "誇り高き決闘士": { onKill: (c) => { H.heal(c, 2); Fx.buff(c.self, 1, 1); } },
  "貴族の評議会": MODE((c) => H.buffAll(c, 2, 1), (c) => H.foes(c).sort(threat(c.game)).slice(0, 2).forEach(H.stun), 0),
  "王都の陣形": AMU({ passives: [pv("summoned", (c) => Fx.buff(c.subject, 1, 1))], lw: (c) => H.buffAll(c, 1, 1) }),
  "束縛の結界": { onPlay: (c) => { H.foes(c).sort(threat(c.game)).slice(0, 2).forEach(H.stun); H.heal(c, 2); } },
  "王家の祝宴": { onPlay: (c) => { H.buffAll(c, 2, 2); H.draw(c, 1); } },
  "紅蓮の近衛隊長": { onPlay: (c) => H.buffAll(c, 1, 1) },
  "白銀の聖騎士": { onPlay: (c) => H.buffAll(c, 1, 1) },
  "宮廷の封鎖者": { onPlay: (c) => { c.opponent.field.forEach((x) => H.tAtk(x, -2)); H.foes(c).sort(threat(c.game)).slice(0, 2).forEach(H.stun); } },
  "不屈の重装騎士": { onPlay: (c) => { H.buffAll(c, 1, 2); c.player.field.forEach((x) => { x.flags.protectUntil = c.player.turnCount + 1; }); } },
  "王家の審判官": { onPlay: (c) => { H.foes(c).sort(threat(c.game)).slice(0, 2).forEach(H.stun); H.buffAll(c, 1, 1); } },
  "聖なる大司教": { onPlay: (c) => { H.heal(c, 4); H.buffAll(c, 1, 2); } },
  "誇りある先陣": { ignoreWardIf: (g, p, s) => Fx.others(p, s).length >= 2 },
  "王宮の勅令": { onPlay: (c) => { H.buffAll(c, 2, 2); H.kwAll(c, KEYWORD.DRAIN); H.heal(c, 2); } },
  "荘厳なる王冠": AMU({ turnEnd: (c) => H.buffAll(c, 1, 1) }),
  "燦然たる女王セレスティア": { onPlay: (c) => { H.buffAll(c, 2, 2); H.kwAll(c, KEYWORD.STORM); H.kwAll(c, KEYWORD.DRAIN); H.heal(c, 3); } },
  "永劫の城塞主ヴァルハルト": { onTurnEnd: (c) => { c.opponent.field.forEach((x) => H.tAtk(x, -2)); H.buffAll(c, 1, 2); } },
  "天上の軍師アウグスト": MODE((c) => { H.buffAll(c, 2, 2); H.kwAll(c, KEYWORD.STORM); }, (c) => { Fx.stunAll(c.opponent, 1); H.heal(c, 4); }, 0),
  "聖光の盟約者リリアーナ": { passives: [pv("leaderHeal", (c) => H.buffAll(c, 1, 1))] },
  "黄金の覇王アルカディア": { onPlay: (c) => { H.buffAll(c, 3, 2); Fx.stunAll(c.opponent, 1); } },
  // 怪物
  "血走りの狂犬": { onKill: (c) => { if (H.once(c, "kk")) { Fx.buff(c.self, 2, 0); H.draw(c, 1); } } },
  "棘皮の魔物": { onPlay: (c) => H.dmgBest(c, 2) },
  "突撃する小悪魔": { onPlay: (c) => H.buff(c, H.ally(c), 2, 0) },
  "血祭りの司祭": { onPlay: (c) => { H.selfDmg(c, 2); H.dmgBest(c, 3); } },
  "瘴気のインプ": { attackBonus: ({ player }) => (player.dmgTurn === player.turnCount ? 1 : 0), onPlay: (c) => { if (c.player.dmgTurn === c.player.turnCount) { Fx.giveKeyword(c.self, KEYWORD.RUSH); Fx.giveKeyword(c.self, KEYWORD.STORM); } }, passives: [pv("leaderDamaged", (c) => { Fx.giveKeyword(c.self, KEYWORD.RUSH); Fx.giveKeyword(c.self, KEYWORD.STORM); }, { my: true })] },
  "咆哮する子鬼": { onPlay: (c) => H.others(c).forEach((x) => { H.tAtk(x, 1); Fx.giveKeyword(x, KEYWORD.RUSH); }) },
  "砕岩のオーガ": { onAttack: (c) => { if (c.defender && !c.defender.isLeader) Fx.damage(c.defender, 2, c.game); } },
  "狩猟者の狂戦士": { onAllyKill: (c) => { if (H.my(c)) Fx.buff(c.self, 2, 0); } },
  "焦土の魔犬": { noLeaderAttack: false },
  "群れの先導者": { onPlay: (c) => { const p = c.player; const i = p.deck.findIndex((x) => x.class === CLASS.MONSTER && x.type === TYPE.FOLLOWER && x.attack >= 4); if (i >= 0) { const x = p.deck.splice(i, 1)[0]; H.costDown(x, 1, false); Fx.addToHand(p, x); } } },
  "血潮の祭壇": AMU({ passives: [pv("killFoe", (c) => H.buff(c, Fx.randomOf(c.player.field), 2, 0))], lw: (c) => H.selfDmg(c, 1) }),
  "猛攻の咆哮": { onPlay: (c) => { H.selfDmg(c, 1); const t = H.allyAny(c); H.buff(c, t, 2, 1); Fx.giveKeyword(t, KEYWORD.RUSH); Fx.giveKeyword(t, KEYWORD.STORM); } },
  "暴虐のミノタウロス": { onKill: (c) => H.handCre(c.player).forEach((x) => Fx.buff(x, 1, 0)) },
  "深淵の血鬼": { onPlay: (c) => { H.selfDmg(c, 2); H.dmgBest(c, 4); } },
  "群狼の突撃兵": { onPlay: (c) => { H.bottom(c); H.draw(c, 2); } },
  "怒涛のサイクロプス": { onClash: (c) => H.tAtk(c.other, -2) },
  "血盟の狂信者": { passives: [pv("leaderDamaged", (c) => Fx.buff(c.self, 2, 1))] },
  "屠殺の魔人": { onKill: (c) => H.draw(c, 1) },
  "焼灼のワイバーン": { onPlay: (c) => H.dmgAll(c, 2) },
  "狂気の血潮使い": { onTurnEnd: (c) => { H.selfDmg(c, 2); H.dmgBest(c, 3); } },
  "死線の追撃者": { onKill: (c) => H.extraAttack(c, 3) },
  "血肉を喰らう者": { onPlay: (c) => { const x = H.others(c).sort((a, b) => (Rules.attackOf(c.game, b) - H.val(c, b) / 2) - (Rules.attackOf(c.game, a) - H.val(c, a) / 2))[0]; if (x && c.opponent.field.length) { const n = Rules.attackOf(c.game, x); H.sac(c, x); H.dmgBest(c, n); } H.draw(c, 1); } },
  "蛮族の戦旗": AMU({ passives: [pv("allyAttack", (c) => { if (c.player.hand.length && c.player.deck.length) { H.cycle(c); Fx.buff(c.subject, 1, 0); } })] }),
  "鮮血の斬撃": { onPlay: (c) => { H.selfDmg(c, 2); H.dmgBest(c, 5); } },
  "群れを成す襲撃": { onPlay: (c) => { H.buffAll(c, 2, 0); H.kwAll(c, KEYWORD.RUSH); } },
  "業火の魔神アザゼル": { onPlay: (c) => { H.selfDmg(c, 3); H.dmgAll(c, 3); } },
  "血染めの君主": { passives: [pv("killFoe", (c) => { H.heal(c, 2); Fx.buff(c.self, 2, 0); })] },
  "深紅の略奪鬼": { onKill: (c) => H.draw(c, 2) },
  "奈落の破壊者": { onPlay: (c) => { H.selfDmg(c, 2); H.destroyBest(c); H.draw(c, 1); } },
  "血湧き肉躍る獣王": { passives: [pv("killFoe", (c) => H.buffAll(c, 2, 0))] },
  "焦熱の竜騎兵": { attackBonus: ({ player }) => (player.dmgTurn === player.turnCount ? 3 : 0) },
  "血の契約の祭壇": AMU({ passives: [pv("leaderDamaged", (c) => advance(c))], lw: (c) => { H.buffAll(c, 2, 1); H.kwAll(c, KEYWORD.RUSH); H.kwAll(c, KEYWORD.STORM); } }),
  "狂気の血祭": { onPlay: (c) => { H.selfDmg(c, 3); H.buffAll(c, 2, 0); H.kwAll(c, KEYWORD.RUSH); H.kwAll(c, KEYWORD.STORM); } },
  "煉獄の魔王ベルゼブブ": { onPlay: (c) => { H.selfDmg(c, 4); H.dmgAll(c, 4); H.buffAll(c, 2, 0); } },
  "終末の狂獣フェンリル": { onKill: (c) => { H.selfDmg(c, 2); H.extraAttack(c, 3); } },
  "血嵐の覇王ヴァルザーク": { onPlay: (c) => H.kwAll(c, KEYWORD.RUSH), passives: [pv("summoned", (c) => Fx.giveKeyword(c.subject, KEYWORD.RUSH)), pv("killFoe", (c) => H.handCre(c.player).forEach((x) => H.costDown(x, 1)))] },
  "万象を喰らう混沌の獣": { onPlay: (c) => { const n = H.sacN(c, 5); for (let i = 0; i < n; i++) { H.dmgBest(c, 4); Fx.buff(c.self, 2, 1); } } },
  // 海賊
  "甲板の斥候": { onPlay: (c) => { H.cycle(c); H.treasure(c, 1); } },
  "宝探しの小僧": { onPlay: (c) => H.treasure(c, 2) },
  "潮風の剣士": { onKill: (c) => H.draw(c, 1) },
  "密偵のネズミ": { onPlay: (c) => { const x = H.steal(c, c.opponent.deck.shift()); if (x) H.costDown(x, 1, false); } },
  "財宝の運び屋": { onPlay: (c) => H.treasure(c, 2) },
  "略奪の見習い": { onAttack: (c) => { H.draw(c, 1); if (H.trThis(c) > 0) H.draw(c, 1); } },
  "荒波の銃士": { onPlay: (c) => H.dmgBest(c, 2 + (H.trInHand(c.player) ? 1 : 0)) },
  "宝図の解読者": { onPlay: (c) => { H.bottom(c); H.draw(c, 2); } },
  "隠れ蓑の盗賊": { onAttack: (c) => H.cycle(c) },
  "砲撃手の見習い": { passives: [pv("treasure", (c) => H.dmgBest(c, 1), { my: true })] },
  "潮騒の略奪者": { onKill: (c) => { H.treasure(c, 1); H.draw(c, 1); } },
  "船倉の番人": { onPlay: (c) => { const g = c.opponent.graveyard; for (let i = 0; i < 2 && g.length; i++) g.splice(Math.floor(nextRandom() * g.length), 1); H.draw(c, 1); } },
  "風読みの航海士": { onPlay: (c) => { const p = c.player; const i = p.deck.findIndex((x) => x.class === CLASS.PIRATE && x.type === TYPE.FOLLOWER); if (i >= 0) { const x = p.deck.splice(i, 1)[0]; H.costDown(x, 1); Fx.addToHand(p, x); } } },
  "黒曜の短剣使い": { onKill: (c) => { Fx.buff(c.self, 2, 0); H.draw(c, 1); } },
  "宝物庫の監視者": { attackBonus: ({ player }) => ((player.trTurn === player.turnCount && player.trCount >= 1) ? 2 : 0) },
  "沈没船の漁師": { onDestroy: (c) => { H.treasure(c, 2); H.draw(c, 1); } },
  "海図の略奪者": { onPlay: (c) => { const x = H.steal(c, c.opponent.deck.shift()); if (x) H.costDown(x, 1, false); H.treasure(c, 1); } },
  "財宝の隠し場所": AMU({ turnEnd: (c) => H.treasure(c, 1), lw: (c) => { H.treasure(c, 1); H.draw(c, 1); } }),
  "潮風の奇襲": { onPlay: (c) => { H.dmgBest(c, 3); H.treasure(c, 1); } },
  "財宝の収集家": { onPlay: (c) => { H.treasure(c, 2); H.draw(c, 1); } },
  "略奪の剣豪": { onKill: (c) => { H.draw(c, 1); if (H.trThis(c) > 0) { H.draw(c, 1); H.face(c, 1); } } },
  "霧隠れの海賊": { onAttack: (c) => { H.dmgBest(c, 2); H.treasure(c, 1); } },
  "宝船の操舵手": { onPlay: (c) => { H.cycle(c); H.treasure(c, 2); } },
  "大砲の砲撃手": { onPlay: (c) => { H.dmgAll(c, 2); if (H.trInHand(c.player)) H.face(c, 1); } },
  "略奪の魔導士": { onPlay: (c) => { const x = H.steal(c, c.opponent.deck.shift()); if (x) H.costDown(x, 2, false); H.draw(c, 1); } },
  "黄金の狙撃手": { onPlay: (c) => H.treasure(c, 1), attackBonus: ({ player }) => (H.trInHand(player) >= 2 ? 2 : 0) },
  "幽霊船の船員": { onAllyKill: (c) => { if (H.my(c)) H.draw(c, 1); } },
  "宝庫の鍵守": { onPlay: (c) => H.treasure(c, 2), onTurnEnd: (c) => { const n = H.trInHand(c.player); Fx.buff(c.self, n, n); } },
  "海賊の交渉人": MODE((c) => { H.treasure(c, 2); H.draw(c, 1); }, (c) => H.destroyBest(c), 2),
  "暴風の航海士": { passives: [pvN("treasure", 2, (c) => { Fx.buff(c.self, 2, 0); H.treasure(c, 1); }, { my: true })] },
  "略奪の奇襲隊": { onPlay: (c) => { H.destroyBest(c); H.draw(c, 1); } },
  "宝島への航路": AMU({ passives: [pv("treasure", (c) => advance(c))], lw: (c) => { H.draw(c, 2); H.treasure(c, 2); } }),
  "砲弾の雨": { onPlay: (c) => { H.dmgAll(c, 2); H.treasure(c, 2); } },
  "略奪の宣告": { onPlay: (c) => { H.destroyBest(c); H.draw(c, 1); H.treasure(c, 1); } },
  "黄金の海賊王": { onPlay: (c) => H.treasure(c, 2), passives: [pv("treasure", (c) => H.face(c, 2), { my: true })] },
  "深海の略奪姫": { onAttack: (c) => { const x = H.steal(c, c.opponent.deck.shift()); if (x) H.costDown(x, 1, false); H.draw(c, 1); } },
  "大砲の提督": { onPlay: (c) => { H.dmgAll(c, 3); H.treasure(c, 2); } },
  "宝物庫の支配者": { onTurnEnd: (c) => { const n = H.trInHand(c.player); H.buffAll(c, n, n); } },
  "略奪の鬼神": { onKill: (c) => { H.treasure(c, 2); H.extraAttack(c, 1); } },
  "幽霊船の船長": { onKill: (c) => { H.heal(c, 2); H.draw(c, 1); } },
  "秘宝の守護者": { onPlay: (c) => { const p = c.player; const ts = p.hand.filter((x) => x.id === TREASURE_ID); for (const t of ts) { p.hand = p.hand.filter((x) => x.uid !== t.uid); if (c.game.onCardPlayed) c.game.onCardPlayed(p, t); const e = H.foeRand(c); if (e) Fx.damage(e, 1, c.game); p.graveyard.push(t); Fx.buff(c.self, 2, 1); H.face(c, 1); } } },
  "大海原の略奪者": { onPlay: (c) => { H.destroyBest(c); H.draw(c, 2); H.treasure(c, 2); } },
  "海賊の祝砲": { onPlay: (c) => { H.treasure(c, 2); H.dmgAll(c, 2); if (H.trThis(c) >= 2) H.face(c, 3); } },
  "黄金の羅針盤": AMU({ passives: [pv("treasure", (c) => { H.draw(c, 1); H.bottom(c); }, { my: true })] }),
  "大海賊の皇女エレナ": { onPlay: (c) => H.treasure(c, 3), passives: [pv("treasure", (c) => { H.dmgBest(c, 1); H.face(c, 1); H.heal(c, 1); }, { my: true })] },
  "深淵の略奪皇ダゴン": { onAttack: (c) => { H.destroyBest(c, (x) => x !== c.defender); H.draw(c, 2); H.treasure(c, 2); } },
  "黄金郷の君主エルドラド": MODE((c) => H.treasure(c, 3), (c) => { H.dmgAll(c, 3); H.draw(c, 2); H.buffAll(c, 2, 1); }, 2),
  "幽霊船団の提督カロン": { passives: [pv("killFoe", (c) => { H.treasure(c, 2); H.draw(c, 1); })] },
  "万象を奪う海賊神": { onPlay: (c) => { H.treasure(c, 3); c.player.godTurn = c.player.turnCount; c.player.godFoe = true; } },
};
if (process.env.V2 !== "0") Object.assign(IMPL, IMPL_V2);

// ===== 3回目の調整（怪物・海賊の強化、アラクネ+1/+1。V3=0 で前の版） =====
const IMPL_V3 = {
  "砕岩のオーガ": { onAttack: (c) => { c.self.flags.pre = c.defender && !c.defender.isLeader ? c.defender.hp : null; }, onKill: (c) => { if (c.self.flags.pre != null) H.face(c, Rules.attackOf(c.game, c.self) - c.self.flags.pre); } },
  "群れの先導者": { onKill: (c) => { if (c.player.hand.length <= 3) H.draw(c, 1); } },
  "血盟の狂信者": { ignoreWardIf: () => true, passives: [pv("leaderDamaged", (c) => Fx.buff(c.self, 2, 1))] },
  "剛腕のトロル": { onPlay: (c) => H.destroyBest(c, (x) => x.keywords.has(KEYWORD.WARD)) },
  "焦熱の竜騎兵": { onPlay: (c) => { H.selfDmg(c, 3); H.dmgAll(c, 2); H.buffAll(c, 2, 0); H.kwAll(c, KEYWORD.RUSH); } },
  "隠れ蓑の盗賊": { onAttack: (c) => { Fx.buff(c.self, 1, 0); H.cycle(c); } },
  "宝物庫の監視者": { onAttack: (c) => Fx.buff(c.self, 1, 0), attackBonus: ({ player }) => ((player.trTurn === player.turnCount && player.trCount >= 1) ? 2 : 0) },
  "幽霊船の船員": { attackBonus: ({ player }) => (H.trInHand(player) ? 2 : 0), onAllyKill: (c) => { if (H.my(c)) H.draw(c, 1); } },
  "暴風の航海士": { passives: [pv("treasure", (c) => { H.face(c, 1); Fx.buff(c.self, 1, 0); }, { my: true })] },
  "海賊の祝砲": { onPlay: (c) => { const p = c.player; const ts = p.hand.filter((x) => x.id === TREASURE_ID); for (const t of ts) { p.hand = p.hand.filter((x) => x.uid !== t.uid); if (c.game.onCardPlayed) c.game.onCardPlayed(p, t); const e = H.foeRand(c); if (e) Fx.damage(e, 1, c.game); p.graveyard.push(t); H.face(c, 1); } if (H.trThis(c) >= 3) { H.buffAll(c, 2, 1); H.kwAll(c, KEYWORD.STORM); } } },
  "終末の糸操り神アラクネ": { onPlay: (c) => { H.puppet(c, 2); H.marioHand(c, 2); }, onTurnEnd: (c) => H.buffAll(c, 1, 1) },
};
if (process.env.V3 !== "0") Object.assign(IMPL, IMPL_V3);

const KW350 = { "守護": KEYWORD.WARD, "突進": KEYWORD.RUSH, "疾走": KEYWORD.STORM, "ドレイン": KEYWORD.DRAIN, "シールド": KEYWORD.SHIELD, "必殺": KEYWORD.BANE, "威圧": KEYWORD.INTIMIDATE, "オーラ": KEYWORD.AURA };
function build350(r) {
  const kws = r["キーワード"] === "-" ? [] : r["キーワード"].split("・");
  const amu = r["種類"] === "アミュレット";
  const card = {
    id: num(r["No."]), name: r["カード名"], class: CLS_MAP[r["クラス"]],
    type: r["種類"] === "クリーチャー" ? TYPE.FOLLOWER : TYPE.SPELL, rarity: r["レアリティ"], cost: num(r["コスト"]),
    attack: r["攻撃力"] === "-" ? undefined : num(r["攻撃力"]), hp: r["体力"] === "-" ? undefined : num(r["体力"]),
    desc: r["効果"], keywords: kws.map((k) => KW350[k]).filter(Boolean), isNew: true, is350: true,
  };
  if (amu) { const m = r["効果"].match(/^カウントダウン(\d)/); card.cd = m ? num(m[1]) : 0; }
  if (r["コスト"] === "-") card.cost = 0;
  if (["トークン", "狂気のアラ"].includes(r["分類"])) card.isToken = true;
  const spec = IMPL[card.name] || {};
  if (!IMPL[card.name] && !kws.some((k) => ["正義の心", "守る意思", "死にたがり", "道連れ"].includes(k)) && r["効果"] !== "特になし") N350_STATS.missing.push(card.name); else N350_STATS.impl++;
  if (typeof spec === "function") spec(card); else Object.assign(card, spec);
  // 新しい特質
  const pre = [];
  if (kws.includes("正義の心")) pre.push((c) => H.wards(c.player).forEach((x) => Fx.giveKeyword(x, KEYWORD.SHIELD)));
  if (kws.includes("守る意思")) pre.push((c) => Fx.buffAll(c.player, 1, 3));
  if (kws.includes("死にたがり")) pre.push((c) => { [...c.opponent.field].sort(threat(c.game)).slice(0, 2).forEach((x) => Fx.destroy(x, c.game)); H.ghosts(c, 1); });
  if (pre.length) { const f = card.onPlay; card.onPlay = (c) => { pre.forEach((g) => g(c)); if (f) f(c); }; }
  if (kws.includes("道連れ") && !card.noTrait) { const f = card.onDestroy; card.onDestroy = (c) => { H.destroyBest(c); if (f) f(c); }; }
  if (card.onDestroy) card.hasLW = true;
  return card;
}
function installN350() {
  const cards = N350_RAW.map(build350);
  cards.forEach((c) => { CARD_DATABASE.push(c); CARD_MAP.set(c.id, c); });
  // 怪物の新カード案（300＋350＋30）のクリーチャーに体力+N（MON_HP）
  const mh = +(process.env.MON_HP || 0);
  if (mh) CARD_DATABASE.forEach((c) => { if (c.isNew && c.class === CLASS.MONSTER && c.type === TYPE.FOLLOWER && !c.isToken) c.hp += mh; });
  // マニ大集合のコストを試しに変える（MANI_COST）
  if (process.env.MANI_COST) CARD_MAP.get(590).cost = +process.env.MANI_COST;
  if (process.env.FUKU_COST) CARD_MAP.get(591).cost = +process.env.FUKU_COST;
  // 試しのカード: 大魔界の獣騎士シハク（魔女・レジェンド）
  if (process.env.SHIHAKU === "1") {
    const k = { id: 1272, name: "大魔界の獣騎士シハク", class: CLASS.WITCH, type: TYPE.FOLLOWER, rarity: "レジェンド", cost: +(process.env.SHIHAKU_COST || 6), attack: +(process.env.SHIHAKU_ATK || 7), hp: 7,
      desc: "疾走。2回攻撃。場に出た時、相手のクリーチャー全体に" + (process.env.SHIHAKU_DMG || 6) + "ダメージ", keywords: [KEYWORD.STORM], attacksPerTurn: 2, isNew: true, is350: true,
      onPlay: (c) => Fx.damageAll(c.opponent, +(process.env.SHIHAKU_DMG || 6), c.game) };
    CARD_DATABASE.push(k); CARD_MAP.set(k.id, k);
  }
  return cards;
}

installNewCards();
installN350();

// ----- 対象を選ぶ効果 -----
// 効果文の「相手のクリーチャー1体に…」「自分のクリーチャー1体を…」（場に出た時・魔法・進化時・超進化時）は、
// 今のカードと同じく、プレイヤーが対象を選ぶ。「一番」「最も」「ランダム」や墓地から選ぶもの、攻撃時・ラストワードなどは自動のまま
// 新カードの効果文から「対象を選ぶ」効果を見つけ、対象の種類と条件（フィルター）を決める
function planTargets(card, KEYWORD, TYPE) {
  const desc = (card.desc || "").replace(/（[^）]*）/g, (m) => (/選択|ゴースト|体力\d以下|コスト\d以下/.test(m) ? m : ""));
  if (card.isMode || /①|モード/.test(desc)) return null;
  const sentences = desc.split("。").map((s) => s.trim()).filter(Boolean);
  const hooks = { play: [], evolve: [], superEvolve: [] };
  let hook = card.type === TYPE.SPELL ? "play" : null;
  for (const s of sentences) {
    if (/超進化時、/.test(s)) hook = "superEvolve";
    else if (/(?<!超)進化時、/.test(s)) hook = "evolve";
    else if (/場に出た時、/.test(s)) hook = "play";
    else if (/攻撃時|ラストワード|ターン終了時|ターン開始時|たび|破壊された時|交戦|道連れ|受けた時|された時|引いた時/.test(s)) hook = null;
    if (hook && !/このターン中、自分の「財宝」|このターン中、自分の魔法/.test(s)) hooks[hook].push(s); // 後で起きる効果の「1体」は選ばない
  }
  const out = {};
  for (const [h, ss] of Object.entries(hooks)) {
    const text = ss.join("。");
    if (!text) continue;
    let spec = null, filter = null, why = null;
    const anyM = text.match(/相手の(?:クリーチャーかリーダー|リーダーかクリーチャー|カードかリーダー)1(?:つ|体)/);
    // 「攻撃力4以上の相手のカード1体」のように、相手のの前に付く条件も読む
    const eRe = /相手の(?:場の)?([^、。「」]{0,16}?)(?:クリーチャー|カード)1体(?!ずつ)/;
    const eIdx = text.search(eRe);
    let eM = null;
    if (eIdx >= 0) {
      const m = text.slice(eIdx).match(eRe);
      const pre = text.slice(0, eIdx).split(/[、。]/).pop();
      const preQ = (pre.match(/(?:コスト|攻撃力|体力)\d+(?:以上|以下)の$/) || [""])[0];
      eM = [m[0], preQ + m[1]];
    }
    const aM = text.match(/自分の(?:場の)?(他の)?([^、。「」]{0,16}?)(?:クリーチャー|カード)1体(?!ずつ)/);
    const qual = (q) => {
      q = (q || "").trim(); const fs = [];
      if (/一番|最も|ランダム|高い|低い|すべて|全体/.test(q)) return { skip: "一番・ランダム" };
      let rest = q;
      const add = (re, mk) => { const m = rest.match(re); if (m) { fs.push(mk(m)); rest = rest.replace(m[0], ""); } };
      add(/コスト(\d+)以下の/, (m) => (x) => x.cost <= +m[1]);
      add(/コスト(\d+)以上の/, (m) => (x) => x.cost >= +m[1]);
      add(/攻撃力(\d+)以下の/, (m) => (x) => x.attack <= +m[1]);
      add(/攻撃力(\d+)以上の/, (m) => (x) => x.attack >= +m[1]);
      add(/体力(\d+)以下の/, (m) => (x) => x.hp <= +m[1]);
      add(/守護を持つ/, () => (x) => x.keywords.has(KEYWORD.WARD));
      add(/守護を持たない/, () => (x) => !x.keywords.has(KEYWORD.WARD));
      add(/ラストワードを持たない/, () => (x) => !x.onDestroy || x.hasLW === false);
      add(/進化していない/, () => (x) => !x.evolved);
      add(/進化した/, () => (x) => !!x.evolved);
      add(/ダメージを受けている/, () => (x) => x.hp < x.maxHp);
      add(/傀儡または人形/, () => (x) => H.doll(x));
      if (rest.trim()) return { skip: "条件「" + rest.trim() + "」" };
      return { f: fs.length ? (x) => fs.every((g) => g(x)) : null };
    };
    if (anyM) spec = "ENEMY_ANY";
    else if (eM) { const q = qual(eM[1]); if (q.skip) why = q.skip; else { spec = "ENEMY_FOLLOWER"; filter = q.f; } }
    else if (aM) { const q = qual(aM[2]); if (q.skip) why = q.skip; else { spec = aM[1] || card.type === TYPE.FOLLOWER && h === "play" ? "ALLY_FOLLOWER_OTHER" : "ALLY_FOLLOWER"; filter = q.f; } }
    if (spec || why) out[h] = { spec, filter, why, text };
  }
  return Object.keys(out).length ? out : null;
}

CARD_DATABASE.forEach((c) => {
  if (!c.isNew || c.isToken) return;
  const plan = planTargets(c, KEYWORD, TYPE);
  if (!plan) return;
  const set = (key, v) => { if (v && v.spec && !c[key]) { c[key] = TARGET[v.spec]; if (v.filter) c[key + "Filter"] = v.filter; } };
  set("target", plan.play);
  set("evolveTarget", plan.evolve);
  set("superEvolveTarget", plan.superEvolve);
});

// 3体を選ぶカード（海の戦火・ルーニャス）
{ const r = CARD_DATABASE.find((x) => x.name === "海の戦火・ルーニャス"); if (r) { r.target = TARGET.ENEMY_FOLLOWER; r.targetCount = 3; } }

// ----- 画面用の情報 -----
// モードを選ぶカード: 選択肢の文（①／②）を出せるようにする。覚醒モードで両方使える時は選ばせない
CARD_DATABASE.forEach((c) => {
  if (!c.isNew || !c.isMode) return;
  const m = (c.desc || "").match(/モード(?:（[^）]*）)?：①(.*?)／②(.*?)(?:。超進化時|$)/);
  if (!m) return;
  c.choices = ["1", "2"];
  c.choiceText = { "1": "①" + m[1], "2": "②" + m[2] };
  c.cpuAutoChoice = true; // CPU は効果側の判断（盤面を見て選ぶ）に任せる
  const awaken = !!c.modeAwaken;
  c.modeBoth = (player) => (awaken && player.maxPp >= 7) || player.field.some((x) => x.alwaysAwaken);
});
})();

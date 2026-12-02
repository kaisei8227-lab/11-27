// js/stages.js
// 対戦ステージ（盤面の背景）。バトル選択画面で選び、battle.js が盤面に反映する
// 保存先: localStorage の battleStage（"random" ならバトルのたびにランダム）

const STAGES = [
    {
        id: "forest", name: "苔むす古城の庭",
        bg: "radial-gradient(ellipse 60% 30% at 50% 50%, rgba(201,165,76,0.10), transparent 70%), repeating-linear-gradient(45deg, rgba(255,255,255,0.012) 0 2px, transparent 2px 14px), radial-gradient(circle at 50% 50%, #2e4726 0%, #121c0e 65%, #080d06 100%)",
    },
    {
        id: "fog", name: "霧の街の石畳",
        bg: "radial-gradient(ellipse 70% 35% at 50% 50%, rgba(255,214,140,0.12), transparent 70%), repeating-linear-gradient(0deg, rgba(255,255,255,0.025) 0 1px, transparent 1px 28px), repeating-linear-gradient(90deg, rgba(255,255,255,0.02) 0 1px, transparent 1px 40px), radial-gradient(circle at 50% 45%, #4a4a52 0%, #26252c 60%, #0e0d12 100%)",
    },
    {
        id: "crimson", name: "真紅の大広間",
        bg: "radial-gradient(ellipse 60% 30% at 50% 50%, rgba(255,200,120,0.10), transparent 70%), repeating-linear-gradient(45deg, rgba(255,215,107,0.03) 0 2px, transparent 2px 22px), radial-gradient(circle at 50% 50%, #5a1220 0%, #2a0810 62%, #0e0205 100%)",
    },
    {
        id: "graveyard", name: "月夜の墓地",
        bg: "radial-gradient(circle at 78% 18%, rgba(230,240,255,0.18), transparent 18%), radial-gradient(ellipse 60% 30% at 50% 50%, rgba(160,190,255,0.08), transparent 70%), radial-gradient(circle at 50% 50%, #1f2c47 0%, #0e1426 62%, #04060d 100%)",
    },
    {
        id: "ship", name: "幽霊船の甲板",
        bg: "radial-gradient(ellipse 60% 30% at 50% 50%, rgba(120,255,220,0.08), transparent 70%), repeating-linear-gradient(90deg, rgba(0,0,0,0.25) 0 3px, transparent 3px 46px), radial-gradient(circle at 50% 50%, #3b2a1a 0%, #1e150c 60%, #080503 100%)",
    },
    {
        id: "library", name: "禁書の図書館",
        bg: "radial-gradient(ellipse 60% 30% at 50% 50%, rgba(200,150,255,0.10), transparent 70%), repeating-linear-gradient(0deg, rgba(0,0,0,0.25) 0 2px, transparent 2px 34px), radial-gradient(circle at 50% 50%, #3a2350 0%, #1a0f26 62%, #07040c 100%)",
    },
    {
        id: "arena", name: "深夜の闘技場",
        bg: "radial-gradient(ellipse 60% 30% at 50% 50%, rgba(120,160,255,0.10), transparent 70%), radial-gradient(circle at 50% 50%, #1d2346 0%, #0c1024 62%, #04050d 100%)",
    },
    {
        id: "witch_tower", name: "宵闇の魔女の塔",
        bg: "radial-gradient(circle at 50% 50%, #2a1846 0%, #120a24 62%, #04040a 100%)",
    },
    {
        id: "workshop", name: "人形師の工房",
        bg: "radial-gradient(circle at 50% 50%, #3a1420 0%, #1a080e 62%, #04040a 100%)",
    },
    {
        id: "hunting", name: "銀月の狩り場",
        bg: "radial-gradient(circle at 50% 50%, #1c2440 0%, #0b1020 62%, #04040a 100%)",
    },
    {
        id: "volcano", name: "獣牙の溶岩谷",
        bg: "radial-gradient(circle at 50% 50%, #3a1408 0%, #160604 62%, #04040a 100%)",
    },
    {
        id: "sky", name: "天空の聖堂",
        bg: "radial-gradient(circle at 50% 50%, #1c2a50 0%, #0a1028 62%, #04040a 100%)",
    },
    {
        id: "frozen", name: "凍てつく湖畔の城",
        bg: "radial-gradient(circle at 50% 50%, #16304a 0%, #081422 62%, #04040a 100%)",
    },
];

// 盤面の背景画像 img/stages/{id}.webp。画像が無ければ上のグラデーションだけが見える
const STAGE_IMG_DIR = "img/stages/";

const Stages = {
    // 盤面用の background（暗めの幕 → 画像 → グラデーションの順に重ねる）
    background(stage) {
        const shade = "linear-gradient(rgba(5,3,10,0.35), rgba(5,3,10,0.35))";
        return `${shade}, url('${STAGE_IMG_DIR}${stage.id}.webp') center / cover no-repeat, ${stage.bg}`;
    },
    selected() {
        return localStorage.getItem("battleStage") || "random";
    },
    select(id) {
        localStorage.setItem("battleStage", id);
    },
    get(id) {
        return STAGES.find((s) => s.id === id) || null;
    },
    // 今回のバトルで使うステージ（random ならランダムに1つ）
    resolve() {
        const id = Stages.selected();
        return Stages.get(id) || STAGES[Math.floor(Math.random() * STAGES.length)];
    },
};

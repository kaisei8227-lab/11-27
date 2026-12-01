// js/orientation.js
// スマホを縦に持っているときは「横向きにしてください」の画面を出す。
// Android の Chrome などでは、ボタンで全画面＋横向き固定にできる（iPhone の Safari は固定できないので案内だけ）。
(function () {
    const isPhone = () =>
        window.matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) <= 900;
    const isPortrait = () => window.matchMedia("(orientation: portrait)").matches;
    const canLock = () =>
        !!(document.documentElement.requestFullscreen && screen.orientation && screen.orientation.lock);

    function build() {
        const el = document.createElement("div");
        el.id = "rotate-overlay";
        el.innerHTML = `
            <div class="ro-box">
                <div class="ro-phone"><div class="ro-screen"></div></div>
                <div class="ro-title">画面を横向きにしてください</div>
                <div class="ro-sub">Gothic Duel は横画面で遊ぶゲームです</div>
                ${canLock() ? `<button type="button" class="ro-btn">全画面・横向きで遊ぶ</button>` : `<div class="ro-sub small">スマホの「画面の向きのロック」がオンのときは、オフにしてから横にしてください</div>`}
            </div>`;
        const style = document.createElement("style");
        style.textContent = `
            #rotate-overlay { position: fixed; inset: 0; z-index: 99999; display: none; align-items: center; justify-content: center;
                background: radial-gradient(circle at 50% 40%, #2a1a40, #07050c 75%); color: #f1e6cf; text-align: center;
                font-family: 'Shippori Mincho', 'Yu Mincho', serif; padding: 24px; }
            #rotate-overlay.show { display: flex; }
            /* 縦向きの間はほかの画面を隠す（横に広いページだと案内がずれるため） */
            body.ro-lock > *:not(#rotate-overlay) { display: none !important; }
            body.ro-lock { overflow: hidden !important; min-width: 0 !important; }
            .ro-box { display: flex; flex-direction: column; align-items: center; gap: 14px; }
            .ro-phone { width: 56px; height: 96px; border: 3px solid #c9a050; border-radius: 12px; padding: 6px;
                animation: ro-turn 2.2s ease-in-out infinite; box-shadow: 0 0 18px rgba(201,160,80,.4); }
            .ro-screen { width: 100%; height: 100%; border-radius: 4px; background: linear-gradient(135deg, #5a1220, #1a0f26); }
            @keyframes ro-turn { 0%, 25% { transform: rotate(0); } 55%, 100% { transform: rotate(-90deg); } }
            .ro-title { font-size: 20px; font-weight: bold; color: #ffd76b; letter-spacing: .08em; margin-top: 10px; }
            .ro-sub { font-size: 13px; color: #a792ba; }
            .ro-sub.small { font-size: 12px; max-width: 260px; line-height: 1.6; }
            .ro-btn { margin-top: 8px; padding: 12px 22px; border-radius: 999px; border: 2px solid #ffd76b; color: #1a1204;
                background: linear-gradient(180deg, #ffe08a, #c9a050); font-size: 15px; font-weight: bold; font-family: inherit; }`;
        document.head.appendChild(style);
        document.body.appendChild(el);
        const btn = el.querySelector(".ro-btn");
        if (btn) {
            btn.addEventListener("click", async () => {
                try {
                    await document.documentElement.requestFullscreen();
                    await screen.orientation.lock("landscape");
                } catch (e) {
                    // 固定できない端末では、手で横にしてもらう
                }
                update();
            });
        }
        return el;
    }

    let overlay = null;
    function update() {
        if (!overlay) return;
        const show = isPhone() && isPortrait();
        overlay.classList.toggle("show", show);
        document.body.classList.toggle("ro-lock", show);
    }

    function init() {
        overlay = build();
        update();
        window.addEventListener("resize", update);
        window.addEventListener("orientationchange", () => setTimeout(update, 200));
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})();

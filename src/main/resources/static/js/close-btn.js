// 「閉じる」と書かれた文字だけのボタンを、閉じるボタンの画像（img/ui/btn_close.webp）に置き換える。
// あとから作られるモーダルのボタンにも効くように、ページの変化を見張って置き換える。
(function () {
    const SRC = "img/ui/btn_close.webp";
    const css = `
button.img-close{padding:0!important;background:none!important;border:none!important;box-shadow:none!important;clip-path:none!important;
  width:auto!important;min-width:0!important;height:max(46px,calc(var(--u,1vh)*6.4))!important;line-height:0!important;border-radius:0!important;
  cursor:pointer;display:inline-flex!important;align-items:center;justify-content:center;flex:0 0 auto!important;align-self:center;margin-left:auto;margin-right:auto}
button.img-close img{height:100%;width:auto;max-width:100%;object-fit:contain;display:block;filter:drop-shadow(0 3px 6px rgba(0,0,0,.55));transition:transform .15s,filter .15s}
button.img-close:hover img{transform:scale(1.04);filter:brightness(1.12) drop-shadow(0 0 8px rgba(255,90,140,.65))}
button.img-close:active img{transform:scale(.97)}`;
    function addStyle() {
        if (document.getElementById("img-close-css")) return;
        const st = document.createElement("style");
        st.id = "img-close-css";
        st.textContent = css;
        document.head.appendChild(st);
    }
    function swap(root) {
        const list = root.querySelectorAll ? root.querySelectorAll("button") : [];
        for (const b of list) {
            if (b.classList.contains("img-close") || b.querySelector("img")) continue;
            if (b.textContent.trim() !== "閉じる") continue;
            b.classList.add("img-close");
            b.setAttribute("aria-label", "閉じる");
            b.innerHTML = `<img src="${SRC}" alt="閉じる" draggable="false">`;
        }
    }
    function start() {
        addStyle();
        swap(document.body);
        new MutationObserver((ms) => {
            for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) swap(n.tagName === "BUTTON" ? n.parentNode || n : n);
        }).observe(document.body, { childList: true, subtree: true });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
})();

// 「閉じる」「キャンセル」「決定」などの文字だけのボタンを、ボタン画像に置き換える。
// あとから作られるモーダルのボタンにも効くように、ページの変化を見張って置き換える。
(function () {
    const MAP = {
        "閉じる": "btn_close", "キャンセル": "btn_cancel", "決定": "btn_decide", "保存": "btn_save", "保存する": "btn_save",
        "自動編成": "btn_auto", "クリア": "btn_clear", "デッキ確認": "btn_deck_check", "絞り込み": "btn_filter",
        "編集を続ける": "btn_continue_edit", "保存せずに戻る": "btn_discard_back", "中止": "btn_stop", "中止する": "btn_stop", "リタイアする": "btn_retire_confirm", "もう一度挑戦する": "btn_retry_challenge", "戻る": "btn_back_round", "ショップへ": "btn_shop_round", "もう一度": "btn_again_round",
    };
    const css = `
button.img-lbl{padding:0!important;background:none!important;border:none!important;box-shadow:none!important;clip-path:none!important;
  width:auto!important;min-width:0!important;height:clamp(42px,8vh,64px)!important;line-height:0!important;border-radius:0!important;
  cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto!important;align-self:center;margin-left:auto;margin-right:auto}
button.img-lbl img{height:100%;width:auto;max-width:100%;object-fit:contain;display:block;filter:drop-shadow(0 3px 6px rgba(0,0,0,.55));transition:transform .15s,filter .15s}
button.img-lbl:hover img{transform:scale(1.04);filter:brightness(1.12) drop-shadow(0 0 8px rgba(255,90,140,.65))}
button.img-lbl:active img{transform:scale(.97)}
button.img-lbl.on img{filter:brightness(1.2) drop-shadow(0 0 10px rgba(200,140,255,.9))}
button.img-lbl:disabled img{filter:grayscale(.8) brightness(.5)}
button.img-lbl.hidden{display:none}
#btn-retry.img-lbl{height:clamp(64px,13vh,120px)!important}
button.img-lbl[aria-label="戻る"],button.img-lbl[aria-label="ショップへ"]{height:clamp(58px,11vh,96px)!important}
button.img-lbl[aria-label="もう一度挑戦する"]{height:clamp(70px,15vh,130px)!important}
#target-cancel.img-lbl{height:clamp(32px,6vh,44px)!important;margin:0 0 0 10px}`;
    function addStyle() {
        if (document.getElementById("img-lbl-css")) return;
        const st = document.createElement("style");
        st.id = "img-lbl-css";
        st.textContent = css;
        document.head.appendChild(st);
    }
    function swap(root) {
        const list = root.querySelectorAll ? root.querySelectorAll("button") : [];
        for (const b of list) {
            if (b.classList.contains("img-lbl") || b.querySelector("img")) continue;
            const t = b.textContent.trim();
            if (!MAP[t]) continue;
            b.classList.add("img-lbl");
            b.setAttribute("aria-label", t);
            b.innerHTML = `<img src="img/ui/${MAP[t]}.webp" alt="${t}" draggable="false">`;
            // 画像が読めない時（更新の途中・古いキャッシュなど）は、見えないボタンにならないよう文字に戻す
            const img = b.querySelector("img");
            img.onerror = () => { b.classList.remove("img-lbl"); b.textContent = t; };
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

// 画面の絵文字アイコン（🗺️ ⚔️ 🏠 📖 🪙 など）を、img/icons/ のゴシック調のアイコン画像に置き換える
(function () {
    const MAP = {
        "🗺": "solo", "⚔": "free", "🏛": "twopick", "🏠": "home", "🃏": "card", "🏰": "park",
        "📜": "mission", "📖": "catalog", "🏅": "ranking", "🎖": "battlepass", "👤": "profile",
        "🧩": "puzzle", "🪙": "coin", "🛡": "rank", "👗": "shop", "🛒": "shop",
    };
    const RE = new RegExp(`(${Object.keys(MAP).join("|")})\\uFE0F?`, "gu");
    const HAS = new RegExp(`(${Object.keys(MAP).join("|")})`, "u");
    const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "OPTION", "TITLE"]);
    const img = (k) => `<img class="ui-ic ui-ic-${k}" src="img/icons/${k}.webp" alt="" draggable="false">`;

    function fix(root) {
        if (!root || !root.ownerDocument && root !== document) return;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
            acceptNode: (n) => (n.parentNode && !SKIP.has(n.parentNode.nodeName) && HAS.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
        });
        const list = [];
        while (walker.nextNode()) list.push(walker.currentNode);
        for (const n of list) {
            RE.lastIndex = 0;
            const span = document.createElement("span");
            span.className = "ui-ic-wrap";
            span.innerHTML = n.nodeValue.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])).replace(RE, (_, e) => img(MAP[e]));
            n.parentNode.replaceChild(span, n);
        }
        RE.lastIndex = 0;
    }

    const st = document.createElement("style");
    st.textContent = `
        img.ui-ic { width: 1.3em; height: 1.3em; object-fit: contain; vertical-align: -0.3em; filter: drop-shadow(0 1px 3px rgba(0,0,0,.7)); pointer-events: none; }
        .ui-ic-wrap { display: contents; }
        .icon > .ui-ic-wrap img.ui-ic, .i > .ui-ic-wrap img.ui-ic, .menu-tile-icon > .ui-ic-wrap img.ui-ic,
        .side-menu-btn > .ui-ic-wrap img.ui-ic, .mode-icon > .ui-ic-wrap img.ui-ic, .ic > .ui-ic-wrap img.ui-ic { width: 1.6em; height: 1.6em; vertical-align: middle; }
        .bottom-nav .icon img.ui-ic, nav.bottom .i img.ui-ic { width: 2em; height: 2em; }
        .side-menu-btn img.ui-ic { width: 1.9em; height: 1.9em; }
        img.ui-ic-shop { width: 2.1em !important; }`;
    document.head.appendChild(st);

    const start = () => {
        fix(document.body);
        const queue = new Set();
        new MutationObserver((muts) => {
            for (const m of muts) m.addedNodes.forEach((n) => { const el = n.nodeType === 1 ? n : n.parentNode; if (el) queue.add(el); });
            if (queue.size === 0 || queue.pending) return;
            queue.pending = true;
            requestAnimationFrame(() => {
                queue.pending = false;
                const els = [...queue]; queue.clear();
                els.forEach((el) => { if (el.isConnected) fix(el); });
            });
        }).observe(document.body, { childList: true, subtree: true, characterData: false });
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
})();

// js/deck-viewer.js
// デッキ確認（シャドバのデッキ確認と同じ形）: 上にデッキ名・コスト分布・枚数、下にカードをコスト順に並べる
// 読み込み順: effects.js → cards.js → card-art.js → card-view.js → deck-viewer.js（css/card.css も必要）
//
// DeckViewer.open({ name, cls, ids: [カードID...], size: 40, onCard(card) })
//   ids は同じカードを枚数ぶん並べた配列。onCard はカードを押した時（詳細を出すなど）

const DeckViewer = {
    _css: `
.dv-ov{position:fixed;inset:0;z-index:400;display:flex;flex-direction:column;background:rgba(4,3,10,.78);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);
  color:#f1e6cf;font-family:'Shippori Mincho','Yu Mincho',serif;animation:dv-in .25s ease-out;--dvu:min(1vw,1.78vh)}
@keyframes dv-in{from{opacity:0}}
.dv-head{flex:none;display:grid;grid-template-columns:minmax(0,1fr) auto auto auto;align-items:center;gap:calc(var(--dvu)*2.2);
  padding:calc(var(--dvu)*1.6) calc(var(--dvu)*3) calc(var(--dvu)*1.2);background:linear-gradient(180deg,rgba(0,0,0,.75),rgba(0,0,0,.35));border-bottom:1px solid rgba(201,160,80,.35)}
.dv-name{min-width:calc(var(--dvu)*14);font-size:calc(var(--dvu)*2.6);letter-spacing:.08em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-bottom:2px solid rgba(255,255,255,.5);padding-bottom:calc(var(--dvu)*.4)}
.dv-curve{display:flex;gap:calc(var(--dvu)*.8)}
.dv-curve div{display:flex;flex-direction:column;align-items:center;gap:calc(var(--dvu)*.4);font-family:'Times New Roman',serif;font-size:calc(var(--dvu)*2)}
.dv-curve .tube{width:calc(var(--dvu)*2.4);height:calc(var(--dvu)*6);background:#132013;display:flex;align-items:flex-end;border:1px solid rgba(0,0,0,.6)}
.dv-curve .tube i{width:100%;background:linear-gradient(#a8ffcf,#2fb26b);box-shadow:0 0 6px rgba(80,255,160,.6)}
.dv-curve .num{width:calc(var(--dvu)*2.6);height:calc(var(--dvu)*2.6);border-radius:50%;display:grid;place-items:center;color:#fff;font-size:calc(var(--dvu)*1.4);
  background:radial-gradient(circle at 40% 35%,#6fe39a,#1e7a44);border:1px solid #bff5d0}
.dv-stats{display:grid;grid-template-columns:auto auto;gap:0 calc(var(--dvu)*2);font-family:'Times New Roman',serif;font-size:calc(var(--dvu)*1.9);align-items:center}
.dv-stats .f{color:#ff8fb0}.dv-stats .s{color:#c9a8ff}.dv-stats b{text-align:right;font-weight:400}
.dv-total{grid-column:1/3;display:flex;white-space:nowrap;align-items:center;gap:calc(var(--dvu)*1.4);margin-top:calc(var(--dvu)*.6);font-size:calc(var(--dvu)*2.8)}
.dv-total small{font-size:.6em;color:#cfc4b2}.dv-total .cls{white-space:nowrap;display:flex;align-items:center;gap:calc(var(--dvu)*.6);font-size:calc(var(--dvu)*2.2);color:#f3d98a}
.dv-total .cls img{width:calc(var(--dvu)*3.6);height:calc(var(--dvu)*3.6)}
.dv-side{display:flex;flex-direction:column;align-items:flex-end;gap:calc(var(--dvu)*1.2)}
.dv-close{border:0;background:none;padding:0;cursor:pointer;line-height:0}.dv-close img{width:calc(var(--dvu)*5.4);height:auto;filter:drop-shadow(0 2px 4px #000)}
.dv-close:hover img{transform:scale(1.08)}
.dv-group{display:flex;align-items:center;gap:calc(var(--dvu)*1);font-size:calc(var(--dvu)*1.5);letter-spacing:.1em;cursor:pointer;user-select:none;white-space:nowrap}
.dv-group i{width:calc(var(--dvu)*3);height:calc(var(--dvu)*3);border:2px solid #9aa0b8;background:rgba(0,0,0,.4);display:grid;place-items:center;font-style:normal;color:#9fe8ff;font-size:calc(var(--dvu)*2.2)}
.dv-body{flex:1;min-height:0;overflow-y:auto;padding:calc(var(--dvu)*3) calc(var(--dvu)*4) calc(var(--dvu)*4)}
.dv-grid{display:grid;grid-template-columns:repeat(auto-fill,var(--cw));justify-content:center;gap:calc(var(--cw)*.4) calc(var(--cw)*.36);--cw:min(calc(var(--dvu)*10.5),7.6vw)}
.dv-cell{position:relative;cursor:pointer;transition:transform .15s;animation:dv-card .35s ease-out both;animation-delay:calc(var(--i)*12ms)}
@keyframes dv-card{from{opacity:0;transform:translateY(10px) scale(.96)}}

.dv-cell:hover{transform:translateY(-4px) scale(1.04);z-index:2}
.dv-cell .x{position:absolute;right:2%;top:calc(var(--cw)*-.24);font-family:'Times New Roman',serif;font-size:calc(var(--cw)*.17);color:#fff;text-shadow:0 1px 3px #000,0 0 6px #000}
.dv-empty{text-align:center;margin-top:10vh;font-size:calc(var(--dvu)*2.2);opacity:.8}
body .gd-modal{z-index:450}
@media (max-height:500px){.dv-ov{--dvu:min(1vw,2.1vh)}.dv-grid{--cw:min(calc(var(--dvu)*9.6),7.6vw)}.dv-name{font-size:calc(var(--dvu)*2.4)}.dv-curve .tube{height:calc(var(--dvu)*4)}}
`,

    open({ name = "デッキ", cls = "", ids = [], size = 40, onCard } = {}) {
        if (!document.getElementById("dv-css")) {
            const st = document.createElement("style");
            st.id = "dv-css";
            st.textContent = DeckViewer._css;
            document.head.appendChild(st);
        }
        let grouped = localStorage.getItem("dvGrouped") !== "0";
        const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
        const cards = ids.map((id) => CARD_MAP.get(Number(id))).filter(Boolean);
        const counts = new Map();
        cards.forEach((c) => counts.set(c.id, (counts.get(c.id) || 0) + 1));
        const order = (a, b) => a.cost - b.cost || (a.type === TYPE.SPELL) - (b.type === TYPE.SPELL) || a.id - b.id;
        const curve = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => cards.filter((c) => (n === 1 ? c.cost <= 1 : n === 8 ? c.cost >= 8 : c.cost === n)).length);
        const max = Math.max(4, ...curve);
        const sp = cards.filter((c) => c.type === TYPE.SPELL).length;

        const ov = document.createElement("div");
        ov.className = "dv-ov";
        ov.innerHTML = `
            <div class="dv-head">
                <div class="dv-name">${esc(name)}</div>
                <div class="dv-curve">${curve.map((v, k) => `<div><span>${v}</span><span class="tube"><i style="height:${(v / max) * 100}%"></i></span><span class="num">${k === 0 ? "‹1" : k === 7 ? "8›" : k + 1}</span></div>`).join("")}</div>
                <div class="dv-stats">
                    <span class="f">CREATURE</span><b>${cards.length - sp}</b><span class="s">SPELL</span><b>${sp}</b>
                    <div class="dv-total">🂠 ${cards.length}<small>/${size}</small>${cls ? `<span class="cls">${typeof classLogoHtml === "function" ? classLogoHtml(cls) : ""}${esc(cls)}</span>` : ""}</div>
                </div>
                <div class="dv-side">
                    <button class="dv-close" type="button" title="閉じる"><img src="img/ui/icon_close.webp" alt="閉じる" draggable="false"></button>
                    <label class="dv-group">同名カードをまとめる<i></i></label>
                </div>
            </div>
            <div class="dv-body"><div class="dv-grid"></div></div>`;
        document.body.appendChild(ov);

        const grid = ov.querySelector(".dv-grid");
        const draw = () => {
            ov.querySelector(".dv-group i").textContent = grouped ? "✓" : "";
            const list = grouped ? [...counts.keys()].map((id) => CARD_MAP.get(id)).sort(order) : cards.slice().sort(order);
            grid.innerHTML = list.length
                ? list.map((c, i) => `<div class="dv-cell" data-id="${c.id}" style="--i:${i}">${grouped ? `<span class="x">×${counts.get(c.id)}</span>` : ""}${CardView.html(c)}</div>`).join("")
                : `<div class="dv-empty">まだカードが入っていません</div>`;
        };
        draw();

        const close = () => { ov.remove(); document.removeEventListener("keydown", onKey); };
        const onKey = (e) => { if (e.key === "Escape") close(); };
        document.addEventListener("keydown", onKey);
        ov.querySelector(".dv-close").onclick = close;
        ov.querySelector(".dv-group").onclick = () => { grouped = !grouped; localStorage.setItem("dvGrouped", grouped ? "1" : "0"); draw(); };
        grid.onclick = (e) => {
            const cell = e.target.closest(".dv-cell");
            if (cell && onCard) onCard(CARD_MAP.get(Number(cell.dataset.id)));
        };
        return { close };
    },
};

// The mock model's answer to "snake game": a real, playable game that reveals one CV entry per
// cherry. Works with keys, swipes and on-screen buttons, sized to the viewport. The original page
// stays in the DOM (hidden while playing) and "show the CV" ends the game at any time.

export const SNAKE_CSS = `
:root{--sg-bg:#ede8df;--sg-fg:#0b0d12;--sg-board:#d9d2c5;--sg-card:#fff;--sg-muted:#6b7280}
@media (prefers-color-scheme:dark){:root{--sg-bg:#0b0d12;--sg-fg:#ede8df;--sg-board:#1b1f2a;--sg-card:#1b1f2a;--sg-muted:#9ca3af}}
body.sg-on>header,body.sg-on>main,body.sg-on>footer{display:none}
#sg{position:fixed;inset:0;z-index:50;display:none;flex-direction:column;align-items:center;gap:12px;padding:16px;overflow:auto;background:var(--sg-bg);color:var(--sg-fg);font-family:var(--font-mono)}
body.sg-on #sg{display:flex}
#sg .top{display:flex;width:100%;max-width:420px;justify-content:space-between;align-items:center;gap:8px}
#sg button{font:inherit;color:#0b0d12;background:#ff5a1f;border:0;border-radius:999px;padding:10px 16px;min-height:44px;cursor:pointer}
#sg canvas{touch-action:none;border-radius:16px;background:var(--sg-board);max-width:100%}
#sg .pad{display:grid;grid-template-columns:repeat(3,56px);grid-template-rows:repeat(2,56px);gap:8px}
#sg .pad button{padding:0;font-size:22px;min-height:56px}
#sg .pad [data-d=up]{grid-column:2}
#sg .pad [data-d=left]{grid-column:1;grid-row:2}
#sg .pad [data-d=down]{grid-column:2;grid-row:2}
#sg .pad [data-d=right]{grid-column:3;grid-row:2}
#sg ol{width:100%;max-width:420px;margin:0;padding:0;list-style:none;display:grid;gap:8px}
#sg li{padding:10px 14px;border-radius:14px;background:var(--sg-card);font-size:13px;line-height:1.4}
#sg li b{color:#ff5a1f;font-weight:500;display:block}
#sg .msg{font-size:13px;color:var(--sg-muted);text-align:center;max-width:420px}`;

export const SNAKE_HTML = `<div id="sg" role="dialog" aria-label="Snake game that reveals the CV">
<div class="top"><span>score <b id="sg-score">0</b></span><button type="button" id="sg-exit">show the CV</button></div>
<p class="msg" id="sg-msg">eat a cherry to reveal the next part of the CV. swipe, use the arrows or the keys.</p>
<canvas id="sg-c" width="300" height="300" aria-label="game board"></canvas>
<div class="pad"><button type="button" data-d="up" aria-label="up">↑</button><button type="button" data-d="left" aria-label="left">←</button><button type="button" data-d="down" aria-label="down">↓</button><button type="button" data-d="right" aria-label="right">→</button></div>
<ol id="sg-list" aria-live="polite"></ol>
</div>`;

export const SNAKE_JS = `
const $ = (s) => document.querySelector(s);
const t = (el) => (el ? el.textContent.replace(/\\s+/g, " ").trim() : "");
const entries = [
  { h: t($("h1")), p: t($("[data-c=intro]")) },
  { h: "facts", p: [...document.querySelectorAll("[data-c=facts] div")].map((d) => t(d.querySelector("dt")) + ": " + t(d.querySelector("dd"))).join(" · ") },
  ...[...document.querySelectorAll("ol.timeline > li")].map((li) => ({ h: t(li.querySelector("[data-c=org]")), p: t(li.querySelector("[data-c=role]")) })),
];
const N = 15;
const c = $("#sg-c"), x = c.getContext("2d");
let cell, snake, dir, next, food, timer, over;
let shown = 0;
function size() {
  const s = Math.max(220, Math.min(420, innerWidth - 32, innerHeight - 250));
  cell = Math.floor(s / N);
  c.width = c.height = cell * N;
  draw();
}
function place() {
  do food = { x: Math.floor(Math.random() * N), y: Math.floor(Math.random() * N) };
  while (snake.some((p) => p.x === food.x && p.y === food.y));
}
function reveal() {
  if (shown >= entries.length) return;
  const e = entries[shown++], li = document.createElement("li"), b = document.createElement("b");
  b.textContent = e.h;
  li.append(b, document.createTextNode(e.p));
  $("#sg-list").prepend(li);
  $("#sg-score").textContent = shown;
  if (shown === entries.length) $("#sg-msg").textContent = "you revealed the whole CV. keep playing or show the CV.";
}
function start() {
  snake = [{ x: 7, y: 7 }, { x: 6, y: 7 }, { x: 5, y: 7 }];
  dir = next = { x: 1, y: 0 };
  over = false;
  place();
  clearInterval(timer);
  timer = setInterval(step, 140);
  draw();
}
function step() {
  if (next.x !== -dir.x || next.y !== -dir.y) dir = next;
  const h = { x: (snake[0].x + dir.x + N) % N, y: (snake[0].y + dir.y + N) % N };
  if (snake.some((p) => p.x === h.x && p.y === h.y)) {
    over = true;
    clearInterval(timer);
    $("#sg-msg").textContent = "ouch. tap the board or press space to play again.";
    return draw();
  }
  snake.unshift(h);
  if (h.x === food.x && h.y === food.y) { reveal(); place(); } else snake.pop();
  draw();
}
function draw() {
  if (!snake) return;
  x.clearRect(0, 0, c.width, c.height);
  x.fillStyle = "#e83e8c";
  x.beginPath();
  x.arc((food.x + 0.5) * cell, (food.y + 0.5) * cell, cell * 0.38, 0, 7);
  x.fill();
  snake.forEach((p, i) => {
    x.fillStyle = i ? getComputedStyle(document.documentElement).getPropertyValue("--sg-fg") : "#ff5a1f";
    x.fillRect(p.x * cell + 1, p.y * cell + 1, cell - 2, cell - 2);
  });
  if (over) { x.fillStyle = "rgba(11,13,18,.6)"; x.fillRect(0, 0, c.width, c.height); }
}
const D = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
const K = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", w: "up", s: "down", a: "left", d: "right" };
const go = (d) => { if (over) return start(); next = D[d]; };
addEventListener("keydown", (e) => {
  if (!document.body.classList.contains("sg-on")) return;
  if (K[e.key]) { e.preventDefault(); go(K[e.key]); }
  else if (e.key === " " && over) { e.preventDefault(); start(); }
});
document.querySelectorAll("#sg .pad button").forEach((b) => b.addEventListener("click", () => go(b.dataset.d)));
let sx = 0, sy = 0;
c.addEventListener("pointerdown", (e) => { sx = e.clientX; sy = e.clientY; if (over) start(); });
c.addEventListener("pointerup", (e) => {
  const dx = e.clientX - sx, dy = e.clientY - sy;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 20) return;
  go(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up");
});
$("#sg-exit").addEventListener("click", () => {
  clearInterval(timer);
  document.body.classList.remove("sg-on");
  scrollTo(0, 0);
});
addEventListener("resize", size);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", draw);
document.body.classList.add("sg-on");
size();
start();
`;

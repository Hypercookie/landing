// The mock model's answer to "cocktail": a complete rebuild. The original page is removed and the
// CV comes back as a bar menu, every fact verbatim, so the frame's information check is exercised
// on a page that shares nothing with the original structure.

const JOBS = [
    ["VisualVest", "https://www.visualvest.de/", "Java Backend Development", "2026 – present", "", null],
    ["University of Konstanz", "https://www.uni-konstanz.de/", "M.Sc. Computer Science", "Oct 2023 – Apr 2026", "Graph Databases, Database Systems, Graph Theory", ["master_thesis.pdf ↗", "https://cdn.faustinus.eu/Master_Thesis.pdf"]],
    ["KNIME", "https://www.knime.com/", "Java Development", "Apr 2023 – 2026", "Quarkus, Jakarta EE, Kubernetes", null],
    ["University of Konstanz", "https://www.uni-konstanz.de/", "Full Stack Development", "Apr 2022 – Apr 2023", "Angular, Python, Protobuf", null],
    ["University of Konstanz", "https://www.uni-konstanz.de/", "Student Tutor", "Oct 2020 – Apr 2022", "Java", null],
    ["University of Konstanz", "https://www.uni-konstanz.de/", "B.Sc. Computer Science", "Apr 2020 – Oct 2023", "Graph Databases, Database Systems, Graph Theory", ["bachelor_thesis.pdf ↗", "https://cdn.faustinus.eu/Bachelor_Thesis.pdf"]],
];
const GLASS = ["🍸", "🍹", "🥃", "🍋", "🍒", "🫒"];

export const COCKTAIL_CSS = `
:root{--bg:#fbf3e4;--fg:#2a1219;--gold:#9a5b13;--soft:#5c4235;--link:#b23a12}
@media (prefers-color-scheme:dark){:root{--bg:#1a0f14;--fg:#f6e7d0;--gold:#e9b872;--soft:#d8c4a8;--link:#ffb38a}}
body{background:var(--bg)!important;color:var(--fg)!important;font-family:Georgia,'Times New Roman',serif!important}
#bar{max-width:640px;margin:0 auto;padding:40px 20px 64px}
#bar h1{font-size:clamp(34px,9vw,56px);font-style:italic;text-align:center;margin:0;letter-spacing:-.01em}
#bar .sub{text-align:center;color:var(--gold);font-size:14px;letter-spacing:.3em;text-transform:uppercase;margin:8px 0 24px}
#bar .intro{text-align:center;line-height:1.6;font-size:17px}
#bar h2{font-size:13px;letter-spacing:.35em;text-transform:uppercase;color:var(--gold);text-align:center;margin:40px 0 16px;border-top:1px solid var(--gold);padding-top:24px}
#bar .facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;text-align:center;font-size:14px}
#bar .drink{display:grid;grid-template-columns:40px 1fr;gap:4px 12px;padding:14px 0;border-bottom:1px dotted var(--gold)}
#bar .drink .g{font-size:28px;grid-row:span 3}
#bar .drink .n{font-size:20px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
#bar .drink .n span{color:var(--gold);font-size:14px;font-style:italic}
#bar .drink .d,#bar .drink .t{font-size:14px;color:var(--soft)}
#bar a{color:var(--link)}
#bar .order{display:flex;gap:12px;justify-content:center;flex-wrap:wrap;margin-top:20px}
#bar .order a{display:inline-flex;align-items:center;min-height:44px;padding:0 20px;border:1px solid var(--gold);border-radius:999px;text-decoration:none}
#bar footer{text-align:center;font-size:12px;color:var(--soft);margin-top:48px;line-height:1.8}`;

export const COCKTAIL_HTML =
    `<div id="bar"><h1>Hey, I'm Jannes.</h1><p class="sub">jannes.müller · cocktail bar</p>` +
    `<p class="intro">A Java backend developer based in Germany. M.Sc. Computer Science with a focus on graph databases, currently building things at VisualVest in Frankfurt.</p>` +
    `<div class="order"><a href="mailto:jannes@mlrjs.eu">Contact me</a><a href="https://github.com/Hypercookie">GitHub ↗</a></div>` +
    `<h2>The house</h2><div class="facts"><div>based_in<br>Germany</div><div>degree<br>M.Sc. CS</div><div>focus<br>Graph DBs</div><div>now<br>VisualVest</div></div>` +
    `<h2>On the menu</h2>` +
    JOBS.map(
        ([org, href, role, dates, tags, thesis], i) =>
            `<div class="drink"><span class="g">${GLASS[i]}</span><div class="n"><a href="${href}">${org}</a><span>${dates}</span></div>` +
            `<div class="d">${role}</div><div class="t">${tags}${thesis ? ` · <a href="${thesis[1]}">${thesis[0]}</a>` : ""}</div></div>`,
    ).join("") +
    `<footer>© ${new Date().getFullYear()} Jannes Müller. All rights reserved. · Proudly hosted on a k3s cluster.<br><a href="impressum.html">Impressum</a> · <a href="datenschutz.html">Datenschutz</a></footer></div>`;

// The original page goes away entirely: the bar menu is the page now.
export const COCKTAIL_JS = `for (const el of document.querySelectorAll("body > header, body > main, body > footer")) el.remove();`;

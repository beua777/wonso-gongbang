// 어두운 화면용 색을 만든다: node scripts/dark-css.mjs → src/dark.generated.css
// src/styles.css 의 원소공방 부분과 화면 코드(src/**/*.tsx)에 적힌 밝은 색을, 같은 선택자 앞에 html[data-theme="dark"] 를 붙인 규칙으로 다시 쓴다.
// 글자색은 밝게, 배경·테두리는 어둡게 바꾸고(밝기만 뒤집고 색조는 유지), 이미 어둡거나 채도가 높은 색(버튼·배지·무대)은 그대로 둔다.
// 색을 더하거나 바꾸면 이 스크립트를 다시 돌린다.
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const MARK = "/* ===== 원소공방 ===== */";
// 처음부터 어두운 장면이라 바꾸지 않는 선택자
const KEEP = [/^\.stage/, /^\.zoom/, /^\.toast/, /^\.wb-cap/, /^\.modal-back/, /^\.menu-veil/, /^\.wb-play/];

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
function toLab([r, g, b]) {
  const [R, G, B] = [r, g, b].map(lin);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromLab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(gam);
}
const inGamut = (rgb) => rgb.every((v) => v >= -0.0005 && v <= 1.0005);
function lch(L, C, h) {
  let c = C;
  for (let i = 0; i < 24; i++) {
    const rgb = fromLab([L, c * Math.cos(h), c * Math.sin(h)]);
    if (inGamut(rgb)) return rgb.map((v) => Math.max(0, Math.min(1, v)));
    c *= 0.9;
  }
  return fromLab([L, 0, 0]).map((v) => Math.max(0, Math.min(1, v)));
}

function parseColor(tok) {
  let m = /^#([0-9a-f]{3,8})$/i.exec(tok);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((x) => x + x).join("");
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i) => parseInt(h.slice(i, i + 2), 16) / 255;
    return { rgb: [n(0), n(2), n(4)], a: h.length === 8 ? n(6) : 1 };
  }
  m = /^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(tok);
  if (m) {
    const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { rgb: [m[1], m[2], m[3]].map((x) => parseFloat(x) / 255), a };
  }
  return null;
}
const hex2 = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0");
function format({ rgb, a }) {
  return "#" + rgb.map(hex2).join("") + (a < 0.999 ? hex2(a) : "");
}

/** role: 'text' 는 글자색, 'bg' 는 배경·테두리·그림자 */
function darken(tok, role) {
  const p = parseColor(tok);
  if (!p) return tok;
  const [L, A, B] = toLab(p.rgb);
  const C = Math.hypot(A, B);
  const h = Math.atan2(B, A);
  let L2 = L, C2 = C;
  if (role === "text") {
    if (L >= 0.62) return tok;
    L2 = 0.985 - 0.52 * L;
  } else {
    if (L < 0.74) return tok;
    L2 = 0.215 + 0.52 * (1 - L);
    C2 = C * 0.85;
  }
  return format({ rgb: lch(L2, C2, h), a: p.a });
}

const COLOR = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g;
const roleOf = (prop) => (/^(color|-webkit-text-fill-color|caret-color|text-decoration-color)$/.test(prop) || /^--(txt|mut|text|ink|fg)/.test(prop) ? "text" : "bg");

// ── 아주 작은 CSS 읽개: 중괄호 짝을 맞춰 규칙을 나눈다 ──
function blocks(css) {
  const out = [];
  let i = 0;
  const n = css.length;
  while (i < n) {
    while (i < n && /\s/.test(css[i])) i++;
    if (css.startsWith("/*", i)) { const e = css.indexOf("*/", i + 2); i = e < 0 ? n : e + 2; continue; }
    if (i >= n) break;
    let j = i;
    while (j < n && css[j] !== "{" && css[j] !== ";") j++;
    if (css[j] === ";") { i = j + 1; continue; }
    const prelude = css.slice(i, j).trim();
    let depth = 1;
    let k = j + 1;
    while (k < n && depth) {
      if (css.startsWith("/*", k)) { const e = css.indexOf("*/", k + 2); k = e < 0 ? n : e + 2; continue; }
      if (css[k] === "{") depth++;
      else if (css[k] === "}") depth--;
      k++;
    }
    out.push({ prelude, body: css.slice(j + 1, k - 1) });
    i = k;
  }
  return out;
}
function decls(body) {
  const out = [];
  let cur = "", depth = 0;
  for (const ch of body) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === ";" && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((d) => d.trim()).filter(Boolean).map((d) => { const x = d.indexOf(":"); return [d.slice(0, x).trim(), d.slice(x + 1).trim()]; });
}
const splitSel = (s) => s.split(/,(?![^(]*\))/).map((x) => x.trim()).filter(Boolean);
const PRE = 'html[data-theme="dark"] ';

function convert(css, indent = "") {
  const lines = [];
  for (const b of blocks(css)) {
    if (b.prelude.startsWith("@keyframes") || b.prelude.startsWith("@font-face")) continue;
    if (b.prelude.startsWith("@")) {
      const inner = convert(b.body, indent + "  ");
      if (inner.length) lines.push(`${indent}${b.prelude} {`, ...inner, `${indent}}`);
      continue;
    }
    const sels = splitSel(b.prelude).filter((s) => !KEEP.some((re) => re.test(s)));
    if (!sels.length) continue;
    const ds = decls(b.body).filter(([, v]) => COLOR.test(v) && ((COLOR.lastIndex = 0), true));
    if (!ds.length) continue;
    const mapped = ds.map(([p, v]) => [p, v.replace(COLOR, (t) => darken(t, roleOf(p)))]).filter(([p, v], i) => v !== ds[i][1]);
    if (!mapped.length) continue;
    const sel = sels.map((s) => (s === ".lab" ? `${PRE}.lab` : PRE + s)).join(",\n" + indent);
    lines.push(`${indent}${sel} { ${mapped.map(([p, v]) => `${p}: ${v}`).join("; ")}; }`);
  }
  return lines;
}

// ── 화면 코드의 임의 색 클래스(text-[#...] 등) ──
function walk(dir, acc = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, acc);
    else if (/\.tsx$/.test(f)) acc.push(p);
  }
  return acc;
}
const used = new Set();
for (const f of walk(join(ROOT, "src"))) for (const m of readFileSync(f, "utf8").matchAll(/(!?)(text|bg|border|ring)-\[(#[0-9a-fA-F]{6})\]/g)) used.add(m.slice(1).join("|"));
const esc = (s) => s.replace(/[#!\[\]]/g, (c) => "\\" + c);
const tw = [];
for (const u of [...used].sort()) {
  const [bang, kind, hex] = u.split("|");
  const role = kind === "text" ? "text" : "bg";
  const v = darken(hex, role);
  if (v === hex) continue;
  const cls = `.${esc(bang)}${kind}-${esc(`[${hex}]`)}`;
  const prop = kind === "text" ? "color" : kind === "bg" ? "background-color" : kind === "ring" ? "--tw-ring-color" : "border-color";
  tw.push(`${PRE}${cls} { ${prop}: ${v}${bang ? " !important" : ""}; }`);
}

const src = readFileSync(join(ROOT, "src/styles.css"), "utf8");
const app = src.slice(src.indexOf(MARK) + MARK.length);
const body = convert(app);
const head = `/* 자동 생성: node scripts/dark-css.mjs — 직접 고치지 마세요. 어두운 화면(설정 > 화면 > 다크)에서만 적용돼요. */
html[data-theme="dark"] { color-scheme: dark; background: #0a1017; }
html[data-theme="dark"] body { background: #0a1017; color: #e6edf5; }
html[data-theme="dark"] .btn-main { background: #2f5be0; }
html[data-theme="dark"] .btn-main:hover:not(:disabled) { background: #3f6af0; }
html[data-theme="dark"] .field::placeholder { color: #7f92a8; }
html[data-theme="dark"] .lab button:focus-visible, html[data-theme="dark"] .lab input:focus-visible, html[data-theme="dark"] .lab [tabindex]:focus-visible { outline-color: #8fb0ff; }
`;
const tail = `html[data-theme="dark"] .lab { --bg: #0c131a; --panel: #141d28; --line: #27374a; --txt: #e4ecf5; --mut: #9fb1c5; --amber: #7ea0ff; }
html[data-theme="dark"] .bench { background: linear-gradient(180deg, #141d28, #101822); }
`;
writeFileSync(join(ROOT, "src/dark.generated.css"), head + body.join("\n") + "\n" + tw.join("\n") + "\n" + tail);
console.log(`규칙 ${body.length}줄, 임의 색 클래스 ${tw.length}개 → src/dark.generated.css`);

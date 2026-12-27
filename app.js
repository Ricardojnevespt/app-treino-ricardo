/* Treino · Ricardo — app web instalável (PWA), sem dependências.
   Dados: data/plano.json (semana), data/historico.json (vault), registos no telemóvel (localStorage)
   sincronizados com data/registos.json no GitHub quando há token. */
(() => {
"use strict";

const LS_LOGS = "treino.registos.v1";
const LS_CFG = "treino.cfg.v1";
const DEFAULT_REPO = { owner: "Ricardojnevespt", repo: "app-treino-ricardo", branch: "main", path: "data/registos.json" };

const NOMES = {
  remada_baixa: "Remada baixa", puxada: "Puxada alta", face_pull: "Face pull", hip_thrust: "Hip thrust",
  prensa: "Prensa 45°", press_incl_halt: "Press inclinado (halteres)", elev_lat_halt: "Elevação lateral (halteres)",
  elev_lat_mf: "Elevação lateral (Multi Flight)", elev_lat_maq: "Elevação lateral (deltoid raise)",
  curl_martelo: "Curl martelo", remada_peito: "Remada peito apoiado", remada_unilat: "Remada unilateral",
  supino_plano: "Supino plano Panatta", supino_incl: "Supino inclinado Panatta", reverse_fly_mf: "Reverse fly (Multi Flight)",
  reverse_fly: "Reverse fly (reverse flight)", triceps: "Tríceps corda", pallof: "Pallof press", goblet: "Goblet",
  gemeos: "Gémeos", leg_ext: "Leg extension", leg_curl: "Leg curl sentado", suitcase: "Suitcase carry",
  landmine: "Landmine press", hiperext: "Hiperextensão 45°", step_up: "Step-up", pushup_plus: "Push-up plus", peck_deck: "Crucifixo (peck deck)", curl_biceps: "Curl de bíceps",
  bulgaro_casa: "Búlgaro (casa)", supino_incl_casa: "Supino inclinado halteres (casa)", rdl_casa: "Peso morto romeno (casa)",
  crucifixo_casa: "Crucifixo halteres (casa)", remada_uni_casa: "Remada unilateral (casa)", leg_curl_bola: "Leg curl na bola", prancha_bola: "Prancha na bola",
};
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

// ---------- utilidades
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseD = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const fmtD = (s) => { const d = parseD(s); return `${d.getDate()} ${MESES[d.getMonth()]}`; };
const fmtN = (v, dec = 1) => v == null || isNaN(v) ? "—" : Number(v).toLocaleString("pt-PT", { maximumFractionDigits: dec, minimumFractionDigits: 0 });
const today = () => iso(new Date());
const weekStart = (s) => { const d = parseD(s); d.setDate(d.getDate() - d.getDay()); return iso(d); }; // domingo
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return iso(d); };
const num = (v) => { if (v === "" || v == null) return null; const n = Number(String(v).replace(",", ".")); return isNaN(n) ? null : n; };

function load(k, def) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch { return def; } }
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }

let toastT;
function toast(msg) {
  let t = $(".toast"); if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 2200);
}

// ---------- estado
const S = {
  plano: null, hist: null,
  logs: load(LS_LOGS, {}),
  cfg: Object.assign({ token: "" }, DEFAULT_REPO, load(LS_CFG, {})),
  sel: null, evoTab: "corpo", exSel: null,
  sync: { state: "off", msg: "Só neste telemóvel" },
};

function logFor(d) { return S.logs[d]; }
function ensureLog(dia) {
  if (!S.logs[dia.d]) S.logs[dia.d] = { d: dia.d, sessao: dia.id || dia.tipo, titulo: dia.titulo, ex: {}, aq: {}, arr: {}, cardio: {}, lombar: null, notas: "", feito: false };
  return S.logs[dia.d];
}
function touch(l) { l.updatedAt = new Date().toISOString(); save(LS_LOGS, S.logs); scheduleSync(); }

// ---------- dados derivados
/** Séries prescritas, a partir de "2 × 10" ou "3 × 10-12". */
function setsTarget(e) { const m = String(e.sr || "").match(/^\s*(\d+)\s*×/); return m ? Number(m[1]) : 3; }
function setsDone(ex) { return (ex?.sets || []).filter((s) => s.kg != null || s.reps != null || s.rpe != null).length; }
function dayProgress(dia) {
  const l = logFor(dia.d); if (!l) return 0;
  if (l.feito) return 1;
  if (dia.tipo === "forca") {
    const tot = dia.exercicios.reduce((a, e) => a + setsTarget(e), 0); let n = 0;
    dia.exercicios.forEach((e) => (n += Math.min(setsTarget(e), setsDone(l.ex[e.k + "@" + e.n]))));
    return tot ? n / tot : 0;
  }
  return l.cardio && (l.cardio.min || l.cardio.fc) ? 0.5 : 0;
}

/** Histórico de cargas: vault + registos da app (máx. kg por sessão). */
function loadSeries() {
  const out = {};
  for (const [k, pts] of Object.entries(S.hist?.cargas || {})) out[k] = new Map(pts);
  for (const l of Object.values(S.logs)) {
    for (const [key, ex] of Object.entries(l.ex || {})) {
      const k = key.split("@")[0];
      const kgs = (ex.sets || []).map((s) => s.kg).filter((v) => v != null && v > 0);
      if (!kgs.length) continue;
      (out[k] ||= new Map()).set(l.d, Math.max(...kgs));
    }
  }
  const res = {};
  for (const [k, m] of Object.entries(out)) res[k] = [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  return res;
}
function lastLogged(k, beforeD) {
  let best = null;
  for (const l of Object.values(S.logs)) {
    if (l.d >= beforeD) continue;
    for (const [key, ex] of Object.entries(l.ex || {})) {
      if (key.split("@")[0] !== k) continue;
      const sets = (ex.sets || []).filter((s) => s.kg != null || s.reps != null);
      if (sets.length && (!best || l.d > best.d)) best = { d: l.d, sets };
    }
  }
  return best;
}

// ---------- gráficos (SVG simples)
function niceTicks(min, max, n = 4) {
  if (min === max) { const p = Math.abs(min) * 0.1 || 1; min -= p; max += p; }
  const span = max - min, step0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) || 10 * mag;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step, t = [];
  for (let v = lo; v <= hi + step / 2; v += step) t.push(+v.toFixed(6));
  return t;
}
function lineChart({ series, refs = [], h = 170, unit = "", dec = 1, zeroBase = false }) {
  const W = Math.max(280, Math.min(600, (document.querySelector("main")?.clientWidth || 360) - 30));
  const pts = series.flatMap((s) => s.pts);
  if (!pts.length) return `<p class="empty">Ainda sem dados.</p>`;
  const xs = pts.map((p) => parseD(p[0]).getTime());
  let x0 = Math.min(...xs), x1 = Math.max(...xs); if (x0 === x1) { x0 -= 864e5; x1 += 864e5; }
  const vs = pts.map((p) => p[1]).concat(refs.map((r) => r.v));
  const ticks = niceTicks(zeroBase ? 0 : Math.min(...vs), Math.max(...vs));
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const L = 34, R = 8, T = 10, B = 22, iw = W - L - R, ih = h - T - B;
  const X = (d) => L + ((parseD(d).getTime() - x0) / (x1 - x0)) * iw;
  const Y = (v) => T + ih - ((v - y0) / (y1 - y0 || 1)) * ih;
  let g = "";
  ticks.forEach((t) => (g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${L - 6}" y="${Y(t) + 3}" text-anchor="end">${fmtN(t, dec)}</text>`));
  // eixo x: ~4 datas
  const nx = 4;
  for (let i = 0; i <= nx; i++) { const t = x0 + ((x1 - x0) * i) / nx; const d = iso(new Date(t)); g += `<text x="${L + (iw * i) / nx}" y="${h - 6}" text-anchor="${i === 0 ? "start" : i === nx ? "end" : "middle"}">${fmtD(d)}</text>`; }
  refs.forEach((r) => (g += `<line class="ref" x1="${L}" x2="${W - R}" y1="${Y(r.v)}" y2="${Y(r.v)}"/><text x="${W - R}" y="${Y(r.v) - 4}" text-anchor="end">${esc(r.label)}</text>`));
  series.forEach((s) => {
    const p = s.pts; if (!p.length) return;
    const path = p.map((q, i) => `${i ? "L" : "M"}${X(q[0]).toFixed(1)},${Y(q[1]).toFixed(1)}`).join("");
    if (s.area) g += `<path d="${path}L${X(p[p.length - 1][0]).toFixed(1)},${T + ih}L${X(p[0][0]).toFixed(1)},${T + ih}Z" fill="${s.color}" opacity=".10"/>`;
    g += `<path d="${path}" fill="none" stroke="${s.color}" stroke-width="${s.thin ? 1.2 : 2.2}" stroke-linejoin="round" stroke-linecap="round" ${s.thin ? 'opacity=".45"' : ""}/>`;
    if (!s.thin) {
      if (p.length <= 40) p.forEach((q) => (g += `<circle cx="${X(q[0]).toFixed(1)}" cy="${Y(q[1]).toFixed(1)}" r="2.6" fill="${s.color}"/>`));
      const e = p[p.length - 1];
      g += `<circle cx="${X(e[0])}" cy="${Y(e[1])}" r="4.5" fill="var(--surface)" stroke="${s.color}" stroke-width="2.2"/>`;
      g += `<text x="${Math.min(X(e[0]), W - R)}" y="${Math.max(Y(e[1]) - 9, 9)}" text-anchor="end" style="fill:${s.color};font-weight:700;font-size:11px">${fmtN(e[1], dec)}${unit}</text>`;
    }
  });
  const leg = series.filter((s) => s.label).map((s) => `<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img">${g}</svg>${leg ? `<div class="legend">${leg}</div>` : ""}`;
}
function barChart({ bars, h = 150, max = null, unit = "", fmt = (v) => fmtN(v, 0) }) {
  const W = Math.max(280, Math.min(600, (document.querySelector("main")?.clientWidth || 360) - 30));
  if (!bars.length) return `<p class="empty">Ainda sem dados.</p>`;
  const L = 6, R = 6, T = 16, B = 20, iw = W - L - R, ih = h - T - B;
  const M = max ?? Math.max(1, ...bars.map((b) => b.stack ? b.stack.reduce((a, s) => a + s.v, 0) : b.v));
  const bw = Math.min(34, (iw / bars.length) * 0.68), gap = iw / bars.length;
  let g = `<line class="grid" x1="${L}" x2="${W - R}" y1="${T + ih}" y2="${T + ih}"/>`;
  bars.forEach((b, i) => {
    const cx = L + gap * i + gap / 2;
    const stack = b.stack || [{ v: b.v, color: b.color }];
    let y = T + ih, tot = 0;
    stack.forEach((s) => { const hh = (s.v / M) * ih; y -= hh; tot += s.v; if (hh > 0) g += `<rect x="${cx - bw / 2}" y="${y}" width="${bw}" height="${hh}" rx="3" fill="${s.color}"/>`; });
    if (b.empty) g += `<rect x="${cx - bw / 2}" y="${T + ih - 2}" width="${bw}" height="2" fill="var(--line)"/>`;
    g += `<text x="${cx}" y="${Math.max(y - 4, 10)}" text-anchor="middle" style="font-weight:700">${b.lbl ?? (tot ? fmt(tot) + unit : "")}</text>`;
    g += `<text x="${cx}" y="${h - 6}" text-anchor="middle">${esc(b.x)}</text>`;
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img">${g}</svg>`;
}
const rolling = (pts, n = 7) => pts.map((p, i) => { const w = pts.slice(Math.max(0, i - n + 1), i + 1); return [p[0], w.reduce((a, q) => a + q[1], 0) / w.length]; });
const col = (rows, f) => rows.filter((r) => r[f] != null).map((r) => [r.d, r[f]]);

// ---------- vistas
const ICON = {
  hoje: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12"/></svg>',
  semana: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  evolucao: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l5-5 4 3 8-8"/><path d="M15 7h5v5"/></svg>',
  ajustes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></svg>',
};
const TABS = [["hoje", "Treino"], ["semana", "Semana"], ["evolucao", "Evolução"], ["ajustes", "Ajustes"]];

function route() { const h = location.hash.replace("#", ""); return TABS.some((t) => t[0] === h) ? h : "hoje"; }

function render() {
  const r = route();
  $("#tabs").innerHTML = `<div class="in">${TABS.map(([id, l]) => `<a href="#${id}" class="${id === r ? "on" : ""}" aria-current="${id === r ? "page" : "false"}">${ICON[id]}<span>${l}</span></a>`).join("")}</div>`;
  const titles = { hoje: "Treino", semana: "Semana", evolucao: "Evolução", ajustes: "Ajustes" };
  $("#title").textContent = titles[r];
  $("#eyebrow").textContent = S.plano ? S.plano.titulo : "";
  renderSync();
  const m = $("#main");
  if (!S.plano) { m.innerHTML = `<div class="card empty">A carregar o plano…</div>`; return; }
  ({ hoje: viewHoje, semana: viewSemana, evolucao: viewEvo, ajustes: viewAjustes })[r](m);
}
function renderSync() {
  const s = S.sync;
  $("#sync").innerHTML = `<span class="dot ${s.state}"></span>${esc(s.msg)}`;
}

// ----- Treino do dia
function pickDefaultDay() {
  const t = today(), dias = S.plano.dias;
  if (dias.some((d) => d.d === t)) return t;
  const next = dias.find((d) => d.d > t && d.tipo !== "livre");
  return (next || dias.find((d) => d.tipo === "forca") || dias[0]).d;
}
function viewHoje(m) {
  if (!S.sel || !S.plano.dias.some((d) => d.d === S.sel)) S.sel = pickDefaultDay();
  const dia = S.plano.dias.find((d) => d.d === S.sel);
  const t = today();
  const strip = S.plano.dias.map((d) => {
    const p = dayProgress(d), dt = parseD(d.d);
    const tag = d.tipo === "forca" ? d.id : d.tipo === "bike" ? "Z2" : d.tipo === "opcional" ? "opc" : "";
    return `<button class="day ${d.tipo} ${d.d === t ? "today" : ""} ${d.d === S.sel ? "sel" : ""}" data-day="${d.d}" aria-label="${DIAS[dt.getDay()]} ${dt.getDate()}">
      <span class="dw">${DIAS[dt.getDay()]}</span><span class="dn">${dt.getDate()}</span><span class="dt">${tag}</span><span class="mk ${p >= 1 ? "done" : p > 0 ? "part" : ""}"></span></button>`;
  }).join("");

  let html = `<div class="strip">${strip}</div>`;
  if (!S.cfg.token) html += `<a class="card hint w" href="#ajustes" style="text-decoration:none">Os registos estão só neste telemóvel. Liga a sincronização com o GitHub em Ajustes para não os perderes.</a>`;
  html += alertasCard(dia);
  const l = logFor(dia.d);
  const chips = [];
  if (dia.local) chips.push(`<span class="chip">${esc(dia.local)}</span>`);
  if (dia.duracao) chips.push(`<span class="chip">${esc(dia.duracao)}</span>`);
  if (dia.series) chips.push(`<span class="chip a">${dia.series} séries</span>`);
  if (dia.pesagem) chips.push(`<span class="chip">⚖️ pesagem</span>`);
  if (l?.feito) chips.push(`<span class="chip g">Concluída</span>`);
  const dt = parseD(dia.d);
  html += `<section class="card hero"><span class="eyebrow">${DIAS[dt.getDay()]} · ${fmtD(dia.d)}${dia.d === t ? " · hoje" : ""}</span>
    <h2>${esc(dia.titulo)}</h2>${dia.foco ? `<div class="foco">${esc(dia.foco)}</div>` : ""}
    ${chips.length ? `<div class="chips">${chips.join("")}</div>` : ""}
    ${dia.tipo === "forca" ? `<div class="prog" aria-label="progresso"><i style="width:${Math.round(dayProgress(dia) * 100)}%"></i></div>` : ""}
    ${dia.nota ? `<p class="note" style="margin:4px 0 0">${esc(dia.nota)}</p>` : ""}</section>`;

  if (dia.tipo === "forca") {
    html += checklist("aq", "Aquecimento", S.plano.aquecimentoForca, dia);
    dia.exercicios.forEach((e) => (html += exCard(dia, e)));
    if (dia.cardio) html += cardioCard(dia, dia.cardio, "+");
    html += checklist("arr", "Arrefecimento", S.plano.arrefecimentoForca, dia);
    html += closeCard(dia);
  } else if (dia.tipo === "bike") {
    html += checklist("aq", "Aquecimento", { duracao: "", itens: dia.aquecimento || [] }, dia);
    html += `<section class="card"><div class="sec-h"><h3>Estrutura</h3><span class="chip b">${esc(dia.duracao || "")}</span></div><ol class="steps">${dia.blocos.map((b) => `<li>${esc(b)}</li>`).join("")}</ol>
      <p class="note">${esc(S.plano.zona2)}</p></section>`;
    html += cardioCard(dia, { nome: "Registo da sessão", dur: dia.duracao, alvo: "140-150 bpm" }, "🚴");
    html += checklist("arr", "Arrefecimento", { duracao: "", itens: dia.arrefecimento || [] }, dia);
    html += closeCard(dia);
  } else if (dia.tipo === "opcional") {
    html += cardioCard(dia, dia.cardio, "🚴");
    html += closeCard(dia);
  } else {
    html += `<section class="card"><p class="note" style="margin:0">Dia livre. Descansa, caminha, dorme bem.</p></section>`;
    html += notesOnly(dia);
  }
  m.innerHTML = html;
  bindHoje(m, dia);
}
function checklist(kind, title, block, dia) {
  if (!block || !block.itens?.length) return "";
  const l = logFor(dia.d) || {};
  const done = block.itens.filter((_, i) => l[kind]?.[i]).length;
  return `<section class="card"><div class="sec-h"><h3>${title}</h3><span class="chip ${done === block.itens.length ? "g" : ""}">${done}/${block.itens.length}${block.duracao ? " · " + esc(block.duracao) : ""}</span></div>
    <ul class="checks">${block.itens.map((it, i) => `<li><label><input type="checkbox" data-chk="${kind}" data-i="${i}" ${l[kind]?.[i] ? "checked" : ""}><span>${esc(it)}</span></label></li>`).join("")}</ul></section>`;
}
function repsTarget(sr) { const m = String(sr).match(/×\s*(\d+)/); return m ? m[1] : ""; }
function exCard(dia, e) {
  const key = e.k + "@" + e.n;
  const l = logFor(dia.d);
  const ex = l?.ex?.[key] || { sets: [] };
  const n = Math.max(setsTarget(e), ex.sets.length);
  const prev = lastLogged(e.k, dia.d);
  const un = e.un || "kg";
  const kgTxt = e.kg == null ? "?" : e.kg ? fmtN(e.kg) : "corpo";
  let sets = `<div class="set"><span></span><span class="set-h">kg</span><span class="set-h">reps</span><span class="set-h">RPE</span></div>`;
  for (let i = 0; i < n; i++) {
    const s = ex.sets[i] || {};
    sets += `<div class="set" data-set="${i}"><span class="si">${i + 1}</span>
      <label class="field"><input inputmode="decimal" aria-label="kg série ${i + 1}" data-f="kg" value="${s.kg ?? ""}" placeholder="${e.kg ?? ""}"><span>kg</span></label>
      <label class="field"><input inputmode="numeric" aria-label="reps série ${i + 1}" data-f="reps" value="${s.reps ?? ""}" placeholder="${repsTarget(e.sr)}"></label>
      <div class="rpe">${[6, 7, 8, 9, 10].map((r) => `<button type="button" data-rpe="${r}" class="${s.rpe === r ? "on r" + r : ""}" aria-pressed="${s.rpe === r}">${r}</button>`).join("")}</div></div>`;
  }
  const done = setsDone(ex) >= setsTarget(e);
  const hint = progressionHint(e, ex);
  const prevTxt = prev ? `${fmtD(prev.d)}: ${prev.sets.map((s) => `${s.kg ?? "–"}×${s.reps ?? "–"}${s.rpe ? " @" + s.rpe : ""}`).join(" · ")}` : esc(e.ult);
  return `<section class="card ex ${done ? "done" : ""}" data-ex="${esc(key)}">
    <div class="ex-h"><span class="ex-n">${esc(e.n)}</span>
      <div class="ex-t"><h4>${esc(e.nome)}${e.novo ? ' <span class="chip a">novo</span>' : ""}</h4><div class="maq">${esc(e.maq)}</div></div>
      <div class="ex-kg"><div class="v">${kgTxt}</div><div class="u">${e.kg ? esc(un) : ""}</div></div></div>
    <div class="ex-meta"><span><b>${esc(e.sr)}</b></span><span>Última: ${prevTxt}</span></div>
    ${e.nota ? `<div class="note">${esc(e.nota)}</div>` : ""}
    <div class="sets">${sets}</div>
    ${hint ? `<div class="hint ${hint.w ? "w" : ""}">${esc(hint.t)}</div>` : ""}
    <div class="ex-foot"><button class="link" data-addset>+ série</button><button class="link" data-fill>Preencher com a carga prescrita</button></div>
  </section>`;
}
function progressionHint(e, ex) {
  const s = (ex.sets || []).filter((x) => x.reps != null);
  if (setsTarget(e) < 3) return null; // sessão leve: sem sugestões de subida
  if (s.length < 3) {
    const f = ex.sets?.[0];
    if (f?.rpe != null && f.rpe <= 6 && e.kg) return { t: "1.ª série com mais de 3 na reserva: sobe um passo na 2.ª (+2,5 kg máquina, +1-2 kg halteres)." };
    if (f?.rpe != null && f.rpe >= 10) return { t: "1.ª série à falha: desce um passo na 2.ª.", w: true };
    return null;
  }
  const top = Number((String(e.sr).match(/-(\d+)/) || String(e.sr).match(/×\s*(\d+)/) || [])[1]);
  if (s.some((x) => x.rpe === 10)) return { t: "Houve uma série à falha. Mantém a carga na próxima.", w: true };
  if (top && s.slice(0, 3).every((x) => x.reps >= top)) return { t: `Topo das reps (${top}) em todas as séries: sobe na próxima sessão (saltos até ~10 %).` };
  return null;
}
function cardioCard(dia, c, n) {
  const l = logFor(dia.d) || {};
  const v = l.cardio || {};
  return `<section class="card ex cardio"><div class="ex-h"><span class="ex-n">${esc(n)}</span>
      <div class="ex-t"><h4>${esc(c.nome)}</h4><div class="maq">${esc(c.alvo || "")}</div></div>
      <div class="ex-kg"><div class="v">${esc((c.dur || "").replace(" min", ""))}</div><div class="u">min</div></div></div>
    <div class="grid3">
      <label><span class="lbl">Minutos</span><span class="field"><input inputmode="numeric" data-c="min" value="${v.min ?? ""}" placeholder="${esc((c.dur || "").match(/\d+/)?.[0] || "")}"></span></label>
      <label><span class="lbl">FC média</span><span class="field"><input inputmode="numeric" data-c="fc" value="${v.fc ?? ""}" placeholder="145"><span>bpm</span></span></label>
      <label><span class="lbl">Watts méd.</span><span class="field"><input inputmode="numeric" data-c="w" value="${v.w ?? ""}" placeholder="100"><span>W</span></span></label>
    </div>${zoneHint(v.fc)}</section>`;
}
function zoneHint(fc) {
  if (!fc) return "";
  if (fc > 155) return `<div class="hint w">Acima do teto de 155: baixa a resistência.</div>`;
  if (fc > 150) return `<div class="hint w">Acima da banda: baixa os watts.</div>`;
  if (fc < 140) return `<div class="hint w">Abaixo da banda 140-150: sobe 5 W.</div>`;
  return `<div class="hint">Dentro da Zona 2.</div>`;
}
function closeCard(dia) {
  const l = logFor(dia.d) || {};
  const lom = l.lombar ?? 0;
  return `<section class="card stack"><div class="sec-h"><h3>Fecho da sessão</h3></div>
    ${dia.tipo === "forca" ? `<div><span class="lbl">Lombar (0-10)</span><div class="range"><input type="range" id="lombar" min="0" max="10" step="1" value="${lom}"><span class="num" id="lombarV">${l.lombar ?? "–"}</span></div>
      <div class="note" id="lombarN">${lom > 3 ? "Acima de 3: o exercício que a puxa sai da sessão." : "Até 3/10 e a não piorar."}</div></div>` : ""}
    <label><span class="lbl">Cãibras</span><select id="caibras"><option value="">—</option><option value="N" ${l.caibras === "N" ? "selected" : ""}>Nenhuma</option><option value="S" ${l.caibras === "S" ? "selected" : ""}>Sim</option></select></label>
    <label><span class="lbl">Notas (sensações, o que mudou)</span><textarea id="notas" placeholder="Ex.: máquina ocupada, troquei por…">${esc(l.notas || "")}</textarea></label>
    <button class="btn ${l.feito ? "done" : ""}" id="concluir">${l.feito ? "✓ Sessão concluída" : "Concluir sessão"}</button></section>`;
}
function notesOnly(dia) {
  const l = logFor(dia.d) || {};
  return `<section class="card stack"><label><span class="lbl">Notas do dia</span><textarea id="notas" placeholder="Medição postural, sensações, cãibras…">${esc(l.notas || "")}</textarea></label></section>`;
}
function bindHoje(m, dia) {
  m.querySelectorAll("[data-day]").forEach((b) => b.addEventListener("click", () => { S.sel = b.dataset.day; render(); window.scrollTo(0, 0); }));
  m.querySelectorAll("[data-chk]").forEach((c) => c.addEventListener("change", () => {
    const l = ensureLog(dia); (l[c.dataset.chk] ||= {})[c.dataset.i] = c.checked; touch(l);
    const card = c.closest(".card"), all = card.querySelectorAll("input[type=checkbox]"), n = [...all].filter((x) => x.checked).length;
    const chip = card.querySelector(".sec-h .chip"); chip.textContent = chip.textContent.replace(/^\d+/, n); chip.classList.toggle("g", n === all.length);
  }));
  m.querySelectorAll("[data-ex]").forEach((card) => {
    const key = card.dataset.ex, e = dia.exercicios.find((x) => x.k + "@" + x.n === key);
    const getEx = () => { const l = ensureLog(dia); return (l.ex[key] ||= { nome: e.nome, sets: [] }); };
    const setAt = (i) => { const ex = getEx(); while (ex.sets.length <= i) ex.sets.push({}); return ex.sets[i]; };
    card.querySelectorAll(".set[data-set]").forEach((row) => {
      const i = +row.dataset.set;
      row.querySelectorAll("input").forEach((inp) => inp.addEventListener("input", () => {
        const s = setAt(i); s[inp.dataset.f] = num(inp.value); touch(ensureLog(dia));
      }));
      row.querySelectorAll("input").forEach((inp) => inp.addEventListener("change", () => {
        const s = setAt(i); s[inp.dataset.f] = num(inp.value);
        if (inp.dataset.f === "reps" && s.kg == null && e.kg != null) { s.kg = e.kg; row.querySelector('[data-f="kg"]').value = e.kg; }
        touch(ensureLog(dia)); updateMeta(card, dia, e);
      }));
      row.querySelectorAll("[data-rpe]").forEach((b) => b.addEventListener("click", () => {
        const s = setAt(i), r = +b.dataset.rpe; s.rpe = s.rpe === r ? null : r;
        if (s.kg == null && e.kg != null) s.kg = e.kg;
        if (s.reps == null) s.reps = num(repsTarget(e.sr));
        touch(ensureLog(dia)); refreshCard(card, dia, e);
      }));
    });
    card.querySelector("[data-addset]").addEventListener("click", () => { const ex = getEx(); while (ex.sets.length < setsTarget(e)) ex.sets.push({}); ex.sets.push({}); touch(ensureLog(dia)); refreshCard(card, dia, e); });
    card.querySelector("[data-fill]").addEventListener("click", () => {
      const ex = getEx(); while (ex.sets.length < setsTarget(e)) ex.sets.push({});
      ex.sets.forEach((s) => { if (s.kg == null) s.kg = e.kg ?? 0; if (s.reps == null) s.reps = num(repsTarget(e.sr)); });
      touch(ensureLog(dia)); refreshCard(card, dia, e);
    });
  });
  m.querySelectorAll("[data-c]").forEach((inp) => inp.addEventListener("input", () => { const l = ensureLog(dia); l.cardio[inp.dataset.c] = num(inp.value); touch(l); }));
  m.querySelectorAll("[data-c]").forEach((inp) => inp.addEventListener("change", () => {
    const l = ensureLog(dia); l.cardio[inp.dataset.c] = num(inp.value); touch(l);
    const card = inp.closest(".card"); card.querySelector(".hint")?.remove();
    card.insertAdjacentHTML("beforeend", zoneHint(l.cardio.fc));
  }));
  const lom = $("#lombar", m);
  if (lom) lom.addEventListener("input", () => {
    const l = ensureLog(dia); l.lombar = +lom.value; $("#lombarV").textContent = lom.value;
    $("#lombarN").textContent = l.lombar > 3 ? "Acima de 3: o exercício que a puxa sai da sessão." : "Até 3/10 e a não piorar."; touch(l);
  });
  $("#caibras", m)?.addEventListener("change", (ev) => { const l = ensureLog(dia); l.caibras = ev.target.value || null; touch(l); });
  $("#notas", m)?.addEventListener("input", (ev) => { const l = ensureLog(dia); l.notas = ev.target.value; touch(l); });
  $("#concluir", m)?.addEventListener("click", () => {
    const l = ensureLog(dia); l.feito = !l.feito; touch(l); render();
    toast(l.feito ? "Sessão concluída. Bom trabalho." : "Sessão reaberta.");
  });
}
function refreshCard(card, dia, e) {
  const tmp = document.createElement("div"); tmp.innerHTML = exCard(dia, e);
  const nc = tmp.firstElementChild; card.replaceWith(nc);
  const m = $("#main"); bindCardOnly(nc, dia);
  const p = m.querySelector(".prog i"); if (p) p.style.width = Math.round(dayProgress(dia) * 100) + "%";
  const mk = m.querySelector(`[data-day="${dia.d}"] .mk`); if (mk) { const v = dayProgress(dia); mk.className = "mk " + (v >= 1 ? "done" : v > 0 ? "part" : ""); }
}
function updateMeta(card, dia, e) {
  const ex = logFor(dia.d)?.ex?.[e.k + "@" + e.n] || { sets: [] };
  card.classList.toggle("done", setsDone(ex) >= setsTarget(e));
  card.querySelector(".hint")?.remove();
  const h = progressionHint(e, ex);
  if (h) { const d = document.createElement("div"); d.className = "hint" + (h.w ? " w" : ""); d.textContent = h.t; card.querySelector(".ex-foot").before(d); }
  const m = $("#main"), p = m.querySelector(".prog i"); if (p) p.style.width = Math.round(dayProgress(dia) * 100) + "%";
  const mk = m.querySelector(`[data-day="${dia.d}"] .mk`); if (mk) { const v = dayProgress(dia); mk.className = "mk " + (v >= 1 ? "done" : v > 0 ? "part" : ""); }
}
function bindCardOnly(card, dia) {
  // reutiliza bindHoje num contentor só com este cartão
  const wrap = { querySelectorAll: (s) => (s === "[data-ex]" ? [card] : []), querySelector: () => null };
  bindHoje(wrap, dia);
}

// ----- Semana
// ----- Alertas e lembretes (substituem o Google Calendar desde 6 Dez)
function daysBetween(a, b) { return Math.round((parseD(b) - parseD(a)) / 86400000); }
function alertasLista(dia) {
  const out = [], t = today(), P = S.plano.peso || {};
  // do plano: alertas gerais da semana (opcionalmente com data)
  (S.plano.alertas || []).forEach((a) => { if (!a.d || a.d === dia.d) out.push({ n: a.nivel || "info", txt: a.texto }); });
  // lembretes do dia escolhido
  (dia.lembretes || []).forEach((txt) => out.push({ n: "lembrete", txt }));
  if (dia.pesagem && !(dia.lembretes || []).some((x) => /pes/i.test(x))) out.push({ n: "lembrete", txt: "⚖️ Pesa-te ao acordar (relatório para Treino/ no Drive)." });
  // FC de repouso
  const g = (S.hist?.garmin || []).filter((r) => r.fcr != null);
  if (g.length && g[g.length - 1].fcr >= 72) out.push({ n: "alerta", txt: `FC de repouso (média 7 d) a ${fmtN(g[g.length - 1].fcr, 0)} bpm em ${fmtD(g[g.length - 1].d)}: Zona 2 leve em casa em vez do ginásio.` });
  // peso: seguimento
  const b = (S.hist?.balanca || []).filter((r) => r.peso != null);
  if (b.length) {
    const last = b[b.length - 1], dias = daysBetween(last.d, t);
    if (dias >= 5) out.push({ n: "aviso", txt: `Última pesagem há ${dias} dias (${fmtD(last.d)}). Pesa-te na próxima manhã.` });
    const u3 = b.slice(-3), m3 = u3.reduce((x, r) => x + r.peso, 0) / u3.length;
    if (P.aviso != null && m3 >= P.aviso) out.push({ n: "aviso", txt: `Peso: média das últimas ${u3.length} pesagens ${fmtN(m3, 1)} kg (limite de aviso ${fmtN(P.aviso, 1)}).` });
    else if (P.baixo != null && m3 <= P.baixo) out.push({ n: "aviso", txt: `Peso: média das últimas ${u3.length} pesagens ${fmtN(m3, 1)} kg, abaixo de ${fmtN(P.baixo, 1)}. Não forces o défice.` });
  }
  return out;
}
function alertasCard(dia) {
  const a = alertasLista(dia); if (!a.length) return "";
  const cls = { alerta: "r", aviso: "w", lembrete: "b", info: "" };
  const lab = { alerta: "alerta", aviso: "aviso", lembrete: "lembrete", info: "nota" };
  return `<section class="card"><div class="sec-h"><h3>Alertas e lembretes</h3><span class="chip ${a.some((x) => x.n === "alerta") ? "r" : a.some((x) => x.n === "aviso") ? "w" : "b"}">${a.length}</span></div>
    <ul class="list">${a.map((x) => `<li><span class="chip ${cls[x.n] || ""}">${lab[x.n] || x.n}</span> ${esc(x.txt)}</li>`).join("")}</ul></section>`;
}
function viewSemana(m) {
  const t = today();
  const rows = S.plano.dias.map((d) => {
    const l = logFor(d.d), p = dayProgress(d), dt = parseD(d.d);
    let st;
    if (d.tipo === "livre") st = `<span class="chip">livre</span>`;
    else if (p >= 1) st = `<span class="chip g">feito</span>`;
    else if (p > 0) st = `<span class="chip w">em curso</span>`;
    else if (d.d < t) st = d.tipo === "opcional" ? `<span class="chip">não feito</span>` : `<span class="chip r">por fazer</span>`;
    else st = `<span class="chip ${d.tipo === "bike" ? "b" : d.tipo === "forca" ? "a" : ""}">${d.tipo === "opcional" ? "opcional" : "planeado"}</span>`;
    const sub = [d.foco, d.local, d.duracao].filter(Boolean).join(" · ");
    return `<div class="wk"><span class="dd">${dt.getDate()}<small>${DIAS[dt.getDay()]}</small></span>
      <button data-go="${d.d}"><span><b>${esc(d.titulo)}</b><br><span class="note">${esc(sub || d.nota || "")}</span></span></button>${st}</div>`;
  }).join("");
  const planned = S.plano.dias.filter((d) => d.tipo === "forca" || d.tipo === "bike");
  const done = planned.filter((d) => dayProgress(d) >= 1).length;
  m.innerHTML = `
    <section class="card"><div class="sec-h"><h3>${esc(S.plano.titulo)}</h3><span class="chip ${done === planned.length ? "g" : "a"}">${done}/${planned.length} sessões</span></div>
      ${S.plano.estado ? `<p class="note" style="margin:0 0 6px">${esc(S.plano.estado)}</p>` : ""}${rows}</section>
    <section class="card"><div class="sec-h"><h3>Regras da semana</h3></div><ul class="list">${S.plano.regras.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></section>
    <section class="card"><div class="sec-h"><h3>Zona 2</h3><span class="chip b">140-150 bpm</span></div><p class="note" style="margin:0 0 6px">${esc(S.plano.zona2)}</p><p class="note" style="margin:0">${esc(S.plano.fcRegra)}</p>${fcRuleNow()}</section>
    <section class="card"><div class="sec-h"><h3>Bandeiras</h3><span class="chip r">parar</span></div><p class="note" style="margin:0">${esc(S.plano.bandeiras)}</p></section>`;
  m.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => { S.sel = b.dataset.go; location.hash = "hoje"; }));
}
function fcRuleNow() {
  const g = (S.hist?.garmin || []).filter((r) => r.fcr != null); if (!g.length) return "";
  const last = g[g.length - 1];
  const ok = last.fcr < 72;
  return `<div class="hint ${ok ? "" : "w"}" style="margin-top:8px">FC de repouso (média 7 d) a ${fmtD(last.d)}: ${fmtN(last.fcr, 0)} bpm. ${ok ? "Ginásio como planeado." : "Zona 2 leve em casa em vez do ginásio."}</div>`;
}

// ----- Evolução
function viewEvo(m) {
  const tabs = [["corpo", "Corpo"], ["saude", "Saúde"], ["forma", "Forma"], ["cumpr", "Cumprimento"]];
  let html = `<div class="seg" role="tablist">${tabs.map(([id, l]) => `<button role="tab" data-evo="${id}" class="${S.evoTab === id ? "on" : ""}" aria-selected="${S.evoTab === id}">${l}</button>`).join("")}</div>`;
  html += ({ corpo: evoCorpo, saude: evoSaude, forma: evoForma, cumpr: evoCumpr })[S.evoTab]();
  m.innerHTML = html;
  m.querySelectorAll("[data-evo]").forEach((b) => b.addEventListener("click", () => { S.evoTab = b.dataset.evo; render(); }));
  const sel = $("#exSel", m); if (sel) sel.addEventListener("change", () => { S.exSel = sel.value; render(); });
}
function tile(label, v, unit, first, dec = 1, goodUp = true, since = "") {
  let d = "";
  if (first != null && v != null) {
    const diff = v - first, cls = Math.abs(diff) < 0.05 ? "flat" : (diff > 0) === goodUp ? "up" : "down";
    d = `<div class="d ${cls}">${diff > 0 ? "+" : ""}${fmtN(diff, dec)} ${unit} ${since}</div>`;
  }
  return `<div class="tile"><div class="eyebrow">${label}</div><div class="v">${fmtN(v, dec)} <small>${unit}</small></div>${d}</div>`;
}
function evoCorpo() {
  const b = S.hist.balanca; if (!b.length) return `<div class="card empty">Sem pesagens.</div>`;
  const f = b[0], l = b[b.length - 1], since = `desde ${fmtD(f.d)}`;
  return `<div class="tiles">${tile("Peso", l.peso, "kg", f.peso, 1, true, since)}${tile("Massa gorda", l.mg, "%", f.mg, 1, false, since)}${tile("Músculo esquelético", l.mme, "kg", f.mme, 1, true, since)}${tile("Gordura visceral", l.visc, "", f.visc, 0, false, since)}</div>
    <section class="card"><div class="sec-h"><h3>Peso</h3><span class="note">banda 74-77 kg</span></div>${lineChart({ series: [{ pts: col(b, "peso"), color: "var(--accent)", thin: true }, { pts: rolling(col(b, "peso"), 4), color: "var(--accent)", label: "média de 4 pesagens", area: true }], unit: "", dec: 1 })}</section>
    <section class="card"><div class="sec-h"><h3>Músculo esquelético</h3><span class="note">sinal fiável às 12-16 semanas</span></div>${lineChart({ series: [{ pts: col(b, "mme"), color: "var(--good)", area: true }], dec: 1 })}</section>
    <section class="card"><div class="sec-h"><h3>Massa gorda</h3><span class="note">sinal às 8-12 semanas</span></div>${lineChart({ series: [{ pts: col(b, "mg"), color: "var(--bike)", area: true }], unit: "%", dec: 1 })}</section>
    <p class="note">Balança Xiaomi, em jejum ao acordar. ${b.length} pesagens desde ${fmtD(f.d)}. Se a água corporal oscilar mais de 1,5 pp entre medições, a variação de músculo é ruído de hidratação.</p>`;
}
function evoSaude() {
  const g = S.hist.garmin, fcr = col(g, "fcr"), sono = col(g, "sono"), st = col(g, "stress"), ps = col(g, "passos");
  const last = (a) => a.length ? a[a.length - 1][1] : null;
  const avg = (a, n) => { const w = a.slice(-n); return w.length ? w.reduce((s, p) => s + p[1], 0) / w.length : null; };
  const sonoTxt = (h) => h == null ? "—" : `${Math.floor(h)}h${pad(Math.round((h % 1) * 60))}`;
  return `<div class="tiles">${tile("FC repouso (7 d)", last(fcr), "bpm", 67, 0, false, "vs. base 67")}
      <div class="tile"><div class="eyebrow">Sono (média 7 d)</div><div class="v">${sonoTxt(avg(sono, 7))}</div><div class="d flat">${sonoTxt(avg(sono, 28))} nas últimas 4 sem.</div></div>
      ${tile("Stress (média 7 d)", avg(st, 7), "", avg(st, 28), 0, false, "vs. 4 sem.")}
      ${tile("Passos (média 7 d)", avg(ps, 7), "", avg(ps, 28), 0, true, "vs. 4 sem.")}</div>
    <section class="card"><div class="sec-h"><h3>FC de repouso</h3><span class="note">média de 7 dias do Garmin</span></div>${lineChart({ series: [{ pts: fcr, color: "var(--bad)", area: true }], refs: [{ v: 67, label: "base 67" }, { v: 72, label: "regra 72" }], dec: 0 })}</section>
    <section class="card"><div class="sec-h"><h3>Sono</h3><span class="note">horas por noite</span></div>${lineChart({ series: [{ pts: sono, color: "var(--accent)", thin: true }, { pts: rolling(sono), color: "var(--accent)", label: "média 7 dias" }], dec: 1 })}</section>
    <section class="card"><div class="sec-h"><h3>Stress</h3></div>${lineChart({ series: [{ pts: st, color: "var(--warn)", thin: true }, { pts: rolling(st), color: "var(--warn)", label: "média 7 dias" }], dec: 0 })}</section>
    <section class="card"><div class="sec-h"><h3>Passos</h3></div>${lineChart({ series: [{ pts: ps, color: "var(--good)", thin: true }, { pts: rolling(ps), color: "var(--good)", label: "média 7 dias" }], dec: 0, zeroBase: true })}</section>
    <p class="note">Garmin fēnix 5. HRV e pontuação de sono não estão disponíveis na fonte.</p>`;
}
function evoForma() {
  const ls = loadSeries();
  const keys = Object.keys(ls).filter((k) => ls[k].length >= 1).sort((a, b) => (NOMES[a] || a).localeCompare(NOMES[b] || b, "pt"));
  if (!S.exSel || !ls[S.exSel]) S.exSel = ls.prensa ? "prensa" : keys[0];
  const pts = ls[S.exSel] || [];
  const prog = keys.map((k) => { const p = ls[k]; const a = p[0][1], z = p[p.length - 1][1], mx = Math.max(...p.map((q) => q[1])); return { k, a, z, mx, pct: a ? ((z - a) / a) * 100 : 0, n: p.length, d0: p[0][0] }; })
    .filter((r) => r.n >= 2).sort((x, y) => y.pct - x.pct);
  const bikes = S.hist.treinos.filter((t) => t.kind === "bike" && t.w && (t.min ?? 0) >= 25);
  const watts = bikes.map((t) => [t.d, t.w]);
  for (const l of Object.values(S.logs)) if (l.cardio?.w && (l.cardio.min ?? 0) >= 25 && !bikes.some((b) => b.d === l.d)) watts.push([l.d, l.cardio.w]);
  watts.sort((a, b) => a[0].localeCompare(b[0]));
  const eff = bikes.filter((t) => t.fc).map((t) => [t.d, t.w / t.fc]);
  const firstW = watts.slice(0, 5), lastW = watts.slice(-3);
  const mean = (a) => a.reduce((s, p) => s + p[1], 0) / (a.length || 1);
  return `<section class="card stack"><div class="sec-h"><h3>Cargas por exercício</h3><span class="note">kg máximos por sessão</span></div>
      <select id="exSel" aria-label="Exercício">${keys.map((k) => `<option value="${k}" ${k === S.exSel ? "selected" : ""}>${esc(NOMES[k] || k)}</option>`).join("")}</select>
      ${lineChart({ series: [{ pts, color: "var(--accent)", area: true }], unit: " kg", dec: 1 })}</section>
    <section class="card"><div class="sec-h"><h3>Quanto já subiste</h3><span class="note">primeira → última carga</span></div><div class="tbl-wrap"><table>
      <thead><tr><th>Exercício</th><th class="r">Início</th><th class="r">Agora</th><th class="r">Δ</th></tr></thead><tbody>
      ${prog.map((r) => `<tr><td>${esc(NOMES[r.k] || r.k)}<br><span class="note">desde ${fmtD(r.d0)}</span></td><td class="r num">${fmtN(r.a)}</td><td class="r num"><b>${fmtN(r.z)}</b></td><td class="r ${r.pct > 0 ? "up" : r.pct < 0 ? "down" : "flat"}"><b>${r.pct > 0 ? "+" : ""}${fmtN(r.pct, 0)}%</b></td></tr>`).join("")}
      </tbody></table></div></section>
    <div class="tiles">${tile("Potência Z2 (últ. 3)", mean(lastW), "W", mean(firstW), 0, true, "vs. primeiras 5")}${tile("Eficiência (últ. 3)", eff.length ? mean(eff.slice(-3)) : null, "W/bpm", eff.length ? mean(eff.slice(0, 5)) : null, 2, true, "vs. primeiras 5")}</div>
    <section class="card"><div class="sec-h"><h3>Ciclismo · potência média</h3><span class="note">sessões de 25 min ou mais</span></div>${lineChart({ series: [{ pts: watts, color: "var(--bike)", area: true }], unit: " W", dec: 0 })}</section>
    <section class="card"><div class="sec-h"><h3>Ciclismo · watts por batimento</h3><span class="note">mais é melhor</span></div>${lineChart({ series: [{ pts: eff, color: "var(--bike)" }], dec: 2 })}
      <p class="note">Mais watts com o mesmo coração é o sinal mais limpo de forma aeróbia. Entre 6 Set e 15 Nov as zonas estavam baixas de mais (FCmax 168 errada), por isso as sessões desse período foram mais leves.</p></section>`;
}
function weekBuckets() {
  const W = new Map();
  const get = (d) => { const k = weekStart(d); if (!W.has(k)) W.set(k, { k, feito: 0, falhou: 0, extra: 0, forca: 0, bike: 0, outro: 0, min: 0 }); return W.get(k); };
  for (const t of S.hist.treinos) {
    const w = get(t.d); w[t.status]++;
    if (t.status !== "falhou") { w[t.kind === "forca" ? "forca" : t.kind === "bike" ? "bike" : "outro"]++; w.min += t.min || 0; }
  }
  // semana atual a partir da app (se não houver ainda no histórico)
  const histDates = new Set(S.hist.treinos.map((t) => t.d));
  const t0 = today();
  for (const d of S.plano.dias) {
    if (histDates.has(d.d) || (d.tipo !== "forca" && d.tipo !== "bike" && d.tipo !== "opcional")) continue;
    const p = dayProgress(d);
    if (p < 1 && !(d.d < t0 && d.tipo !== "opcional")) continue;
    const w = get(d.d);
    if (p >= 1) { if (d.tipo === "opcional") w.extra++; else w.feito++; w[d.tipo === "forca" ? "forca" : "bike"]++; const l = logFor(d.d); w.min += l?.cardio?.min || 0; }
    else if (d.d < t0 && d.tipo !== "opcional") w.falhou++;
  }
  return [...W.values()].sort((a, b) => a.k.localeCompare(b.k));
}
const wkLbl = (k) => { const d = parseD(k); return `${d.getDate()}/${d.getMonth() + 1}`; };
function evoCumpr() {
  const wk = weekBuckets().slice(-12);
  const done4 = wk.filter((w) => w.k < weekStart(today())).slice(-4);
  const pctOf = (w) => (w.feito + w.falhou ? Math.round((w.feito / (w.feito + w.falhou)) * 100) : null);
  const tot = wk.reduce((a, w) => ({ f: a.f + w.feito, x: a.x + w.falhou, e: a.e + w.extra }), { f: 0, x: 0, e: 0 });
  const last4 = wk.slice(-4), l4f = last4.reduce((a, w) => a + w.feito, 0), l4x = last4.reduce((a, w) => a + w.falhou, 0);
  const cur = weekStart(today());
  let streak = 0; for (let i = wk.length - 1; i >= 0; i--) { const w = wk[i]; const s = w.forca + w.bike; if (s >= 3) streak++; else if (w.k >= cur) continue; else break; }
  const logged = Object.values(S.logs).filter((l) => Object.values(l.ex || {}).some((e) => setsDone(e) > 0));
  const vol = logged.map((l) => [l.d, Object.values(l.ex).reduce((a, e) => a + (e.sets || []).reduce((s, x) => s + (x.kg || 0) * (x.reps || 0), 0), 0)]).filter((p) => p[1] > 0).sort((a, b) => a[0].localeCompare(b[0]));
  const rpeAll = logged.flatMap((l) => Object.values(l.ex).flatMap((e) => (e.sets || []).map((s) => s.rpe).filter(Boolean)));
  return `<div class="tiles">
      <div class="tile"><div class="eyebrow">Cumprimento (4 sem.)</div><div class="v">${l4f + l4x ? Math.round((l4f / (l4f + l4x)) * 100) : "—"}<small>%</small></div><div class="d flat">${l4f} de ${l4f + l4x} sessões planeadas</div></div>
      <div class="tile"><div class="eyebrow">Semanas seguidas com 3+</div><div class="v">${streak}</div><div class="d flat">sessões de força ou bicicleta</div></div>
      <div class="tile"><div class="eyebrow">Planeadas feitas (12 sem.)</div><div class="v">${tot.f}<small>/${tot.f + tot.x}</small></div><div class="d flat">+${tot.e} extra</div></div>
      <div class="tile"><div class="eyebrow">Minutos por semana</div><div class="v">${fmtN(done4.reduce((a, w) => a + w.min, 0) / Math.max(1, done4.length), 0)}</div><div class="d flat">média das últimas 4 semanas fechadas</div></div></div>
    <section class="card"><div class="sec-h"><h3>Cumprimento por semana</h3><span class="note">planeadas feitas</span></div>
      ${barChart({ bars: wk.map((w) => { const p = pctOf(w); return { x: wkLbl(w.k), v: p ?? 0, empty: p == null, color: p == null ? "var(--line)" : p >= 80 ? "var(--good)" : p >= 50 ? "var(--warn)" : "var(--bad)", lbl: p == null ? "" : p + "%" }; }), max: 100 })}</section>
    <section class="card"><div class="sec-h"><h3>Sessões por semana</h3></div>
      ${barChart({ bars: wk.map((w) => ({ x: wkLbl(w.k), stack: [{ v: w.forca, color: "var(--accent)" }, { v: w.bike, color: "var(--bike)" }, { v: w.outro, color: "var(--ink-2)" }] })) })}
      <div class="legend"><span><i style="background:var(--accent)"></i>força</span><span><i style="background:var(--bike)"></i>bicicleta</span><span><i style="background:var(--ink-2)"></i>outro</span></div></section>
    <section class="card"><div class="sec-h"><h3>Volume por sessão</h3><span class="note">kg × reps, registado na app</span></div>
      ${vol.length ? lineChart({ series: [{ pts: vol, color: "var(--accent)", area: true }], dec: 0 }) : `<p class="note">Aparece assim que registares a primeira sessão com kg e reps.</p>`}
      ${rpeAll.length ? `<p class="note">RPE médio registado: <b>${fmtN(rpeAll.reduce((a, b) => a + b, 0) / rpeAll.length, 1)}</b> em ${rpeAll.length} séries · ${rpeAll.filter((r) => r >= 10).length} à falha.</p>` : ""}</section>
    <p class="note">Semanas de domingo a sábado. Histórico do Garmin até ${fmtD(S.hist.treinos[S.hist.treinos.length - 1]?.d || today())}; a semana atual conta com o que registas aqui.</p>`;
}

// ----- Ajustes / sincronização
function viewAjustes(m) {
  const c = S.cfg, n = Object.keys(S.logs).length;
  m.innerHTML = `
    <section class="card stack"><div class="sec-h"><h3>Sincronizar com o GitHub</h3><span class="chip ${c.token ? "g" : ""}">${c.token ? "ligado" : "desligado"}</span></div>
      <p class="note" style="margin:0">Os registos ficam sempre neste telemóvel. Com um token, são também gravados em <b>${esc(c.path)}</b> no repositório, para a revisão de domingo os ler e para não se perderem se mudares de telemóvel.</p>
      <label><span class="lbl">Token do GitHub (fine-grained, só este repositório, Contents: read and write)</span><input class="input" id="tok" type="password" autocomplete="off" value="${esc(c.token)}" placeholder="github_pat_…"></label>
      <label><span class="lbl">Repositório</span><input class="input" id="repo" value="${esc(c.owner + "/" + c.repo)}"></label>
      <button class="btn" id="saveCfg">Guardar e sincronizar</button>
      <a class="link" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Criar token no GitHub →</a></section>
    <section class="card stack"><div class="sec-h"><h3>Os teus registos</h3><span class="chip">${n} dias</span></div>
      <button class="btn sec" id="exp">Copiar registos (JSON)</button>
      <button class="btn sec" id="reload">Recarregar plano e histórico</button></section>
    <section class="card"><div class="sec-h"><h3>Instalar no iPhone</h3></div><ol class="steps"><li>Abre esta página no Safari.</li><li>Toca em Partilhar (o quadrado com a seta).</li><li>Escolhe "Adicionar ao ecrã principal".</li></ol></section>
    <p class="note">Plano: semana de ${fmtD(S.plano.semana)}. Histórico importado do vault: ${S.hist.balanca.length} pesagens, ${S.hist.garmin.length} dias Garmin, ${S.hist.treinos.length} sessões.</p>`;
  $("#saveCfg").addEventListener("click", () => {
    const [owner, repo] = $("#repo").value.trim().split("/");
    S.cfg.token = $("#tok").value.trim(); if (owner && repo) Object.assign(S.cfg, { owner, repo });
    save(LS_CFG, S.cfg); render(); doSync(true);
  });
  $("#exp").addEventListener("click", async () => {
    const txt = JSON.stringify(S.logs, null, 2);
    try { await navigator.clipboard.writeText(txt); toast("Registos copiados."); } catch { toast("Não foi possível copiar."); }
  });
  $("#reload").addEventListener("click", async () => { await loadData(true); toast("Plano e histórico atualizados."); });
}

const b64enc = (s) => btoa(unescape(encodeURIComponent(s)));
const b64dec = (s) => decodeURIComponent(escape(atob(s.replace(/\n/g, ""))));
let syncT, syncing = false;
function scheduleSync() { if (!S.cfg.token) return; setSync("wait", "Por sincronizar"); clearTimeout(syncT); syncT = setTimeout(() => doSync(false), 2500); }
function setSync(state, msg) { S.sync = { state, msg }; renderSync(); }
async function doSync(verbose) {
  if (!S.cfg.token) { setSync("off", "Só neste telemóvel"); return; }
  if (syncing) { scheduleSync(); return; }
  syncing = true; setSync("wait", "A sincronizar…");
  const { owner, repo, path, branch } = S.cfg;
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
  const H = { Authorization: `Bearer ${S.cfg.token}`, Accept: "application/vnd.github+json" };
  try {
    let sha = null, remote = {};
    const r = await fetch(`${url}?ref=${branch}&t=${Date.now()}`, { headers: H, cache: "no-store" });
    if (r.ok) { const j = await r.json(); sha = j.sha; try { remote = JSON.parse(b64dec(j.content)).registos || {}; } catch {} }
    else if (r.status !== 404) throw new Error(r.status === 401 ? "Token inválido" : `GitHub ${r.status}`);
    // juntar: o mais recente ganha
    const merged = { ...remote };
    for (const [d, l] of Object.entries(S.logs)) if (!merged[d] || (l.updatedAt || "") >= (merged[d].updatedAt || "")) merged[d] = l;
    const changedLocal = JSON.stringify(merged) !== JSON.stringify(S.logs);
    const changedRemote = JSON.stringify(merged) !== JSON.stringify(remote);
    S.logs = merged; save(LS_LOGS, S.logs);
    if (changedRemote) {
      const body = { message: `registos: ${new Date().toISOString().slice(0, 16).replace("T", " ")}`, branch,
        content: b64enc(JSON.stringify({ atualizado: new Date().toISOString(), registos: merged }, null, 1)) };
      if (sha) body.sha = sha;
      const p = await fetch(url, { method: "PUT", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (p.status === 409 || p.status === 422) { syncing = false; return doSync(verbose); }
      if (!p.ok) throw new Error(p.status === 403 || p.status === 404 ? "Sem permissão de escrita" : `GitHub ${p.status}`);
    }
    setSync("ok", "Sincronizado " + new Date().toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" }));
    if (verbose) toast("Sincronizado com o GitHub.");
    if (changedLocal && !(document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) render();
  } catch (e) {
    setSync("err", e.message || "Sem ligação"); if (verbose) toast("Falhou: " + (e.message || "sem ligação"));
  } finally { syncing = false; }
}

// ---------- arranque
async function loadData(force) {
  const opt = force ? { cache: "reload" } : {};
  const [p, h] = await Promise.all([fetch("data/plano.json", opt).then((r) => r.json()), fetch("data/historico.json", opt).then((r) => r.json())]);
  S.plano = p; S.hist = h; render();
}
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });
let rz; window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => route() === "evolucao" && render(), 200); });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") doSync(false); });
try { navigator.storage?.persist?.(); } catch {}
render();
loadData().catch(() => { $("#main").innerHTML = `<div class="card empty">Não consegui carregar o plano. Verifica a ligação e volta a abrir.</div>`; });
doSync(false);
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
})();

// Generates src/theme.css: every Tailwind color family the app uses becomes a
// CSS variable, with one set of values per theme.
const path = require('path').resolve(process.argv[2] || '.');
const tw = require(path + '/node_modules/tailwindcss/colors');
const STEPS = ['50','100','200','300','400','500','600','700','800','900','950'];
const hex = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const mix = (a, b, k) => { const x = hex(a), y = hex(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join(''); };
const ch = h => hex(h).join(' ');

const graphite = { 50:'#f8f9f8',100:'#f1f3f2',200:'#e3e6e5',300:'#cdd2d0',400:'#9aa19f',500:'#6f7775',600:'#525a58',700:'#3b4241',800:'#252b2a',900:'#171c1b',950:'#0e1211' };
const SEMANTIC = ['teal','amber','emerald','red','rose','sky','violet','orange','blue'];

// PFM: deep navy ground, signal yellow accent (from the PFM report palette).
const NAVY = '#08111f';
const pfmSlate = { 50:'#08111f',100:'#13223a',200:'#1c2e4b',300:'#2b4163',400:'#4c6386',500:'#8a9cb6',600:'#aab8cb',700:'#cad4e0',800:'#e1e7ee',900:'#f2f4f7',950:'#ffffff' };
const GOLD = '#fed302';
const pfmGold = { 50: mix(NAVY, GOLD, .08), 100: mix(NAVY, GOLD, .14), 200: mix(NAVY, GOLD, .26), 300:'#b0880f', 400:'#d9b13a', 500:'#f0c51a', 600:GOLD, 700:GOLD, 800:GOLD, 900:'#ffe25a', 950:'#fff3b0' };
const mirror = s => STEPS[STEPS.length - 1 - STEPS.indexOf(s)];
const darkFamily = fam => Object.fromEntries(STEPS.map(s => {
  const m = mirror(s), base = tw[fam][m];
  const k = { '950': .45, '900': .35, '800': .2 }[m] ?? 0;
  return [s, mix(base, NAVY, k)];
}));

const block = (sel, fams, white) => `${sel} {\n` + Object.entries(fams).map(([f, r]) => STEPS.map(s => `  --c-${f}-${s}: ${ch(r[s])};`).join('\n')).join('\n') + `\n  --c-white: ${ch(white)};\n}\n`;
const def = { slate: graphite, ...Object.fromEntries(SEMANTIC.map(f => [f, tw[f]])) };
// PFM campaign: the app stays light; the accent becomes PFM's blue-slate.
const pfmBlue = { 50:'#f0f4f7',100:'#dce5ec',200:'#bccbd8',300:'#8fa8bc',400:'#6a879f',500:'#4d6a82',600:'#3a5469',700:'#324a5d',800:'#2a3e4e',900:'#1f2f3c',950:'#131e27' };
const pfmLight = { teal: pfmBlue };
// Chart panels (.chart-stage) are the one dark, fully branded moment: navy
// ground, signal-yellow accent, mirrored semantic colors.
const pfmStage = { slate: pfmSlate, teal: pfmGold, ...Object.fromEntries(SEMANTIC.filter(f => f !== 'teal').map(f => [f, darkFamily(f)])) };
const partial = (sel, fams) => `${sel} {\n` + Object.entries(fams).map(([f, r]) => STEPS.map(s => `  --c-${f}-${s}: ${ch(r[s])};`).join('\n')).join('\n') + `\n}\n`;
process.stdout.write('/* Generated: color tokens per theme. Regenerate with: node scripts/gen-theme.cjs . > src/theme.css */\n'
  + block(':root', def, '#ffffff')
  + partial(':root[data-theme="pfm"]', pfmLight)
  + block(':root[data-theme="pfm"] .chart-stage', pfmStage, '#0f1c31'));

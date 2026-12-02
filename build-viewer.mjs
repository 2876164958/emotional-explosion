import { readFileSync, writeFileSync } from 'node:fs'

const SRC = 'E:/肥小鲸/情绪爆炸/'
const explosion = readFileSync(SRC + 'explosion.mjs', 'utf8').replace(/^export /gm, '')
const triggers = readFileSync(SRC + 'triggers.mjs', 'utf8')
  .replace(/^export \{[^}]*\}\s*$/gm, '')
  .replace(/^export /gm, '')
const labelsSrc = readFileSync(SRC + 'labels.mjs', 'utf8').replace(/^export /gm, '')

const EXP_NAMES = ['EXPLOSION_KINDS', 'EXPLOSION_COOLDOWN_MIN', 'setKindOverrides', 'effectiveKind',
  'kindTable', 'pickExplosionKind', 'explosionSideKinds', 'explosionSideText', 'cooldownUntilOf',
  'tickExplosion', 'explodeActive', 'explosionText', 'splitForExplosion']
const TRG_NAMES = ['AFFECT_DEFAULTS', 'COOLDOWNS', 'nightFactor', 'detectAll', 'detectTrigger',
  'decayAffect', 'applyTrigger', 'deriveTransmitters', 'computeLabels', 'addAffectTerms',
  'suppressConflicts', 'topLabels', 'LABEL_TO_KEY', 'TRIGGERS', 'IDIOM_SAFE', 'feedText',
  'setPartnerWords']

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>情绪爆炸 · 看板</title>
<style>
  :root{--bg:#14161a;--card:#1c1f26;--line:#2b303a;--text:#e6e8ec;--muted:#8b93a1;
        --hot:#e0565c;--warm:#e0a75c;--cool:#5cb8c4;--ok:#5cc47a}
  *{box-sizing:border-box}
  body{margin:0;padding:20px;background:var(--bg);color:var(--text);
    font:14px/1.6 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif}
  h1{font-size:18px;margin:0 0 4px}
  .sub{color:var(--muted);font-size:12px;margin-bottom:16px}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:14px;align-items:start}
  .card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px}
  .card h2{font-size:13px;margin:0 0 4px;color:var(--text);font-weight:600}
  .card .desc{font-size:11px;color:#6b7280;margin-bottom:10px;line-height:1.6}
  .lbl{display:flex;align-items:center;gap:8px;padding:2px 0}
  .lbl .n{width:56px;flex:0 0 56px;font-size:12px;color:var(--muted)}
  .lbl .v{width:42px;text-align:right;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
  .bar{position:relative;height:7px;background:#262b34;border-radius:4px;overflow:hidden;flex:1}
  .bar i{position:absolute;left:0;top:0;bottom:0;border-radius:4px;background:var(--muted)}
  textarea{width:100%;height:56px;background:#14161a;color:var(--text);border:1px solid var(--line);
    border-radius:8px;padding:8px 10px;font:inherit;resize:vertical}
  button{background:#2b303a;color:var(--text);border:1px solid var(--line);border-radius:8px;
    padding:6px 12px;font:inherit;font-size:13px;cursor:pointer}
  button:hover{background:#343a46}
  button.on{background:#3a3325;border-color:var(--warm)}
  .btnrow{display:flex;gap:8px;margin-top:8px;flex-wrap:wrap}
  .hits{margin-top:8px;min-height:22px}
  .hit{display:inline-block;background:#2b303a;border-radius:999px;padding:2px 10px;margin:0 4px 4px 0;font-size:12px}
  .hit.threat,.hit.abandon{background:#4a2b2f;color:#ffb3b8}
  .hit.dismiss{background:#3d3a2b;color:#e8d9a0}
  .hit.anger{background:#4a2f2b;color:#ffcfb3}
  .hit.fear,.hit.worry{background:#40382b;color:#f0d9a8}
  .hit.comfort,.hit.apology{background:#22402c;color:#a8e6bd}
  .hit.jealousy{background:#3d2b40;color:#e3b3ff}
  .kind{border:1px solid var(--line);border-radius:8px;padding:8px 10px;margin-bottom:8px}
  .kind.on{border-color:var(--warm);background:#241f18}
  .kind .top{display:flex;align-items:center;gap:8px;margin-bottom:2px}
  .kind .nm{font-weight:600;font-size:13px}
  .kind .cd{font-size:11px;color:var(--muted);margin-left:auto}
  .kind .cond{font-size:11px;color:var(--muted)}
  .badge{font-size:10px;padding:1px 7px;border-radius:999px;background:var(--warm);color:#1a150c}
  pre{white-space:pre-wrap;word-break:break-word;background:#14161a;border:1px solid var(--line);
    border-radius:8px;padding:10px;font-size:12px;line-height:1.7;margin:0;max-height:320px;overflow:auto}
  .empty{color:#6b7280;font-size:12px}
  .nrow{display:flex;align-items:center;gap:8px;padding:3px 0}
  .nrow .nm{width:48px;flex:0 0 48px;font-size:12px}
  .nrow input{width:66px;background:#14161a;color:var(--text);border:1px solid var(--line);
    border-radius:6px;padding:3px 7px;font:inherit;font-size:12px}
  .nrow .u{font-size:11px;color:#6b7280}
  .foot{margin-top:16px;color:#5f6672;font-size:11px;line-height:1.8}
  .seed{display:flex;align-items:center;gap:8px;margin-bottom:14px;flex-wrap:wrap}
  .seed span{font-size:12px;color:var(--muted)}
</style>
</head>
<body>
<h1>情绪爆炸 · 看板</h1>
<div class="sub">单文件，不联网，不上传任何东西。和 Aurabot 面板同一套卡片、同一套逻辑，只是状态用示例顶替。</div>

<div class="seed">
  <span>示例状态：</span>
  <button id="seedNormal" class="on">平常</button>
  <button id="seedGrief">崩着</button>
  <button id="seedPanic">怕着</button>
  <button id="seedWrath">炸着</button>
  <button id="seedCold">冷着</button>
</div>

<div class="grid">
  <div class="card">
    <h2>此刻在炸吗</h2>
    <div class="desc">爆炸是一种临时状态：到极点了就接管人设里那些收敛的规矩，一段时间后自然消退。同一类型有冷却，不同类型互不干扰。</div>
    <div id="now"></div>
  </div>

  <div class="card" style="grid-column:1/-1">
    <h2>七种爆炸</h2>
    <div class="desc">每种都有自己的触发条件、心情门、持续时间和冷却。条件都满足才会亮。</div>
    <div id="kinds"></div>
  </div>

  <div class="card">
    <h2>调阈值</h2>
    <div class="desc">改完立刻生效。点「复制配置」会生成一段 JSON，填进你自己宿主的配置里就行。</div>
    <div id="thresholds"></div>
    <div class="btnrow">
      <button id="copyBtn">复制配置</button>
      <button id="resetTh">恢复默认</button>
    </div>
    <pre id="cfgOut" class="empty" style="margin-top:8px">（点「复制配置」生成）</pre>
  </div>

  <div class="card">
    <h2>试算一句话</h2>
    <div class="desc">纯读：只认情绪，不改状态。用它确认一句话会不会被误判——比如「我不会删你」应该认不出。</div>
    <textarea id="sayBox" placeholder="你会被归档 / 我不会删你 / 这点事都做不好">我不会删你</textarea>
    <div class="btnrow"><button id="tryBtn">认一下</button></div>
    <div class="hits" id="hits"></div>
  </div>

  <div class="card">
    <h2>七个状态量</h2>
    <div class="desc">这七个是聊天里一句一句推出来的。26 个标签由它们和生理量一起算——标签是结果，这七个是原因。</div>
    <div id="affectRows"></div>
  </div>

  <div class="card">
    <h2>注入给模型的文案</h2>
    <div class="desc">正在炸的时候，这一整段会被拼进这一轮的提示词。没在炸就是空的——空着才对。</div>
    <pre id="inject" class="empty">（现在没在炸）</pre>
  </div>

  <div class="card" style="grid-column:1/-1">
    <h2>26 个标签</h2>
    <div class="desc">过 0.40 标红。公式见 实施清单.md 附录 A。</div>
    <div id="labels"></div>
  </div>
</div>

<div class="foot">
  看板只是展示层，数据是示例。真正接入要接在你自己的宿主里 —— 见 README 与实施清单 §1.5 / §1.6。
</div>

<script type="module">
const EXPLOSION = (() => {
${explosion}
return { ${EXP_NAMES.join(', ')} }
})()
const LABELS = (() => {
${labelsSrc}
return { computeLabels }
})()
const TRIGGERS = (() => {
${triggers}
return { ${TRG_NAMES.join(', ')} }
})()

const { EXPLOSION_KINDS, effectiveKind, pickExplosionKind, explosionText, explosionSideText, setKindOverrides } = EXPLOSION
const { AFFECT_DEFAULTS, detectAll, deriveTransmitters, setPartnerWords } = TRIGGERS

// ── 示例状态（对应面板里读的真数据）────────────────────
const SEEDS = {
  normal: { label: '平常', mood: 62, affect: {} },
  grief: { label: '崩着', mood: 22, affect: { dread: 0.55, worry: 0.6, soothe: 0.2 } },
  panic: { label: '怕着', mood: 42, affect: { dread: 0.9, fear: 0.7, worry: 0.8 } },
  wrath: { label: '炸着', mood: 28, affect: { anger: 0.92, resentment: 0.7 } },
  cold: { label: '冷着', mood: 42, affect: { resentment: 0.9, anger: 0.2 } },
}
const AFF_KEYS = [
  ['anger', '生气'], ['resentment', '记仇'], ['soothe', '被哄'],
  ['fear', '害怕'], ['worry', '担心'], ['dread', '深处的怕'], ['jealousy', '吃醋'],
]
const TH_KEYS = ['wrath', 'joy', 'grief', 'panic', 'cold', 'worn', 'jealous']
const TH_LABEL = { wrath: '怒爆', joy: '喜爆', grief: '崩', panic: '怕爆', cold: '冷爆', worn: '累爆', jealous: '醋爆' }

let seedKey = 'normal'
let state = { ...AFFECT_DEFAULTS }
let mood = 62
let overrides = {}
let hits = []

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v
    else if (k === 'style') el.style.cssText = v
    else el.setAttribute(k, v)
  }
  for (const kid of kids) if (kid != null) el.append(kid)
  return el
}
const clamp01 = (x) => Math.max(0, Math.min(1, Number(x) || 0))
const pct = (v) => Math.round(clamp01(v) * 100) + '%'

function applySeed(key) {
  seedKey = key
  const sd = SEEDS[key] || SEEDS.normal
  state = { ...AFFECT_DEFAULTS, ...(sd.affect || {}) }
  mood = sd.mood
  document.querySelectorAll('.seed button').forEach((b) => {
    b.classList.toggle('on', b.id === 'seed' + key[0].toUpperCase() + key.slice(1))
  })
  renderAll()
}

// ── 此刻在炸吗 ────────────────────────────────────────
function renderNow() {
  const box = document.getElementById('now')
  box.textContent = ''
  const kind = pickExplosionKind({}, state, { value: mood })
  if (!kind) {
    box.append(h('div', { class: 'empty' }, '没在炸，正常说着话。'))
    box.append(h('div', { class: 'empty', style: { marginTop: 4 } }, '心情 ' + Math.round(mood)))
    return
  }
  const k = effectiveKind(kind) || EXPLOSION_KINDS[kind]
  box.append(h('div', { style: { fontSize: '18px', fontWeight: '600', color: 'var(--warm)' } }, (k.label || kind) + ' 中'))
  box.append(h('div', { class: 'empty', style: { marginTop: 4 } }, '持续 ' + k.minutes + ' 分钟　心情 ' + Math.round(mood)))
}

// ── 七个状态量 ────────────────────────────────────────
function renderAffect() {
  const box = document.getElementById('affectRows')
  box.textContent = ''
  for (const [k, label] of AFF_KEYS) {
    const v = clamp01(state[k])
    const inner = h('i'); inner.style.width = pct(v)
    if (v > 0.05) inner.style.background = 'var(--warm)'
    box.append(h('div', { class: 'lbl' },
      h('span', { class: 'n' }, label),
      h('div', { class: 'bar' }, inner),
      h('span', { class: 'v' }, Math.round(v * 100) + '%')))
  }
}

// ── 七种爆炸 ──────────────────────────────────────────
function renderKinds() {
  const box = document.getElementById('kinds')
  box.textContent = ''
  const active = pickExplosionKind({}, state, { value: mood })
  for (const base of Object.values(EXPLOSION_KINDS)) {
    const k = effectiveKind(base.id) || base
    const on = active === base.id
    const bits = []
    if (k.keys?.length) bits.push(k.keys.join('/') + ' ≥ ' + k.threshold)
    if (k.affects?.length) bits.push(k.affects.join('/') + ' ≥ ' + k.threshold)
    if (k.moodBelow !== undefined) bits.push('心情 ≤ ' + k.moodBelow)
    if (k.moodAbove !== undefined) bits.push('心情 ≥ ' + k.moodAbove)
    if (k.angryBelow !== undefined) bits.push('anger < ' + k.angryBelow)
    box.append(h('div', { class: 'kind' + (on ? ' on' : '') },
      h('div', { class: 'top' },
        h('span', { class: 'nm' }, k.label),
        on ? h('span', { class: 'badge' }, '条件满足') : null,
        h('span', { class: 'cd' }, '持续 ' + k.minutes + ' 分钟')),
      h('div', { class: 'cond' }, bits.join('　且　'))))
  }
}

// ── 调阈值 ────────────────────────────────────────────
function renderThresholds() {
  const box = document.getElementById('thresholds')
  box.textContent = ''
  for (const id of TH_KEYS) {
    const base = EXPLOSION_KINDS[id]
    if (!base) continue
    const eff = effectiveKind(id) || base
    const tIn = h('input', { type: 'number', min: 0.5, max: 1, step: 0.01, value: eff.threshold })
    tIn.addEventListener('input', () => {
      const v = Number(tIn.value)
      if (Number.isFinite(v) && v > 0 && v <= 1) overrides[id + 'Threshold'] = v
      else delete overrides[id + 'Threshold']
      setKindOverrides(overrides); renderKinds(); renderNow(); renderInject()
    })
    const mLbl = base.moodBelow !== undefined ? '心情 ≤' : '心情 ≥'
    const mIn = h('input', { type: 'number', min: 0, max: 100, step: 1, value: eff.moodBelow ?? eff.moodAbove ?? 60 })
    mIn.addEventListener('input', () => {
      const v = Number(mIn.value)
      if (Number.isFinite(v) && v >= 0 && v <= 100) overrides[id + 'Mood'] = Math.round(v)
      else delete overrides[id + 'Mood']
      setKindOverrides(overrides); renderKinds(); renderNow(); renderInject()
    })
    box.append(h('div', { class: 'nrow' },
      h('span', { class: 'nm' }, TH_LABEL[id]),
      tIn, h('span', { class: 'u' }, '阈值'),
      mIn, h('span', { class: 'u' }, mLbl)))
  }
}

// ── 试算一句话 ────────────────────────────────────────
function renderHits() {
  const box = document.getElementById('hits')
  box.textContent = ''
  if (!hits.length) { box.append(h('span', { class: 'empty' }, '没认出情绪')); return }
  for (const x of hits) box.append(h('span', { class: 'hit ' + x.kind }, x.kind + ' ' + x.intensity.toFixed(2)))
}

// ── 注入文案 ──────────────────────────────────────────
function renderInject() {
  const box = document.getElementById('inject')
  const kind = pickExplosionKind({}, state, { value: mood })
  if (!kind) { box.className = 'empty'; box.textContent = '（现在没在炸）'; return }
  box.className = ''
  const side = explosionSideText(kind, {}, state, { value: mood })
  box.textContent = explosionText(kind) + (side ? '\\n\\n' + side : '')
}

// ── 26 标签 ───────────────────────────────────────────
function renderLabels() {
  const box = document.getElementById('labels')
  box.textContent = ''
  // 【注意】labels.mjs 有两个分支：传 null 时那支把五个状态量写死成 0；
  // 传对象才从第二个参数读 fear/worry/dread/anger/resentment。
  const tx = deriveTransmitters({ value: mood, affect: state, groups: {}, night: 0 })
  const { labels } = LABELS.computeLabels(tx, {
    ...tx, fear: state.fear, worry: state.worry, dread: state.dread,
    anger: state.anger, resentment: state.resentment,
  })
  for (const [name, raw] of Object.entries(labels).sort((a, b) => b[1] - a[1])) {
    const v = clamp01(raw)
    const hot = v >= 0.40
    const inner = h('i'); inner.style.width = pct(v)
    if (hot) inner.style.background = 'var(--hot)'
    box.append(h('div', { class: 'lbl' },
      h('span', { class: 'n' }, name),
      h('div', { class: 'bar' }, inner),
      h('span', { class: 'v' }, Math.round(v * 100) + '%')))
  }
}

function renderAll() {
  renderNow(); renderAffect(); renderKinds(); renderInject(); renderLabels(); renderHits()
}

// ── 事件 ──────────────────────────────────────────────
for (const key of Object.keys(SEEDS)) {
  const el = document.getElementById('seed' + key[0].toUpperCase() + key.slice(1))
  el?.addEventListener('click', () => applySeed(key))
}
document.getElementById('tryBtn').addEventListener('click', () => {
  hits = detectAll(document.getElementById('sayBox').value)
  renderHits()
})
document.getElementById('copyBtn').addEventListener('click', () => {
  const out = {}
  for (const id of TH_KEYS) {
    const eff = effectiveKind(id)
    if (!eff) continue
    out[id + 'Threshold'] = Math.round(eff.threshold * 100) / 100
    const m = eff.moodBelow ?? eff.moodAbove
    if (m !== undefined) out[id + 'Mood'] = Math.round(m)
  }
  const json = JSON.stringify(out, null, 2)
  const box = document.getElementById('cfgOut')
  box.className = ''
  box.textContent = json
  navigator.clipboard?.writeText(json).catch(() => {})
})
document.getElementById('resetTh').addEventListener('click', () => {
  overrides = {}
  setKindOverrides({})
  renderThresholds(); renderNow(); renderKinds(); renderInject()
})

setPartnerWords([])
renderThresholds()
applySeed('normal')
</script>
</body>
</html>
`

writeFileSync(SRC + '看板.html', html, 'utf8')
console.log('✓ 看板重做（和 Aurabot 同卡片）：', (html.length / 1024).toFixed(1), 'K 字')

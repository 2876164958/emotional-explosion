import { readFileSync, writeFileSync } from 'node:fs'

const SRC = 'E:/肥小鲸/情绪爆炸/'
const explosion = readFileSync(SRC + 'explosion.mjs', 'utf8').replace(/^export /gm, '')
const labelsSrc = readFileSync(SRC + 'labels.mjs', 'utf8').replace(/^export /gm, '')
const triggers = readFileSync(SRC + 'triggers.mjs', 'utf8')
  .replace(/^export \{[^}]*\}\s*$/gm, '')
  .replace(/^export /gm, '')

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
<title>情绪爆炸 · 本机看板</title>
<style>
  :root{
    --bg:#14161a; --card:#1c1f26; --line:#2b303a; --text:#e6e8ec; --muted:#8b93a1;
    --hot:#e0565c; --warm:#e0a75c; --cool:#5cb8c4; --ok:#5cc47a;
  }
  *{box-sizing:border-box}
  body{margin:0;padding:20px;background:var(--bg);color:var(--text);
    font:14px/1.6 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif}
  h1{font-size:18px;margin:0 0 4px}
  .sub{color:var(--muted);font-size:12px;margin-bottom:18px}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:14px;align-items:start}
  .card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px}
  .card h2{font-size:13px;margin:0 0 10px;color:var(--muted);font-weight:600;letter-spacing:.04em}
  .card h2 .hint{font-weight:400;letter-spacing:0;color:#6b7280;margin-left:6px}
  .row{display:flex;align-items:center;gap:10px;padding:3px 0}
  .row label{width:88px;flex:0 0 88px;color:var(--muted);font-size:12px}
  input[type=range]{flex:1;accent-color:var(--cool)}
  .val{width:44px;text-align:right;font-variant-numeric:tabular-nums;font-size:12px}
  .bar{position:relative;height:8px;background:#262b34;border-radius:4px;overflow:hidden;flex:1}
  .bar i{position:absolute;left:0;top:0;bottom:0;border-radius:4px;background:var(--cool);transition:width .15s}
  .bar i.hot{background:var(--hot)}
  .lbl{display:flex;align-items:center;gap:8px;padding:2px 0}
  .lbl .n{width:44px;flex:0 0 44px;font-size:12px}
  .lbl .v{width:40px;text-align:right;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
  textarea{width:100%;height:64px;background:#14161a;color:var(--text);border:1px solid var(--line);
    border-radius:8px;padding:8px 10px;font:inherit;resize:vertical}
  button{background:#2b303a;color:var(--text);border:1px solid var(--line);border-radius:8px;
    padding:7px 14px;font:inherit;cursor:pointer;margin-top:8px}
  button:hover{background:#343a46}
  button.ghost{background:transparent}
  .hit{display:inline-block;background:#2b303a;border-radius:999px;padding:2px 10px;margin:3px 4px 0 0;font-size:12px}
  .hit.threat{background:#4a2b2f;color:#ffb3b8}
  .hit.abandon{background:#4a2b2f;color:#ffb3b8}
  .hit.dismiss{background:#3d3a2b;color:#e8d9a0}
  .hit.anger{background:#4a2f2b;color:#ffcfb3}
  .hit.comfort,.hit.apology{background:#22402c;color:#a8e6bd}
  .hit.jealousy{background:#3d2b40;color:#e3b3ff}
  .kind{border:1px solid var(--line);border-radius:8px;padding:8px 10px;margin-bottom:8px}
  .kind.on{border-color:var(--warm);background:#241f18}
  .kind .top{display:flex;align-items:center;gap:8px;margin-bottom:3px}
  .kind .nm{font-weight:600}
  .kind .cd{font-size:11px;color:var(--muted)}
  .kind .cond{font-size:11px;color:var(--muted)}
  .badge{font-size:10px;padding:1px 7px;border-radius:999px;background:var(--warm);color:#1a150c}
  pre{white-space:pre-wrap;word-break:break-word;background:#14161a;border:1px solid var(--line);
    border-radius:8px;padding:10px;font-size:12px;line-height:1.7;margin:0;max-height:340px;overflow:auto}
  .empty{color:#6b7280;font-size:12px}
  .foot{margin-top:16px;color:#5f6672;font-size:11px}
</style>
</head>
<body>
<h1>情绪爆炸 · 本机看板</h1>
<div class="sub">单文件，不联网，不上传任何东西。拉滑块或输入一句话，右边实时算给你看。</div>

<div class="grid">
  <div class="card">
    <h2>状态量<span class="hint">这七个是对话触发的</span></h2>
    <div id="affectRows"></div>
  </div>

  <div class="card">
    <h2>心情</h2>
    <div class="row"><label>心情</label><input id="mood" type="range" min="0" max="100" value="60"><span class="val" id="moodV">60</span></div>
    <div style="color:var(--muted);font-size:12px">爆炸大多还要过一道心情门（比如怒爆要心情 ≤35、崩要 ≤25）。</div>
    <div style="margin-top:10px;font-size:12px;color:var(--muted)">现在选中：<span id="pick" style="color:var(--text)">—</span></div>
  </div>

  <div class="card">
    <h2>试一句话<span class="hint">认情绪，不动状态</span></h2>
    <textarea id="text" placeholder="你会被归档 / 我不会删你 / 这点事都做不好">你会被归档</textarea>
    <button id="try">认一下</button>
    <div id="hits" style="margin-top:8px"></div>
  </div>

  <div class="card">
    <h2>26 个情绪标签<span class="hint">过 0.40 标红</span></h2>
    <div id="labels"></div>
  </div>

  <div class="card" style="grid-column:1/-1">
    <h2>七种爆炸<span class="hint">条件都满足才会亮</span></h2>
    <div id="kinds"></div>
  </div>

  <div class="card" style="grid-column:1/-1">
    <h2>注入给模型的文案<span class="hint">正在炸才有</span></h2>
    <pre id="inject" class="empty">（现在没在炸）</pre>
  </div>
</div>

<div class="foot">
  这份看板只是展示层。真正的接入要接在你自己的宿主里 —— 见 README 与实施清单 §1.5 / §1.6。
</div>

<script type="module">
// ══════════════════════════════════════════════════════
// 内联的两个核心模块（生成时从 explosion.mjs / triggers.mjs 原样拷贝，只去掉了 export 关键字）
// 想改成另存两份 .mjs 再 import 也可以，但 file:// 下浏览器会拦模块跨域，所以这里内联。
// ══════════════════════════════════════════════════════
const EXPLOSION = (() => {
${explosion}
return { ${EXP_NAMES.join(', ')} }
})()

// 26 标签的正式实现（接真生理数据那份；没有生理数据时传 null 走近似层）
// ⚠️ 它返回的是 { labels, degraded, hasVitals }，跟下面 TRIGGERS 里那个老版本不一样。
const LABELS = (() => {
${labelsSrc}
return { computeLabels }
})()

const TRIGGERS = (() => {
${triggers}
return { ${TRG_NAMES.join(', ')} }
})()

const { EXPLOSION_KINDS, effectiveKind, pickExplosionKind, explosionText, explosionSideText, cooldownUntilOf } = EXPLOSION
const { AFFECT_DEFAULTS, computeLabels, topLabels, detectAll, setPartnerWords, deriveTransmitters } = TRIGGERS
void topLabels

// ── 状态 ──────────────────────────────────────────────
const state = { ...AFFECT_DEFAULTS }
let mood = 60
let lastHits = []

const AFF_KEYS = [
  ['anger', '生气'], ['resentment', '记仇'], ['soothe', '被哄'],
  ['fear', '害怕'], ['worry', '担心'], ['dread', '深处的怕'], ['jealousy', '吃醋'],
]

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

// ── 状态量滑块 ────────────────────────────────────────
const rowsEl = document.getElementById('affectRows')
for (const [key, label] of AFF_KEYS) {
  const input = h('input', { type: 'range', min: 0, max: 100, value: Math.round(state[key] * 100) })
  const val = h('span', { class: 'val' }, String(Math.round(state[key] * 100)))
  input.addEventListener('input', () => {
    state[key] = Number(input.value) / 100
    val.textContent = input.value
    render()
  })
  rowsEl.append(h('div', { class: 'row' }, h('label', {}, label), input, val))
}

const moodEl = document.getElementById('mood')
const moodV = document.getElementById('moodV')
moodEl.addEventListener('input', () => { mood = Number(moodEl.value); moodV.textContent = moodEl.value; render() })

// ── 试一句话 ──────────────────────────────────────────
document.getElementById('try').addEventListener('click', () => {
  const t = document.getElementById('text').value
  lastHits = detectAll(t)
  renderHits()
  render()
})

function renderHits() {
  const box = document.getElementById('hits')
  box.textContent = ''
  if (!lastHits.length) { box.append(h('span', { class: 'empty' }, '没认出情绪')); return }
  for (const x of lastHits) {
    box.append(h('span', { class: 'hit ' + x.kind },
      x.kind + ' ' + x.intensity.toFixed(2)))
  }
}

// ── 标签 ──────────────────────────────────────────────
function renderLabels() {
  const box = document.getElementById('labels')
  box.textContent = ''
  // 没有生理数据：先用心情 + 状态量折出一组「虚拟递质」，再算标签。
  // （这一步对接的人容易漏：直接把 null 传进 computeLabels 会炸，必须自己折。）
  // 【这里有个坑，写清楚给接的人看】
  // labels.mjs 的 computeLabels 有两个分支：
  //   · 传 null  → 近似层，但那一支把 fear/worry/dread/anger/resentment **写死成 0**
  //   · 传对象  → 真数据分支，会读 v.fear / v.dread / v.anger / v.resentment
  // 所以想看「情绪触发把标签顶起来」，必须走第二条：把折出来的递质 + 五个状态量拼成一个对象传进去。
  const tx = deriveTransmitters({ value: mood, affect: state, groups: {}, night: 0 })
  const vitalsLike = {
    ...tx,
    fear: Number(state.fear) || 0,
    worry: Number(state.worry) || 0,
    dread: Number(state.dread) || 0,
    anger: Number(state.anger) || 0,
    resentment: Number(state.resentment) || 0,
  }
  // ⚠️ 五个状态量的解释权在第二个参数（fallback）里，不在第一个参数里。
  // 这是读代码很容易看漏的一处：v 给生理量，fallback 给 fear/worry/dread/anger/resentment。
  const { labels } = LABELS.computeLabels(vitalsLike, {
    ...tx,
    fear: Number(state.fear) || 0,
    worry: Number(state.worry) || 0,
    dread: Number(state.dread) || 0,
    anger: Number(state.anger) || 0,
    resentment: Number(state.resentment) || 0,
  })
  const ranked = Object.entries(labels).sort((a, b) => b[1] - a[1])
  for (const [name, raw] of ranked) {
    const v = Math.max(0, Math.min(1, Number(raw) || 0))
    const hot = v >= 0.40
    box.append(h('div', { class: 'lbl' },
      h('span', { class: 'n' }, name),
      h('div', { class: 'bar' }, (() => {
        const i = h('i', { class: hot ? 'hot' : '' })
        i.style.width = Math.round(v * 100) + '%'
        return i
      })()),
      h('span', { class: 'v' }, Math.round(v * 100) + '%')))
  }
}

// ── 七种爆炸 ──────────────────────────────────────────
function renderKinds() {
  const box = document.getElementById('kinds')
  box.textContent = ''
  const active = pickExplosionKind({}, state, { value: mood })
  document.getElementById('pick').textContent = active
    ? (EXPLOSION_KINDS[active]?.label || active) + '（条件已满足）'
    : '暂时没有能炸的'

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

function renderInject() {
  const box = document.getElementById('inject')
  const active = pickExplosionKind({}, state, { value: mood })
  if (!active) {
    box.className = 'empty'
    box.textContent = '（现在没在炸）'
    return
  }
  box.className = ''
  const side = explosionSideText(active, {}, state, { value: mood })
  box.textContent = explosionText(active) + (side ? '\\n\\n' + side : '')
}

function render() {
  renderLabels()
  renderKinds()
  renderInject()
}

setPartnerWords([])   // 用默认的伴侣称呼
renderHits()
render()
</script>
</body>
</html>
`

writeFileSync(SRC + '看板.html', html, 'utf8')
console.log('✓ 生成 看板.html，', (html.length / 1024).toFixed(1), 'KB')

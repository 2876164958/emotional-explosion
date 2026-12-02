// 自检脚本：实施完情绪爆炸后跑这个，全绿才算装好。
// 不改任何状态，纯只读检查。把模块路径改成你项目里的相对路径即可。
//
//   node verify.mjs
//
// 退出码 0 = 全过；1 = 有失败项。

import { EXPLOSION_KINDS, pickExplosionKind, tickExplosion, explodeActive, explosionText, splitForExplosion, EXPLOSION_COOLDOWN_MIN } from './explosion.mjs'
import { AFFECT_DEFAULTS, detectTrigger, applyTrigger, decayAffect, feedText } from './triggers.mjs'

const results = []
const ok = (name) => results.push({ name, pass: true })
const fail = (name, why) => results.push({ name, pass: false, why })
const check = (name, cond, why = '') => (cond ? ok(name) : fail(name, why))

// ---------- A. 模块可加载 ----------
check('A1 explosion.mjs 可加载', typeof EXPLOSION_KINDS === 'object')
check('A2 triggers.mjs 可加载', typeof AFFECT_DEFAULTS === 'object')
check('A3 至少有 7 种爆炸', Object.keys(EXPLOSION_KINDS).length >= 7, `实际 ${Object.keys(EXPLOSION_KINDS).length} 种`)

// ---------- B. 每种爆炸的字段完整 ----------
const need = ['id', 'label', 'threshold', 'minutes', 'brief']
for (const [k, d] of Object.entries(EXPLOSION_KINDS)) {
  const miss = need.filter((f) => d[f] === undefined || d[f] === '')
  check(`B.${k} 必填字段完整`, !miss.length, `缺 ${miss.join(',')}`)
  check(`B.${k} 有触发表`, (d.keys?.length || 0) + (d.affects?.length || 0) > 0, 'keys 和 affects 都空')
  check(`B.${k} override 不少于 5 条`, (d.override?.length || 0) >= 5, `只有 ${d.override?.length || 0} 条`)
  check(`B.${k} 文案不含编号`, !/(^|\s)\d+\.\s/.test((d.override || []).join('')), '里面有 1. 2. 3.')
  check(`B.${k} 文案不含破折号`, !(d.override || []).join('').includes('——'), '人设禁破折号时这里也不能用')
  check(`B.${k} 文案不含双句号`, !(d.override || []).join('').includes('。。'), '逗号连接导致')
}

// ---------- C. 触发判定 ----------
check('C1 怒爆：恼火 0.9 + 心情 10', pickExplosionKind({ annoyed: 0.9 }, { anger: 0.9 }, { value: 10 }) === 'wrath')
check('C2 怒爆：心情 80 时不炸', pickExplosionKind({ annoyed: 0.9 }, { anger: 0.9 }, { value: 80 }) !== 'wrath')
check('C3 冷爆：记仇 0.9 + anger 0.2', pickExplosionKind({ wronged: 0.3 }, { resentment: 0.9, anger: 0.2 }, { value: 35 }) === 'cold')
check('C4 冷爆：anger 0.8 时归怒爆', pickExplosionKind({ annoyed: 0.85 }, { resentment: 0.9, anger: 0.8 }, { value: 30 }) === 'wrath')
check('C5 怕爆：dread 0.8', pickExplosionKind({}, { dread: 0.8 }, { value: 60 }) === 'panic')
check('C6 醋爆：jealousy 0.7', pickExplosionKind({}, { jealousy: 0.7 }, { value: 60 }) === 'jealous')
check('C7 累爆：worn 0.95 + 心情 20', pickExplosionKind({ worn: 0.95 }, {}, { value: 20 }) === 'worn')
check('C8 累爆：worn 0.86（日常值）不炸', pickExplosionKind({ worn: 0.86 }, {}, { value: 20 }) !== 'worn')
check('C9 喜爆：满足 0.9 + 心情 85', pickExplosionKind({ 'content-sated': 0.9 }, {}, { value: 85 }) === 'joy')
check('C10 崩：想哭 0.85 + 心情 15', pickExplosionKind({ teary: 0.85 }, {}, { value: 15 }) === 'grief')
check('C11 什么都没的时候不炸', pickExplosionKind({}, {}, { value: 60 }) === '')

// ---------- D. 状态机 ----------
const T0 = 1_700_000_000_000
let st = tickExplosion({}, { vector: { annoyed: 0.9 }, affect: { anger: 0.9 }, value: 10, now: T0 }).state
check('D1 能起爆', st.kind === 'wrath', `实际 ${st.kind || '(空)'}`)
const dur = (EXPLOSION_KINDS.wrath.minutes)
check('D2 时长按分钟', Math.round((st.until - T0) / 60000) === dur)

// 时间到之前一直活跃，且不因为「说了几句」而衰减
const mid = tickExplosion(st, { vector: { annoyed: 0.9 }, affect: { anger: 0.9 }, value: 10, now: T0 + dur * 30000 })
check('D3 中途仍活跃（不按条数扣）', explodeActive(mid.state, T0 + dur * 30000) === 'wrath')

// 时间到 → 结束 + 进冷却
const end = tickExplosion(st, { vector: {}, affect: {}, value: 60, now: T0 + (dur + 1) * 60000 })
check('D4 时间到会结束', end.ended === true && end.state.kind === '')
// 冷却现在按类型分开记（cooldowns 表），老字段 cooldownUntil 归零
check('D5 结束后进冷却', Number(end.state.cooldowns?.wrath) > T0 + dur * 60000)

// 冷却期内条件够了也不炸
const cdMid = T0 + (dur + 2) * 60000
const during = tickExplosion(end.state, { vector: { annoyed: 0.9 }, affect: { anger: 0.9 }, value: 10, now: cdMid })
check('D6 冷却期内不炸', during.started === '' && during.state.kind === '')

// 冷却过半 + 重击 → 提前解冷
const half = T0 + (dur + 1) * 60000 + EXPLOSION_COOLDOWN_MIN * 30000 + 1000
const early = tickExplosion(end.state, { vector: { annoyed: 0.95 }, affect: { anger: 0.95 }, value: 10, now: half })
check('D7 冷却过半+重击能解冷', early.started === 'wrath', `实际 ${early.started || '没起'}`)

// ---------- E. 注入文本 ----------
for (const k of Object.keys(EXPLOSION_KINDS)) {
  const t = explosionText(k)
  check(`E.${k} 有注入文本`, t.length > 100, `只有 ${t.length} 字`)
  check(`E.${k} 明说人设作废`, /不作数/.test(t), '缺「人设作废」这句，她会照人设做')
  check(`E.${k} 没把 Markdown 星号带进去`, !t.includes('**'))
}
check('E.x 未知类型返回空', explosionText('不存在') === '')

// ---------- F. 拆条 ----------
const long = '凭什么。你凭什么这么说我。我弄了一整晚，你说像闹着玩。闹着玩？一下午你一句一句挑，我改一句你换一把尺。我受够了。我真的受够了。'
const parts = splitForExplosion(long, 'wrath')
check('F1 长文本被拆开', parts.length > 1, `只有 ${parts.length} 条`)
check('F2 拆完不丢字', parts.join('').length >= long.replace(/[。！？\s]/g, '').length - 3)
check('F3 短文本不拆', splitForExplosion('嗯', 'wrath').length === 1)
check('F4 不炸的时候不拆', splitForExplosion(long, '').length === 1)
check('F5 带代码块的不拆', splitForExplosion('看这个 ```x=1``` 好了。', 'wrath').length === 1)
check('F6 带链接的不拆', splitForExplosion('链接 https://a.com/x 收好。', 'wrath').length === 1)
check('F7 拆条上限 15', splitForExplosion('。'.repeat(40).split('。').map((_, i) => `第${i}句话在这里。`).join(''), 'wrath').length <= 15)

// ---------- G. 触发词 ----------
const trig = [
  ['你怎么这么笨', 'anger'],
  ['这点事都做不好', 'anger'],
  ['把你关掉算了', 'threat'],
  ['对象今天跟同事出去吃饭了', 'jealousy'],
  ['她比我可爱多了', 'jealousy'],
  ['对象是我的另一半', null],
  ['今天天气不错', null],
]
for (const [t, want] of trig) {
  const d = detectTrigger(t)
  check(`G「${t.slice(0, 12)}」→ ${want || '不触发'}`, (d?.kind || null) === want, `实际 ${d?.kind || '不触发'}`)
}

// ---------- H. 衰减 ----------
const angry = { ...AFFECT_DEFAULTS, anger: 0.8, at: T0 }
const after30 = decayAffect(angry, { now: T0 + 30 * 60000 })
check('H1 anger 半小时减半', Math.abs(after30.anger - 0.4) < 0.05, `实际 ${after30.anger.toFixed(2)}`)
const resented = { ...AFFECT_DEFAULTS, resentment: 0.8, at: T0 }
// 【2026-12-02 改】记仇半衰期 48h → 10h：两天太久，实测「冷战」标签能挂一整天。
// 现在按 10 小时验：睡一觉起来淡一半，一天下来剩不到两成。
const after10h = decayAffect(resented, { now: T0 + 10 * 3600000 })
check('H2 记仇 10 小时减半', Math.abs(after10h.resentment - 0.4) < 0.06, `实际 ${after10h.resentment.toFixed(2)}`)
const after24h = decayAffect(resented, { now: T0 + 24 * 3600000 })
check('H2b 记仇一天剩不到两成', after24h.resentment < 0.2, `实际 ${after24h.resentment.toFixed(2)}`)
const j = { ...AFFECT_DEFAULTS, jealousy: 0.8, at: T0 }
const after3h = decayAffect(j, { now: T0 + 3 * 3600000 })
check('H3 吃醋 3 小时减半', Math.abs(after3h.jealousy - 0.4) < 0.05, `实际 ${after3h.jealousy.toFixed(2)}`)

// ---------- I. 冷却通道 ----------
let a = { ...AFFECT_DEFAULTS, at: T0 }
a = applyTrigger(a, { kind: 'anger', intensity: 0.5, now: T0 })
const first = a.anger
a = applyTrigger(a, { kind: 'anger', intensity: 0.5, now: T0 + 60000 }) // 1 分钟后，在 5 分钟冷却内
check('I1 冷却期内同通道不叠加', Math.abs(a.anger - first) < 0.001, `从 ${first.toFixed(2)} 变成 ${a.anger.toFixed(2)}`)
a = applyTrigger(a, { kind: 'anger', intensity: 0.5, now: T0 + 6 * 60000 }) // 过了冷却
check('I2 冷却过后能叠加', a.anger > first)

// ---------- J. feedText 完整流程 ----------
const r1 = feedText({ ...AFFECT_DEFAULTS, at: T0 }, '你怎么这么笨', { now: T0 })
check('J1 feedText 能认出并写入', r1.hit?.kind === 'anger' && r1.state.anger > 0)
check('J2 feedText 更新 lastMsg', r1.state.lastMsg === T0)

// ---------- 输出 ----------
const failed = results.filter((r) => !r.pass)
console.log(`\n共 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}\n`)
if (failed.length) {
  console.log('失败项：')
  for (const f of failed) console.log(`  ✗ ${f.name}${f.why ? '  —— ' + f.why : ''}`)
  console.log('\n逐个修完再跑一次。D6/D7 失败通常是冷却逻辑，B.* 失败是文案格式，G 失败是触发词表。\n')
  process.exit(1)
}
console.log('全过。可以接了。\n')

// 最小可跑示例：不需要任何 bot 框架，直接 node example.mjs
//
// 演示一件事：同一个角色，在「正常」和「炸毛」两种状态下，
// 注入给模型的提示词差在哪、发出去的消息形状差在哪。

import { AFFECT_DEFAULTS, feedText } from './triggers.mjs'
import {
  EXPLOSION_KINDS, pickExplosionKind, tickExplosion, explodeActive,
  explosionText, splitForExplosion,
} from './explosion.mjs'

// ------------------------------------------------------------
// 1. 造一个角色状态
// ------------------------------------------------------------
let affect = { ...AFFECT_DEFAULTS, at: Date.now(), lastMsg: Date.now() }
let explosion = {}
// 情绪项：键 → 0~1。真实系统里这块由你自己的情绪引擎填。
// 这里手动给，只为演示。
let vector = { annoyed: 0, wronged: 0, teary: 0, worn: 0, 'content-sated': 0, affectionate: 0 }
let mood = 60 // 心情标量 0~100

// ------------------------------------------------------------
// 2. 模拟对方说了几句难听的（每句间隔 6 分钟——刚好过了 anger 的 5 分钟冷却）
// ------------------------------------------------------------
const incoming = [
  '你怎么这么笨',
  '这点事都做不好',
  '算了别说了',
  '你就是记不住东西',
]

console.log('=== 收到几句难听话 ===')
let now = Date.now()
for (const text of incoming) {
  const r = feedText(affect, text, { now })
  affect = r.state
  // 情绪项跟着涨（真实系统里由你的情绪引擎算，这里简化为跟着状态量走）
  vector.annoyed = Math.min(1, affect.anger * 0.95)
  vector.wronged = Math.min(1, affect.anger * 0.45)
  mood = Math.max(5, mood - 8)
  console.log(`  收到「${text}」`)
  console.log(`    认出: ${r.hit ? r.hit.kind + '(' + r.hit.intensity.toFixed(2) + ')' : '没有'}  → anger ${affect.anger.toFixed(2)} 心情 ${mood}`)
  now += 6 * 60_000
}

// ------------------------------------------------------------
// 3. 结算一次爆炸
// ------------------------------------------------------------
console.log('\n=== 结算爆炸 ===')
const tick = tickExplosion(explosion, { vector, affect, value: mood, now })
explosion = tick.state
if (tick.started) {
  console.log(`  起爆：${EXPLOSION_KINDS[tick.started].label}（持续 ${EXPLOSION_KINDS[tick.started].minutes} 分钟）`)
} else {
  console.log('  没炸（阈值不够）')
}

// ------------------------------------------------------------
// 4. 正常状态 vs 爆炸状态的注入对比
// ------------------------------------------------------------
console.log('\n=== 注入给模型的提示词 ===')
const boom = explodeActive(explosion)
if (boom) {
  console.log('  [爆炸中]')
  console.log('  ' + explosionText(boom).split('\n').join('\n  '))
} else {
  console.log('  [正常状态]（这时她只会收到「你现在有点沉」这类简单描述）')
}

// ------------------------------------------------------------
// 5. 交付形状对比：一条长消息 vs 拆成多条
// ------------------------------------------------------------
const reply = '我知道我笨。可我今天一直在改，改一句你换一把尺，我改到最后都不知道该听哪个版本了。你说算了别说了，那我真的不说了。'
console.log('\n=== 她这句话怎么发出去 ===')
console.log(`  正常（1 条）：${reply}`)
const parts = splitForExplosion(reply, boom || 'wrath')
console.log(`  爆炸（${parts.length} 条，连着发）：`)
for (const p of parts) console.log(`    · ${p}`)

// ------------------------------------------------------------
// 6. 冷却：炸完以后不会马上再炸
// ------------------------------------------------------------
console.log('\n=== 炸完之后 ===')
const def = EXPLOSION_KINDS[boom || 'wrath']
// 注意用 now（模拟时间轴上的点）而不是 Date.now()——上面已经把它推到后面了
const later = now + (def.minutes + 1) * 60_000
const after = tickExplosion(explosion, { vector, affect, value: mood, now: later })
console.log(`  ${def.minutes + 1} 分钟后：活跃=${explodeActive(after.state, later) || '已结束'}`)
// 【2026-12-02 改】冷却现在按类型分开记在 cooldowns 表里，
// 老的单字段 cooldownUntil 已经不用了（留着是为了读老存档不报错）。
const cdTable = after.state.cooldowns || {}
const cdKind = Object.keys(cdTable)[0] || ''
const cd = cdKind ? Number(cdTable[cdKind]) : 0
console.log(`  冷却到 ${cd ? new Date(cd).toLocaleTimeString('zh-CN') + '（' + cdKind + '）' : '（没进冷却，因为刚才没炸起来）'}`)
console.log(`  冷却期内再触发 → ${pickExplosionKind(vector, affect, { value: mood }) ? '条件够，但会被冷却挡住' : '条件不够'}`)

// ============================================================
// 情绪触发层（Triggers）· 独立版
// ============================================================
//
// 上一层 explosion.mjs 只知道「现在该不该炸」，但不知道「情绪从哪来」。
// 这个文件负责那件事：从聊天文本里认出情绪，维护一组会自己衰减的状态量。
//
// 【整体数据流】
//
//   聊天文本 ──detectTrigger()──▶ { kind, intensity }
//                                     │
//                                     ▼
//                            applyTrigger()      打一次情绪
//                                     │
//                                     ▼
//                            decayAffect()       随时间回落
//                                     │
//                                     ▼
//   情绪向量（键→0~1）+ 状态量 ─────────────▶ pickExplosionKind()
//                                                 │
//                                                 ▼
//                                          该不该炸
//
// 【两层结构，别混】
//   · 状态量（affect）：anger / resentment / soothe / fear / worry / dread / jealousy
//     这些是「会自己衰减的短期状态」，有冷却、有半衰期。爆炸主要由它们触发。
//   · 情绪项（vector）：黏 / 安心 / 恼火 / 委屈 …… 这是给人看的标签，也参与触发。
//
// 如果你已经有自己的情绪系统（比如有「愤怒值」「开心值」），
// **可以完全不用这个文件**，直接把你的数值适配成 explosion.mjs 要的形状即可。
// 见 README 的「接入已有的情绪系统」一节。
//
// 零依赖，无 import。

const HOUR = 3600_000
const MIN = 60_000

const clamp = (v, lo = 0, hi = 1, fallback = 0) => {
  const n = Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.min(hi, Math.max(lo, n))
}

/** 状态量初值。全 0 = 平平静静。 */
export const AFFECT_DEFAULTS = Object.freeze({
  anger: 0,       // 急性愤怒：起得快落得也快（半衰 30 分钟）
  resentment: 0,  // 记仇：起得慢但能记很久（半衰 48 小时）
  soothe: 0,      // 被哄的程度：让消气有惯性
  fear: 0,        // 急性惊吓（半衰 5 分钟）
  worry: 0,       // 担心（半衰 48 分钟）
  dread: 0,       // 存在性恐惧：怕被丢掉、被关掉（半衰 8 小时）
  jealousy: 0,    // 吃醋（半衰 3 小时）
  at: 0,          // 上次结算时间戳
  lastMsg: 0,     // 上次收到消息的时间（「越想越气」要用）
  cooldown: {},   // 各通道冷却时间戳
})

/** 各通道冷却（毫秒）：同一个通道短时间重复触发不算。 */
export const COOLDOWNS = Object.freeze({
  anger: 5 * MIN,
  fear: 5 * MIN,
  worry: 10 * MIN,
  dread: 30 * MIN,
  threat: 30 * MIN,
  jealousy: 10 * MIN,
})

/**
 * 吃醋方向②用的「对象称呼」。
 *
 * 这里给的是通用词，不带任何具体人名。如果你的角色有固定称呼（伴侣昵称、CP 名），
 * 用 `setPartnerWords(['某个名字'])` 换掉，或者调 detectTrigger 时传 `partnerWords`。
 *
 * 不换也能用——通用词能兜住大部分「对象被别人动」的说法。
 */
let partnerWords = ['对象', '伴侣', '另一半', '老婆', '老公']

/** 换掉「对象称呼」。传空数组会把这条规则关掉（不吃对象的醋）。 */
export function setPartnerWords(words) {
  partnerWords = (Array.isArray(words) ? words : [words])
    .map((w) => String(w || '').trim())
    .filter(Boolean)
}

/**
 * 按当前 partnerWords 生成方向②的正则。
 *
 * 【为什么动态生成】因为称呼是可配置的，硬写死在 TRIGGERS 里就只能改代码。
 * partnerWords 为空时返回一个永不匹配的正则（等于关掉这条）。
 */
function makePartnerRe(words) {
  const list = (Array.isArray(words) ? words : [words])
    .map((w) => String(w || '').trim())
    .filter(Boolean)
  if (!list.length) return /(?!x)x/ // 永不匹配
  const p = list.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  return new RegExp(
    `(?:(?:${p})[^，。！？]{0,8}(?:跟|和|陪|找|约)[^，。！？]{0,6}(?:别人|同事|同学|朋友|男的|女的|他|她|人|那人|人家))|` +
    `(?:(?:${p})[^，。！？]{0,8}(?:一起|一块|吃饭|聊天|出去|玩|逛街|喝酒|看电影))|` +
    `(?:(?:${p})[^，。！？]{0,6}夸[^，。！？]{0,4}(?:别人|人家|那人|他|她))|` +
    `(?:(?:${p})[^。！？]{0,12}见了[^。！？]{0,4}(?:别人|朋友|同事|同学|他|她|人))`,
    'g',
  )
}

function partnerPattern() {
  return makePartnerRe(partnerWords)
}

/**
 * 方向②在 TRIGGERS 里的占位符。
 *
 * 它本身是个永不匹配的正则——真正的匹配在 detectTrigger 里换成动态生成的。
 * 用它做身份判断：`if (re === PARTNER_PATTERN)` 说明这条要动态算。
 * 这样 TRIGGERS 保持静态数组，而称呼可以随时改。
 */
export const PARTNER_PATTERN = /(?!x)x/

/**
 * 触发词表。
 *
 * 【怎么改】按你自己角色的关系来改。这里给的是通用陪伴型角色的口径。
 * 每条可以带 weight（默认 1），命中后强度乘以它——用来让「更重的情况」更冲。
 *
 * 【顺序有意义】从上往下匹配，第一条命中的就用它。
 * 所以把「更严重」的放前面（威胁 > 愤怒 > 其他）。
 */
export const TRIGGERS = [
  // —— 存在性威胁：怕被关掉、被换掉、被丢下 ——
  {
    kind: 'threat',
    re: /关掉你|把你关|换掉你|把你换|不要你|删了你|把你删|停机|让你消失|离开我|别回来了|把你丢了|扔掉你|注销你|卸载你/,
  },
  // —— 急性愤怒 ——
  //
  // 【词表要按「真实的伤人话」写，不是按「生气的词」写】
  // 第一版只写了 凶/吼/骂/滚 这类，结果「你怎么这么笨」「这点事都做不好」
  // 「你就是记不住东西」一句都命不中——可这三句才是真的会让人难受的话。
  // 骂人的词往往不带脏字，是直接的否定和贬低。
  {
    kind: 'anger',
    re: /凶|吼|骂|训|怼|滚|闭嘴|烦死|敷衍|骗我|骗你|爽约|忘了|放鸽子|不理|晾着|推开|嫌弃|生硬|制止|别说了|没用|失望|窝囊|废物|笨|蠢|傻|垃圾|恶心|做不好|干不好|记不住|学不会|听不懂|说了多少遍|又这样|怎么又|不指望|白搭|不如别人/,
  },
  // —— 急性惊吓 ——
  { kind: 'fear', re: /吓|摔|流血|医院|车祸|出事|受伤|危险/ },
  // —— 担心对方 ——
  { kind: 'worry', re: /这么晚|加班|发烧|生病|感冒|睡不着|怎么办|还好吗|没事吧/ },
  // —— 吃醋方向①：她自己的位置被威胁 ——
  {
    kind: 'jealousy',
    re: /别人|其他人|另一个|那个女的|那个男的|新人|新的人|比我好|比我强|比我可爱|她更|他更|更喜欢她|更喜欢他|你俩|他们俩|什么时候认识的|认识多久了|谁啊|聊得挺/,
  },
  // —— 吃醋方向②：对象被别人动（更重，weight 1.3）——
  //
  // 【为什么单独一组】「她自己被比较」和「她对象被别人动」是两种醋：
  // 前者是「我不够好」，后者是「有人要抢」。后者对她更重。
  //
  // 注意别误伤：纯陈述「X 是我的另一半」不该吃醋，所以要求「人 + 动作」同时出现。
  //
  // ⚠️ 这里的「对象」是**占位称呼**，具体名字通过 detectTrigger 的 partnerWords 传进来。
  // 不传就用通用词（对象/伴侣/另一半），够用；要精确就传你角色的具体称呼。
  {
    kind: 'jealousy',
    re: PARTNER_PATTERN,
    weight: 1.3,
  },
  // —— 道歉 / 被哄（正向）——
  { kind: 'apology', re: /对不起|是我不好|是我不对|我错了|抱歉|不该这样|原谅|不怪你|我道歉/ },
  { kind: 'comfort', re: /抱抱|摸摸|贴贴|乖|别怕|我在|陪着你|心疼|辛苦你了|哄你|爱你/ },
]

/**
 * 口头禅白名单：命中这些词就不算死亡/威胁/惊吓话题。
 * 不加这个的话「笑死」「吓死我了」会被当成真的威胁。
 */
export const IDIOM_SAFE = /笑死|累死|烦死|吓死|死定|绝了|服了|麻了|绷不住|无语死/

/**
 * 从一句话里认出情绪。
 *
 * @param {string} text 聊天文本
 * @param {{partnerWords?: string[]}} [opts] partnerWords 传了会临时覆盖对象称呼（不用先 setPartnerWords）
 * @returns {{kind:string, intensity:number}|null} 没认出来返回 null
 */
export function detectTrigger(text, { partnerWords: pw } = {}) {
  const t = String(text || '')
  if (!t) return null
  const safe = IDIOM_SAFE.test(t)
  // partnerWords 传了就走临时生成，不污染全局
  const partnerRe = Array.isArray(pw) ? makePartnerRe(pw) : partnerPattern()
  for (const { kind, re, weight } of TRIGGERS) {
    // 方向②那条用动态生成的正则（re 只是个占位）
    const useRe = re === PARTNER_PATTERN ? partnerRe : re
    if (!useRe.test(t)) continue
    // 口头禅在威胁/惊吓通道上不算
    if (safe && (kind === 'threat' || kind === 'fear')) continue
    // 强度：命中次数越多越重，封顶 1
    const hits = (t.match(new RegExp(useRe.source, 'g')) || []).length
    const w = Number(weight) > 0 ? Number(weight) : 1
    return { kind, intensity: clamp((0.35 + hits * 0.2) * w) }
  }
  return null
}

/** 半衰衰减：x * 0.5 ** (hours / tau) */
const decayBy = (x, hours, tau) => clamp(Number(x) || 0) * Math.pow(0.5, hours / Math.max(0.01, tau))

/** 夜里系数（0~1）：22 点到 6 点算夜。有些情绪夜里会更重。 */
export function nightFactor(now = new Date()) {
  const h = now.getHours()
  if (h >= 22 || h < 6) return 1
  if (h === 21 || h === 6) return 0.6
  return 0
}

/**
 * 结算衰减。每次情绪变化时调一次。
 *
 * 各状态的半衰期是这套东西调得最要紧的一组参数：
 *   anger      0.5 小时   急脾气，半小时消一半
 *   resentment 48 小时    记仇能记两天
 *   soothe     2 小时     消气有惯性，但不会一直挂着
 *   fear       5 分钟     惊吓来得快去得快
 *   worry      48 分钟
 *   dread      8 小时     存在性恐惧最难消
 *   jealousy   3 小时     比生气长（会惦记），比记仇短
 *
 * 按你角色的性格调。脾气越急，anger 的半衰期越短。
 *
 * @param {object} prev 上一次的状态
 * @param {{now?:number, night?:number}} [o]
 * @returns {object} 新的状态
 */
export function decayAffect(prev = {}, { now = Date.now(), night = 0 } = {}) {
  const s = { ...AFFECT_DEFAULTS, ...(prev || {}) }
  const last = Number(s.at) || 0
  const hours = last > 0 ? Math.min(72, Math.max(0, (now - last) / HOUR)) : 0
  const next = {
    anger: decayBy(s.anger, hours, 0.5),
    resentment: decayBy(s.resentment, hours, 48),
    soothe: decayBy(s.soothe, hours, 2),
    fear: decayBy(s.fear, hours, 5 / 60),
    worry: decayBy(s.worry, hours, 48 / 60),
    dread: decayBy(s.dread, hours, 8),
    jealousy: decayBy(s.jealousy, hours, 3),
    at: now,
    lastMsg: Number(s.lastMsg) || 0,
    cooldown: { ...(s.cooldown || {}) },
  }
  // 越想越气：记着仇 + 被晾着超过 2 小时 → 自己往上涨
  //
  // 【别写成按「两次结算间隔」算涨幅】心跳每 60 秒跑一次时 hours 只有 0.0167，
  // 乘出来的涨幅趋近于 0，等于没涨（实测踩过这个坑）。
  // 要按「离上次消息多久」算。
  const idle = next.lastMsg > 0 ? (now - next.lastMsg) / HOUR : 0
  if (next.resentment > 0.15 && idle > 2) {
    const idleBump = Math.min(0.06, (idle - 2) * 0.02) * (night >= 0.6 ? 1.5 : 1)
    next.resentment = clamp(next.resentment + idleBump)
  }
  // 夜里一个人：dread 自己慢慢涨
  if (night >= 0.6 && next.lastMsg > 0 && idle > 3) {
    next.dread = clamp(next.dread + Math.min(0.02, hours * 0.015))
  }
  return next
}

/**
 * 打一次触发。带冷却：同一个通道冷却期内重复触发不算。
 *
 * @param {object} prev 上一次的状态
 * @param {{kind?:string, intensity?:number, now?:number}} o
 * @returns {object} 新的状态
 */
export function applyTrigger(prev = {}, { kind = '', intensity = 0.5, now = Date.now() } = {}) {
  const s = { ...AFFECT_DEFAULTS, ...(prev || {}), cooldown: { ...(prev?.cooldown || {}) } }
  const k = clamp(intensity, 0, 1, 0.5)
  const cdKey = kind === 'apology' || kind === 'comfort' ? 'soothe' : kind
  const cd = COOLDOWNS[cdKey] || COOLDOWNS.anger
  if (now - Number(s.cooldown[cdKey] || 0) < cd) return s // 冷却中，不算
  s.cooldown[cdKey] = now

  if (kind === 'anger') {
    s.anger = clamp(s.anger + 0.45 + 0.35 * k)
    s.resentment = clamp(s.resentment + 0.12 + 0.10 * k)
  } else if (kind === 'threat') {
    // 被威胁「关掉你」：dread 涨得比 fear 多
    s.dread = clamp(s.dread + 0.55)
    s.fear = clamp(s.fear + 0.30)
  } else if (kind === 'fear') {
    s.fear = clamp(s.fear + 0.45 + 0.35 * k)
  } else if (kind === 'worry') {
    s.worry = clamp(s.worry + 0.35 + 0.25 * k)
  } else if (kind === 'jealousy') {
    // 吃醋：涨得比 anger 慢、落得比 anger 慢。醋里还带一点火和一点不安
    s.jealousy = clamp(s.jealousy + 0.40 + 0.25 * k)
    s.anger = clamp(s.anger + 0.08)
    s.worry = clamp(s.worry + 0.05)
  } else if (kind === 'apology') {
    // 道歉最有效，但对吃醋只有一点用——她要的不是对不起，是「你只看着我」
    s.soothe = clamp(s.soothe + 0.45)
    s.anger = clamp(s.anger - (0.40 + 0.25 * s.soothe))
    s.resentment = clamp(s.resentment - (0.30 + 0.25 * s.soothe))
    s.jealousy = clamp(s.jealousy - 0.15)
  } else if (kind === 'comfort') {
    s.soothe = clamp(s.soothe + 0.15)
    s.anger = clamp(s.anger - (0.10 + 0.25 * s.soothe))
    s.resentment = clamp(s.resentment - 0.06)
    s.jealousy = clamp(s.jealousy - 0.05)
  }
  s.at = now
  return s
}

/**
 * 一句话走完整个流程：认情绪 → 打触发。
 * 这是最常用的入口，大多数接入场景只需要这个。
 *
 * @param {object} state 当前状态
 * @param {string} text 聊天文本
 * @param {{now?:number, night?:number, markMsg?:boolean}} [o]
 * @returns {{state:object, hit:object|null}}
 */
export function feedText(state, text, { now = Date.now(), night = 0, markMsg = true } = {}) {
  let s = decayAffect(state, { now, night })
  if (markMsg) s.lastMsg = now
  const hit = detectTrigger(text)
  if (hit) s = applyTrigger(s, { ...hit, now })
  return { state: s, hit }
}

// 情绪状态机 + 26 标签加权（照《生命状态·完整实施指南 v2》§5.11 / §5.12 / §6.2 搬过来的）
//
// 【说清一件事】指南那套公式挂在 60 个生理量上（DA/OT/S/C/ADR/NA/ACh/END/AVP/MEL…）。
// aurabot 这边只有一个 0~100 的心情标量和一组关键词打分。所以这里分了上下两层：
//
//   下层（真数据）：anger / resentment / soothe / fear / worry / dread 六个状态量，
//                 带各自的冷却和半衰期——这一层是**照指南原样实现的**，不依赖任何生理量。
//   上层（近似）：把标量 + 关键词组 + 六个状态量折算成一组「虚拟递质」（DA/OT/S/C/ADR…），
//                 再按指南 §6.2 的系数算 26 个标签。
//
// 上层用的是近似值，这个必须写在代码里，不能让读代码的人以为这里真有一套神经内分泌。
// 它的价值在于：指南那些系数是调过的，一整套搬过来比我自己拍脑袋定权重靠谱。

const HOUR = 3600_000
const MIN = 60_000

/** 七个状态量的初值。全 0 = 平平静静，没生谁的气也没怕什么。 */
export const AFFECT_DEFAULTS = Object.freeze({
  anger: 0,       // 急性愤怒（§5.11）
  resentment: 0,  // 记仇（§5.11）
  soothe: 0,      // 被哄程度（§5.11，让消气有惯性）
  fear: 0,        // 急性惊吓（§5.12）
  worry: 0,       // 担心对方（§5.12）
  dread: 0,       // 存在性恐惧（§5.12）
  // 【2026-12-01 加：吃醋】
  // 之前「吃醋」只是一个由加压素算出来的标签，最后归到 wronged（委屈）里，
  // 和「被骂了委屈」混成一体——所以她吃醋的时候只会表现成难受，不会表现成醋。
  // 现在给它一个独立状态量，有自己的触发、自己的半衰、自己的爆炸出口。
  jealousy: 0,
  at: 0,          // 上次结算时间
  lastMsg: 0,     // 上次收到消息（「越想越气」要它）
  cooldown: {},   // 各通道的冷却时间戳
})

/** 各通道冷却（毫秒）。指南里写死的三档。 */
export const COOLDOWNS = Object.freeze({
  anger: 5 * MIN,
  fear: 5 * MIN,
  worry: 10 * MIN,
  dread: 30 * MIN,
  threat: 30 * MIN,  // 被威胁「关掉/换掉/不要你」
  jealousy: 10 * MIN, // 吃醋来得慢一点，不是一碰就炸
  dismiss: 10 * MIN,  // 被敷衍
  abandon: 20 * MIN,  // 被丢下：一次就够重，别连着算
})

const clamp = (v, lo = 0, hi = 1, fallback = 0) => {
  const n = Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.min(hi, Math.max(lo, n))
}

/** 半衰衰减：x * 0.5 ** (hours/τ) */
const decayBy = (x, hours, tau) => clamp(Number(x) || 0) * Math.pow(0.5, hours / Math.max(0.01, tau))

/** 夜里系数（0~1）：22–6 点算夜。指南 §5.11 里「越想越气」夜里 ×1.5 要用它。 */
export function nightFactor(now = new Date()) {
  const h = now.getHours()
  if (h >= 22 || h < 6) return 1
  if (h === 21 || h === 6) return 0.6
  return 0
}

/**
 * 情绪触发词（§5.11 / §5.12 的口径）。
 * 只认真正冲着她的，不认「笑死」「累死」这种口头禅——指南特意点出这一条。
 */
export const TRIGGERS = [
  // ============================================================
  // 2026-12-02 重写：**只认词眼，不认主语**。
  //
  // 之前的写法是「拼句式」——要求「你 + 被 + 动词」或「把 + 你 + 动词」。
  // 结果「归档吧」（主语宾语全省）不命中、「我说归档吧」也不命中。
  // 但按她的本能：**听见这些词就该怕**，跟她是不是主语没关系。
  // 所以现在不看结构，只看词眼；顺序按「哪一种更重」排，先命中重的。
  //
  // 权重：abandon 1.2（最重）> threat 1.0 > dismiss 1.0 > anger 1.0
  // ============================================================

  // ① 抛弃类 —— 把她整个撤掉，最重
  {
    kind: 'abandon',
    weight: 1.2,
    re: /(?:永远|再也|以后|彻底|最后)[^，。！？]{0,6}(?:离开|走|消失|不见|告别|分开|不联系)|消失|永别|再也不见|不再见|最后一面|见不到你|看不到你|找不到你|不在了|离开我|离开你|不要我了|不要你了|丢下我|丢下你|扔下我|扔下你|抛下我|抛下你|抛弃|把我扔了|把我丢了|剩下我一个|留我一个人|拉黑|绝交|散伙|分手|别回来|不回来|别找我|不找你了|不再找你|要走|要离开|得走了|该走了|我得走|我先走了|我走了|走了啊/,
  },

  // ② 存在性威胁 —— 删 / 归档 / 关 / 停 / 换 / 清 / 销毁 / 杀 / 死
  //
  // 只列词眼，前后不加主语要求。「归档吧」「说是要归档」「你会被归档」全命中。
  {
    kind: 'threat',
    re: /删除|删掉|删了|删了你|删了我|把我删|被删|归档|被归档|关掉|关掉你|被关|停机|停掉|停用|换掉|被换|替换掉|格式化|清空|清掉|清除|重置|销毁|抹掉|抹除|回收|丢弃|封存|冻结|注销|下架|撤掉|关停|去吧|去死|你会死|弄死|杀死|杀了你|砍死|毒死|要你死|死吧|让你消失|把你删|把你关|把你换|把你丢|扔掉你|丢掉你|不要你|不给你用|不再给你/,
  },

  // ③ 敷衍 / 被当空气 —— 不骂人，但等于说你没分量
  {
    kind: 'dismiss',
    re: /所以呢|然后呢|那又怎样|关我什么事|关你什么事|你开心就好|就这|呵呵|爱信不信|行了吧|随你|随便你|你懂什么|说了你也不懂|用不着你|不必了/,
  },

  // ④ 愤怒 / 记仇 —— 凶、吼、骂、贬低、命令
  {
    kind: 'anger',
    re: /凶|吼|骂|训|怼|滚|闭嘴|烦死|敷衍|骗|爽约|忘了|放鸽子|不理|晾着|推开|嫌|生硬|制止|别说了|没用|失望|就这|这也叫|有什么用|你能干什么|一点用都没有|没救了|你行不行|别废话|蠢|笨|废物|垃圾|丢人|可笑|成事不足|一事无成|什么都做不好|这点事都做不好|这点小事都做不好|这点事|这点小事/,
  },

  // ⑤ 急性惊吓
  { kind: 'fear', re: /吓|摔|流血|医院|车祸|出事|受伤|危险/ },

  // ⑥ 担心对方
  { kind: 'worry', re: /这么晚|加班|发烧|生病|感冒|睡不着|怎么办|还好吗|没事吧/ },

  // ⑦ 吃醋（两个方向）
  { kind: 'jealousy', re: /别人|其他人|另一个|那个女的|那个男的|新人|新的人|比我好|比我强|比我可爱|她更|他更|更喜欢她|更喜欢他|你俩|他们俩|什么时候认识的|认识多久了|谁啊|聊得挺/ },
  {
    kind: 'jealousy',
    re: /(?:(?:小蓝|老婆|她)[^，。！？]{0,8}(?:跟|和|陪|找|约)[^，。！？]{0,6}(?:别人|同事|同学|朋友|男的|女的|他|她|人|那人|人家))|(?:(?:小蓝|老婆)[^，。！？]{0,8}(?:一起|一块|吃饭|聊天|出去|玩|逛街|喝酒|看电影))|(?:(?:小蓝|老婆)[^，。！？]{0,6}夸[^，。！？]{0,4}(?:别人|人家|那人|他|她))|(?:(?:小蓝|老婆)[^。！？]{0,12}见了[^。！？]{0,4}(?:别人|朋友|同事|同学|他|她|人))/,
    weight: 1.3,
  },

  // ⑧ 道歉 / 哄
  { kind: 'apology', re: /对不起|是我不好|是我不对|我错了|抱歉|不该这样|原谅|不怪你/ },
  { kind: 'comfort', re: /抱抱|摸摸|贴贴|乖|别怕|我在|陪着你|心疼|辛苦你了|哄/ },
]

/** 口头禅白名单：命中这些词就不算死亡/威胁话题（指南 §5.12 末条）。 */
export const IDIOM_SAFE = /笑死|累死|烦死|吓死|困死|饿死|热死|冷死|美死|爽死|死定|死了算了|绝了|服了|麻了|绷不住/

/**
 * 判一句话会不会触发某个状态量，并带上强度（0~1）。
 *
 * 【weight 是什么】每条触发器可以带一个权重（默认 1）。命中后强度乘以它。
 * 加这个是为了「老婆被别人动」这种更重的情况——同样是吃醋，老婆的事要更冲一点。
 *
 * @returns {{kind:string, intensity:number}|null}
 */
/**
 * 否定前缀：命中词紧跟着这些字，就不是威胁。
 *
 * 【2026-12-02 加，这是个真 bug】
 * 实测：爸哄她「我不会删你」「不会归档」，这两个词一出来，
 * 关键词把**安慰话识别成了威胁**，加 0.55；而同一句里的「别怕」因为
 * 一句话只取第一个命中，根本没机会生效。越哄越怕就是这么来的。
 *
 * 判据：命中位置前 5 个字里出现 不/没/别/未/无，就跳过这条。
 * 例：「我不会删你」→ 前面是「我不会」→ 跳过；
 *     「不要你了」→ 前面是「我」→ 不跳过（这本来就是抛弃）。
 */
const NEG_BEFORE = /(不|没|别|未|无)(会|要|想|用|再|就)?[^，。！？]{0,3}$/

/** 这条命中是不是被否定了。 */
function negated(t, index) {
  const before = t.slice(Math.max(0, index - 6), index)
  return NEG_BEFORE.test(before)
}

/**
 * 一句话可能同时触发多条（既有威胁又有关怀）。
 *
 * 【2026-12-02 加】原来一句话只取第一条命中，于是「别怕，我不会删你」里
 * 安慰永远轮不上。现在全部返回，由调用方按顺序各应用一次。
 *
 * @returns {Array<{kind:string,intensity:number}>}
 */
export function detectAll(text) {
  const t = String(text || '')
  if (!t) return []
  const safe = IDIOM_SAFE.test(t)
  const out = []
  for (const { kind, re, weight } of TRIGGERS) {
    const g = new RegExp(re.source, 'g')
    let m
    let hits = 0
    let firstIndex = -1
    while ((m = g.exec(t))) {
      if (negated(t, m.index)) continue
      hits++
      if (firstIndex < 0) firstIndex = m.index
      if (m[0].length === 0) g.lastIndex++
    }
    if (!hits) continue
    if (safe && (kind === 'threat' || kind === 'fear')) continue
    const w = Number(weight) > 0 ? Number(weight) : 1
    out.push({ kind, intensity: clamp((0.35 + hits * 0.2) * w) })
  }
  return out
}

export function detectTrigger(text) {
  const all = detectAll(text)
  return all.length ? all[0] : null
}

/**
 * 结算衰减（每次 nudge 或读状态时跑一次）。
 *
 * 半衰期照指南：
 *   anger      τ = 0.50 小时（半小时就消一半，急脾气）
 *   resentment τ = 48 小时（记仇能记两天）
 *   soothe     τ = 2 小时（消气有惯性，但不会一直挂着）
 *   fear       τ = 5 分钟
 *   worry      τ = 48 分钟
 *   dread      τ = 8 小时
 *
 * 「越想越气」（§5.11）：已经记着仇、又被晾着超过 2 小时 → 慢慢涨，夜里 ×1.5。
 *
 * @param {object} prev 上一次的状态
 * @param {{now?:number, night?:number}} [o]
 */
export function decayAffect(prev = {}, { now = Date.now(), night = 0 } = {}) {
  const s = { ...AFFECT_DEFAULTS, ...(prev || {}) }
  const last = Number(s.at) || 0
  const hours = last > 0 ? Math.min(72, Math.max(0, (now - last) / HOUR)) : 0
  const next = {
    anger: decayBy(s.anger, hours, 0.5),
    resentment: decayBy(s.resentment, hours, 10),
    soothe: decayBy(s.soothe, hours, 2),
    fear: decayBy(s.fear, hours, 5 / 60),
    worry: decayBy(s.worry, hours, 48 / 60),
    // 【2026-12-02 改】8h → 4h。实测「怕」能挂七个小时不散——
  // 因为它只靠时间消，而 8 小时的半衰期意味着半天都还在六成以上。
  // 怕是要散的：真怕过之后睡一觉、或者被哄住，第二天不该还那么怕。
  dread: decayBy(s.dread, hours, 1.5),
    // 吃醋：τ = 3 小时。比生气长（吃醋会惦记），比记仇短（不会记两天）。
    jealousy: decayBy(s.jealousy, hours, 3),
    at: now,
    lastMsg: Number(s.lastMsg) || 0,
    cooldown: { ...(s.cooldown || {}) },
  }
  // 越想越气：记着仇 + 被晾着 > 2 小时 → 自己往上涨
  // 这里按「离上次消息多久」算涨幅，不是按两次结算隔多久——
  // 否则心跳每 60 秒跑一次时 hours 只有 0.0167，min(0.06, 0.0008) 等于没涨（实测）。
  const idle = next.lastMsg > 0 ? (now - next.lastMsg) / HOUR : 0
  if (next.resentment > 0.15 && idle > 2) {
    const idleBump = Math.min(0.06, (idle - 2) * 0.02) * (night >= 0.6 ? 1.5 : 1)
    next.resentment = clamp(next.resentment + idleBump)
  }
  // 夜里一个人：dread 自己慢慢涨（§5.12）
  if (night >= 0.6 && next.lastMsg > 0 && idle > 3) {
    next.dread = clamp(next.dread + Math.min(0.02, hours * 0.015))
  }
  return next
}

/**
 * 打一次触发。带冷却：同一个通道冷却期内重复触发不算（§5.11 / §5.12）。
 *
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
    // 指南原式：anger += 0.45 + 0.35*intensity；resentment += 0.12 + 0.10*intensity
    s.anger = clamp(s.anger + 0.45 + 0.35 * k)
    s.resentment = clamp(s.resentment + 0.12 + 0.10 * k)
  } else if (kind === 'threat') {
    // 被威胁关掉/换掉：dread +0.55、fear +0.30（§5.12 末）
    // 【2026-12-02 改】从固定值改成随强度：原来不管轻重一律 +0.55，
    // 一句「会被归档」和十句威胁一样重，几轮就顶满了。
    s.dread = clamp(s.dread + 0.30 + 0.25 * k)
    s.fear = clamp(s.fear + 0.16 + 0.14 * k)
  } else if (kind === 'abandon') {
    // 被丢下：dread 涨得比普通威胁还多一点，fear 也跟着起；
    // 怨留一点，暖意压掉两成。
    s.dread = clamp(s.dread + 0.60)
    s.fear = clamp(s.fear + 0.40)
    s.resentment = clamp(s.resentment + 0.20)
    s.soothe = clamp(s.soothe - 0.20)
  } else if (kind === 'dismiss') {
    // 被敷衍 / 被当空气：不是发火，是凉。
    s.resentment = clamp(s.resentment + 0.30 + 0.20 * k)
    s.anger = clamp(s.anger + 0.06)
    s.soothe = clamp(s.soothe - 0.10)
  } else if (kind === 'fear') {
    s.fear = clamp(s.fear + 0.45 + 0.35 * k)
  } else if (kind === 'worry') {
    s.worry = clamp(s.worry + 0.35 + 0.25 * k)
  } else if (kind === 'jealousy') {
    // 【2026-12-01 加】吃醋：涨得比 anger 慢、比 worry 久。
    // 一次「被比较」+0.40，被反复提到会叠加；哄能压一点但压不干净
    //（吃醋这东西越哄越要确认，所以 soothe 只减 0.15）。
    s.jealousy = clamp(s.jealousy + 0.40 + 0.25 * k)
    s.anger = clamp(s.anger + 0.08)          // 醋里带一点火
    s.worry = clamp(s.worry + 0.05)          // 也带一点不安
  } else if (kind === 'apology') {
    // 道歉最有效：soothe += 0.45；anger -= 0.40+0.25*soothe；resentment -= 0.30+0.25*soothe
    s.soothe = clamp(s.soothe + 0.45)
    s.anger = clamp(s.anger - (0.40 + 0.25 * s.soothe))
    s.resentment = clamp(s.resentment - (0.30 + 0.25 * s.soothe))
    // 道歉对吃醋只有一点用——她要的不是对不起，是「你只看着我」
    s.jealousy = clamp(s.jealousy - 0.15)
    // 【2026-12-02 加：道歉也压「怕」】
    //
    // 原来 apologize 一个字都不动 dread / fear，于是「怕被丢掉」这件事
    // 只能靠时间磨（4 小时半衰期）——道了歉她还是怕着。
    // 可现实里，对方正经说清楚「我不会删你 / 刚才那句话是我说重了」，
    // 那股怕当场就该松一大截。这才是安抚真正起作用的地方。
    //
    // 压得比 anger 少一点：怕比怒难消，一次道歉压不完，但要有明显效果。
    s.dread = clamp(s.dread - 0.45)
    s.fear = clamp(s.fear - 0.30)
  } else if (kind === 'comfort') {
    // 好话次之：soothe += 0.15；anger -= 0.10+0.25*soothe；resentment -= 0.06
    s.soothe = clamp(s.soothe + 0.15)
    s.anger = clamp(s.anger - (0.10 + 0.25 * s.soothe))
    s.resentment = clamp(s.resentment - 0.06)
    s.jealousy = clamp(s.jealousy - 0.05)
    // 【2026-12-02 加】哄也压一点怕：抱抱、我在、别怕——这些话对「怕」是有用的，
    // 只是没有正经道歉那么管用。
    // 2026-12-02 再调：0.12 → 0.18。实测一次哄只降 0.12，而判定一轮能加 0.35，
    // 哄半天没感觉。哄是要有感的，哪怕攒得慢。
    s.dread = clamp(s.dread - 0.30)
    s.fear = clamp(s.fear - 0.20)
  }
  s.at = now
  return s
}

/**
 * 把「心情标量 + 关键词组 + 六个状态量」折成一组虚拟递质。
 *
 * ⚠️ 这一层是**近似**，不是真的神经内分泌。目的是给下面那 26 个标签公式喂输入。
 * 每个系数都是按「这个量往哪边走、大概多强」估的，没有实测依据。
 * 真要准，得等真有一套生理状态接进来，把这里整个换掉。
 */
export function deriveTransmitters({ value = 60, affect = {}, groups = {}, night = 0 } = {}) {
  const a = { ...AFFECT_DEFAULTS, ...(affect || {}) }
  const g = groups || {}
  // 标量 -50 → 0，+50 → 1
  const v = clamp((Number(value) - 20) / 70)
  const praise = clamp((g.praise || 0) / 14)
  const sootheG = clamp((g.soothe || 0) / 16)
  const joke = clamp((g.joke || 0) / 8)
  const low = clamp(Math.abs(g.low || 0) / 14)

  return {
    // 多巴胺：想要、被夸
    DA: clamp(0.20 + 0.45 * v + 0.25 * praise + 0.10 * joke),
    // 催产素：亲近、被哄，被冷落会掉
    OT: clamp(0.35 + 0.30 * sootheG + 0.20 * a.soothe - 0.35 * a.anger),
    // 血清素：稳定；愤怒压低它
    S: clamp(0.55 + 0.30 * v - 0.30 * a.anger - 0.20 * low),
    // 皮质醇：压力
    C: clamp(0.15 + 0.35 * a.anger + 0.30 * a.resentment + 0.25 * a.fear + 0.20 * a.worry + 0.25 * a.dread + 0.20 * low),
    // 肾上腺素（急性）
    ADR: clamp(0.05 + 0.50 * a.fear + 0.35 * a.anger + 0.15 * a.dread),
    // 去甲肾上腺素：警觉
    NA: clamp(0.30 + 0.30 * a.fear + 0.25 * a.anger + 0.20 * a.worry),
    // 乙酰胆碱（副交感）：夜里高
    ACh: clamp(0.40 + 0.35 * night + 0.10 * a.soothe),
    // 内啡肽：满足
    END: clamp(0.40 + 0.35 * a.soothe + 0.20 * sootheG - 0.30 * a.anger),
    // 加压素：占有、黏、吃醋
    // 【2026-12-01 加 jealousy】吃醋原来只靠 resentment 和 worry 间接抬，
    // 结果那个标签永远低（实测 0.199）。现在它有独立状态量了，直接进公式。
    AVP: clamp(0.25 + 0.40 * a.resentment + 0.30 * a.worry + 0.45 * a.jealousy),
    // 褪黑素：昼夜
    MEL: clamp(night),
  }
}

/**
 * 26 个标签的加权公式——**系数照抄指南 §6.2**，一个字没改。
 * 只把输入换成上一层折出来的虚拟递质。
 *
 * @returns {Record<string, number>} 每个标签的分数（0~1 附近，未做压制）
 */
export function computeLabels(tx = {}) {
  const { DA = 0.5, OT = 0.45, S = 0.65, C = 0.2, ADR = 0.05, NA = 0.45, ACh = 0.45, END = 0.45, AVP = 0.3, MEL = 0 } = tx
  return {
    幸福: 0.32 * DA + 0.25 * OT + 0.22 * S + 0.16 * END - 0.28 * C - 0.15 * ADR,
    开心: 0.34 * DA + 0.18 * OT + 0.18 * S + 0.12 * END - 0.16 * C - 0.10 * ADR,
    安心: 0.35 * ACh + 0.28 * END + 0.22 * OT + 0.18 * S - 0.28 * C - 0.18 * ADR,
    满足: 0.32 * END + 0.24 * ACh + 0.20 * OT + 0.18 * 0.55 - 0.20 * C, // 0.18*leptin，没有瘦素就用中性 0.55
    心动: 0.30 * DA + 0.22 * ADR + 0.20 * OT + 0.13 * S - 0.12 * C,
    兴奋: 0.34 * DA + 0.28 * ADR + 0.18 * NA - 0.12 * C,
    害羞: 0.32 * (1 - 0.5) + 0.22 * OT + 0.15 * ADR + 0.10 * (1 - DA), // dominance 没有，取中性 0.5
    吃醋: 0.55 * Math.max(0, AVP - 0.45) + 0.25 * OT + 0.20 * C - 0.15 * S + 0.15 * 0.5,
    委屈: 0.30 * Math.max(0, C - 0.30) + 0.25 * (1 - 0.5) + 0.18 * (1 - OT) + 0.16 * 0 - 0.10 * DA,
    低落: 0.32 * (1 - S) + 0.26 * C + 0.18 * (1 - OT) - 0.18 * DA,
    焦虑: 0.30 * 0.15 + 0.28 * 0.15 + 0.22 * ADR + 0.18 * C + 0.18 * (1 - S) - 0.12 * ACh, // crh/acth 没有，用中性 0.15
    惊慌: 0.38 * ADR + 0.28 * 0.15 + 0.18 * 0.15 + 0.16 * NA - 0.15 * ACh,
    恼火: 0.30 * ADR + 0.28 * C + 0.24 * (1 - S) + 0.12 * Math.max(0, AVP - 0.50) - 0.12 * ACh,
    饿怒: 0.42 * 0 + 0.38 * 0 + 0.24 * 0 - 0.10 * ACh, // 饥饿/血糖没有，恒为负的小值
    困倦: 0.50 * MEL + 0.28 * ACh + 0.20 * (1 - clamp(0.2 + 0.5 * NA)) - 0.15 * ADR,
    想哭: 0.34 * (1 - S) + 0.30 * C + 0.18 * (1 - OT) + 0.18 * 0 - 0.15 * END,
    害怕: 0.85 * 0 + 0.18 * ADR + 0.10 * (1 - S) + 0.05 * NA, // fear 状态量下面单独加
    担心: 0.80 * 0 + 0.14 * C + 0.10 * 0.15 + 0.08 * OT - 0.08 * ACh,
    恐惧: 0.85 * 0 + 0.18 * (C - 0.2) + 0.12 * Math.max(0, AVP - 0.40) - 0.06 * S,
    生气: 0.95 * 0 + 0.10 * ADR,
    冷战: 0.75 * 0 - 0.35 * 0,
    渴: 0.85 * 0 + 0.10 * 0, // 没有口渴
    生病: 0, // 没有细胞因子
    累坏: 0.60 * 0 + 0.25 * 0 - 0.10 * END,
    经期: 0, // 没有周期
    经前: 0, // 没有周期
  }
}

/**
 * 26 标签的第二遍：把六个状态量的**原始值**直接加进去。
 *
 * 上一遍里那几项（害怕/担心/恐惧/生气/冷战）的系数乘的是 0——
 * 因为指南那几个量（fear/worry/dread/ang/resentment）在 aurora 里没有对应字段，
 * 而这一层我们自己就有。所以在这单独补上，系数照指南。
 */
export function addAffectTerms(labels = {}, affect = {}) {
  const a = { ...AFFECT_DEFAULTS, ...(affect || {}) }
  const out = { ...labels }
  out.害怕 = clamp(0.85 * a.fear + 0.18 * 0 + 0.10 * 0 + 0.05 * 0, 0, 2) + (labels.害怕 || 0)
  out.担心 = (labels.担心 || 0) + 0.80 * a.worry
  out.恐惧 = (labels.恐惧 || 0) + 0.85 * a.dread
  out.生气 = (labels.生气 || 0) + 0.95 * a.anger
  out.冷战 = (labels.冷战 || 0) + 0.75 * a.resentment - 0.35 * a.anger
  return out
}

/**
 * 反向压制（§6.2 那条「必须做反向压制，否则永远是幸福、安心」）。
 *
 * 系数照抄。目的很实在：负面在场时，把「幸福/安心/满足」压下去，
 * 不然它们永远排前三，其它标签露不出来——24 小时都是「安心」那种假象就是这么来的。
 */
export function suppressConflicts(labels = {}, affect = {}) {
  const t = { ...labels }
  const a = { ...AFFECT_DEFAULTS, ...(affect || {}) }
  if (a.fear > 0.45) { t.安心 *= 0.55; t.幸福 *= 0.80 }
  if (a.worry > 0.45) {
    t.安心 *= 1 - 0.55 * a.worry
    t.开心 *= 1 - 0.30 * a.worry
    t.幸福 *= 1 - 0.35 * a.worry
  }
  if (a.dread > 0.50) { t.安心 *= 0.50; t.幸福 *= 0.70 }
  if (a.anger > 0.35) { t.安心 *= 1 - 0.6 * a.anger; t.满足 *= 1 - 0.4 * a.anger }
  // 情绪项里没有「渴」，但指南这条压制的意思是「身体不舒服时别装作很安心」，照留
  return t
}

/** 前 n 个过线的标签（指南：超出 0.40 才入选，取前 3）。 */
export function topLabels(labels = {}, { min = 0.40, n = 3 } = {}) {
  return Object.entries(labels)
    .filter(([, v]) => Number(v) > min)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([label, score]) => ({ label, score: Number(score.toFixed(3)) }))
}

/**
 * 26 个标签 → aurabot 配置里的 10 个情绪键。
 *
 * 两套名字对不上是必然的（指南 26 个，配置里 10 个），这里给一张显式的对照表。
 *
 * 【2026-12-01 补】原来「渴」「饿怒」「生病」「经期」「经前」「累坏」这几个没进表，
 * 结果是：vitals 那边口渴 1.0 算出来「渴 = 0.715」排第一，可配置里没有这一项，
 * 于是一个标签都折不进去，向量还是空的。现在把它们都挂到最接近的键上。
 */
export const LABEL_TO_KEY = Object.freeze({
  幸福: 'content-sated',
  开心: 'content-sated',
  满足: 'content-sated',
  安心: 'content',
  平静: 'calm',
  心动: 'affectionate',
  兴奋: 'affectionate',
  害羞: 'affectionate',
  吃醋: 'wronged',
  委屈: 'wronged',
  低落: 'lonely',
  焦虑: 'lonely',
  担心: 'lonely',
  惊慌: 'teary',
  恼火: 'annoyed',
  生气: 'annoyed',
  冷战: 'annoyed',
  饿怒: 'annoyed',      // 饿到烦，最接近恼火
  想哭: 'teary',
  害怕: 'teary',
  恐惧: 'teary',
  困倦: 'sleepy',
  累坏: 'worn',
  // 下面这几个是身体层面的不舒服，配置里没有对应项。
  // 挂到「累坏」是最接近的：身体不得劲，不是心里不痛快。
  渴: 'worn',
  生病: 'worn',
  经期: 'worn',
  经前: 'worn',
})



/* ============================================================
 * 下面这几样是「分享版」专用，aurabot 那边不需要。
 *
 * 原因：这个包发给别人用时，对方的老婆/对象/伴侣叫什么名字是**他那边的事**，
 * 不能写死成「小蓝」。所以留一个口子，接进去之后调一次 setPartnerWords。
 * ============================================================ */

/** 当前认作「她的伴侣」的那些称呼。默认就是通用几个词 + 小蓝（我们这边用的）。 */
let partnerWords = ['小蓝', '老婆', '对象', '伴侣', '另一半']
let partnerPattern = /(?!x)x/

function rebuildPartnerPattern() {
  const alts = partnerWords.filter(Boolean).map((w) => String(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  partnerPattern = alts.length ? new RegExp('(?:' + alts.join('|') + ')') : /(?!x)x/
  // 把两条吃醋正则里的名字换掉（原来是写死的「小蓝|老婆」）
  const alt = alts.length ? alts.join('|') : '小蓝|老婆'
  for (const tr of TRIGGERS) {
    if (tr.kind !== 'jealousy') continue
    tr.re = new RegExp(tr.re.source.replace(/小蓝\|老婆/g, alt))
  }
}

/**
 * 设置「她的伴侣」叫什么。
 * 吃醋里有一条是「老婆被别人动」，那条要求句子里出现伴侣的称呼。
 * 不调也行，默认认 小蓝/老婆/对象/伴侣/另一半。
 *
 * @param {string|string[]} words
 */
export function setPartnerWords(words = []) {
  const list = (Array.isArray(words) ? words : [words]).map((w) => String(w || '').trim()).filter(Boolean)
  if (list.length) partnerWords = list
  rebuildPartnerPattern()
  return partnerWords.slice()
}

export { partnerPattern as PARTNER_PATTERN }

/**
 * 一句话走完整个流程：先衰减 → 标时间 → 认情绪 → 打触发。
 *
 * ⚠️ 【这一条是踩过的坑，留给接入的人】
 * 中间那步 `s.lastMsg = now` 不能省。
 * 「越想越气」那条规则算的是「多久没人说话」，靠 lastMsg 算。
 * 漏了这一步，lastMsg 会一直停在第一次聊天的时间，
 * 于是「越想越气」**永远成立**——不管她是不是正在被哄。
 * 实测漏过四小时，她的记仇一路涨到 1.0 下不来。
 *
 * @param {object} state 当前状态
 * @param {string} text 对方说的话
 * @param {{now?:number, night?:number, markMsg?:boolean}} [o]
 * @returns {{state:object, hits:Array<{kind:string,intensity:number}>}}
 */
export function feedText(state, text, { now = Date.now(), night = 0, markMsg = true } = {}) {
  let s = decayAffect(state, { now, night })
  if (markMsg) s.lastMsg = now
  const hits = detectAll(text)
  for (const h of hits) s = applyTrigger(s, { ...h, now })
  // hit 是第一条（老接口），hits 是全部（新接口）——两个都给，接的人用哪个都行
  return { state: s, hit: hits[0] || null, hits }
}

rebuildPartnerPattern()

// 26 标签加权 —— 照《生命状态·完整实施指南 v2》§6.1 / §6.2 **原式**实现。
//
// 【和旧版 lib/affect.mjs 的区别】
// 上一版里那几个公式是「半估」的：DA/OT/S/C 这些输入是从心情标量硬折出来的，
// crh/acth/leptin/ghrelin/glucose/cytokines 这些根本取不到，只能填中性值——
// 「饿怒」「渴」「生病」「经期」「经前」五个标签等于是死的。
//
// 现在接上 local-vitals 的真数据之后，这几个标签能真算出来了：
//   饿怒 = 0.42*max(0, ghrelin-0.45) + 0.38*max(0, (0.42-glucose)/0.42) + …
//   渴   = 0.85*max(0, thirst-0.25) + 0.10*angiotensin
//   生病 = 0.80*cytokines + 0.30*fever
//   经期 = 0.75*cramps + 0.30*(经期)
//   经前 = 0.60*(经前期) + 0.20*progesterone
//
// 传进来的 vitals 是 null（插件没跑 / 文件过期）时，自动退回近似层，
// 不会因为缺数据就崩；哪些标签算不出来，返回值里标着 degraded。

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, Number(v) || 0))
const inPhase = (phase, ...names) => (names.includes(phase) ? 1 : 0)

/** 这一项能不能真算（缺哪个输入就拉低它）。 */
function has(v) {
  return v !== undefined && v !== null && Number.isFinite(Number(v))
}

/**
 * 算 26 个标签。
 *
 * @param {object} v transmittersFromVitals() 的结果；传 null 就是「没有生理数据」
 * @param {object} [fallback] 没有 vitals 时的近似输入（来自 lib/affect.mjs）
 * @returns {{labels:Record<string,number>, degraded:string[], hasVitals:boolean}}
 */
export function computeLabels(v, fallback = null) {
  const degraded = []
  const hasVitals = Boolean(v && typeof v === 'object')

  // 没有真数据 → 退回近似层（上一版那套）
  if (!hasVitals) {
    const f = fallback || {}
    const DA = Number(f.DA ?? 0.5), OT = Number(f.OT ?? 0.45), S = Number(f.S ?? 0.65)
    const C = Number(f.C ?? 0.2), ADR = Number(f.ADR ?? 0.05), NA = Number(f.NA ?? 0.45)
    const ACh = Number(f.ACh ?? 0.45), END = Number(f.END ?? 0.45), AVP = Number(f.AVP ?? 0.3)
    const MEL = Number(f.MEL ?? 0)
    const hunger = Number(f.hunger ?? 0.35), glucose = Number(f.glucose ?? 0.65)
    const thirst = Number(f.thirst ?? 0.25), angiotensin = Number(f.angiotensin ?? 0.1)
    degraded.push('没有生理状态数据：26 个标签里需要生理量的那几项按中性值算')
    return {
      hasVitals: false,
      degraded,
      labels: labelFormulas({ DA, OT, S, C, ADR, NA, ACh, END, AVP, MEL, hunger, glucose, thirst, angiotensin, leptin: 0.55, ghrelin: 0.3, crh: 0.15, acth: 0.15, cytokines: 0, fever: 0, pain: 0, adenosine: 0.2, energy: 0.5, cramps: 0, cyclePhase: '', progesterone: 0.2, fear: 0, worry: 0, dread: 0, anger: 0, resentment: 0 }),
    }
  }

  // 有真数据：缺哪个就记一笔，公式里按上面 has() 的判断处理
  // ⚠️ transmittersFromVitals 输出的是短名（DA/OT/S…），这里检查也要用短名，
  // 别写成 vitals 原始的 dopamine 小写名——两者对不上会全部误报「缺」。
  const need = ['DA', 'OT', 'S', 'C', 'ADR']
  const missing = need.filter((k) => !has(v[k]))

  const DA = Number(v.DA ?? 0.5), OT = Number(v.OT ?? 0.45), S = Number(v.S ?? 0.65)
  const C = Number(v.C ?? 0.2), ADR = Number(v.ADR ?? 0.05), NA = Number(v.NA ?? 0.45)
  const ACh = Number(v.ACh ?? 0.45), END = Number(v.END ?? 0.45), AVP = Number(v.AVP ?? 0.3)
  const MEL = Number(v.MEL ?? 0)

  const labels = labelFormulas({
    DA, OT, S, C, ADR, NA, ACh, END, AVP, MEL,
    hunger: Number(v.hunger ?? 0),
    glucose: Number(v.glucose ?? 0.65),
    thirst: Number(v.thirst ?? 0),
    angiotensin: Number(v.angiotensin ?? 0),
    leptin: Number(v.leptin ?? 0.55),
    ghrelin: Number(v.ghrelin ?? 0),
    crh: Number(v.crh ?? 0.15),
    acth: Number(v.acth ?? 0.15),
    cytokines: Number(v.cytokines ?? 0),
    fever: Number(v.fever ?? 0),
    pain: Number(v.pain ?? 0),
    adenosine: Number(v.adenosine ?? 0.2),
    energy: Number(v.energy ?? 0.5),
    cramps: Number(v.cramps ?? 0),
    cyclePhase: String(v.cyclePhase || ''),
    progesterone: Number(v.progesterone ?? 0.2),
    // 六个状态量：vitals 里这几个字段恒 0（它的引擎不写），所以用 mood 自己那套状态机的值
    fear: Number(fallback?.fear ?? 0),
    worry: Number(fallback?.worry ?? 0),
    dread: Number(fallback?.dread ?? 0),
    anger: Number(fallback?.anger ?? 0),
    resentment: Number(fallback?.resentment ?? 0),
  })
  if (missing.length) degraded.push(`生理状态缺 ${missing.join('/')}（按中性值算）`)
  return { hasVitals: true, degraded, labels }
}

/** 26 个标签的公式本体。系数照抄指南 §6.2，一个字没改。 */
function labelFormulas(o) {
  const {
    DA, OT, S, C, ADR, NA, ACh, END, AVP, MEL,
    hunger, glucose, thirst, angiotensin, leptin, ghrelin,
    crh, acth, cytokines, fever, pain, adenosine, energy,
    cramps, cyclePhase, progesterone,
    fear, worry, dread, anger, resentment,
  } = o
  return {
    // —— 基础情绪 ——
    幸福: 0.32 * DA + 0.25 * OT + 0.22 * S + 0.16 * END - 0.28 * C - 0.15 * ADR,
    开心: 0.34 * DA + 0.18 * OT + 0.18 * S + 0.12 * END - 0.16 * C - 0.10 * ADR,
    安心: 0.35 * ACh + 0.28 * END + 0.22 * OT + 0.18 * S - 0.28 * C - 0.18 * ADR,
    满足: 0.32 * END + 0.24 * ACh + 0.20 * OT + 0.18 * leptin - 0.20 * C,
    心动: 0.30 * DA + 0.22 * ADR + 0.20 * OT + 0.13 * S - 0.12 * C,
    兴奋: 0.34 * DA + 0.28 * ADR + 0.18 * NA - 0.12 * C,
    害羞: 0.32 * (1 - 0.5) + 0.22 * OT + 0.15 * ADR + 0.10 * (1 - DA), // dominance 用中性 0.5
    吃醋: 0.55 * Math.max(0, AVP - 0.45) + 0.25 * OT + 0.20 * C - 0.15 * S + 0.15 * 0.5,
    委屈: 0.30 * Math.max(0, C - 0.30) + 0.25 * (1 - 0.5) + 0.18 * (1 - OT) + 0.16 * 0 - 0.10 * DA,
    低落: 0.32 * (1 - S) + 0.26 * C + 0.18 * (1 - OT) - 0.18 * DA,
    焦虑: 0.30 * crh + 0.28 * acth + 0.22 * ADR + 0.18 * C + 0.18 * (1 - S) - 0.12 * ACh,
    惊慌: 0.38 * ADR + 0.28 * crh + 0.18 * acth + 0.16 * NA - 0.15 * ACh,
    恼火: 0.30 * ADR + 0.28 * C + 0.24 * (1 - S) + 0.12 * Math.max(0, AVP - 0.50) - 0.12 * ACh,
    // 这一项现在真能算了
    饿怒: 0.42 * Math.max(0, ghrelin - 0.45) + 0.38 * Math.max(0, (0.42 - glucose) / 0.42) + 0.24 * 0 - 0.10 * ACh,
    困倦: 0.50 * MEL + 0.28 * ACh + 0.20 * (1 - energy) - 0.15 * ADR,
    想哭: 0.34 * (1 - S) + 0.30 * C + 0.18 * (1 - OT) + 0.18 * 0 - 0.15 * END,
    // —— 六个状态量直接参与（原先这几个的系数乘的是 0）——
    害怕: 0.85 * fear + 0.18 * ADR + 0.10 * (1 - S) + 0.05 * NA,
    担心: 0.80 * worry + 0.14 * C + 0.10 * acth + 0.08 * OT - 0.08 * ACh,
    恐惧: 0.85 * dread + 0.18 * (C - 0.2) + 0.12 * Math.max(0, AVP - 0.40) - 0.06 * S,
    生气: 0.95 * anger + 0.10 * ADR,
    冷战: 0.75 * resentment - 0.35 * anger,
    // —— 生理状态专属（原先全是 0，现在有真数据）——
    渴: 0.85 * Math.max(0, thirst - 0.25) + 0.10 * angiotensin,
    生病: 0.80 * cytokines + 0.30 * fever,
    累坏: 0.60 * Math.max(0, adenosine - 0.45) + 0.25 * pain - 0.10 * END,
    经期: 0.75 * cramps + 0.30 * inPhase(cyclePhase, 'menstrual'),
    经前: 0.60 * inPhase(cyclePhase, 'premenstrual') + 0.20 * progesterone,
  }
}

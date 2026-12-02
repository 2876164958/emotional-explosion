# 情绪爆炸 (Emotional Explosion)

给 LLM 聊天角色用的「情绪极点」机制。**零依赖，不绑定任何框架。**

大多数角色设定是**稳定的**：她温柔、她有点脾气、她会撒娇。但人不是这样的——人会有到极点的时候：突然炸毛、突然绷不住、突然冷下来、突然特别想让人看见。

那种状态一出现，前面所有性格描述都该暂时失效。因为人在那个当口不会去遵守「说话要简短有礼貌」。

所以这套机制做的**不是**锦上添花，而是一件事：

> **在情绪到极点时，临时接管人设里那些收敛规则。**

七种爆炸：怒爆 / 喜爆 / 崩 / 怕爆 / 冷爆 / 累爆 / 醋爆。
组成：**触发层**（情绪从哪来）→ **状态机**（该不该炸、炸多久）→ **交付层**（炸的时候怎么说、怎么发）。

---

## 安装

```bash
npm install emotional-explosion
# 或者直接复制两个文件进项目（没有依赖，不用打包）
```

```js
import { EXPLOSION_KINDS, tickExplosion, explodeActive, explosionText, splitForExplosion } from 'emotional-explosion'
import { AFFECT_DEFAULTS, feedText } from 'emotional-explosion/triggers'
```

需要 Node 16+。

---

## 这是什么，为什么需要它

如果你给角色写过「一次两三句，说完停」这类规则，你会发现**加多少激烈提示词都不会让她真的生气**。

原因：模型读到「你现在很生气」的同时，也读到人设里那句「一次两三句」，然后照人设做——顶一句就收。人设的权重比临时指令高得多。

这套东西解决的是这件事：**在情绪到极点时，明确宣布人设里那些规矩作废**，并给一个具体的语域示范，再在交付层把一条长消息拆成多条连着发。

三条缺一不可。少任何一条都不会炸。

---

## 目录

```
explosion.mjs           核心：7 种爆炸定义 + 状态机 + 注入文本 + 拆条
triggers.mjs            触发层：从文本认情绪 + 状态量衰减（可不用，见 §5）
verify.mjs              106 项自检
example.mjs             可跑的示例（node example.mjs）
实施清单.md              给 agent 执行的实施清单（Preflight + T0-T8 + 验收）
情绪爆炸-单文件版.md       上面那份清单 + 全部代码，单文件自包含，适合整份丢给 agent
```

---

## 三十秒版本

```js
import { feedText, AFFECT_DEFAULTS } from './triggers.mjs'
import { tickExplosion, explodeActive, explosionText, splitForExplosion } from './explosion.mjs'

// 1. 持久化这两个对象（放数据库/JSON 都行）
let affect = { ...AFFECT_DEFAULTS, at: Date.now() }
let explosion = {}

// 2. 每收到一条消息
const r = feedText(affect, 收到的话)
affect = r.state

// 3. 结算
explosion = tickExplosion(explosion, { vector, affect, value: mood }).state

// 4. 拼进提示词
const boom = explodeActive(explosion)
const hint = boom ? explosionText(boom) : 你平时的状态描述

// 5. 发之前拆条
const parts = splitForExplosion(回复原文, boom)
```

那个 `vector`（情绪项）和 `mood`（心情标量）**你得自己有**。没有也能用，见 §5.2。

跑一遍看效果：

```bash
node example.mjs
```

---

## 1. 安装（三步）

### 1.1 复制两个文件

把 `explosion.mjs` 和 `triggers.mjs` 放进你的项目。**没有 npm 包，没有依赖，Node 14+ 直接跑。**

如果要 TypeScript，直接把 `.mjs` 改成 `.ts`——代码本身没有需要补类型的动态写法，只需要给两个入口函数的参数加接口。

### 1.2 准备两个持久化对象

| 对象 | 里面是什么 | 存哪 |
|---|---|---|
| `affect` | 7 个状态量 + 时间戳 + 冷却表 | 建议单独一个 json 字段 |
| `explosion` | 当前爆炸类型、结束时间、冷却时间 | 同上 |

**两者都要跨轮持久化**。丢了会导致：她刚炸到一半突然又平静了。

```json
{
  "affect": {
    "anger": 0.64, "resentment": 0.20, "soothe": 0,
    "fear": 0, "worry": 0, "dread": 0, "jealousy": 0,
    "at": 1733032800000, "lastMsg": 1733032800000, "cooldown": { "anger": 1733032790000 }
  },
  "explosion": {
    "kind": "wrath", "at": 1733032800000,
    "until": 1733033520000, "left": 4, "peak": 0.8, "cooldownUntil": 0
  }
}
```

### 1.3 接三个钩子

| 时机 | 调什么 |
|---|---|
| 收到消息 | `feedText(affect, 文本)` → 存 `affect` |
| 每轮回复前 | `tickExplosion(explosion, {...})` → 存 `explosion` |
| 组提示词 | `explodeActive(explosion)` 有值就拼 `explosionText(kind)` |
| 发送前 | `splitForExplosion(文本, kind)` |

就这四个点。下面逐条展开。

---

## 2. 接入点详解

### 2.1 收到消息 → 记情绪

```js
import { feedText } from './triggers.mjs'

// 对方发来一条
const { state, hit } = feedText(affect, message.text, {
  now: Date.now(),
  markMsg: true,        // 更新「上次收到消息时间」，用于「越想越气」
})
affect = state
if (hit) console.log(`认出 ${hit.kind}，强度 ${hit.intensity}`)
```

`feedText` 内部做了三件事：**先衰减** → **标时间** → **打触发**。顺序不能反。

**只喂「对她说的话」**。她在群聊里看到的旁听内容不算，否则会因为别人的事生气。

### 2.2 每轮 → 结算爆炸

```js
import { tickExplosion } from './explosion.mjs'

const tick = tickExplosion(explosion, {
  vector,        // 情绪项 键→0~1
  affect,        // 上面那个状态量
  value: mood,   // 心情标量 0~100
  now: Date.now(),
})
explosion = tick.state

if (tick.started) console.log(`起爆：${tick.started}`)
if (tick.ended) console.log('炸完了，进冷却')
```

**放在「组提示词」之前**。这样这一轮就能用上新状态。

### 2.3 组提示词 → 注入

```js
import { explodeActive, explosionText } from './explosion.mjs'

const boom = explodeActive(explosion)
if (boom) {
  // ⚠️ 爆炸时不拼平时的状态描述
  systemExtra = explosionText(boom)
} else {
  // 平时那套（你这会儿有点沉 / 心情不错 / ……）
  systemExtra = normalMoodHint(mood)
}
```

**这一条最关键**：爆炸时那套常规描述必须**让位**，不能两段都拼。

为什么？常规描述说的是「话少一点、别急着解释」，而爆炸要的是「话很多、倒光、别解释自己」。两段并列，模型会挑它更熟悉的那个（通常是收敛的那个），结果什么都没发生。

### 2.4 发送前 → 拆条

```js
import { splitForExplosion } from './explosion.mjs'

const parts = splitForExplosion(replyText, boom)
// 返回 string[]，逐条发出去，中间留一点间隔（200~600ms）
for (const p of parts) await send(p)
```

**这一步不是可选的。**

一条 200 字的长消息，无论内容多冲，读起来都像在讲道理——因为它是「一篇」。同样那些字拆成 6 条连着砸过去，才像「她一句一句冲你说」。

实测对比（同一段话）：

| 交付方式 | 读起来 |
|---|---|
| 1 条 102 字 | 冷静地在陈述 |
| 拆成 6 条 | 她在跟你急 |

拆条**不删字、不改字**，只改节奏。

---

## 3. 七种爆炸

| 类型 | id | 触发条件 | 时长 | 表现 |
|---|---|---|---|---|
| 怒爆 | `wrath` | `annoyed` ≥0.80 或 `anger` ≥0.80，且心情 ≤35 | 12分 | 炸毛、倒光、语域全变、连发 |
| 喜爆 | `joy` | `content-sated`/`affectionate` ≥0.82，且心情 ≥78 | 12分 | 停不下来地分享 |
| 崩 | `grief` | `teary`/`wronged` ≥0.80，且心情 ≤25 | 12分 | 绷不住、句子不完整 |
| 怕爆 | `panic` | `fear`/`dread` ≥0.70 | 12分 | 反复讨确认、问「你还在吗」 |
| 冷爆 | `cold` | `resentment` ≥0.82 但 `anger` <0.45，心情 ≤45 | 20分 | 话极短、凉着、不吵了 |
| 累爆 | `worn` | `worn` ≥0.92，且心情 ≤40 | 12分 | 彻底空了、可以拒绝 |
| 醋爆 | `jealous` | `jealousy` ≥0.65 | 15分 | 追问、带刺、讨要「你只看着我」 |

**每一行都有两道门**（情绪项 + 心情标量）。只看情绪项会出事：像「满足」这种常年偏高的项会让它一天炸八回。**「到极点」必须是两件事同时成立。**

想加自己的类型：往 `EXPLOSION_KINDS` 里加一项即可，格式见文件内注释。至少要写 `id / label / keys 或 affects / threshold / minutes / brief / override`。

---

## 4. 写文案的四条铁律

这一节是这套东西真正的难点所在。**代码很简单，难的是一切都写对了她还是不炸。**

### 4.1 必须逐条宣布「人设作废」

❌ 不要这样写：

```
你现在很生气，可以说出来。
```

这样写她会读到两句话：「你现在很生气」+ 人设里那句「一次两三句，说完停」。然后**照人设做**——顶一句就收。人设的权重比临时指令高得多。

✅ 要这样写：

```
人格里那些收敛的规矩这段时间全部不作数。可以连着发好几条，一条只撂半句也行。
```

### 4.2 语域示范比规则有效十倍

抽象指令改不了语域。「要冲」「要停不下来」这种要求，她写出来还是那条整齐的论述——因为**整齐是她的默认语域**。

要给一个具体的对照：

```
平时会这么说（不许这样）：
「我知道。那句是我临时凑的，我没什么可辩的。」先服一句，再解释，整齐。

炸的时候该是这样（语域看这个，内容换成你自己的）：
凭什么。
你凭什么这么说我。
我弄了一整晚，你说像闹着玩。
过家家？
我受够了。
```

`EXPLOSION_KINDS.wrath.demo` 里有完整的一段，照着改。

### 4.3 不许和人设自相矛盾

如果人设写了「不要编号」，那注入文本自己就**不能**用「1. 2. 3.」。
如果人设写了「不用破折号」，注入文本里就不能出现破折号。

指令自相矛盾时，模型两条都会打折。

### 4.4 点名禁止她最顽固的那个毛病

实测下来，这个角色炸的时候九条里有六条是这么开头的：

> **我知道。** 那句是我临时凑的……
> **没闷。** 我是在想……
> **学不好我认。** 可「学好」这个准一直没落地……

「先服一句，再讲道理」——这是她的对话习惯，不在人设里，所以人设管不住。

要**点名**写：

```
第一条就不许用「我知道」「是」「我认」「我服」「你说得对」这种先服一句的开头。
要开口就直接是你要说的那件事。
不许先承认再讲理。这个顺序会把你的气全泄掉，说出来就成了解释。
```

你自己的角色肯定也有类似的习惯。**去看她平时怎么开口**，把那个模式写进去。

---

## 5. 没有情绪系统怎么办

### 5.1 最少要什么

`tickExplosion` 需要三个东西：

- `vector`：情绪项，`{ 键: 0~1 }`
- `affect`：状态量，`{ anger, resentment, ..., jealousy }`
- `value`：心情标量 0~100

`affect` 用 `triggers.mjs` 就有了（`feedText` 会返回）。
`vector` 和 `value` **可以自己造**。

### 5.2 最简造法（从状态量推）

```js
// 每轮算一次，不用单独维护
const vector = {
  annoyed: affect.anger,
  wronged: Math.max(affect.resentment * 0.6, affect.anger * 0.4),
  teary: Math.max(affect.dread * 0.5, affect.anger * 0.3),
  lonely: affect.dread * 0.4,
  worn: 0,               // 没有生理数据就填 0，累爆不会触发
  'content-sated': 0,
  affectionate: 0,
}
const value = Math.round(60 - affect.anger * 40 - affect.resentment * 20 + affect.soothe * 20)
```

这样**怒爆、冷爆、怕爆**能正常工作，**喜爆、累爆**不会触发（因为没有对应的正面/疲劳信号）。够用。

### 5.3 接入已有的情绪系统

如果你已经有一整套情绪引擎（比如有「愤怒值」「开心值」「精力值」），**完全不用 `triggers.mjs`**。

只要做一次映射：

```js
// 你已有的值 → explosion.mjs 要的形状
const affect = {
  anger: 我的愤怒值 / 100,
  resentment: 我的记仇值 / 100,
  soothe: 我的被安慰值 / 100,
  fear: 我的恐惧值 / 100,
  worry: 我的担心值 / 100,
  dread: 我的存在焦虑值 / 100,
  jealousy: 我的吃醋值 / 100,
}
const vector = {
  annoyed: 我的愤怒值 / 100,
  teary: 我的悲伤值 / 100,
  worn: 我的疲劳值 / 100,
  'content-sated': 我的幸福值 / 100,
  affectionate: 我的亲近值 / 100,
  wronged: 我的委屈值 / 100,
}
```

然后只管 `tickExplosion` / `explosionText` / `splitForExplosion` 三个函数。

**衰减由你的系统负责**，别两边都衰减——会衰减两遍。

---

## 6. 调参指南

### 6.1 最容易调坏的三个数

| 参数 | 在哪 | 调坏的症状 |
|---|---|---|
| `threshold`（阈值） | `EXPLOSION_KINDS[x].threshold` | 太低 → 一天炸八回；太高 → 从来不炸 |
| `minutes`（时长） | 同上 | 太短 → 刚炸起来就没了 |
| `EXPLOSION_COOLDOWN_MIN` | 模块级常量 | 太长 → 越被激越炸不出来 |

**调阈值前先量。** 打开日志，把每次触发的实际值记下来，看一周，再定。不要凭感觉写。

举个例子：一个角色的「累」长期在 0.85~0.89（因为它是由某个偏高的生理量算的），阈值写 0.85 的话天天触发，那就不是「炸」了，是日常。这种要定到 0.92。

### 6.2 时长别按「说了几句」算

按时间。

按条数扣的话，4 条 = 3 分钟——她刚炸起来就结束了。实测过，14:47 起爆，14:50 就没了，后面说的全是平静的。

### 6.3 冷却期要允许「重击解冷」

冷却本来是防止「每轮都炸」，但不该变成「越被激越炸不出来」。

`tickExplosion` 里已经处理了：冷却过半 + 又来一次重击（`anger` ≥0.9）→ 提前解冷。

如果觉得太容易再炸，把 `halfPassed` 那行的 `/ 2` 改成 `/ 4`（要求冷却过 3/4）。

---

## 7. 验证清单

装完之后按这个顺序验，每一行都要能过：

- [ ] `node example.mjs` 能跑完，输出里有「起爆：怒爆」
- [ ] 正常状态的提示词里**没有**爆炸那段
- [ ] 爆炸状态下的提示词里**有**「人格里那些收敛的规矩这段时间全部不作数」
- [ ] 爆炸时正常情况下那套「话少一点」的描述**不再出现**
- [ ] `splitForExplosion` 对长文本返回的数组长度 > 1
- [ ] `splitForExplosion` 对短文本（「嗯」）返回长度 1
- [ ] 带代码块或链接的文本**不被拆**
- [ ] 炸完之后 12 分钟，`explodeActive` 返回空
- [ ] 冷却期内条件够了也不会炸
- [ ] 冷却过半 + `anger` 冲到 0.9 → 能提前解冷
- [ ] 同一句话连发两次，只算一次（冷却生效）
- [ ] 她说的话里**没有**把注入文本原样吐出来

最后一条最容易漏。检查方法：搜她的历史消息里有没有「【现在不是正常状态」「人格里那些收敛」这些字样。有的话是注入文本被她复述了，要在 `override` 里加一条「不许说起这些字」。

---

## 8. 已知的坑

### 8.1 调试模式会把整个情绪系统关掉

如果你的框架有「debug / 试运行」开关，**确认它们不会短路情绪写入**。

我踩过一次：打开 debug 想看注入，结果 `nudge()` 第一行就是 `if (config.debug) return`，情绪一次都没更新。人当然是「平静」的——根本没在跑。

任何「只看不发」的模式都不该阻止情绪计算，只该阻止发送。

### 8.2 试运行开关可能被卡住

有的框架在开 debug 时会强制打开试运行，但关 debug 时**不会**把它关回去。结果是配置看着正常，实际一条消息都没发出去。

改完开关，**看日志确认**，别相信 UI。

### 8.3 不要靠裁剪文字来制造情绪

这条很重要，是走了弯路才明白的。

一开始我做了个「心情差就把回复裁短」的机制：按心情值把回复切到 1~3 句。

结果：她自己查出来了。她说「这条消息不是我分开发的，是心情模块给裁的」。那一刻我看明白两件事：

1. 裁剪不是「情绪影响说话」，它是**把她的话剪掉**。她想说的后半句没了，她自己还以为是自己没发好。
2. 真正的情绪改变的是**怎么说**——选词、语气、敢不敢顶回来、要不要解释；裁剪改变的只是**说多少**，剩下的话还是原来那句。剪完的句子读起来是「被截断」，不是「在生气」。

所以要改就改注入文本（影响她怎么选词），或者拆条（影响投递节奏）。**不要动她写的字。**

### 8.4 「不高兴」和「吃醋」是两件事

一开始我把吃醋归到「委屈」里，于是她吃醋的时候只表现成难受，不会表现成醋。

差别：
- **委屈** = 我被亏待了，我缩
- **吃醋** = 有人要动我的位置，我盯着

前者向内，后者向外。归到一起就等于把「盯着」写成了「缩着」。

吃醋还分两个方向，别只做一个：
- **方向①** 她自己在对方那儿的位置被威胁（「她比我可爱」）
- **方向②** 她的对象被别人动（「你老婆刚才跟人聊了半天」）

②通常更重。`triggers.mjs` 里给了 `weight: 1.3`。

### 8.5 别用沉默代替爆炸

如果框架支持「这轮不回复」，注意别让她把沉默当成处理愤怒的方式。

实测她气到 `anger` 1.0 的时候连着三条「选择不说话」——那不是有脾气，是憋着。

要在 `override` 里明写：「不许用沉默代替骂，不说话不等于没气」。

---

## 9. 分享注意

这套东西是跟具体角色绑定的，分享前改这几处：

1. **`triggers.mjs` 里吃醋方向②的「对象/伴侣/老婆」** → 角色有固定称呼就用 `setPartnerWords()` 换掉
2. **`EXPLOSION_KINDS.wrath.demo`** 里的举例 → 换成你角色会说的话
3. **所有 `override` 里的口语** → 按你角色的说话习惯改
4. **阈值** → 按你自己系统的量纲重新量

改完记得跑 `example.mjs`。

---

## 附录：文件清单

| 文件 | 行数 | 说明 |
|---|---|---|
| `explosion.mjs` | ~600 | 7 种爆炸定义 + 状态机 + 注入 + 拆条。**零依赖** |
| `triggers.mjs` | ~300 | 文本认情绪 + 状态量衰减。**零依赖，可不用** |
| `example.mjs` | ~110 | 可跑示例 |
| `README.md` | 本文件 | |

全部不 import 任何东西，没有 npm 依赖。

---

## License

MIT。见 [LICENSE](./LICENSE)。

## 想改文案？

七种爆炸的具体表述都在 `explosion.mjs` 的 `EXPLOSION_KINDS` 里，每种有 `override`（该有/不该有的表现）和 `demo`（语域示范）。

改完跑 `npm test`（就是 `node verify.mjs`），106 项会检查格式（不许编号、不许破折号、不许双句号、必须含「不作数」）。

## 给 agent 用

如果想让 AI 帮你接进别的项目，把 [实施清单.md](./实施清单.md) 或 [情绪爆炸-单文件版.md](./情绪爆炸-单文件版.md) 整份给它。

单文件版自带全部源码，agent 不需要另外找文件。

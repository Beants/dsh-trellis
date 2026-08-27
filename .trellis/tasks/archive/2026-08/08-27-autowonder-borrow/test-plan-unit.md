# Unit Test Plan: AutoWonder 借鉴落地

测试框架：JS = `node --test`（node:test/assert）；Python = stdlib `unittest`。全部 Unit 级（纯函数/纯脚本，无真实 HTTP、无容器）。

## UT-001 subagent-stall 超阈产出 [US-001 AC1]

- 对象：`lib/session-log.js` `buildLiveAttentionItems`
- Affected Surface：纯函数；输入 parse 形状 `{subagentCalls:[{seq:7,status:"running",startedMs:1000*60*20,inPreview:"研究 spec 索引"}], retries:[], interrupted:[], finalized:[]}`
- 步骤：
  1. 构造上述 parse，调 `buildLiveAttentionItems(parse, {nowMs: 1000*60*40, stallMinutes: 15})`
  2. 断言: 结果含且仅含 1 个 `{kind:"subagent-stall", step:7, minutes:20}`，inPreview 透传
- 判据：item.minutes === 20 且 item.inPreview === "研究 spec 索引"

## UT-002 已完成派发不产出 [US-001 AC2]

- 步骤：
  1. parse.subagentCalls = `[{seq:7,status:"done",startedMs:0}]`，opts nowMs=极大
  2. 断言: 无 subagent-stall 条目
- 判据：filter(kind==="subagent-stall").length === 0

## UT-003 startedMs null 跳过 [US-001 AC3]

- 步骤：
  1. parse.subagentCalls = `[{seq:8,status:"running",startedMs:null}]`
  2. 断言: 无条目（不抛异常）
- 判据：无 throw 且无条目

## UT-004 不传 opts 向后兼容 [US-001 AC4 + 既有契约]

- 步骤：
  1. parse = `{subagentCalls:[{seq:9,status:"running",startedMs:1}], retries:[], interrupted:[], finalized:[]}`（无 nowMs 则永不判滞留）
  2. 调 `buildLiveAttentionItems(parse)`
  3. 断言: 无 subagent-stall；retries/interrupted 行为与既有用例一致（跑一遍既有 UT 保证）
- 判据：零新条目，既有断言全绿

## UT-005 appendLiveAttention 映射与去重 [US-001 AC1/AC5]

- 对象：`lib/status-route.js` `appendLiveAttention`（经 computeStatus 或直接调）
- 步骤：
  1. payload = `{attention:[]}`，live 含 subagents running 超阈条目（经 provider 桩或直接构造 live 对象走 buildLiveAttentionItems → appendLiveAttention 路径）
  2. 断言: attention[0] 形如 `{severity:"warning", kind:"subagent-stall", turn:null, step:7, title:"子代理运行超 20 分钟：…", action:字符串, evidence:"会话日志 tool/call startedMs"}`
  3. 同 seq 再追加一次 → 断言: 不重复
- 判据：字段精确匹配 + 长度不涨

## UT-006 rework-loop 判定 [US-002 AC1]

- 对象：`lib/status-source.js` `synthesizeAttention`
- 步骤：
  1. lifecycleEvents = 7 条 dispatch：implement,check,implement,check,implement,check,implement（严格交替，长度 7 ≥ 6）
  2. 断言: attention 含 `{kind:"rework-loop"}`，title 含 "implement" 与 "check"，action 含 "trellis-break-loop"
- 判据：filter(kind==="rework-loop").length === 1

## UT-007 交替不足不出 [US-002 AC3]

- 步骤：
  1. dispatch 序列 = implement,check,implement（长度 3 < 6）
  2. 断言: 无 rework-loop
- 判据：length === 0

## UT-008 dispatch-blocked-run 判定 [US-002 AC2]

- 步骤：
  1. dispatch 序列末尾 = 同 role "check" 连续 3 条 status BLOCKED（前面夹 1 条 implement DONE）
  2. 断言: attention 含 `{kind:"dispatch-blocked-run"}`，title 含角色与 "3"
- 判据：filter(kind==="dispatch-blocked-run").length === 1

## UT-009 无 dispatch 静默 + 其余规则不变 [US-002 AC4]

- 步骤：
  1. lifecycleEvents = [] 与不传参两种调用
  2. 断言: 两种输出 deep-equal（默认参数 === 空数组语义）；prd-confirm 等既有规则条目不受影响
- 判据：JSON.stringify 相等

## UT-010 环被打断消失 [US-002 AC5]

- 步骤：
  1. 序列 A = 7 条交替（出条目）；序列 B = A + 末尾追加 1 条 research DONE（打断后缀）
  2. 断言: B 无 rework-loop 条目
- 判据：length === 0

## UT-011 posterior 数值 [US-003 AC2]

- 对象：`workflows/ai-native-harness-dev/scripts/evidence_posterior.py` `posterior`
- 步骤：
  1. stat = 3 pass / 1 fail
  2. 断言: α=4, β=2（实现内部或经 posteriorMean 反推）, posteriorMean = 4/6（±1e-9）, ess = 6
- 判据：math.isclose 断言通过

## UT-012 warn/skipped 不进后验 [US-003 AC3]

- 步骤：
  1. stat = 2 pass / 1 warn / 1 skipped
  2. 断言: posteriorMean = 3/4（α=3, β=1），warn/skipped 计数字段 = 1/1
- 判据：数值断言 + 计数字段

## UT-013 空事件 exit 0 [US-003 AC4]

- 步骤：
  1. tmp task 目录无 gate-result.jsonl，CLI `--task`
  2. 断言: exit 0；attribution.json 存在且 byGate/byEvidence = {}；eventCount = 0
- 判据：returncode 0 + JSON 键断言

## UT-014 坏行跳过 [US-003 NFR]

- 步骤：
  1. jsonl = 2 行合法 + 1 行 "not-json{"
  2. 断言: skippedLines = 1，聚合只含 2 事件，exit 0
- 判据：数值断言

## UT-015 --markdown 只读输出 [US-003 AC6]

- 步骤：
  1. 有 2 个 gate 事件的目录，CLI `--task --markdown`
  2. 断言: stdout 含两 gate id 行；task 目录无 attribution.json 新写（先删后跑）
- 判据：stdout 断言 + not exists

## UT-016 只读契约 [US-003 AC5]

- 步骤：
  1. 记录 gate-result.jsonl 内容 hash → 跑默认 CLI → 再 hash
  2. 断言: hash 不变；attribution.json 出现
- 判据：sha256 前后相等

## 覆盖矩阵

| AC | 用例 |
|---|---|
| US-001 AC1/AC2/AC3/AC4/AC5 | UT-001/002/003/004/005 |
| US-002 AC1/AC2/AC3/AC4/AC5 | UT-006/008/007/009/010 |
| US-003 AC2/AC3/AC4/AC5/AC6 | UT-011/012/013/016/015（AC1 由 UT-013+016 联合覆盖） |
| US-004/005/006 | 文档交付物，无 unit 层可测断言（US-005 AC2 由全量回归覆盖）——标注 not_applicable：纯 markdown 协议/文字修订，可测面为零 |

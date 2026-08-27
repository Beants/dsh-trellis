# 单元测试报告 — flowglass-borrow（UT-001 ~ UT-023）

## ① 总结（Summary）

**结论：通过。** 本轮 `node --test test/unit/*.test.mjs` 全量 141/141 通过、0 失败（2026-08-26 23:1x 新鲜执行，非缓存输出）。测试方案基线为 `test-plan-unit.md`（1.1b 产出，2.1a 校验存在），逐用例覆盖见下表。关键风险：无。未修复项：无。**建议放行**（IT-101~106 手工 GUI 清单另见集成报告）。

## ② 逐用例结果表

执行命令：`node --test test/unit/*.test.mjs`（141 tests / 141 pass / 0 fail）。各用例实际断言取自套件运行输出与 check 轮修复后复跑。

| 用例 | 场景 | 实际输入 → 观察结果 | 状态 |
|---|---|---|---|
| UT-001 | callId 配对 | 事件数组（turn/tool call+result）→ `status==="done" && durMs===900 && childId==="12345678-…6789" && kind==="trellis"` | ✓ |
| UT-002 | result 错误路径 | `error:{message}` / 首块 `isError:true` → `status==="error"` | ✓ |
| UT-003 | 流式卡合并 | 2×text-delta chunk + 最终 message → 单卡落定，`lastAssistantPreview` 含合并文本，无 chunks 残留 | ✓ |
| UT-004 | 中断判定 | chunk 后 `step/end`（无最终 message）→ `interrupted[0].preview` 含已生成片段 | ✓ |
| UT-005 | finish 错误码保留 | `reason.kind==="error"` + step/end → `failCode==="PI_AI_ERROR"` | ✓ |
| UT-006 | 重试链 | `llm/retry`+`retry-started` → `startedAt>0`；补最终 message 后条目条件为 false（成功不报） | ✓ |
| UT-007 | childId 边界 | 尾长不足 27 位 → `childId===null` | ✓ |
| UT-008 | trellis 判定 | prompt 不含 → `kind==="other"`；含大写 "TRELLIS" → `"trellis"` | ✓ |
| UT-009 | 噪声过滤 | 空 system 注入 → 不进任何输出结构 | ✓ |
| UT-010 | 缺 seq 跳过 | 无 seq 事件 → 不抛错、不产出 | ✓ |
| UT-011 | 三级降级链 | stub 服务逐级切换 → events/count 逐次符合，`degraded` 空 | ✓ |
| UT-012 | 全服务缺失 | getService 一律 null → `{available:false, degraded:["session-log"]}` 不抛 | ✓ |
| UT-013 | count 缓存 | 同 sid 事件数不变 → parse 调用计数 0；+2 → 恰重解析 1 次 | ✓ |
| UT-014 | agents 缺失 | `getService("agents")→null` → `agentStatus===null`，degraded 含 "agents" | ✓ |
| UT-015 | 子会话摘要 | 2 call+1 message 子流 → `steps:3, currentTool, preview`；不可读 → 字段 undefined 不抛（含 check 轮 durMs 回归断言） | ✓ |
| UT-016 | 序列化 cap | 30 条目×200字 preview → ≤4096B、≤5 条、degraded 含 "live-truncated" | ✓ |
| UT-017 | running 抑制 | unresolvedFailure+超时+running → `stalled===false` + `agent-running` info 条目 | ✓ |
| UT-018 | idle 维持 | 同前置+idle → `stalled===true`，无 agent-running | ✓ |
| UT-019 | 缺省兼容 | agentStatus 不传 → 与改动前行为一致（回归） | ✓ |
| UT-020 | 活动草稿 | buildResumeDraft 活动任务 → 含「继续 Trellis 任务 08-26-x」「trellis-continue」「task.py current」 | ✓ |
| UT-021 | 归档草稿 | archived:true → 含「归档任务」「征求我同意」，不含 trellis-continue | ✓ |
| UT-022 | clampWidth | 100/420/999/NaN → 280/420/720/420 | ✓ |
| UT-023 | copyText 降级序 | clipboard 成功/抛错/皆无 → "clipboard"/"selected"/"failed"，调用序正确 | ✓ |

（套件归属：session-log.test.mjs 含 UT-001~016；status-source.test.mjs 含 UT-017~019；draft.test.mjs UT-020~021；rail-helpers.test.mjs UT-022~023。）

## ③ 测试过程问题记录（Issue Log)

| # | 问题 | 根因与修复 |
|---|---|---|
| 1 | check 轮发现 UT-015 场景下子代理步骤 `durMs` 为 epoch 毫秒级巨值 | `summarizeChild` 行未记 `startedMs`，`tool/result` 相减退化。修复：lib/session-log.js 行内补 `startedMs: time` 并守卫减法；UT-015 增回归断言。复跑 141/141 绿 |
| 2 | 无其他问题 | — |

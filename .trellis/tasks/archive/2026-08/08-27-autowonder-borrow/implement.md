# Implement: AutoWonder 借鉴落地

执行序：先插件（可测闭环快）后模板；每步以对应测试绿为完成判据。

## Step 1: C1 子代理滞留 — lib/session-log.js
- 改 `buildLiveAttentionItems(parse, opts)` 加 subagent-stall 分支
- 改 `lib/status-route.js` appendLiveAttention 加 opts 第三参 + subagent-stall 映射 + 调用点传 `{nowMs: Date.now(), stallMinutes}`
- 验证：`node --test test/unit/session-log.test.mjs test/api/status-route.test.mjs`（含新增用例）

## Step 2: C1 单测 — test/unit/session-log.test.mjs
- 新增用例：超阈 running 出 item / done 不出 / startedMs null 跳过 / 不传 opts 无 item（向后兼容）/ appendLiveAttention 映射字段与去重

## Step 3: C2 环检测 — lib/status-source.js
- `synthesizeAttention` 加 `lifecycleEvents = []` 参数 + 两条规则（rework-loop / dispatch-blocked-run）
- `lib/status-route.js` computeStatus 调用点传参
- 验证：`node --test test/unit/status-source.test.mjs test/api/status-route.test.mjs`

## Step 4: C2 单测 — test/unit/status-source.test.mjs
- 交替 ≥2×阈值出 / 交替 3 不出 / BLOCKED 连续 ≥阈值出 / 无 dispatch 静默 / 新 dispatch 打断环条目消失 / 其余 attention 输出不受影响（快照对比）

## Step 5: B1 脚本 — workflows/ai-native-harness-dev/scripts/evidence_posterior.py
- aggregate/posterior/evidence_tokens 纯函数 + CLI（--task/--task-root/--markdown/--min-events）
- 原子写 attribution.json；空事件写空聚合；坏行 skippedLines
- 验证：`python3 -m unittest tests.test_evidence_posterior -v`（工作目录 workflows/ai-native-harness-dev/）

## Step 6: B1 测试 — workflows/ai-native-harness-dev/tests/test_evidence_posterior.py
- 3pass/1fail 数值断言（α4β2 mean 2/3 ess 6）/ warn·skipped 不进后验 / 空文件空聚合 exit 0 / 坏行跳过计数 / --markdown 不写文件 / 只读性（gate jsonl mtime/内容不变）

## Step 7: B2 协议文档 — workflows/ai-native-harness-dev/references/spec-staging-adoption.md
- 四块：布局+frontmatter / 采纳拒绝动作 / 指纹记录 / 提升重审规则

## Step 8: B3 workflow.md 修订 — .trellis/workflow.md Phase 2.1
- 插入「交接三语义」小节（显式下一棒 / 往返上限 / 兜底链），与 2.2b 降级链衔接

## Step 9: B4 模板 + 指针 — references/repo-conclusion-template.md + .trellis/workflow.md 规范系统段
- 五字段定义 + 标准 + 脱敏示例；规范系统段加指针行

## Step 10: 归因协议文档 — .trellis/spec/guides/attribution-protocol.md + index.md 挂载
- attribution.json schema、生成时机、消费方式；workflow.md 3.4 交付 checklist 加一行"归因账本已生成"（可选步骤标注）

## Step 11: 全量回归
- `npm test`（node --test unit+api 全量）
- `cd .trellis/workflows/ai-native-harness-dev && python3 -m unittest discover -s tests -v`
- 验证状态卡契约未被破坏：既有 api 测试全绿即覆盖（payload 兼容：新字段纯增量）

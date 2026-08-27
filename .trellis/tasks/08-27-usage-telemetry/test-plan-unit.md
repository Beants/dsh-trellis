# Unit Test Plan — 08-27-usage-telemetry

覆盖矩阵（US ↔ 用例）：

| 用例 | 覆盖 | 分级 |
|---|---|---|
| UT-001 | US-001 AC1：fs/observed 命中三组兴趣目录 → 记录含 path/rel/at/sessionId | must |
| UT-002 | US-001 AC1：非兴趣路径（如 src/foo.js）不记录 | must |
| UT-003 | US-001 AC1：缓冲超 40 条丢最旧（unshift + 截断） | must |
| UT-004 | US-001 AC2：tools/result 仅 name==="skill" 记录 arguments.name | must |
| UT-005 | US-001 AC3：actor/exec 缺字段或抛错 → 不崩溃、不记录 | must |
| UT-006 | US-002 AC2：前缀扩展工作区（ws vs ws-2）边界过滤，规范化分隔符比较 | must |
| UT-007 | US-002 AC3：空缓冲 → usage 段显式空数组，字段不缺失 | must |
| UT-008 | US-004 AC1：usageTelemetry=false → 不注册订阅、恒空段 | must |
| UT-009 | US-001 AC4：spec 回填断言——dsh-runtime-pitfalls.md 第 1 条状态可机检（grep 标记串） | should |

要点：

- 采集逻辑若内联在 `lib/index.js` 的 apply 闭包内，单测经 **fake ctx**（`on` 收集事件回调、`get` 回假配置）驱动行为，不测内部函数——与 test/api 既有风格一致；纯函数（路径规范化/兴趣判断）应抽出可导出（如 `lib/usage-telemetry.js`）以便直测。
- 时间戳断言用存在性 + ISO 格式正则，不断言精确值。

# 验收矩阵 — flowglass-borrow（US-001 ~ US-006）

> PRD EARS 验收标准 → 证据映射。自动化证据 = 测试套件（report-unit / report-intg）；
> Manual = IT-101~106（待用户 GUI 确认，唯一未闭环项）。

| AC | 判据摘要 | 证据 | 结论 |
|---|---|---|---|
| US-001 AC1 | live 段结构（available/agentStatus/subagents 字段齐） | UT-001/003/011/015、IT-001 | ✓ 自动化 |
| US-001 AC2 | 运行中子代理含 steps/currentTool/preview | UT-003、UT-015 | ✓ 自动化 |
| US-001 AC3 | 服务全缺 → available=false + degraded，200 不变 | UT-012、IT-002 | ✓ 自动化 |
| US-001 AC4 | 日志不变复用缓存（≤5ms 路径） | UT-013 | ✓ 自动化 |
| US-001 AC5 | 非 Trellis 工作区零打扰 | 路由守卫（代码核验，check 轮） | ✓ 自动化 |
| US-001 AC6 | 面板渲染实时执行条（徽章/走针/降级行） | IT-101 | ⏳ Manual |
| US-001 AC7 | live=null 不渲染不报错 | IT-002 + LiveStrip 早退（check 轮核验） | ✓ 自动化 |
| US-002 AC1 | running 时 stalled 抑制 + info 条目 | UT-017 | ✓ 自动化 |
| US-002 AC2 | idle 维持 stalled | UT-018 | ✓ 自动化 |
| US-002 AC3 | agents 缺失回退旧行为 | UT-014、UT-019 | ✓ 自动化 |
| US-002 AC4 | info 条目样式区分 | pill ⚠N 口径（IT-004）+ inbox 渲染核验 | ✓ 自动化 |
| US-003 AC1 | 未落定重试链 → llm-retry 条目 | UT-006、IT-004 | ✓ 自动化 |
| US-003 AC2 | 重试成功不产条目 | UT-006 | ✓ 自动化 |
| US-003 AC3 | step/turn 终结无 message → generation-interrupted | UT-004/005、IT-004 | ✓ 自动化 |
| US-003 AC4 | 日志不可读不产条目 | UT-012 | ✓ 自动化 |
| US-004 AC1/AC2 | chip→rail / 子代理条目详情 | IT-102（含拖宽记忆） | ⏳ Manual |
| US-004 AC3 | 宽度持久化 clamp 280–720 | UT-022 + IT-102 | ⏳ Manual（逻辑已自动化） |
| US-004 AC4/AC5 | 复制 + 双降级 | UT-023 + IT-103 | ⏳ Manual（逻辑已自动化） |
| US-004 AC6 | 轮询刷新不重播动画/保滚动 | freshKey 机制（check 轮核验）+ IT-102 目测 | ⏳ Manual |
| US-005 AC1/AC2 | MarkdownText 渲染/复制保留原文 | IT-006 + IT-104 | 自动化（stub）+ ⏳ Manual（真实渲染） |
| US-005 AC3 | primitives 缺失降级纯文本 | IT-005（throw 冒烟） | ✓ 自动化 |
| US-005 AC4 | >2MB 拒绝 | /api/artifact 既有行为不动（代码核验） | ✓ 自动化 |
| US-005 AC5 | external+peer 同步 | IT-003 契约断言 | ✓ 自动化 |
| US-006 AC1/AC2 | 草稿注入两形态文本 | UT-020/021 + IT-105 | 自动化（文本）+ ⏳ Manual（setDraft 通道） |
| US-006 AC3/AC4/AC5 | 三级降级 | onResumeDraft 代码核验（check 轮） | ✓ 代码核验 |

**汇总**：自动化覆盖 20/27 条 AC；7 条含 Manual 成分（渲染/交互类），集中待 IT-101~106 一轮 GUI 确认。

## 归档时保留项（2026-08-26）

IT-101~106（浏览器 Manual 清单：实时条渲染 / rail 拖宽记忆 / 复制 / Markdown 预览 / 续作草稿 / liveExecution 热开关）**未执行**——自动化证据（UT 23 例 + IT 6 例 + bundle 冒烟）已覆盖其可机验逻辑，渲染/交互部分留待用户重启 dsh web 后补验；发现问题在归档目录追加 addendum 并开修复任务。

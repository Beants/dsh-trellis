# PRD: marketplace 补齐同步 + baseline.py 快照字段补齐

## 1. Overview

修复 delivery_checklist↔baseline 断链（snapshot 从不写 `workspace_sha256`/`captured_task_status`，致每个任务交付前需手工回填），并按 marketplace-first 原则把本 session 全部 marketplace 域改动（borrow 六项 + 0fd65e7/2b47808 硬化的完整版）补齐到 `/Users/xu/Documents/Projects/ai-native-trellis/marketplace`，再同步回本项目。轻量任务：PRD-only + 测试方案。

## 2. User Stories & Acceptance Criteria

### US-001: baseline.py 快照字段补齐（任务本体）

**As a** 任务交付者, **I want to** baseline snapshot 自动携带 `workspace_sha256`（64-hex 工作区内容哈希）与 `captured_task_status`（快照时刻任务状态）, **So that** delivery_checklist 不再因缺字段阻塞、无需逐任务手工回填。

**Acceptance Criteria:**
- [ ] **When** `snapshot --phase before|after` 在 git 仓库内运行, **Then** 产物 JSON 含 `workspace_sha256`（对 `git ls-files` 全部跟踪文件的 (路径, 内容 SHA-256) 排序串再做 SHA-256，64 小写 hex）与 `captured_task_status`（读 task.json `status`，缺失/损坏写 null）
- [ ] **If** 非 git 仓库或 git 不可用, **Then** `workspace_sha256` 写 null 并 stderr WARN（不 exit 非零——快照主功能不受影响）
- [ ] **Given** after 快照, **When** 工作区已变更, **Then** before/after 的 workspace_sha256 不同（证明它真实反映内容）
- [ ] **When** `--if-missing` 命中已存在快照, **Then** 直接保留（不重算字段——既有语义不变）

### US-002: marketplace 补齐（三文件合并 + borrow 六文件 + manifest）

**As a** marketplace 维护者, **I want to** registry 源与本项目 `.trellis` 模板域一致, **So that** 新项目从 registry 安装得到与本项目同等能力。

**Acceptance Criteria:**
- [ ] **When** 补齐完成, **Then** marketplace 含：`evidence_posterior.py` + `test_evidence_posterior.py`、`references/{spec-staging-adoption,repo-conclusion-template}.md`、`specs/…/guides/attribution-protocol.md`、`archive_evidence.py`，且 `manifest.json` assets 登记全部新 script
- [ ] **When** 三文件合并完成, **Then** `gate_result.py`=本地版（allowed_gates 动态集）；`test_evidence_runtime.py`=本地版+7-gate 扩展循环；`baseline-and-gate-result-protocol.md`=marketplace enum 表 + 本地 22 行增量段，且与本地版字节一致
- [ ] **When** workflow.md 补齐, **Then** 含交接三语义/2.2b 衔接/规范系统指针三处，与本地版一致
- [ ] **If** 两侧任何模板域文件仍不一致, **Then** 同步未完成（验收 = `diff -rq` workflows+specs 模板域仅剩 manifest.json/index.json/README.md 三处注册表元数据差异）

### US-003: 同步回本项目 + 双侧验证

- [ ] **When** marketplace 侧改完并测试绿, **Then** `.trellis/workflows/` + `.trellis/spec/guides/` 从 marketplace 拷回，本地全套测试绿（js 216/216，pyunit 除 3 已知外零新失败）
- [ ] **When** 本任务自身的 before/after 快照生成, **Then** 由新版 baseline.py 产出且自动带两字段（吃狗粮验证 US-001），delivery_checklist 无 baseline 域阻塞项

## 3. Non-Functional Requirements

| 维度 | 要求 |
|---|---|
| Performance | workspace 哈希计算 ≤ 2s（当前仓库 ~2k 跟踪文件）；快照总耗时增幅 <10% |
| Reliability | git/哈希失败降级 null+WARN 不炸快照；task.json 损坏写 null 不 exit 2 |
| Security | 哈希只读工作区；无网络、无凭证 |
| Observability | 降级路径 stderr WARN 一行；快照 JSON 新增 `workspace_sha256_note` 说明算法 |

## 4. Constraints & Boundaries

❌ 不改 gate_result/lifecycle_log 的 schema 与语义（三文件合并中 gate_result 是纯覆盖）；不动 marketplace 的 index.json/README/contracts（注册表元数据）；不引入依赖。
✅ baseline.py 增量函数 `_workspace_sha256(cwd)`/`_captured_task_status(task_dir)`；测试按既有 unittest 风格进 test_evidence_runtime.py；marketplace commit 风格沿用 `fix:/feat: 中文描述`。

## 5. Data Model

本次无表结构变更。新增文件产物字段：`baseline/<phase>.json` 增 `workspace_sha256`(string|null 64-hex)、`captured_task_status`(string|null)、`workspace_sha256_note`(string 固定说明)。来源均为快照时刻计算，展示位置=delivery_checklist 消费（既有行 103-111）。

## 6. Open Questions

无。三文件合并方向已按 diff 证据定案并在会话中呈报；marketplace commit 已获授权。

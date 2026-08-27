# Design — readiness 事件与锚点保真

## Contract（改动面契约）

### 本仓 dsh-trellis

**`lib/status-source.js` — 锚点词汇表 v1.1（纯增量）**

`stepAnchorHit` 现有维度：`taskExists` / `artifact(+artifact2)` / `gatePhase` / `taskField` / `lifecycleKind(+anchor/toStatus)`，数组 = OR。新增：

1. `gateId: string` — 精确匹配 `gateEvents` 里 `e.gate === gateId`。与 `gatePhase` 的区别：gatePhase 匹配任意同 phase 事件（过宽，不能用于 1.5），gateId 锚定具体门禁。
2. `gateStatus: string` — 可选过滤器，仅与 `gateId` 同用（无 gateId 时忽略并保持向后兼容）；匹配 `e.status === gateStatus`。语义取最新命中（与 evaluateChain 的 latest-wins 一致）：取该 gateId 的**最后一条**事件判状态，防止「曾 pass 后 fail」被旧事件洗白。
3. `jsonlRealEntries: string` — 任务目录下该 jsonl 存在且含 ≥1 行满足：非空、不含 `"_example"` 键（与 delivery_checklist L372 的过滤式逐字对齐）。

**BUILTIN_PHASE_MAP 行变更（4 行）**

| id | 现值 | 新值 | 依据 |
|---|---|---|---|
| 1.2 | `track:false` | `evidence:{artifact:"research"}` | 1.5 表「research/ 有 artifact」；optional meta 保留 ⊘ 渲染；existsSync 对目录命中 |
| 1.3 | `{artifact:"implement.jsonl"}` | `{jsonlRealEntries:"implement.jsonl"}` | 种子 `_example` 行不算（workflow.md L654） |
| 1.5 | `track:false` | `{gatePhase:"plan", gateId:"readiness", gateStatus:"pass"}` | readiness_check 落事件后点亮 |
| 2.1a | `{artifact:"baseline/before.json"}` | OR `[{artifact:...},{gateId:"baseline",gateStatus:"skipped"}]` | not_applicable 对称兜底（1.4 先例） |

### marketplace 正本（+ 本仓装副本同步）

**`gate_result.py`**：`VALID_GATES += "readiness"`；`DEFAULT_HARD_BY_GATE["readiness"] = False`（soft：留痕早暴露，不熔断——硬挡由 activate() 前置承担，事件只是证据投影）。

**`evidence_activate.py` `activate()`**：函数开头（status 检查之后、plan 加载之前）插入：

```python
meta = (json.loads((task_dir / "task.json").read_text(encoding="utf-8")).get("meta") or {})
if not meta.get("prd_confirmed"):
    print("error: meta.prd_confirmed not set — run gate_prd_confirm.py --confirm first", file=sys.stderr)
    return 2
```

（实际实现提为 `_prd_confirmed()` 辅助函数，读复用 `_task_status` 的错误处理风格。）

**新脚本 `readiness_check.py`**：重算 1.5 → 经 `gate_result.py` 同一 append 通道落一条 `phase=plan, gate=readiness` 事件。判定矩阵（fail 即 status=fail，退出码 1）：

| 1.5 项 | 数据源 | 级别 |
|---|---|---|
| prd.md 存在 | 文件 | hard |
| 用户确认 | task.json meta.prd_confirmed | hard |
| plan 契约有效 | evidence_plan.load_evidence_plan | hard |
| 激活态 in_progress | task.json status | hard |
| before 或 skipped | before.json 存在 / gate-result 有匹配 skipped 事件 | hard |
| design.md+implement.md | 存在性（复杂判定=design.md 存在，与 delivery_checklist 同口径） | hard（复杂时） |
| research/ 有 artifact | 目录存在 | warn（缺→status 仍 pass，summary 提示） |
| implement/check.jsonl 真实条目 | 非 `_example` 行 ≥1 | hard |

「测试分级覆盖」以 evidence-plan commands 覆盖度近似（plan 可加载即视为已定），PRD 已声明为 Non-Goal 深化。

**`workflow.md` 1.5 节**：表格后追加一行说明——readiness 事件由激活流程自动落账（activate 成功后调 readiness_check），亦可通过显式命令单独复跑。

## Data Flow

```
gate_prd_confirm --confirm ──► task.json meta.prd_confirmed
                                      │
evidence_activate --task ──检查──► (缺 → exit 2, 无副作用)
              │通过
              ├─ baseline snapshot before ──► baseline/before.json
              ├─ task.py start ────────────► status=in_progress
              └─ readiness_check ──────────► gate-result.jsonl += {phase:plan, gate:readiness, status:pass}
                                                │
dsh-trellis /trellis-card ◄── status-source.js ──┘ stepAnchorHit(1.5: gateId=readiness, gateStatus=pass) → ✓
```

读路径不变：面板轮询 → status-route computeStatus → deriveSteps → StepRow。`gateId/gateStatus/jsonlRealEntries` 只影响 `stepAnchorHit` 布尔结果，payload 字段集不变（AC-5 冻结面）。

## Rollback / Risk

- **锚点过紧风险**：1.3 改 jsonlRealEntries 后，未 curate 的任务 1.3 从 ✓ 退回 ○——这是**修正而非回归**（原状态在撒谎）；对已归档任务的展示会变化，属预期披露。
- **1.5 事件缺生产者**：未升级的 marketplace（无 readiness_check）项目里 1.5 恒 pending——与 3.5「宁可吵」先例同款披露，map 注释写明。
- **回滚**：本仓 `git revert` 单提交即回；装副本从 marketplace 正本重拷即回；marketplace 侧 revert 两文件+删一新脚本。readiness 事件为 append-only，回滚不删除历史事件，仅面板锚点退回「？」。
- **跨仓漂移**：装副本与正本一致性由 AC-8 的 diff 验证点守护；后续 installer 套件可加 manifest 校验（Non-Goal）。

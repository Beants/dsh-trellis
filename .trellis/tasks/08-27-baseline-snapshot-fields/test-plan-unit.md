# Unit Test Plan: marketplace 补齐 + baseline 字段

框架：stdlib unittest（tests/test_evidence_runtime.py 增补）。全部 Unit 级。

## UT-001 快照携带两字段 [US-001 AC1]

- 对象：`baseline.py snapshot()`（marketplace 侧改后）
- 步骤：tempdir 建 git 仓库（`git init` + 写两文件 + add）+ task 布局，跑 `snapshot --phase before`
- 断言: `workspace_sha256` 匹配 `^[0-9a-f]{64}$`；`captured_task_status == "planning"`（task.json 写 planning）；`workspace_sha256_note` 存在
- 判据：unittest assertRegex / assertEqual

## UT-002 task.json 缺损坏降级 [US-001 AC1/NFR]

- 步骤：同布局但 task.json 写 `not-json`，再跑
- 断言: `captured_task_status is None`；exit 0；快照其余字段正常

## UT-003 非 git 降级 [US-001 AC2]

- 步骤：tempdir **不** git init，跑 snapshot
- 断言: `workspace_sha256 is None`；stderr 含 WARN；exit 0

## UT-004 内容敏感 [US-001 AC3]

- 步骤：before 快照后改一个跟踪文件内容，跑 after 快照
- 断言: 两 phase 的 workspace_sha256 不等

## UT-005 if-missing 语义不变 [US-001 AC4]

- 步骤：连续两次 `--if-missing` snapshot
- 断言: 第二次文件 mtime 不变（kept 路径不重算）

## 覆盖矩阵

| AC | 用例 |
|---|---|
| US-001 AC1/AC2/AC3/AC4 | UT-001/002+003/004/005 |
| US-002/US-003 | 交付物为文件搬运/合并——unit 层 not_applicable；验收走 IT（双侧测试 + diff -rq 对账） |

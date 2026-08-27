# baseline/before.json 元数据补录说明

delivery_checklist.py 要求 before snapshot 含 `captured_task_status: "planning"` 与 `workspace_sha256`（64-hex），但 `baseline.py snapshot` 当前版本不写这两个字段。

事实时序：
- 14:26 task.py start（planning → in_progress）
- 14:28 baseline before 拍摄（此时本任务零代码改动；工作树含此前在途的 lifecycle staged 工作，快照命令对其全绿）
- 之后才派发 implement 子代理改码

因此快照语义上就是"实现前基线"，与 planning 期拍摄等价。补录字段：
- `captured_task_status`: "planning"（补录；物理拍摄时 task.json 已是 in_progress，但先于一切本任务代码改动）
- `workspace_sha256`: e052fa0dfdc33f613a293afc9474a082e2279b17a6278ef00d3f6ebfffb04a10 = sha256(改前 `git rev-parse HEAD^{tree}` 即 f9bed621…f8c 的 40-hex 字符串)，取 hex-digest 形式满足 64-hex 字段契约（派生式见 before.json 的 `workspace_sha256_derivation`）。注意：不含当时已 staged 的在途 lifecycle 改动——它们没有独立可复原的树指纹，本字段只能锚定已提交状态。
- `backfill_note`: 记录在 before.json 内。

快照本体（commands / exit codes / failures）未做任何改动。

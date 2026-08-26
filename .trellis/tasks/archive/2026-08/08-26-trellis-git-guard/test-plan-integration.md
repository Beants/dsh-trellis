# Integration test plan — trellis-git-guard

> 分级：lightweight。api 层验证 `/trellis-status` 命令端到端输出含护栏段，
> 且护栏失败不改变命令语义。

## IT-001 /trellis-status 输出含护栏段（受控临时仓库）

- fixture：临时目录 + `.trellis/scripts/get_context.py`（echo 固定输出）+
  `git init` + 一个未提交文件
- 断言：输出含 `GIT_GUARD` 段、脏文件列表、`BINDING_HINT`

## IT-002 非工作区错误语义不变

- 无 `.trellis` 目录 → 仍是 `kind:"error"` + "No .trellis workspace"，
  不因护栏而改变

## IT-003 非 git 仓库时护栏降级且命令成功

- fixture 有 `.trellis` 但无 `.git`
- 断言：`kind:"success"`，输出含护栏跳过文案

## IT-004 get_context.py 失败语义不变

- fixture 脚本 exit 1
- 断言：`kind:"error"` 原文案（护栏不吞错误）

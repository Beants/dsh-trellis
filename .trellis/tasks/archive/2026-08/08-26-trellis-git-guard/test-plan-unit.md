# Unit test plan — trellis-git-guard

> 分级：lightweight。目标文件 `lib/git-guard.js`（新模块，纯函数为主）+ 
> `lib/index.js` 的 handleStatus 集成点（纯函数级）。

## UT-001 parsePorcelain 普通行

- 输入 ` M lib/index.js\n?? test/\n`（注意 porcelain 首列后有一个空格）
- 断言：`[{code:" M", path:"lib/index.js"}, {code:"??", path:"test/"}]`

## UT-002 parsePorcelain 重命名行

- 输入 `R  old/name.js -> new/name.js`
- 断言 path 取 `->` 右侧（`new/name.js`）

## UT-003 parsePorcelain 引号路径 + CRLF

- 输入 `?? "path with space/文件名.md"` 且行尾 `\r\n`
- 断言引号剥离、`\r` 不残留

## UT-004 parsePorcelain 空与畸形输入

- `""`、`null`、单字符行 → `[]`，不抛异常

## UT-005 filterGuardIgnored 白名单

- entries 含 `.trellis/.runtime/sessions/a.json`、`lib/__pycache__/x.pyc`、
  `lib/x.pyc`、`lib/real.js`
- 断言：前三个被滤掉，`lib/real.js` 保留

## UT-006 collectGitGuard ok 路径（注入 stub exec）

- stub：status→porcelain 两行，log→两条 oneline
- 断言 `{kind:"ok", dirty:[2], recent:[2]}`；recent 截断 ≤5

## UT-007 collectGitGuard 非 git 仓库降级

- stub exec 返回 exit 128 / "not a git repository"
- 断言 `{kind:"skip", reason:"not-a-repo"}` 类语义，不 reject

## UT-008 collectGitGuard 超时降级

- stub exec 抛 killed/SIGTERM 或超时错误
- 断言 `{kind:"skip", reason:"timeout"}` 类语义，不 reject

## UT-009 collectGitGuard git 不存在（ENOENT）

- 断言 `{kind:"skip"}`，不 reject

## UT-010 renderGitGuard 段渲染

- ok+干净 → 含 `✓ 工作区干净`
- ok+脏 → 含 `⚠`、数量、文件列表、Phase 3.4 指引字样
- skip → 含降级文案，且不抛

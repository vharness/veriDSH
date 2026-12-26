# 安全策略差异

[English](SECURITY_DIFFERENCES.md) | 中文

veriDSH 对受管操作执行安全检查。取消一轮对话后，该轮无权启动新任务。已经交给操作系统的操作仍可能完成。使用原生插件、运行 Shell 命令和授予主机凭据之前，请先阅读[上游安全说明](../SAFETY.zh.md)，并确认可以信任这些组件。

受管文件工具始终检查工作区边界，包括 LiveShare 所有者发起的调用。会话将过长的输出写入私有临时文件时，会获得只读凭据。存储层最多保留 4,096 份凭据。每份凭据只允许原会话读取对应的文件，同目录的其他文件、被替换后的文件和其他会话均无此权限。

## 在独立检出的仓库中检查

```sh
pnpm vh:smoke
node apps/cli/lib/bin.js --vh-verify
pnpm test
```

[维护指南](UPSTREAM_SYNC.zh.md)介绍了如何核对运行时清单、构建命令行工具以及对比 veriDSH 与上游的行为。

## RC.5 兼容性

上游测试命令保留了原有断言。以下九个用例可能导致命令返回非零退出码。请使用同一用户、文件系统和操作系统与 [DeepSeek Harness RC.5](https://github.com/deepseek-ai/deepseek-harness/tree/dsh-v0.3.0-rc.5) 对照运行。

| 上游测试 | 用例数 | veriDSH 的行为 |
|---|---:|---|
| `experimental/liveshare` • `readonly-fork-tool-execution`、`source-write-observation`、`viewer-tier-scope` | 3 + 1 + 1 | 即使由所有者发起调用或已移除观察者权限层，仍会拒绝访问工作区之外的路径，并重新检查符号链接的目标。 |
| `context/session-reference` • `loader-composition` | 1 | 独立加载的测试环境没有原会话的读取凭据，无法读取私有临时文件。原会话可以读取该文件。 |
| `fs/fs-exec-host` • `exec-host` | 2 | 本地进程和守护进程发布文件前都要读取原文件并比对摘要。普通用户无法通过此方式覆盖不可读的文件。 |
| `experimental/claude-code-mods` • `bridge` | 1 | 调度前拒绝格式错误的输入。等待空参数对象的回调不会被调用。 |

[临时文件测试](../scripts/sedsh/spill.spec.ts)和[文件发布测试](../packages/util/file-operations/tests/verified-publish.spec.ts)覆盖了会话身份、文件替换和并发写入冲突。

## 许可证

[MIT](../LICENSE) · [第三方声明](../THIRD_PARTY_NOTICES.md) · [VeriHarness 声明](../vendor/vharness-dist/THIRD_PARTY_NOTICES.md)

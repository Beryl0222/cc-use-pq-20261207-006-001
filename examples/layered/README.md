# 分层引述核对演示（片尾史料说明）

本目录用完全虚构的年号（景和，821–830）、人物（阮岑、阮峤、史官沈晦、向导）和史料（《榆渡札记》甲本 `zaji`、沈晦《北行原信》`letter`）演示任务中的四种情形，外加一条「发言者不清楚」。

## 一键复现

```sh
cd /workspace
npm run demo:layers
```

脚本 `tests/layered-demo.ts` 会：

1. 由 `tests/layered-fixture.ts` 生成 `work.json`、`work-quote-fixed.json`（补闭引号）、`work-comma-moved.json`（移动逗号）和本地字幕 `local-subtitles.srt`；
2. 把 SRT 解析回来，逐条核对文本与时轴和作品字幕一致；
3. 调用编译后的真实 CLI 完成 `import → layers → dispatch(researcher) → receive → dispatch(advisor) → receive → page-check → publish → layer-delta`；
4. 断言四种情形的说话人、覆盖文字、立场、引证、退回与页面闸门结论；
5. 重新生成本目录下的中文清单和 `generated/` 机器结果。

`generated/` 每次运行先清空重建，可随时删除。

## 本地字幕与情形对应

| SRT 条目 | cue | 情形 | 核对单要点 |
| --- | --- | --- | --- |
| 1 | `direct` | 直接确认 | 帧语「史官沈晦在原信中确认」；引号内「阮岑到访榆渡」提升为 `direct-confirmation` 候选，两级通过，证据仅 `letter-confirm`（direct，逐字） |
| 2 | `chain` | 两层转引 | 链：编辑转述 → 札记（载体 `zaji`）记载 → 史官引述 → **向导**提出到访（asserted）；「这件事尚待查证」是**史官**的 trailing-statement（doubt），不回改向导原话 |
| 3 | `doubt` | 内层质疑 + 同句独立事项 | 史官引语拆为疑问「阮岑到访榆渡？」（question）与存疑「此事尚待查证」（doubt）；引号后「同年，阮峤抵达榆渡，监修津桥」是编辑自己的独立叙述层，独立成候选并绑定 `zaji-qiao`，两级通过 |
| 4 | `missing` | 缺半边引号 | 开引号 `‘` 无闭引号；层状态 `malformed`，列入 `returns`；补闭引号版本的 `layer-delta` 显示 `zaji-guide`/`letter-confirm` 引证新增绑定 |
| 5 | `unclear` | 发言者不清楚 | 「札记所录为无主引文」，引号内发言 `return-editor`；同 cue 备注层「说话人已不可考」独立保留 |

## 交付物

- `分层核对清单.md` —— 给核对同事的人读清单：每个发言层的覆盖文字、UTF-16 坐标、出声人、立场、转述链、引证坐标与逐字状态。
- `科普页关系清单.md` —— 两级核对后的科普页闸门结论：2 条允许上页（`direct/ruan→ferry`、`doubt/qiao→ferry`），7 个层扣留并附原因码。
- `核对演示报告.md` —— 四情形结论、两次标点编辑的引证变更、两级核对与发布对照。
- `generated/layer-checklist.json` —— `layers` 命令的完整机器核对单（15 个发言层、9 条引证绑定）。
- `generated/science-page-audit.json` —— `page-check` 结果。
- `generated/layer-delta-quote.json` / `layer-delta-comma.json` —— 补引号、移逗号两版对照。
- `generated/citation-verification.json` —— SRT 往返、3 条登记引证与 9 条绑定的原文切片核验。
- `generated/desk.json`、`research-form.json`、`research-answer.json`、`research-reviewed.json`、`advisor-form.json`、`advisor-answer.json`、`fully-reviewed.json`、`history-notes.json` —— 完整两级核对文件往返。

## 手动查询示例

```sh
node dist/src/cli.js layers examples/layered/generated/fully-reviewed.json generated/layers-query.json
node dist/src/cli.js page-check examples/layered/generated/fully-reviewed.json generated/page-query.json
node dist/src/cli.js layer-delta examples/layered/generated/desk.json \
  examples/layered/generated/desk-quote-fixed.json
```

坐标均为 JavaScript UTF-16 半开区间；所有引证 `source.text.slice(start,end) === span.quote`，导入时由 `src/project.ts` 强制逐字校验。

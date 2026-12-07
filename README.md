# 历史短剧台词与史料核对台

短剧编辑从本地字幕中整理任职、到访和器物使用的线索。戏剧情景保留原字幕并标为演绎。历史说明引用可定位的史料，争议和未核对片段保留在编辑台账。

## 安装与验收

项目使用 Node.js 22 和锁定的 TypeScript 开发依赖。编译后的工具可离线运行。已准备依赖时执行：

```sh
npm test
npm run acceptance
npm run demo:layers
npm start -- --help
```

`npm run acceptance` 用完全虚构的年号、人物和史料运行实际命令，检查文献引文、两个核对岗位和暂扣判定。输入样例由 `tests/fixture.ts` 定义，完整文件往返见 `tests/acceptance.ts`。

`npm run demo:layers` 用 `examples/layered/local-subtitles.srt` 的五条本地字幕演示分层引述核对（直接确认、两层转引、内层质疑、缺半边引号，外加发言者不明），跑通两级核对与科普页闸门，重新生成 `examples/layered/` 下的核对清单、科普页关系清单、变更对照与引文核验报告。

## 编辑流程

```sh
npm start -- import work.json --out desk.json
npm start -- dispatch desk.json research-plan.json --out research-sheet.json
npm start -- receive desk.json research-sheet.json research-answer.json --out first-reviewed.json
npm start -- dispatch first-reviewed.json advisor-plan.json --out advisor-sheet.json
npm start -- receive first-reviewed.json advisor-sheet.json advisor-answer.json --out fully-reviewed.json
npm start -- publish fully-reviewed.json publication-plan.json --out history-notes.json
```

作品含场景、字幕、人物实体、纪年、文献和文献引证。场景内字幕以毫秒定位，时间不能重叠。正文坐标为 JavaScript UTF-16 半开区间，引文必须逐字匹配。`tests/fixture.ts` 中的格式可作为输入范本。

核对计划以 `kind` 指定 `researcher` 或 `advisor`，另填唯一 `ticket`。回单填相同的 `ticket` 和核对单的 `fingerprint`，填写 `reviewer` 和 `answers`。每条回答含 `assertion`、`disposition` 和 `note`。两级审阅由不同人员作出，复核单仅列初核已通过的关系。

发布计划示例为 `{"release":"first","mode":"companion","scene":"annotation"}`。单独发布戏剧字幕可使用 `mode: "drama"`。输出路径若已有不同内容，命令会退出并保留原文件。可去掉 `--out` 在终端查看 JSON。退出码 2 表示输入或状态校验未通过。

## 编辑回查

| 命令 | 用途 |
| --- | --- |
| queue、scene、brief | 查当前核对事项、原句和同年出处 |
| library、docket、timeline、concordance | 定位文献片段并查明被哪些字幕引用 |
| compare、align、source-delta、impact | 对读字幕和史料版本，定位可能受影响的关系 |
| reader、subtitles、broadcast、cast-diff | 生成观众说明、字幕及比对播出版时间 |
| register、release-history | 登记历史说明发布摘要并按版本对照 |
| layers、layer-delta、page-check | 分层引述核对单、标点编辑后的引证变更、科普页关系闸门 |
| measure、gate、regression | 按已检查的人工标注范围核对提取效果 |
| reconcile | 合并两份已核对的同一台账并报告回单冲突 |

## 分层引述核对（片尾史料说明）

片尾说明常逐句转述一份札记，札记里又引了别人的话。`layers` 把每条字幕拆成有层级的发言记录，逐条给出**覆盖文字与 UTF-16 坐标、出声人（含角色/实体/文献称呼）、立场（肯定/存疑/疑问/否定/传闻/转述）、转述链和可回切原文的引证绑定**：

```sh
npm start -- import examples/layered/work.json --out /tmp/desk.json
echo '{}' > /tmp/q.json
npm start -- layers /tmp/desk.json /tmp/q.json --out /tmp/layers.json
npm start -- layer-delta /tmp/desk-v1.json /tmp/desk-v2.json --out /tmp/layer-delta.json
npm start -- page-check /tmp/fully-reviewed.json /tmp/q.json --out /tmp/page.json
```

判定规则：

- **谁在转述、谁提出、谁存疑**按帧语链定位：`编辑（整句）→ 札记（记载）→ 史官（引述）→ 向导（原话）`；「随即声明这件事尚待查证」是史官自己的 doubt 层，不回改向导原话的 asserted 立场。
- 改成「史官在原信中确认」时，内层直接确认引文会被提升为候选（`assertion.layer.kind='direct-confirmation'`），仍按坐标逐字核对原信引证；同一关系的 `hearsay` 转引引证只作背景，不作该确认的支持证据。文献可用可选 `labels`（如 `["札记"]`、`["原信"]`）声明帧语称呼，引证可用可选 `layer` 标为 `direct`/`hearsay`/`narrative`。
- 说话人不明（无归属帧或「某人/无主/不可考」）的那一层状态为 `return-editor`，列入 `returns` 交还编辑；疑问、否定、存疑只停留在对应发言层，不传给外层无关句子；同一句引号之后未被转引的另一件事会单独成层、独立提取与核对。
- 缺闭引号或多余闭引号产生 `malformed` 层与 `unclosed-quote` 问题。补闭引号、移动逗号后用 `layer-delta` 对照两版台账：按稳定层路径对齐发言，报告覆盖坐标/说话人/立场/关系变化，并逐条列出引证的 `added/removed/span-moved/quote-changed` 与匹配关系（逐字等同、包含、折叠相同、仅关系键）变化。
- `page-check` 在两级核对（研究员+顾问、不同人员、`cleared`）与逐字一手支持之上，只放行「编辑自身陈述」或「一手直接确认」的关系；转引链、内层质疑、缺引号、说话人不明的层全部进入 `withheld` 并给出原因码。

完整可复现演示见 `examples/layered/`（含本地 SRT、四份作品版本、生成的中文核对清单与 JSON 核验结果），自动化断言见 `tests/layers.test.ts` 与 `tests/layered-demo.ts`。

词语识别适用于本项目已登记的关系、纪年和别名。面对缺少证据或暂时无法解析的关系，编辑可查看疑点和原文，再决定如何补充材料。

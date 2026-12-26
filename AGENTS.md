# Demonstration workbook 交接说明

给接手这个项目的 AI 助手。用中文向用户汇报，简短直接。

## 这是什么
一个在本机运行的证明写作练习册：密歇根大学数学系 *Demonstration: Proof Beyond the Possibility of Doubt* 的 18 份练习，179 道题，按小问拆成 294 题。每题有书上的提示、计时器、标记、状态、答题框、数学预览和 LaTeX 符号表。

它由一个网页版改写而来。网页版的公式和字体从网上加载，存档在云端，提示、解答和批改直接调用 Claude；这里全部换成了本地文件，可以离线用。界面和题目沿用原版。

## 运行
```bash
python3 demonstration_workbook.py              # 启动并打开浏览器，默认端口 8850
python3 demonstration_workbook.py --no-open --port 18990   # 测试时用
```
也可以在访达里双击 `start.command`。只需要 Python 3.9 以上，没有第三方依赖，也没有构建步骤。

## 文件
| 文件 | 作用 |
|---|---|
| `demonstration_workbook.py` | 本机网页服务、存档 |
| `index.html`、`app.js` | 页面。LaTeX 符号表是 `app.js` 里的 `LTX` |
| `content.json` | 18 份练习的题目和提示 |
| `katex/` | 显示公式用的 KaTeX 0.16.47，原样复制，不要改 |
| `check.py` | 核对题目、公式和服务 |
| `LICENSE.md` | 题目和 KaTeX 的许可与出处 |
| `progress.json` | 用户的答案和进度。首次保存时生成，不进 git |

## 题目数据的约定
- 每份练习：`id`、`title`、`part`、`page`（书页码）、`note`（可选）、`ex`。
- 每道题：`n` 题号，`t` 题干，`p` 小问（可选），`h` 书上的提示（可选），`tag` 为 `Bonus` 或 `Review`（可选），`fig: "tri"` 显示三角形图。
- 公式写在 `$...$` 或 `$$...$$` 里。公式外可以用少量 HTML 标签（`br`、`em`、`strong`、`blockquote`、`ul`、`li`）。
- 存档的键由题号生成：3.8 的 (c) 是 `x3_8c`，1.2 是 `x1_2`。所以**不要改已有题号或小问的顺序**。

## 存档
`progress.json` 是 `{键: 记录}`，`_meta` 存设置。每条记录按 `updated` 时间戳合并，新的覆盖旧的。
记录的字段：`status`、`flagged`、`answer`、`elapsed`、`startedAt`、`limit`、`aiHint`/`hideHint`、`sol`/`showSol`、`fb`/`fbv`/`fbFor`/`fbAt`（批改内容、判定、批改时的答案、时间）、`updated`。

## 提示、解答和批改
本地没有 AI。点按钮会把题目、用户的答案和说明复制到剪贴板，用户贴进任意 AI 聊天，再把回复贴回来保存。批改回复的第一行如果是 Correct，就把这题标为完成；第一行认不出时显示 "Feedback"。复制被浏览器拒绝时，会显示选中的文字让用户按 ⌘C。

## 不要破坏的设计
- **只用标准库**，并兼容 Python 3.9（Mac 自带的版本）。不从网上加载任何东西。
- **安全**：只监听 `127.0.0.1`，检查 `Host`，并要求 POST 带 `X-Workbook` 请求头。用户和 AI 的文字只用 `textContent` 或 `esc()` 放进页面，不要直接当 HTML。
- **断开也不丢**：服务停掉时，改动留在浏览器的 `localStorage`，恢复后自动补存。所以只删 `progress.json` 不会清空进度，浏览器会把它补回来。
- **计时**：页面关掉或电脑睡眠超过 5 分钟，计时停在页面最后一次打开的时刻（`settle`）。
- **`progress.json` 是用户的数据**：不要删除、覆盖或提交。测试时先把整个文件夹复制到别处再跑。

## 改完后的检查
```bash
python3 check.py
```
几秒钟，应输出 `430 checks, 0 failed`。它在临时副本上跑，不碰用户的存档。公式检查需要 Node.js，没有就跳过。改过 `.py` 文件，再用 `/usr/bin/python3` 跑一遍。改过 `app.js`，先运行 `node --check app.js`，再在浏览器里点一遍。

## 已知限制
- 只在 macOS（Apple 芯片）上测过。
- 题目和网页版逐字一致，但网上现在的 PDF（2023 年 8 月 16 日版）是稍有不同的版本：少数题目、数字和题号对不上，例如 15.5 的指数是 67，这里是 79。
- 书里没有参考答案，这里也没有。AI 写的解答和批改可能出错。
- 进度不跨设备同步。要换电脑，把 `progress.json` 一起拷过去。

## 版权
题目采用 CC BY-NC-SA 4.0：可以分享和改编，但必须署名、不得商用、用同样的许可。保留 `LICENSE.md` 和页脚的出处。改变仓库的公开状态之前，先问用户。

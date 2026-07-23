# Prototype Changelog

根据 [PRD](docs/figma-changelog-plugin-prd.md) 实现的内部 Figma 插件。插件在原型文件中生成一条可编辑的 Change Log 记录，用户使用 Figma 原生复制，再由插件打开已关联的 Change Log 目标完成手动粘贴。

## 普通用户：免开发环境安装

普通用户不需要安装 Node.js、pnpm 或任何依赖。

1. 打开 GitHub 仓库，点击 `Code > Download ZIP`。
2. 解压下载的文件。
3. 在 Figma Desktop 中打开任意设计文件。
4. 进入 `Plugins > Development > Import plugin from manifest`。
5. 选择解压目录根部的 `manifest.json`。
6. 之后从 `Plugins > Development` 运行 `Prototype Changelog`。

仓库已经包含运行所需的 `dist/code.js` 和 `dist/ui.html`。不要单独移动 `manifest.json`，它需要通过相对路径读取 `dist` 目录。

如果团队使用 Figma Organization 或 Enterprise，推荐把插件发布为私有组织插件。团队成员安装后即可使用，发布新版本时也不需要重新下载文件。

## 当前能力

- 接受原型 Frame 内的单个局部图层，包括嵌套 Frame、Group、组件实例、文字和图形。
- 收集更新内容和可选资源链接，生成时间自动写入 Change Log 的 `Number`。
- 通过 component key 导入已发布的 `Section` 组件。
- 动态解析 `Show reference`、`Latest` 和 `Protpype Container` 属性。
- 将当前选择的局部内容克隆到 Slot，并解除嵌套实例、样式和变量引用。
- 自动向上查找最外层原型 Frame；目标链接按该 Frame 记忆。
- 以最外层 Frame pluginData 保存精确关联，以文件根节点 pluginData 保存同名候选索引。
- 每个原型 Page 可单独关联一个 `Page Update Log` 实例，关联写入 Page pluginData 并自动复用。
- 用户确认复制并打开目标时，自动生成 `PageUpdateLogDetail`，填充 Frame、日期、正文和链接，并插入 Slot 最上方。
- 使用 clientStorage 保存当前局部图层的未完成表单。
- 生成后选中 `changelog`，引导用户手动复制并打开目标链接。
- 插件重开时发现遗留生成内容，会提供继续复制、重新生成和删除入口。

性能处理：

- 启动时通过文件根节点保存的临时节点 ID 恢复状态，不遍历整个 Page。
- 嵌套实例采用单次递归解绑，不重复扫描原型树。
- 只为确实包含文本样式或变量的原型文本加载字体。
- 组件首次导入后保存节点 ID，后续运行优先复用。
- 组件加载和原型冻结并行执行。

## 本地开发

以下内容只面向插件维护者。普通用户请使用上面的免开发环境安装方式。

环境要求：Node.js 20 或更高版本、pnpm 11。

```bash
pnpm install
pnpm check
```

构建结果位于 `dist/code.js` 和 `dist/ui.html`。开发监听：

```bash
pnpm dev
```

生成供 GitHub 分发的压缩版本：

```bash
pnpm build:release
```

Release 构建会压缩 JavaScript 和 UI，并关闭 source map。提交新的 GitHub 版本前，需要重新运行该命令并提交 `dist/code.js` 与 `dist/ui.html`。

## 首次导入 Figma

`manifest.json` 中的 `id` 是占位值。首次使用前：

1. 在 Figma Desktop 中打开 `Plugins > Development > New plugin`。
2. 创建一个仅供当前团队使用的插件，获得 Figma 分配的 plugin ID。
3. 将该 ID 写入 `manifest.json` 的 `id`。
4. 在 `Plugins > Development > Import plugin from manifest` 中选择本项目的 `manifest.json`。

组件必须已发布，且运行插件的账号需要有权访问该组件库。

## 归档流程

1. 在原型文件中选择需要归档的单个局部图层。该图层必须属于一个页面级原型 Frame。
2. 填写版本号、更新内容和可选关联文档。
3. 首次使用时粘贴 Change Log 的目标链接，推荐使用目标容器的 selection link。
4. 为当前 Page 粘贴 `Page Update Log` 组件实例的 selection link；同一 Page 后续自动复用。
5. 点击“关联并生成”或“生成归档内容”。
6. 在 Figma 画布中按 `Command + C` 或 `Ctrl + C`。
7. 点击“已复制，生成日志并打开 Change Log”。插件会先把新的 `PageUpdateLogDetail` 插入当前 Page 日志的最上方，再打开 Change Log。
8. 在目标位置粘贴并将新记录移到最上方。Latest 状态由用户按需手动维护。

目标链接支持：

- `https://www.figma.com/design/...`
- 旧版 `https://www.figma.com/file/...`
- Figma `/proto/` 链接，插件会转换为可编辑的 `/design/` 链接
- 省略 `https://` 的 `figma.com/design/...` 链接

FigJam、Slides、社区页面和非 Figma 域名会被拒绝。

## 代码结构

```text
src/
  code.ts                 插件主线程与状态机
  plugin/
    freeze.ts             原型副本冻结
    generator.ts          组件导入、字段映射与 Slot 写入
    page-update-log.ts    Page 级日志绑定、Detail 生成与置顶
    persistence.ts        文件内关联、索引、草稿与临时记录
    selection.ts          Frame 与 Section 层级校验
  shared/                 消息协议、常量和纯函数
  ui/                     插件界面
tests/                    纯函数单元测试
scripts/build.mjs         esbuild 构建与 UI 内联
preview/                  本地 UI 审阅页面
```

本地 UI 审阅可以在构建后启动静态服务器：

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

然后打开 `http://127.0.0.1:4173/preview/`。

## Figma 内人工验收

正式使用前至少检查以下场景：

- 首次绑定、精确关联复用、唯一同名候选和多个同名候选。
- 多行更新内容、有资源链接和无资源链接。
- `Latest=true`、日期格式为 `YYYY/MM/DD`、顶层名称为 `changelog`。
- Slot 内只包含当前选择的局部内容副本，源图层和所属原型 Frame 均未发生变化。
- 原型副本中的嵌套组件、样式和变量更新后，历史内容视觉不随之变化。
- 手动复制后能打开 selection link，并能在目标文件正常粘贴。
- 不同 Page 分别绑定各自的 `Page Update Log`；新 Detail 始终位于 Slot 最上方，重复点击不会重复创建。
- 插件中途关闭后，重新打开可以找回临时生成内容和表单草稿。

自动化测试覆盖 URL 解析、表单校验、日期格式、组件属性显示名解析和候选去重。组件权限、字体可用性、跨文件粘贴和最终视觉冻结仍需要在真实 Figma 文件中验收。

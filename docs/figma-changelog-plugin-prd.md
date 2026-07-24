# Figma 原型 Change Log 归档插件 PRD

| 项目 | 内容 |
| --- | --- |
| 文档版本 | v1.5 |
| 文档状态 | 已确认，可进入开发 |
| 更新日期 | 2026-07-24 |
| 阅读对象 | 后续负责设计、实现和测试该插件的 Codex |
| 产品形态 | Figma 内部私有插件 |
| 目标用户 | 内部产品经理、产品设计师及其他负责维护原型历史的成员 |

## 目录

1. 需求背景与目标
2. 需求概述
3. 名词解释与组件映射
4. 流程图
5. 需求详述
6. 数据存储与映射规则
7. 状态、异常与恢复机制
8. 埋点方案
9. 验收标准
10. 技术依赖、风险与待确认问题

## 1. 需求背景与目标

### 1.1 需求简介

团队使用原型文件维护最新设计，使用独立的 Change Log 文件保存历史版本。当前归档依赖设计师手工创建 Change Log 结构、填写版本信息、复制原型和查找目标位置。操作分散，容易漏填字段、粘贴到错误位置或使用不一致的版式。

本插件在原型文件内完成信息收集、Change Log 组件生成、历史原型冻结、目标链接匹配，以及 Page 级与项目级更新日志维护。用户手动复制生成结果；确认复制后，插件分别在当前原型 Page 的 `Page Update Log` 和项目总 `Update Log` 中置顶生成同一条 `PageUpdateLogDetail`，再打开对应的 Change Log 页面或容器。

### 1.2 需求目标

#### 业务目标

- 统一内部原型历史记录的结构和字段口径。
- 减少设计师重复查找 Change Log 位置、创建组件和填写日期的操作。
- 在不建设跨文件写入服务的前提下，形成稳定、可恢复的跨文件归档流程。
- 为后续扩展批量归档、目标文件整理和历史检索保留稳定的数据映射。

#### 用户目标

- 选择原型 Frame 内的任意单个局部图层后，在插件内一次填写本次更新信息。
- 让插件生成可编辑、视觉冻结的 Change Log 内容。
- 用一次点击打开已关联的目标位置，再用 Figma 原生复制、粘贴完成归档。
- 更换设备、复制 Frame 或调整图层名称后，仍能找到或重新建立关联。

### 1.3 用户画像

- **角色：** 内部产品经理、产品设计师。
- **技术熟练度：** 熟悉 Figma Frame、组件、图层、复制粘贴和 selection link；不要求理解 Plugin API。
- **典型行为：** 在原型文件持续更新最新方案，按版本将页面归档到独立 Change Log 文件。
- **判断标准：** 生成内容正确、目标位置准确、原型可编辑且不会随组件库变化、异常后可以恢复。

### 1.4 成功标准

- 本 PRD 定义的正常、异常、同名、跨端和组件映射验收用例全部通过。
- 插件内主流程只要求用户完成一次表单填写、一次手动复制和一次目标跳转确认。
- 插件不修改用户选中的源图层及其所属原型 Frame。
- 生成结果中的必填字段、日期、链接显隐、Latest 状态和 Slot 内容与本 PRD一致。
- 清除本地缓存后，已写入原型文件的正式关联仍可恢复。

## 2. 需求概述

### 2.1 功能定位

插件是原型文件与 Change Log 文件之间的归档助手。它负责生成标准内容和导航，不负责自动写入另一个 Figma 文件。

### 2.2 核心能力

1. 读取用户当前选择的单个局部 SceneNode，并向上识别其所属的最外层原型 Frame。
2. 收集版本号、更新内容和可选参考链接。
3. 导入已发布的 Change Log 组件并按规则填充字段。
4. 克隆并冻结当前选择的局部内容，将副本放入组件 Slot。
5. 将所属最外层原型 Frame 与目标 Change Log 链接关联。
6. 先按 Frame ID 精确匹配，再按 Frame 名称提供历史关联建议。
7. 生成并选中待复制内容，引导用户使用 Figma 原生复制。
8. 打开目标 selection link、Page link 或文件链接。
9. 按 Figma Page 绑定并记忆 `Page Update Log` 组件实例。
10. 用户确认复制时生成 `PageUpdateLogDetail` 并插入当前 Page 日志 Slot 的最上方。
11. 处理失效关联、同名冲突、生成失败和临时内容清理。
12. 用户手动触发时，只扫描当前 Page 的顶层图层并自动绑定 `Page Update Log`。
13. 自动扫描未命中时，可在当前 Page 插入并绑定 `Page Update Log`，页面名称自动写入组件。
14. 在插件设置中预先保存独立 Changelog 项目跳转地址。
15. 未绑定的 Frame 可生成完整 Changelog 容器及“初始版本”，复制后打开预设项目并自动建立 Frame 关联。
16. 当前文件单独绑定一个项目 `Update Log`，复用 `Page Update Log` 组件。
17. 自动绑定时查找名为 `change log` 的 Page；Page 或组件实例缺失时自动创建。
18. 每次普通归档同时向当前 Page 日志与项目总日志写入同一条 Detail，并分别置顶。

### 2.3 适用场景

- 某个原型 Frame 首次创建 Change Log。
- 已归档的原型 Frame产生新版本。
- 原型 Frame 被重新创建，ID 变化但名称保持不变。
- 用户换设备后继续维护同一原型文件。
- 同一个 Figma Page 下存在多个同名 Frame。

### 2.4 不做范围

- 不自动把 Figma 图层写入另一个文件。
- 不自动调用 Figma 原生复制命令。
- 不自动确认用户是否已将内容粘贴到 Change Log 文件。
- 不自动将跨文件 Change Log 记录移动到目标容器最上方；当前文件内的 PageUpdateLogDetail 会自动置顶。
- 不自动关闭上一条记录的 Latest 属性。
- 不保证跨文件原型连线、Overlay 目标和页面跳转仍可运行。
- 不建设云端账号、同步服务、审核流或 Change Log 搜索后台。
- MVP 不支持一次选择多个图层批量归档。

### 2.5 依赖关系

- 用户对原型文件拥有编辑权限。
- 用户对 Change Log 文件拥有打开和粘贴权限。
- 用户能够访问已发布的 Change Log 组件。
- 插件运行在 Figma Design 默认编辑模式。
- Figma Plugin API 支持组件导入、Slot、节点克隆、组件属性修改、超链接和 `openExternal`。

## 3. 名词解释

| 名词 | 标准称呼 | 含义说明 | 业务边界 / 备注 |
| --- | --- | --- | --- |
| 原型文件 | 原型文件 | 保存所有最新原型的 Figma Design 文件。 | 插件在该文件中运行并生成待复制内容。 |
| Change Log 文件 | Change Log 文件 | 保存历史版本的独立 Figma Design 文件。 | 用户通过插件打开链接后手动粘贴。 |
| Figma Page | Figma Page | Figma 文件根节点下的页面。 | 两个文件的同名 Page 只方便人工查找，不参与正式匹配。 |
| 归档内容 | 归档内容 | 用户当前单选并希望放入 Change Log Slot 的局部 SceneNode。 | 可以是原型 Frame 本身，也可以是其内部的 Frame、Group、Instance、文字、图形等单个图层。 |
| 归属原型 Frame | 归属原型 Frame | 归档内容向上查找到的最外层原型 Frame。可以直接位于 Page 下，也可以位于一层或多层 Section 中。 | 目标链接、同名候选和跨端映射都以该 Frame 为主体。 |
| Change Log 组件 | Change Log 组件 | 用于生成单条历史记录的已发布组件。 | 运行时通过 component key 导入。 |
| Change Log 记录 | Change Log 记录 | 填入版本信息并包含原型副本的一条组件实例。 | 顶层图层统一命名为 `changelog`。 |
| 目标链接 | 目标链接 | 用户为原型 Frame 关联的 Change Log 文件、Page 或容器链接。 | 容器 selection link 能提供最准确的定位。 |
| 精确关联 | 精确关联 | 当前原型 Frame ID 与目标链接的绑定。 | 匹配优先级最高。 |
| 同名关联 | 同名关联 | 当前 Frame 未绑定时，根据 Frame 名称找到的历史目标链接。 | 只作为建议，不能覆盖已有精确关联。 |
| archiveKey | 归档标识 | 插件为绑定关系生成的内部唯一标识。 | 不展示给用户，不使用图层名称替代。 |
| 临时生成内容 | 临时生成内容 | 插件在原型文件内创建、等待用户复制的 Change Log 记录。 | 用户确认复制并成功发起跳转后清理。 |
| 视觉冻结 | 视觉冻结 | 将 Slot 内的原型副本解除动态组件、样式和变量引用，保留生成时的视觉结果。 | Change Log 外层组件实例不在冻结范围内。 |
| Latest | Latest | Change Log 组件中的布尔属性，控制 Latest version 标识。 | 新记录默认 `true`；插件不修改历史记录，后续状态由用户手动维护。 |
| Page Update Log | Page Update Log | 放置在每个原型 Figma Page 内的页面级更新日志组件。 | 每个 Page 单独绑定一个实例，绑定主体是 Page ID。 |
| PageUpdateLogDetail | PageUpdateLogDetail | 每次 Change Log 归档对应的一条页面级摘要记录。 | 用户确认复制时生成，并插入 Page Update Log Slot 的第 0 位。 |
| 项目 Update Log | Project Update Log | 汇总当前 Figma 文件内所有 Page 变更的总日志。 | 复用 Page Update Log 组件；绑定保存在文件根节点，目标位于 `change log` Page。 |
| Changelog 容器 | Changelog 容器 | 用于某个原型 Frame 首次建立完整历史结构的外层组件。 | 节点 `0:10`；包含 Frame name 与承载单条记录的 Slot。 |
| Changelog 项目跳转地址 | Changelog 项目跳转地址 | 用户在插件设置中预先配置的另一 Figma Design 文件地址。 | 保存在当前 Figma 文件根节点的 pluginData，仅用于导航，不作为 Frame 的精确关联。 |

### 3.1 组件依赖与字段映射

#### 3.1.1 组件信息

- **组件链接：** [Changelog Component](https://www.figma.com/design/srnmhJl3XYQr8UutopG0ib/Changelog-Component?node-id=1-34&t=KU3tcM01F9BfODTS-11)
- **组件节点名称：** `Section`
- **组件节点 ID：** `1:34`
- **component key：** `5066326dbc9ea07d30434abe6436382729ad5f99`
- **发布状态：** 用户已于 2026-07-23 确认发布最新版本。

运行时必须通过 component key 导入组件，不能通过组件名称查找。名称不具备唯一性。

#### 3.1.2 字段映射

| 产品字段 | 用户输入 / 数据来源 | Figma 目标 | 写入规则 |
| --- | --- | --- | --- |
| Number | 系统生成 | 名称为 `Number` 的文本节点 | 点击生成时写入用户设备本地时间，精确到秒，格式为 `YYYY/MM/DD HH:mm:ss`。 |
| Body text | 用户手动输入 | 名称为 `Body text` 的文本节点 | 必填；支持多行并保留换行。 |
| 资源链接文字标题 | 用户可选输入 | `Link` 容器内名称为 `Text` 的文本节点 | 资源链接文字标题和资源 Link 必须同时为空或同时有值。 |
| 资源 Link | 用户可选输入 | `Text` 文本的完整字符范围 | 设置 URL 超链接；MVP 只接受 `http://` 或 `https://` 绝对地址。 |
| Show reference | 系统计算 | 布尔属性 `Show reference#1:0` | Link title 和 URL 均有值时为 `true`，均为空时为 `false`。 |
| Latest | 系统默认 | 布尔属性 `Latest#1:2` | 新记录默认 `true`；插件不修改目标文件中的其他记录。 |
| 原型副本 | 当前选中的局部 SceneNode | Slot 属性 `Protpype Container#1:1` | 克隆并冻结后插入 Slot，不移动或修改源图层。 |
| 顶层图层名称 | 系统生成 | 新建组件实例 | 统一设置为 `changelog`。 |
| 原型名称 | 当前原型 Frame 名称 | 组件实例的插件数据 | 保存原始名称用于关联和排错，不在现有组件中新增可见文字。 |

#### 3.1.3 稳定定位规则

- component key 可以写入插件配置。
- 组件属性名称的 `#唯一标识` 可能在属性被删除并重建后变化。代码应读取 `componentPropertyDefinitions`，按显示名称和属性类型解析完整属性名。
- 文本节点不能使用原组件文件中的 node ID 定位。组件导入后，实例后代节点 ID 会变化。
- 文本节点按约定的图层名称和父级关系定位，并在写入前校验结果唯一。
- Slot 按 `SLOT` 类型、属性引用和名称 `Protpype Container` 定位。
- 如果组件缺少字段、出现多个同名目标或属性类型变化，插件终止生成并说明具体问题。

#### 3.1.4 冻结范围

插件只冻结插入 `Protpype Container` 的原型副本：

1. 递归解除原型副本内的组件实例关系。
2. 将样式和变量引用固化为生成时的实际值。
3. 保留可编辑的 Frame、文本、图片、矢量和布局结构。
4. 不修改所选源图层及其归属原型 Frame。
5. Change Log 外层 `Section` 保持组件实例状态，以便用户维护 Latest 等组件属性。
6. 跨文件原型交互不属于冻结结果的验收范围。

### 3.2 Page Update Log 组件依赖与字段映射

#### 3.2.1 组件信息

| 组件 | 节点链接 | 节点 ID | component key |
| --- | --- | --- | --- |
| Page Update Log | [组件链接](https://www.figma.com/design/srnmhJl3XYQr8UutopG0ib/Changelog-Component?node-id=13-321&t=KU3tcM01F9BfODTS-11) | `13:321` | `1f0ba794b3e3695f9cd998d953df5d52a7d12c4d` |
| PageUpdateLogDetail | [组件链接](https://www.figma.com/design/srnmhJl3XYQr8UutopG0ib/Changelog-Component?node-id=13-571&t=KU3tcM01F9BfODTS-11) | `13:571` | `abd5613cc8bb31fb0254f58bbd78636b0369628f` |
| Changelog 容器 | [组件链接](https://www.figma.com/design/srnmhJl3XYQr8UutopG0ib/Changelog-Component?node-id=0-10&t=KU3tcM01F9BfODTS-11) | `0:10` | `89fca6ef60dd6e9ee2e52e152ac9d78cd9bdde81` |

`Page Update Log` 中用于承载明细的节点名称为 `Slot`，类型为 `SLOT`。`PageUpdateLogDetail` 没有组件属性，字段通过实例内部的稳定图层名称写入。

#### 3.2.2 Detail 字段映射

| Detail 字段 | 数据来源 | 写入规则 |
| --- | --- | --- |
| `Frame Name` | 本次归档内容所属的最外层原型 Frame 名称及其 selection link | 写入同名文本节点，并对完整文本范围设置指向该顶层 Frame 的 URL。 |
| `date` | 本次 Change Log 生成时使用的本地时间 | 与 Change Log 的 `Number` 使用同一次生成时间，精确到秒，格式为 `YYYY/MM/DD HH:mm:ss`。 |
| 参考链接容器 `Changelog Link` 内的 `link` | Change Log 表单中的资源链接文字标题与资源 Link | 可选；有完整链接时保留标题并设置 URL，没有链接时隐藏该容器。 |
| 文本节点 `Changelog Link` | 当前 Frame 推荐粘贴目标容器的 selection link | 保留组件默认显示标题，对完整文本范围设置目标 URL。 |
| `Body text` | Change Log 表单中的更新内容 | 保留多行内容。 |

#### 3.2.3 Page 绑定规则

1. 用户首次为当前原型 Page 粘贴 `Page Update Log` 实例的 selection link。
2. 插件必须解析 `node-id`，并校验节点位于当前 Page、类型为 `INSTANCE`、主组件 key 匹配。
3. 绑定记录写入当前 Page 的 pluginData；同一 Page 后续选择任何原型 Frame 都自动复用。
4. 不同 Page 的绑定互不影响。
5. 绑定节点被删除、移动到其他 Page 或更换为其他组件时，原绑定失效并要求重新绑定。
6. 自动绑定只能由用户点击触发；插件不得在启动、切换 Page 或选择变化时自动扫描。
7. 自动绑定只遍历 `currentPage.children`，只接受顶层 `INSTANCE`，不得遍历 Section、Frame 或 Instance 的后代。
8. 未命中时结果页提供“创建更新日志目录”和“手动创建”。前者导入 `Page Update Log` 并插入当前 Page，后者返回 selection link 输入页。
9. 自动创建时通过组件 TEXT 属性写入当前 Page 名称；当前发布组件属性显示名为 `Frame ID`，代码同时兼容 `pagename` 与 `Page Name`。
10. 自动发现或创建后，插件以当前文件 key 与实例 node-id 生成 selection link，并将记录写入当前 Page pluginData。

### 3.3 首次创建 Changelog 容器

1. 插件设置中提供 `Changelog 项目跳转地址`，使用当前 Figma 文件根节点的 pluginData 保存；不同 Figma 文件之间不得复用或预填。
2. 地址已绑定时以只读状态展示“已绑定：目标名称”及“查看”“更改”按钮，不继续展示输入框；未绑定或点击“更改”后才展示输入框。
3. 当前顶层原型 Frame 未绑定时，同时展示“配置”和“创建”。
4. 点击“创建”后导入 `Changelog` 容器组件 `0:10`。
5. 容器内 `Frame name` 写入当前顶层 Frame 名称，并对完整文本设置指向该 Frame 的 selection link。
6. 容器 Slot 中只放置一条 Change Log 记录：`Number` 写入当前本地时间，`Body text` 固定为“初始版本”，`Show reference=false`，`Latest=true`。
7. 初始记录的原型 Slot 放入当前顶层 Frame 的冻结副本。
8. 用户手动复制完整容器后点击“已复制，去粘贴”；插件打开预设项目地址并删除原型文件内的临时容器，但不得将项目导航地址写成 Frame 的精确关联。
9. 插件无法得知用户粘贴后产生的新 node-id。用户粘贴后复制新容器的 selection link；返回原型文件并再次打开插件时，插件自动弹出 Change Log 容器绑定面板，但不得自动获取或预填目标链接。
10. 用户粘贴 selection link 并保存后，插件清除待绑定状态并建立当前 Frame 的精确关联。

### 3.4 项目 Update Log

1. 插件设置中展示项目 Update Log 的绑定状态，支持自动绑定、手动绑定、查看和更改。
2. 自动绑定按忽略大小写与首尾空格的规则查找名为 `change log` 的 Page。
3. Page 不存在时创建名为 `Change Log` 的 Page；Page 存在但没有顶层 Page Update Log 实例时，导入当前已确认版本的组件并创建实例。
4. 手动绑定只接受当前文件、`change log` Page 内 Page Update Log 实例的 selection link。
5. 项目绑定写入文件根节点 pluginData，不受当前选择和 Page 切换影响。
6. 用户确认复制时，插件以同一 operationId 依次写入当前 Page 日志和项目总日志。两个目标均使用 `slot.insertChild(0, detail)` 置顶。
7. 任一目标写入失败时不删除待复制内容、不发起跳转；用户重试时通过 operationId 去重，已成功的目标不会重复新增。

## 4. 流程图

### 4.1 核心流程图

```mermaid
flowchart TD
  A[选择一个局部图层] --> A1[识别归属原型 Frame]
  A1 --> B[填写版本信息]
  B --> C{表单是否有效}
  C -- 否 --> B
  C -- 是 --> D{是否有 Change Log 与当前 Page 日志关联}
  D -- 否 --> E[新增或选择目标链接]
  D -- 有唯一关联 --> F[确认目标]
  D -- 有多个候选 --> G[选择目标]
  E --> F
  G --> F
  F --> H[生成并选中归档内容]
  H --> I[用户手动复制]
  I --> J[用户确认已复制]
  J --> J1[在当前 Page 日志顶部生成 Detail]
  J1 --> K[打开目标链接]
  K --> L[用户粘贴并维护 Latest]
```

文字步骤：

1. 用户选择原型 Frame 内的任意单个局部图层并打开插件。
2. 用户填写 Body text 和可选资源链接；更新时间由系统生成。
3. 插件确认或建立 Change Log 目标关联，以及当前 Page 的 Page Update Log 关联。
4. 插件生成 Change Log 记录，冻结当前局部内容副本并选中结果。
5. 用户在画布中按 `Command/Ctrl + C`。
6. 用户点击“已复制，生成日志并打开 Change Log”。
7. 插件在当前 Page 的 Page Update Log Slot 顶部生成一条 Detail。
8. 插件打开目标链接。
9. 用户粘贴新记录并将其放在最上方；Latest 状态由用户按需手动维护。

### 4.2 业务流程图

```mermaid
flowchart TD
  A[读取当前 Frame ID] --> B{是否存在精确关联}
  B -- 是 --> C[使用精确链接]
  B -- 否 --> D[按 Frame 名称查询索引]
  D --> E{候选链接数量}
  E -- 零个 --> F[要求新增链接]
  E -- 一个 --> G[提示复用关联]
  E -- 多个 --> H[展示候选列表]
  G --> I[绑定当前 Frame ID]
  H --> I
  F --> I
  I --> C
```

文字步骤：

1. 插件先读取当前 Frame 自身保存的精确关联。
2. 精确关联存在时，不受 Frame 重名或改名影响。
3. 精确关联不存在时，插件按当前 Frame 名称查询文件内索引。
4. 唯一候选需要用户确认后才绑定。
5. 多个候选由用户选择，不允许插件自行决定。
6. 没有候选时，用户输入新的目标链接。

### 4.3 状态机

```mermaid
stateDiagram-v2
  [*] --> 编辑中
  编辑中 --> 可生成: 必填字段有效
  可生成 --> 编辑中: 字段变为无效
  可生成 --> 待复制: 内容生成成功
  可生成 --> 生成失败: 组件或节点处理失败
  生成失败 --> 可生成: 用户修正并重试
  待复制 --> 页面日志已更新: 用户确认已复制
  页面日志已更新 --> 跳转已发起: openExternal 成功
  跳转已发起 --> [*]
```

文字说明：

1. 插件只判断生成和跳转状态。
2. 插件不能知道用户是否真的执行了复制或粘贴。
3. “跳转已发起”是插件侧终态，不代表 Change Log 已归档完成。

## 5. 需求详述

### 5.1 阅读对象

- **研发：** 依据组件 key、字段映射、关联数据和状态规则实现插件，不通过相似名称猜测目标。
- **测试：** 按验收标准覆盖正常、异常、同名、跨端、冻结和组件不兼容场景。
- **设计与产品：** 核对插件表单、提示、目标关联和粘贴后人工步骤。
- **组件维护者：** 修改 Change Log 组件前评估字段名称、属性类型和 Slot 对插件的影响。

### 5.2 需求模块组织方式

需求详述按用户完成一次归档的顺序组织：选择原型、填写表单、确认目标、生成内容、手动复制、打开目标、处理临时内容。组件映射、文件内关联和异常恢复作为横向规则约束每个步骤。

### 5.3 原型选择模块

#### 模块概述

插件识别用户本次要归档的唯一局部 SceneNode，并向上查找其所属的最外层原型 Frame。当前选择决定 Slot 中生成什么，归属原型 Frame 决定目标链接使用哪一条关联。

#### 出现条件 / 进入条件

- 用户在 Figma Design 默认编辑模式运行插件。
- 当前页面只选择一个 SceneNode。

#### 功能描述

- 没有选择时，插件展示“请选择需要归档的局部图层”。
- 选择多个节点时，插件展示“MVP 每次只能归档一个图层”。
- 当前选择可以是 Frame、Group、Instance、Text、Vector 或其他可克隆 SceneNode。
- 插件从当前选择向上查找归属原型 Frame。该 Frame 的有效祖先链必须为 `Frame → 零层或多层 Section → Page`。
- 当前选择可以位于归属原型 Frame 内的任意深度，Section、嵌套 Frame、Group 和组件实例不影响局部选择。
- 当前选择本身就是归属原型 Frame 时，生成完整 Frame。
- 当前选择不属于任何页面级原型 Frame 时，插件阻止生成。
- “当前选择”使用单行布局：标题在左，当前局部图层名称和状态点在右；不展示图层类型、归属原型 Frame 或所属 Page。

#### 数据规则

- 当前选择节点 ID 只用于锁定本次生成内容，不作为表单草稿的作用域。
- 归属原型 Frame ID 是目标链接精确关联的主键。
- 归属原型 Frame 名称用于展示和同名候选查询。
- 插件只克隆当前选择，不克隆同一 Frame 内未选择的其他内容。

#### 其他注意事项

- 用户取消选择、切换图层或切换 Page 时，已填写表单保持不变。
- 选择校验失败不清空或切换已经填写的表单。

### 5.4 归档表单功能

| 字段 | 必填 | 输入规则 | 默认值 / 交互 |
| --- | --- | --- | --- |
| Body text | 是 | 去除首尾空格后不能为空；支持多行。 | 无默认值。 |
| 资源链接文字标题 | 否 | 作为链接标题，与资源 Link 成组填写。占位提示为“例如 PRD 文档”。 | 默认空。 |
| 资源 Link | 否 | 与资源链接文字标题成组填写；必须为 HTTP 或 HTTPS 绝对地址。 | 默认空。 |
| date | 系统字段 | 用户不可编辑。 | 在点击生成时取设备本地时间，精确到秒。 |

#### 校验反馈

- 用户离开字段或点击生成时触发校验。
- 资源链接文字标题与资源 Link 只填写一项时，插件阻止生成，并在缺失字段下显示提示。
- URL 格式错误时，插件保留输入内容，等待用户修改。
- 表单未通过校验时，底部按钮不可进入生成阶段。
- 当前文件共用一份表单草稿；取消选择、更换图层、切换 Page、完成生成或成功跳转均不切换或清空草稿。
- 表单标题右侧提供“一键清除”；仅当至少一个字段有内容时可用，空表单时显示禁用状态。
- 用户确认“一键清除”后才清空更新内容、资源链接文字标题和资源 Link；系统生成的更新时间不属于表单草稿。

### 5.5 目标链接绑定功能

#### 首次绑定

1. 关联状态统一显示在插件内容顶部，不在表单底部占用独立配置区域。
2. 当前归属原型 Frame 未绑定时，顶部显示“当前原型未配置 Change Log 容器”和“配置”按钮。
3. 点击“配置”或已绑定状态的“更改”后，通过 Bottom Sheet 展示目标链接输入框和同名候选。
4. 当前归属原型 Frame 没有精确关联，且没有同名候选时，Bottom Sheet 只展示目标链接输入框。
5. MVP 接受 Figma Design 文件链接、Page link 和节点 selection link。
6. 链接输入接受纯 Figma URL，并兼容省略 `https://` 的 Figma 地址。
7. 路径兼容当前 `/design/` 和旧版 `/file/`；`/proto/` 链接需要标准化为可编辑的 `/design/` 地址后再保存。
8. 容器 selection link 是推荐格式，因为它可以让 Figma 打开并缩放到对应容器。
6. 插件解析并保存标准化 URL、目标 file key 和可选 node ID。
7. 链接不属于 Figma Design、URL 无法解析、缺少 file key，或指向 FigJam、Slides、社区页面时，插件阻止保存并说明具体原因。

#### 已绑定 Frame

- 插件展示目标文件信息和“打开目标”“更换关联”入口。
- 用户更换关联前需要确认，防止误覆盖。
- Frame 改名不影响已有精确关联。
- 目标容器改名不影响已保存的 selection link。

#### 同名候选

- 当前 Frame 未绑定且同名候选只有一个时，插件展示目标摘要和“使用此关联”按钮。
- 当前 Frame 未绑定且存在多个不同目标链接时，插件展示候选列表。
- 候选列表至少展示目标文件、目标节点信息和最后更新时间。
- 多个 Frame 指向相同目标链接时，候选列表按目标链接去重。
- 用户选择候选后，插件为当前 Frame 写入新的精确关联。

### 5.6 Change Log 内容生成功能

#### 生成前检查

插件按以下顺序检查：

1. 当前选择仍是打开表单时的局部图层，且归属原型 Frame 没有变化。
2. 表单字段有效。
3. 目标关联有效。
4. 当前 Page 已绑定有效的 Page Update Log selection link。
5. Change Log 组件可以通过 component key 导入。
6. 组件包含所需属性、文本节点和 Slot。
7. 原型所需字体可以加载。

任一检查失败时，插件不创建临时内容。

#### 生成规则

1. 导入 Change Log 组件并创建实例。
2. 将实例名称设置为 `changelog`。
3. 将本次生成时间写入 Number，并写入 Body text；Change Log 组件不再查找或写入旧 date 节点。
4. 有完整 Link 时：
   - 设置 `Show reference=true`；
   - 写入链接标题；
   - 给链接标题的完整文本范围设置 URL。
5. Link title 和 URL 均为空时：
   - 设置 `Show reference=false`；
   - 不写入占位链接。
6. 设置 `Latest=true`。
7. 克隆用户当前选择的局部 SceneNode。
8. 冻结克隆副本；解除嵌套实例后如仍残留 `SLOT` 节点，先将其克隆为普通可编辑 Frame，再将整个副本插入 `Protpype Container` Slot。
9. 将生成实例放在归属原型 Frame 的直接父级 Page 或 Section 中，并复制局部内容当前解析出的变量模式后再冻结。
10. 选中生成实例，并让视口显示完整结果。

#### 原子性

- 生成过程失败时，插件删除本次创建的组件实例、克隆副本和其他临时节点。
- 生成失败不能修改源图层、归属原型 Frame、正式关联和上一次成功生成的内容。
- 同一次按钮点击只生成一条记录，防止双击导致重复节点。

### 5.7 手动复制功能

- 内容生成后，插件进入“待复制”状态。
- 插件持续选中生成结果，并展示以下说明：
  1. 确认画布中的生成内容处于选中状态；
  2. 按 `Command + C` 或 `Ctrl + C`；
  3. 返回插件点击“已复制，生成日志并打开 Change Log”。
- 待复制状态不展示“到达 Change Log 后”提醒区域。
- 待复制状态不提供“重新选中生成内容”“重新生成”或“删除临时内容”按钮。
- 插件不能读取 Figma 原生图层剪贴板，也不能验证复制是否成功。
- 用户必须主动确认“已复制”。
- 用户改变选择时，插件只提示待复制内容仍在画布中，不提供插件内重新选择入口，也不判断剪贴板状态。

### 5.8 打开 Change Log 功能

#### 按钮状态

| 当前状态 | 底部主按钮 |
| --- | --- |
| 未绑定且表单有效 | `关联并生成` |
| 已绑定且表单有效 | `生成归档内容` |
| 内容生成完成 | `已复制，生成日志并打开 Change Log` |
| 生成失败 | `重试生成` |

#### 跳转规则

1. 用户点击“已复制，生成日志并打开 Change Log”。
2. 插件再次确认临时生成内容仍存在。
3. 插件根据当前 Page 的绑定定位 Page Update Log，并生成 PageUpdateLogDetail。
4. 插件将 Detail 插入 `Slot` 的第 0 位；同一临时记录重复触发时复用已生成 Detail，不重复创建。
5. 插件通过 `openExternal` 打开保存的目标链接。
6. selection link 应打开并缩放到对应节点；Page link 或文件链接只保证打开对应范围。
7. `openExternal` 调用成功后，插件可以清理本次临时生成内容。
8. Detail 生成失败时不发起跳转，并保留临时内容和表单。
9. `openExternal` 抛错时，插件保留临时内容和表单，保留已生成的 Detail，并提供“重新打开”和“复制目标链接”。
10. 插件无法保证复用已经打开的标签页，Figma 可能打开新标签页。

#### 粘贴后人工步骤

插件在跳转前展示一次不可跳过的简短提醒：

1. 在目标位置粘贴记录。
2. 将新记录移动到历史列表最上方。
3. Latest 状态由用户按需手动维护；插件不修改其他历史记录。

插件不验证以上步骤是否完成。

### 5.9 Page Update Log 绑定与生成功能

#### 绑定

- 配置对象是归档内容所属的 Figma Page，不是原型 Frame。
- 未绑定时，用户粘贴当前 Page 内 `Page Update Log` 实例的 selection link。
- 未绑定时，插件内容顶部显示“当前页面未配置更新日志目录”和“配置”按钮。
- 已绑定时，顶部显示“已绑定更新日志目录”，并提供“查看”和“更改”。
- “配置”或“更改”通过 Bottom Sheet 展示链接输入框。
- selection link 必须属于当前原型文件并包含 `node-id`。
- 绑定成功后，同一 Page 后续不再要求重复输入。
- 插件提供“定位查看”和“更换关联地址”。
- 选择状态、Change Log 关联状态和 Page Update Log 关联状态均不控制页面主体骨架的展示。无论是否选择有效图层，插件都完整展示当前选择、归档表单和两个目标配置区域；选择与关联状态只控制底部生成按钮是否可用以及按钮文案。
- Page Update Log 输入草稿以当前 Page ID 为作用域。同一 Page 内选择、取消选择或切换图层时保持输入值；切换 Page 时展示新 Page 对应的输入草稿或正式绑定。

#### Detail 生成

- 触发时机是用户确认已经复制 Change Log，并点击底部跳转按钮时。
- Detail 使用发布组件创建实例，外层保持组件实例状态。
- 写入 Frame Name、date、Body text、参考链接和 Change Log 目标链接。
- 新 Detail 从当前已确认的缓存组件创建，再使用 `slot.insertChild(0, detail)` 插入最上方。
- Slot 中仅存在组件默认占位 Detail 且所有字段仍为默认值时，首次写入删除该占位内容。
- 每条临时生成内容使用稳定操作标识写入 Detail pluginData；跳转失败后重试时不得产生重复 Detail。

### 5.10 临时内容管理功能

- 临时生成内容写入插件标识、创建时间、局部内容节点 ID 和归属原型 Frame ID。
- 文件根节点保存当前临时内容的节点 ID 索引。插件启动时按 ID 读取，不允许为了恢复临时内容递归扫描整个 Page。
- 用户确认复制并成功发起跳转后，插件删除本次临时内容。
- 删除临时生成内容后仍保留当前表单；只有用户主动点击“一键清除”才清空输入。
- 插件启动时发现上次遗留的临时内容，直接恢复待复制状态并展示复制说明。
- 插件不能静默删除用户可能尚未复制的遗留内容。
- 用户删除临时内容只影响原型文件中的生成副本，不影响源图层、归属原型 Frame 和正式关联。

### 5.11 权限规则

| 权限对象 | 可见范围 | 可操作范围 | 限制说明 |
| --- | --- | --- | --- |
| 原型文件编辑者 | 当前文件及有权访问的组件库 | 选择、生成、保存关联、删除临时内容 | 没有编辑权限时不能创建生成内容。 |
| Change Log 文件编辑者 | 有权访问的目标文件 | 手动粘贴、排序、维护 Latest | 插件不能代替用户获得目标文件权限。 |
| 组件库维护者 | Change Log 与 Page Update Log 组件文件 | 发布和维护组件 | 删除属性、改名或改变 Slot 层级会影响插件生成。 |

## 6. 数据存储与映射规则

### 6.1 存储原则

- Figma 文件内的插件数据是正式数据源。
- `clientStorage` 只保存设备本地缓存和未完成表单，不作为关联事实来源。
- 清除浏览器缓存或更换设备后，插件仍应从文件内数据恢复正式关联。
- 插件不把 Body text、Link URL 或原型内容发送到外部服务。

### 6.2 关联记录

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| schemaVersion | string | 关联数据结构版本，用于后续迁移。 |
| archiveKey | string | 插件生成的内部唯一标识。 |
| sourceFileIdentity | string | 优先使用当前 file key；不可用时使用保存在文件根节点的内部文件标识。 |
| sourceNodeId | string | 绑定时的原型 Frame ID。 |
| sourceFrameName | string | 绑定时的原型 Frame 名称。 |
| targetUrl | string | 用户确认的完整 Figma 目标链接。 |
| targetFileKey | string | 从目标链接解析的 file key。 |
| targetNodeId | string 或空 | selection link 或 Page link 中的 node ID。 |
| createdAt | ISO 时间字符串 | 首次建立时间。 |
| updatedAt | ISO 时间字符串 | 最近一次更新或重新绑定时间。 |

### 6.3 文件内写入位置

- 当前原型 Frame 保存自己的精确关联和绑定时的 `sourceNodeId`。
- 每个 Figma Page 保存自己的 Page Update Log 绑定，包括 Page ID、实例节点 ID、selection link 和更新时间。
- 原型文件根节点保存按 Frame 名称组织的关联索引。
- 原型文件根节点保存当前临时内容的节点 ID，以及已导入 Change Log 和 PageUpdateLogDetail 组件的节点 ID。
- 根节点索引只用于同名候选检索，不能覆盖 Frame 自身的精确关联。
- 写入索引和 Frame 关联时需要使用同一数据版本，并在失败时回滚。

### 6.4 本地缓存

`clientStorage` 可以保存：

- `sourceNodeId → archiveKey` 的本地加速索引；
- 最近使用的目标链接；
- 当前未完成表单；
- 用户最近选择的同名候选。

缓存未命中、损坏或被清除时，插件回到文件内数据重建缓存。

### 6.5 Frame 复制与重建

- 用户复制一个已绑定 Frame 时，插件数据可能随节点一起复制。
- 插件比较关联中的 `sourceNodeId` 与当前节点 ID。
- 两者不一致时，当前 Frame 视为未建立精确关联。
- 插件可以按同名规则提供原关联，但必须由用户确认。
- 用户删除并重新创建同名 Frame 时执行相同规则。

### 6.6 Page Update Log 绑定记录

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| schemaVersion | string | Page 日志绑定结构版本。 |
| pageId | string | 绑定所属的 Figma Page ID。 |
| pageName | string | Page 名称，仅用于界面显示。 |
| nodeId | string | Page Update Log 实例的节点 ID。 |
| nodeName | string | 实例名称，仅用于界面显示。 |
| targetUrl | string | 用户粘贴的 selection link。 |
| targetFileKey | string | 链接所属文件 key，必须与当前文件一致。 |
| createdAt / updatedAt | ISO 时间字符串 | 创建与最近更新时间。 |

复制 Page 时，pluginData 可能一起复制，但绑定中的 `pageId` 和 `nodeId` 必须重新校验；任何一个不属于复制后的 Page 时，都视为未绑定。

## 7. 状态、异常与恢复机制

### 7.1 异常场景

| 异常场景 | 触发条件 | 系统处理 | 用户提示 |
| --- | --- | --- | --- |
| 未选择节点 | selection 为空 | 不展示表单，不允许生成 | 请选择需要归档的局部图层 |
| 选择多个节点 | selection 数量大于 1 | 不允许生成 | MVP 每次只能归档一个图层 |
| 缺少归属 Frame | 当前选择向上找不到页面级原型 Frame | 不允许生成 | 请选择原型 Frame 内的图层 |
| 表单缺失 | Body text 为空 | 保留表单并定位错误字段 | 请完善必填内容 |
| Link 不完整 | 只填写标题或地址 | 不允许生成 | 链接标题和地址需要同时填写 |
| Link 格式错误 | URL 不是 HTTP 或 HTTPS 绝对地址 | 不允许生成 | 请输入有效链接 |
| 目标未绑定 | 没有精确关联或可用候选 | 要求用户输入目标链接 | 请关联 Change Log 目标 |
| Page 日志未绑定 | 当前 Page 没有有效的 Page Update Log 关联 | 不允许生成，要求粘贴 selection link | 请关联当前 Page 的 Page Update Log |
| Page 日志链接错误 | 链接无 node-id、来自其他文件或节点不在当前 Page | 不保存关联 | 请复制当前 Page 内 Page Update Log 实例的链接 |
| Page 日志组件不匹配 | selection link 指向其他节点或组件 | 不保存关联 | 链接指向的节点不是 Page Update Log |
| 项目日志未绑定 | 当前文件没有有效的项目 Update Log 关联 | 不允许生成 | 请在插件设置中自动或手动绑定项目 Update Log |
| 项目日志 Page 不匹配 | 手动链接不在 `change log` Page | 不保存关联 | 项目 Update Log 必须位于 change log Page |
| 双写部分失败 | Page 或项目日志只有一个写入成功 | 保留临时内容并允许重试；已成功目标按 operationId 去重 | 显示两个目标各自的完成状态 |
| 同名关联冲突 | 同名 Frame 对应多个目标 | 展示候选列表 | 请选择本次使用的 Change Log |
| 组件导入失败 | 无权限、组件未发布或网络失败 | 不创建临时内容，允许重试 | 无法加载 Change Log 组件 |
| 组件结构不兼容 | 缺少属性、文本节点或 Slot | 终止生成并列出缺失项 | Change Log 组件结构已变化 |
| 字体加载失败 | 原型或组件字体不可用 | 回滚本次生成 | 缺少字体，无法生成可编辑内容 |
| 原型冻结失败 | 实例、样式或变量处理异常 | 回滚本次生成 | 原型冻结失败，请重试 |
| 临时内容被删除 | 用户在复制前删除生成结果 | 回到可生成状态 | 生成内容已不存在，请重新生成 |
| 目标链接打开失败 | `openExternal` 抛错 | 保留临时内容和表单 | 无法打开目标，请重试 |
| Detail 生成失败 | 组件无权限、字段名称变化、字体或 Slot 异常 | 不发起跳转，删除本次半成品 | 无法更新当前 Page 的 Page Update Log |
| 目标链接实际失效 | 用户打开后发现无权限或节点不存在 | 提供重新关联入口 | 请更新 Change Log 链接 |
| 缓存丢失 | 换设备或缓存被清除 | 从文件插件数据恢复 | 无需提示；恢复失败时要求重新关联 |

### 7.2 恢复入口

- `重新关联`：保留表单，替换当前 Frame 的目标链接。
- `更换关联地址`：替换当前 Page 保存的 Page Update Log selection link。
- `定位查看`：选中并缩放到当前 Page 已绑定的 Page Update Log。
- `复制目标链接`：跳转失败时把目标 URL 作为普通文本复制，供用户手动打开。

### 7.3 兼容性

- 关联数据必须包含 `schemaVersion`。
- 新版本插件读取旧数据时先迁移，再写回新结构。
- 组件属性唯一后缀变化时，插件通过属性定义重新解析，不能要求用户清空关联。
- 组件字段名称变化属于不兼容更新，插件应报错，不能把内容写到其他同名或相似节点。

## 8. 埋点方案

### 8.1 是否需要新增埋点

MVP 不需要新增埋点，也不接入外部埋点平台。插件处理的原型内容和内部链接可能包含业务信息，首版不为统计目的上传这些数据。

效果验证采用：

- 本 PRD 验收用例执行结果；
- 内部试用反馈；
- 生成失败错误类型的本地调试日志；
- 人工记录首次绑定、复用关联、生成和跳转能否完成。

### 8.2 埋点事件表

如果团队后续建立合规的内部统计服务，可以增加以下匿名事件。事件不得包含 Body text、Link URL、原型名称或目标文件 key。

| 事件名称 | 触发时机 | 允许参数 | 使用目的 |
| --- | --- | --- | --- |
| plugin_open | 插件打开 | plugin_version、has_valid_selection | 了解入口使用情况 |
| binding_confirmed | 用户确认新关联或同名关联 | binding_source、candidate_count | 评估关联复用效果 |
| archive_generate_result | 一次生成结束 | result、error_code、duration_bucket | 发现高频失败原因 |
| target_open_clicked | 用户确认复制并点击跳转 | target_type | 观察插件内流程完成情况 |

`target_open_clicked` 只代表插件发起跳转，不能计算为实际归档成功。

## 9. 验收标准

| 场景 | 给定 | 当 | 则 |
| --- | --- | --- | --- |
| 正常生成 | 用户选择归属原型 Frame 内的一个图层，必填字段有效且目标已绑定 | 用户点击生成 | 插件创建一条名为 `changelog` 的记录并选中它 |
| 局部内容归档 | 用户选择原型 Frame 内的嵌套 Frame、Group、Instance、Text 或图形 | 用户生成 | Slot 只包含所选局部内容的冻结副本 |
| 目标关联主体 | 用户在同一个归属原型 Frame 内依次选择不同局部图层 | 用户查看目标 | 插件复用归属原型 Frame 保存的同一个目标链接 |
| Section 内归档 | 归属原型 Frame 位于一层或多层 Section 中 | 用户打开插件并生成 | 插件允许归档，并将临时记录放在该 Frame 的直接父级 Section 中 |
| 缺少归属 Frame | 用户选择 Page 或 Section 下不属于任何原型 Frame 的图层 | 用户打开插件 | 插件阻止归档并说明需要选择原型 Frame 内的内容 |
| Number 自动时间 | 用户在本地时间 2026-07-23 09:08:07 点击生成 | 插件生成记录 | `Number` 文本显示 `2026/07/23 09:08:07`，无需用户输入版本号 |
| 多行正文 | Body text 包含换行 | 插件生成记录 | 生成文本保留换行且不丢失内容 |
| 自动时间一致 | 用户在本地时间 2026-07-23 09:08:07 点击生成 | 插件写入系统时间 | Change Log 的 Number 与 PageUpdateLogDetail 的 date 均显示 `2026/07/23 09:08:07` |
| 无参考链接 | Link title 和 URL 均为空 | 插件生成记录 | `Show reference=false`，参考链接区域隐藏 |
| 有参考链接 | Link title 和 URL 均有效 | 插件生成记录 | `Show reference=true`，标题正确且完整文本可点击 |
| Link 不完整 | 用户只填写标题或 URL | 用户点击生成 | 插件阻止生成并指出缺失字段 |
| Latest 默认值 | 表单有效 | 插件生成记录 | `Latest=true`，显示 Latest version |
| Slot 写入 | 用户选择包含嵌套实例的局部图层 | 插件生成记录 | 冻结后的局部副本位于 `Protpype Container` Slot |
| 源内容安全 | 用户完成一次生成 | 比较生成前后源图层和归属原型 Frame | 原有节点结构和属性没有变化 |
| 视觉冻结 | 已生成记录中的原型使用组件、样式和变量 | 上游组件或变量随后变化 | 归档副本视觉不随上游变化，且图层仍可编辑 |
| 精确关联 | 当前 Frame 已保存目标链接 | 用户再次打开插件 | 插件直接显示该目标，不按名称覆盖 |
| Frame 改名 | 已绑定 Frame 的名称发生变化但 ID 不变 | 用户再次归档 | 插件继续使用原精确关联 |
| 唯一同名候选 | 新 Frame 无绑定且只有一个同名目标 | 用户打开插件 | 插件展示复用建议，确认后绑定当前 ID |
| 多个同名候选 | 新 Frame 无绑定且有多个不同目标 | 用户打开插件 | 插件展示候选，不自动选择 |
| 复制 Frame | 用户复制已绑定 Frame，节点 ID 变化 | 用户打开插件 | 插件识别 ID 不一致，不把复制节点当作精确绑定 |
| 跨端恢复 | 正式关联已写入文件，另一设备没有缓存 | 用户选择该 Frame | 插件从文件数据恢复目标关联 |
| Page 首次绑定 | 当前 Page 尚未配置日志实例 | 用户粘贴本 Page 内 Page Update Log selection link 并生成 | 插件校验组件和 Page 归属后保存绑定 |
| Page 绑定复用 | 当前 Page 已保存有效绑定 | 用户选择同 Page 内另一个原型 Frame | 插件自动复用，不要求重新输入 |
| Page 独立绑定 | 两个 Page 分别放置各自的 Page Update Log | 用户在两个 Page 依次归档 | Detail 分别写入各自 Page 的日志，不串写 |
| Page 复制保护 | 复制 Page 后绑定仍指向原 Page 节点 | 用户在复制后的 Page 打开插件 | 插件判定绑定失效并要求重新绑定 |
| 手动复制提示 | 内容生成完成 | 插件进入待复制状态 | 插件选中结果并展示复制步骤 |
| Detail 字段 | 用户已手动复制，当前 Page 日志已绑定 | 用户点击生成日志并打开 Change Log | Detail 的 Frame Name、date、Body text 与两类链接符合映射 |
| Frame Name 跳转 | 当前 Page 日志已绑定且本次归档属于顶层原型 Frame | 插件生成 PageUpdateLogDetail | Frame Name 显示顶层 Frame 名称，点击后打开并定位该 Frame |
| Detail 置顶 | Slot 已包含历史 Detail | 用户点击生成日志并打开 Change Log | 新 Detail 位于 Slot 第 0 位，历史顺序保持 |
| 项目日志自动创建 | 当前文件没有 `change log` Page | 用户在设置中点击自动绑定 | 创建 Change Log Page、Page Update Log 实例并完成项目绑定 |
| 项目日志自动绑定 | `change log` Page 已有 Page Update Log 实例 | 用户点击自动绑定 | 不创建重复实例，直接保存项目绑定 |
| Page 与项目双写 | 两类日志均已绑定 | 用户确认复制并打开目标 | 两个 Slot 顶部各出现一条字段完全相同的 Detail |
| Detail 去重 | Detail 已生成但 openExternal 失败 | 用户再次点击跳转 | 插件复用本次 Detail，不重复创建 |
| 跳转 | 用户已手动复制，目标为有效 selection link | 用户点击生成日志并打开 Change Log | Detail 生成后，Figma 打开目标链接并定位到对应节点 |
| 跳转终态 | 插件已调用 `openExternal` | 用户尚未粘贴 | 插件只记录“跳转已发起”，不声称归档成功 |
| Latest 边界 | 用户在目标文件粘贴新记录 | 插件发起跳转 | 新记录保持默认 `true`，插件不修改其他记录；后续状态由用户手动维护 |
| 新版本排序 | 用户在目标文件粘贴新记录 | 用户完成归档 | 新记录位于历史列表最上方 |
| 双击保护 | 用户连续触发同一次生成动作两次 | 生成流程执行 | 插件只产生一条记录 |
| 组件结构变化 | 组件缺少必要属性或节点 | 用户点击生成 | 插件不生成半成品，并列出不兼容项 |
| 生成回滚 | 冻结局部内容过程中发生错误 | 生成结束 | 插件删除本次临时节点，保留源图层、表单和关联 |
| 遗留内容恢复 | 上次生成内容未清理 | 用户重新打开插件 | 插件恢复待复制状态并展示复制说明和底部流程确认按钮 |
| 大页面启动 | 当前 Page 包含大量图层 | 用户打开插件 | 插件通过根节点索引读取临时内容，不递归扫描全部图层 |
| 复杂原型生成 | 原型包含大量嵌套实例和普通文本 | 用户生成记录 | 实例解绑只遍历节点树一次，无样式或变量的文本不执行字体加载和样式空写入 |

补充 Given/When/Then 验收描述：

1. 给定用户选择归属原型 Frame 内的一个局部图层、表单有效且目标已绑定，当用户点击“生成归档内容”，则插件生成并选中一条只包含该局部副本的 `changelog` 记录，且源内容不发生变化。
2. 给定当前归属原型 Frame 没有精确关联并存在多个同名候选，当用户进入目标确认步骤，则插件展示候选列表并等待用户选择，不能自行打开其中一个目标。
3. 给定新记录已经生成、当前 Page 已绑定 Page Update Log 且用户确认完成复制，当用户点击“已复制，生成日志并打开 Change Log”，则插件先在当前 Page 日志顶部生成一条 Detail，再发起目标链接跳转。

## 10. 技术依赖、风险与待确认问题

### 10.1 技术依赖

- manifest 使用 Figma Design 编辑模式和动态页面访问要求。
- 插件需要与 Figma Slots GA 对应的最新 `@figma/plugin-typings`。
- 组件通过 `importComponentByKeyAsync` 导入。
- 正常生成优先使用文件内缓存的组件节点，不在每次生成时访问组件库。
- 设置页提供“检查更新”；只有用户点击后才按 component key 导入已发布组件并与当前缓存的结构指纹比较。
- 发现变化时显示待更新提示，用户点击“更新组件”后才把新组件节点设为后续生成来源；待确认状态会保存在当前 Figma 文件中。
- PageUpdateLogDetail 不克隆 Slot 内可能过期的默认实例作为新记录来源，而是从当前已确认的缓存组件创建。
- 组件应在原发布组件上迭代以保持 component key 稳定；如果删除并重建组件，需要同步更新插件内配置的 component key。
- 文本写入前需要加载组件和原型使用的字体。
- 超链接写入文本完整字符范围。
- 目标跳转使用 `figma.openExternal`。
- 正式关联使用文件内 plugin data；本地草稿和缓存使用 `clientStorage`。

### 10.2 已知风险

| 风险 | 影响 | 处理方式 |
| --- | --- | --- |
| 插件无法自动复制可编辑节点 | 用户必须执行一次快捷键复制 | 用状态化按钮和明确提示降低遗漏 |
| 插件无法验证粘贴、排序和 Latest 维护 | 插件侧无法给出真实归档成功率 | 提醒用户完成粘贴和排序；Latest 明确由用户自行维护 |
| 组件图层或属性名称变化 | 字段写入失败 | 生成前校验，失败时列出缺失项 |
| 组件没有发布或用户无访问权限 | 无法通过 key 导入 | 显示权限或发布检查提示 |
| selection link 指向的节点被删除 | 打开后无法定位 | 提供重新关联入口 |
| Page Update Log selection link 指向其他 Page | Detail 可能串写 | 绑定时和每次使用前同时校验 file key、Page ID、节点 ID 和主组件 key |
| 用户连续点击跳转 | 可能重复生成 Detail | 跳转中禁用按钮，并用临时记录操作标识去重 |
| 视觉冻结覆盖复杂节点类型 | 部分原型可能无法完整固化 | 使用多类原型做兼容性测试，失败时整体回滚 |
| `openExternal` 打开新标签页 | 无法切换到已有标签页 | 在按钮文案和提示中说明 |
| 文件内名称索引增长 | 根节点插件数据可能接近容量限制 | 按 schemaVersion 支持拆分和迁移 |

### 10.3 待确认问题

当前没有阻塞 MVP 开发的问题。

组件中没有用于展示“原型 Frame 名称”的可见字段。本期只把该名称写入插件数据，并在插件界面展示。如果后续需要在 Change Log 记录中直接显示原型名称，需要先更新组件和字段映射规则。

| 问题 | 背景说明 / 影响 | 负责人 | 截止时间 | 状态 |
| --- | --- | --- | --- | --- |
| 是否在记录中显示原型 Frame 名称 | 现有组件没有对应可见字段；不影响 MVP 生成和关联，后续如需展示必须更新组件 | 产品、设计 | 下次组件结构升级前 | 暂缓 |

### 10.4 开发前检查清单

- [ ] 使用 component key 能导入最新发布的 `Section`。
- [ ] `componentPropertyDefinitions` 中存在 `Show reference`、`Latest` 和 `Protpype Container`。
- [ ] `Protpype Container` 的属性类型为 `SLOT`。
- [ ] Change Log 组件中的 `Number`、`Body text` 和 Link 内的 `Text` 节点可以唯一定位；旧 `date` 节点可以删除。
- [ ] 组件字体可以加载。
- [ ] 测试账号可以打开原型文件、Change Log 文件和组件库。
- [ ] 使用 component key 能导入 `PageUpdateLogDetail`，且 `Page Update Log` 实例内存在唯一 `Slot`。
- [ ] `PageUpdateLogDetail` 内的 `Frame Name`、`date`、`Body text`、参考链接容器与目标链接文本可以唯一定位。
- [ ] manifest 允许打开 `figma.com` 目标链接。

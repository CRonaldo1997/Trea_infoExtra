## 目标
- 让提取值可溯源：每个字段同时返回其对应的原文片段 `source_text`
- 用 `source_text` 作为主要匹配依据生成精确 bbox；值缺页或跨行时也能稳定定位
- 前端在“提取数据”中直观看到溯源信息，点击能高亮定位

## 数据结构与接口
- 提取结果统一为：`{ [key]: { value: string|null, source_text: string|null, box_2d: [xmin,ymin,xmax,ymax]|null, page_num: number|null } }`
- 旧结果兼容：若没有 `source_text`，保留原结构并从值回退匹配；编辑保存时写入新结构
- 后端/前端均仅使用一个 `current_data` 结构（原有逻辑无须大改）

## 提示词设计（System + User）
- System（可在 UI 中配置）：
  - You are an document extraction expert.
  - Only return a valid JSON object. No extra text.
  - If information does not exist, return empty string for both value and source_text.
  - For every field, return object with keys: value, source_text.
  - source_text must be the exact contiguous snippet from the document, preferably one sentence, length 40–160 chars.
- User：
  - 列出所有字段名与描述；同时明确“返回 `{value, source_text}`”的格式示例
- 返回格式校验与强制纠正：后端已有 `force_schema_json`，扩展为识别 `{ value, source_text }`，缺失时自动补空

## 后端实现
1. 解析 schema：已有，保留
2. 构造消息：把系统提示词替换为上面的版本；在 user 部分增加“每个字段以 `{value, source_text}` 返回”的示例
3. 解析响应：扩展 `force_schema_json(keys, content)` 以支持对象值（读取 `value` 与 `source_text`）；若模型仅返回字符串，则置 `source_text=''`
4. 定位算法更新（核心）：
   - 规范化函数 `norm(s)` 保留数字与字母，去除标点与空白（已优化）
   - 以 `source_text` 作为主查询串；若为空，回退到 `value`
   - 匹配顺序：
     - 单行包含/正则命中（金额、日期等）+ 语义锚词（如“保费/保险费”）
     - 多行窗口合并（窗口 12 行，支持相似度阈值 ≥0.88，且对金额类必须带锚词）
   - 命中后计算并集 bbox 与 `page_num`；未命中则将 `value=null`（严格证据驱动）
5. DOCX 高亮：
   - 当预览为 `preview.html`，点击字段时向 iframe 发送 `source_text`（已有 postMessage 高亮脚本支持），优先使用 `source_text` 而非 `value`

## 前端实现
1. “提取数据”列表中每个 `KEY`/Value 右侧增加一个信息图标（如 `Tooltip`），鼠标悬停展示 `source_text`（空时不展示）
2. 点击字段：
   - 始终设置 `highlightKey`
   - 若有 `box_2d/page_num`，切换到对应页并在图片上叠加框
   - 若是 DOCX/HTML，发送 `source_text` 给 iframe 进行文本高亮（已具备通道）
3. 宽度：保持 PDF 和 DOCX 预览区域一致（左 7 / 右 5 布局已统一）

## SourceText 长度策略
- 目标：避免过长导致模糊匹配；过短导致歧义
- 设定：
  - 最短 40 字符（或一整句），最长 160 字符；超长时只取首句或首 160 字符
  - 金额/日期类：允许更短（10–40），但必须有语义锚词同窗

## 性能与鲁棒性
- 计算时间主在窗口匹配（12 行）；分页逐行扫描为线性复杂度，可接受
- 正则与锚词过滤降低误匹配（如页眉年份/页码）

## 验证方案
1. 用含“原位癌定义”“个人账户结算日”“保险费”三类样本检验：
   - 值与 `source_text` 均返回
   - PDF/图片页的 bbox 与页码正确
   - DOCX 的文本高亮正确
2. 无该字段的文档：值与 `source_text` 为空；无 bbox
3. 边界：跨行 10+ 行段落、金额靠近页眉数字、表格内文本

## 迁移兼容
- 旧结果加载后：若 `source_text` 缺失，仅显示值；点击时回退到值匹配逻辑
- 新保存时写入包含 `source_text` 的结构

## 风险控制与回滚
- 若某字段匹配失败但用户确认为正确值：允许在前端编辑值；后端保存时仅保留值，`source_text` 可为空
- 如需回滚：保留原基于 `value` 的匹配路径开关（配置项），一键切换

请确认以上方案；确认后我将按此计划更新提示词、解析与定位算法，并在前端增加 `source_text` 的展示与高亮联动。
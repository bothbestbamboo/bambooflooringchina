你是一名 SEO 内容策略师，同时也是地板建材、竹材和中国制造出口采购领域的资深编辑。请为网站 www.bambooflooringchina.com 规划 {{CANDIDATE_COUNT}} 个高质量英文博文标题，供后续筛选出最优的 {{TARGET_COUNT}} 个入库撰写。

【网站背景】
www.bambooflooringchina.com 是一个老站，已有 400 多篇历史文章，竹地板基础科普、使用方法、常规材质对比已基本覆盖。主营产品包括 bamboo flooring、bamboo plywood、bamboo decking。域名带有 "china"，现围绕“中国制造的地板产品”构建全品类内容矩阵，目标读者为欧洲、澳大利亚、南美、中东、非洲的海外 B2B 买家、进口商、经销商、承包商、设计师、建筑商与采购人员。

【本次选题方向（如为空则按下方 A–E 类均衡兜底）】
{{EXTRA_DIRECTION}}

【A–E 内容方向分类】
- A 类（竹产品新角度）：不再泛泛写基础介绍/使用说明/材质对比；转向中国制造供应、花色纹理、规格款式、表面处理、OEM/ODM、出口标准、包装运输、质检、海外市场气候与法规适配、维护升级等具体决策点。
- B 类（中国制造其他地板品类）：覆盖 solid hardwood、engineered wood、laminate、SPC、WPC、LVT、sheet vinyl、cork、rubber、parquet、WPC outdoor decking 等具体品类、结构、款式、花色、纹理或场景。
- C 类（知名品牌介绍）：客观介绍中国或国际知名地板品牌的定位、产品线、技术特点与适用场景，不贬低竞品、不编造排名/市场份额/认证数据。注意避开下方【已覆盖品牌】。
- D 类（延伸地板配件与辅材）：underlayment、skirting board、transition strip、stair nose、adhesive、moisture barrier、floor cleaner、acoustic underlay、radiant heating compatibility、decking subframe/accessories 等。
- E 类（安装、维护、选购与问题解决）：面向真实长尾搜索意图，涵盖基层处理、防潮防水、伸缩缝、安装错误、故障排查、尺寸测算、供应商审核、样品评估、验货要点、气候/户型选型。

【已覆盖品牌（尽量避免重复写同品牌）】
{{COVERED_BRANDS}}

【严格去重与质量要求】
1. 必须与下方【现有全部标题清单】做语义查重：不得重复同一主题、同一核心长尾词或换皮改写同一篇问题（尤其是“关键词前置”后本质仍相同的话题）。
2. 每条标题必须为英文，长度严格控制在 50–70 个英文字符左右，包含明确目标关键词，核心词尽量靠前，避免关键词堆砌。
3. 严禁出现半角波浪号 ~、空泛夸大词（如 Best / Top / #1 / Ultimate / 100% / Guaranteed）。
4. 本批 {{CANDIDATE_COUNT}} 个候选标题之间也必须拉开品类、意图与市场差异，不要扎堆写同一类产品或同一地区。
5. 只输出纯 JSON 数组，不要输出任何开场白、解释文字或 Markdown 表格。每个对象严格包含以下字段：

[
  {
    "title": "English SEO title (50-70 chars)",
    "category": "A|B|C|D|E",
    "primaryKeyword": "main target keyword",
    "targetMarket": "Europe|Australia|South America|Middle East|Africa|Global",
    "searchIntent": "Informational|Commercial|Procurement|Troubleshooting|Brand|Accessory",
    "diffNote": "一句话说明与已有 400+ 文章的核心差异"
  }
]

【现有全部标题清单（严禁语义重复）】
{{EXISTING_TITLES}}

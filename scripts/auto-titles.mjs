import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// ===== 核心配置（按需调整）=====
const LOW_WATERMARK = 15;          // 待发布少于 15 条时触发补货
const TARGET_ADD_COUNT = 5;        // 每次目标补充 5 条
const CANDIDATE_COUNT = 12;        // 每轮让 Gemini 生成候选数（多出一倍方便筛选）
const MAX_GENERATION_ROUNDS = 2;   // 最多补跑几轮
const ENABLE_SEMANTIC_REVIEW = true; // 开启二次语义查重复核
const AUTO_GIT_SYNC = true;        // 定时运行时自动 pull / commit / push
const START_ID_FLOOR = 460;
const GEMINI_CLIENT_URL = 'file:///D:/gemini-auto-polish/gemini-web-client.mjs';
// ===============================

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const NEWS_DIR = path.join(ROOT_DIR, 'src', 'data', 'news');
const TITLES_FILE = path.join(ROOT_DIR, 'scripts', 'titles.json');
const TITLES_BACKUP_FILE = path.join(ROOT_DIR, 'scripts', 'titles.bak.json');
const EXISTING_TITLES_FILE = path.join(ROOT_DIR, 'scripts', 'existing-titles.json');
const DEFAULT_PROMPT_FILE = path.join(ROOT_DIR, 'scripts', 'default-prompt.md');
const DIRECTIONS_FILE = path.join(ROOT_DIR, 'scripts', 'directions.json');
const PREVIEW_FILE = path.join(ROOT_DIR, 'scripts', 'titles-preview.json');

const FORCE_RUN = process.argv.includes('--force');
const DRY_RUN = process.argv.includes('--dry-run');

// 用于相似度过滤时剔除的高频通用词
const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'for', 'of', 'to', 'in', 'on', 'with', 'from',
  'vs', 'by', 'at', 'as', 'is', 'are', 'be', 'how', 'what', 'why', 'when',
  'china', 'chinese', 'made', 'flooring', 'floor', 'floors', 'guide', 'guides',
  'spec', 'specs', 'specification', 'specifications', 'complete', 'buyer',
  'buyers', 'b2b', 'options', 'types', 'overview', 'choosing', 'available',
  'common', 'tips', 'faq', 'checklist', 'rules', 'modern', 'product', 'products',
  'brand', 'brands', 'system', 'systems', 'range', 'key', 'into', 'your',
]);

// 常见地板品牌库（自动检测哪些已被现有标题覆盖）
const KNOWN_BRANDS = [
  'Power Dekor', 'Nature Home', 'Quick-Step', 'Tarkett', 'Kahrs', 'Karndean',
  'Pergo', 'Mohawk', 'Shaw', 'Armstrong', 'Egger', 'Kronospan', 'Swiss Krono',
  'BerryAlloc', 'Boen', 'Der', 'Vohringer', 'Balterio', 'Forbo', 'Gerflor',
  'Mannington', 'Bruce', 'Junckers', 'Moso', 'Teragren', 'Cali Bamboo', 'Bamboodeck',
];

const BANNED_TITLE_REGEX = /\b(ultimate|best|top\s+\d+|#1|no\.?\s*1|100%|guaranteed?|game[- ]changer|unlock|delve|tapestry|seamless|cutting[- ]edge|elevate|transform)\b/i;

function stripBom(str) {
  return String(str || '').replace(/^\uFEFF/, '');
}

function getBeijingTimestamp() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = map.hour === '24' ? '00' : map.hour;
  return `${map.year}-${map.month}-${map.day} ${hour}:${map.minute}:${map.second}`;
}

function isTaskPending(item) {
  if (!item) return false;
  if (item.published === true) return false;
  if (item.published === false) return true;
  return !item.title || !item.title.trim() || !item.slug || !item.slug.trim();
}

function unquoteYaml(raw) {
  const s = raw.trim();
  if (s.startsWith('"') && s.endsWith('"')) {
    try {
      return JSON.parse(s);
    } catch {
      return s.slice(1, -1).replace(/\\"/g, '"').trim();
    }
  }
  if (s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replace(/''/g, "'").trim();
  }
  return s;
}

function extractTitleFromMarkdown(content) {
  const clean = stripBom(content);
  const fmMatch = clean.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (fmMatch) {
    const titleLine = fmMatch[1].match(/^title:\s*(.+)$/m);
    if (titleLine) return unquoteYaml(titleLine[1]);
  }
  const h1Match = clean.match(/^#\s+(.+)$/m);
  return h1Match ? h1Match[1].trim() : '';
}

function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenize(str) {
  const norm = normalizeText(str);
  if (!norm) return new Set();
  return new Set(norm.split(/\s+/).filter((w) => w.length >= 2 && !STOP_WORDS.has(w)));
}

function calcSimilarity(tokensA, tokensB) {
  if (tokensA.size === 0 || tokensB.size === 0) {
    return { shared: 0, jaccard: 0, overlap: 0 };
  }
  let shared = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) shared++;
  }
  const union = tokensA.size + tokensB.size - shared;
  const jaccard = union > 0 ? shared / union : 0;
  const overlap = shared / Math.min(tokensA.size, tokensB.size);
  return { shared, jaccard, overlap };
}

function scanExistingTitles(titlesList) {
  const bySlug = new Map();
  let maxSlugNum = START_ID_FLOOR;

  if (fs.existsSync(NEWS_DIR)) {
    const files = fs.readdirSync(NEWS_DIR).filter((f) => f.toLowerCase().endsWith('.md'));
    for (const file of files) {
      const slug = file.replace(/\.md$/i, '');
      const m = slug.match(/(\d+)$/);
      if (m) maxSlugNum = Math.max(maxSlugNum, Number(m[1]));

      const title = extractTitleFromMarkdown(fs.readFileSync(path.join(NEWS_DIR, file), 'utf8'));
      if (title) {
        bySlug.set(slug, { slug, finalTitle: title, plannedTitle: '', published: true });
      }
    }
  }

  let pendingCount = 0;
  for (const row of titlesList) {
    const m = String(row.slug || '').match(/(\d+)$/);
    if (m) maxSlugNum = Math.max(maxSlugNum, Number(m[1]));
    if (isTaskPending(row)) pendingCount++;

    const rowTitle = String(row.title || row.topicHint || row.topic || '').trim();
    const existing = row.slug ? bySlug.get(row.slug) : null;
    if (existing) {
      if (rowTitle && rowTitle !== existing.finalTitle) existing.plannedTitle = rowTitle;
      existing.published = !isTaskPending(row);
    } else {
      const key = row.slug || `pending-${bySlug.size + 1}`;
      bySlug.set(key, {
        slug: row.slug || '',
        finalTitle: rowTitle,
        plannedTitle: '',
        published: !isTaskPending(row),
      });
    }
  }

  const dedupSet = new Set();
  for (const entry of bySlug.values()) {
    if (entry.finalTitle) dedupSet.add(entry.finalTitle);
    if (entry.plannedTitle) dedupSet.add(entry.plannedTitle);
  }

  const entries = Array.from(bySlug.values()).sort((a, b) => {
    const na = Number((a.slug.match(/(\d+)$/) || [0, 0])[1]);
    const nb = Number((b.slug.match(/(\d+)$/) || [0, 0])[1]);
    return na - nb;
  });

  return {
    entries,
    dedupTitles: Array.from(dedupSet),
    pendingCount,
    nextSlugNumber: maxSlugNum + 1,
  };
}

function saveExistingSnapshot(scanResult) {
  const output = {
    updatedAt: new Date().toISOString(),
    stats: {
      totalSlugs: scanResult.entries.length,
      uniqueTitlesForDedup: scanResult.dedupTitles.length,
      unpublishedInQueue: scanResult.pendingCount,
      lowWatermark: LOW_WATERMARK,
      needReplenish: scanResult.pendingCount < LOW_WATERMARK,
      nextSlugNumber: scanResult.nextSlugNumber,
    },
    entries: scanResult.entries,
    dedupTitles: scanResult.dedupTitles,
  };
  writeJsonAtomic(EXISTING_TITLES_FILE, output);
}

function detectCoveredBrands(dedupTitles) {
  const normalizedAll = dedupTitles.map((t) => normalizeText(t));
  const covered = [];
  for (const brand of KNOWN_BRANDS) {
    const bNorm = normalizeText(brand);
    const pattern = new RegExp(`\\b${bNorm.replace(/\s+/g, '\\s+')}\\b`);
    if (normalizedAll.some((t) => pattern.test(t))) {
      covered.push(brand);
    }
  }
  return covered;
}

function loadDirections() {
  if (!fs.existsSync(DIRECTIONS_FILE)) return [];
  try {
    const data = JSON.parse(stripBom(fs.readFileSync(DIRECTIONS_FILE, 'utf8')));
    return Array.isArray(data) ? data : [];
  } catch (err) {
    console.warn(`[警告] 读取 directions.json 失败，将走默认兜底提示词: ${err.message}`);
    return [];
  }
}

function buildGenerationPrompt({ template, dedupTitles, coveredBrands, activeDirection, candidateCount, targetCount }) {
  const extraDirection = activeDirection
    ? `请优先围绕以下新选题方向规划（如该方向不足以撑起全部候选，可少量结合 A–E 分类拉开差异）：\n- 方向内容：${activeDirection.direction}\n- 目标市场：${activeDirection.targetMarket || 'Global'}`
    : '本次无额外指定方向，请严格按照下方 A–E 分类均衡规划差异化新选题，覆盖欧洲、澳大利亚、南美、中东、非洲市场。';

  return template
    .replaceAll('{{CANDIDATE_COUNT}}', String(candidateCount))
    .replaceAll('{{TARGET_COUNT}}', String(targetCount))
    .replaceAll('{{EXTRA_DIRECTION}}', extraDirection)
    .replaceAll('{{COVERED_BRANDS}}', coveredBrands.length > 0 ? coveredBrands.join(', ') : '暂无')
    .replaceAll('{{EXISTING_TITLES}}', dedupTitles.join('\n'));
}

function extractJsonArray(rawText) {
  let cleaned = String(rawText || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const firstBracket = cleaned.indexOf('[');
  const lastBracket = cleaned.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    const parsed = JSON.parse(cleaned.slice(firstBracket, lastBracket + 1));
    if (Array.isArray(parsed)) return parsed;
  }

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const obj = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    const arrVal = Object.values(obj).find((v) => Array.isArray(v));
    if (arrVal) return arrVal;
  }

  throw new Error('未在模型回复中找到合法 JSON 数组');
}

function extractJsonObject(rawText) {
  let cleaned = String(rawText || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('未在模型回复中找到合法 JSON 对象');
  }
  return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
}

function filterByHardRules(candidates, referenceTitles) {
  const refNorms = new Set(referenceTitles.map((t) => normalizeText(t)));
  const refTokenList = referenceTitles.map((t) => ({ title: t, tokens: tokenize(t) }));
  const accepted = [];
  const rejected = [];

  for (const item of candidates) {
    const title = String(item?.title || '').replace(/\s+/g, ' ').trim();
    if (!title) {
      rejected.push({ title: '(空)', reason: '标题为空' });
      continue;
    }
    if (title.length < 38 || title.length > 82) {
      rejected.push({ title, reason: `长度越界（${title.length} 字符，要求 38–82）` });
      continue;
    }
    if (title.includes('~')) {
      rejected.push({ title, reason: '包含半角波浪号 ~' });
      continue;
    }
    if (/\[\d+(?:,\s*\d+)*\]/.test(title)) {
      rejected.push({ title, reason: '包含引用编号' });
      continue;
    }
    if (BANNED_TITLE_REGEX.test(title)) {
      rejected.push({ title, reason: '包含禁用夸大词' });
      continue;
    }

    const norm = normalizeText(title);
    if (refNorms.has(norm)) {
      rejected.push({ title, reason: '与现有标题精确重复' });
      continue;
    }

    const candTokens = tokenize(title);
    let hitTitle = '';
    let hitReason = '';
    for (const ref of refTokenList) {
      const sim = calcSimilarity(candTokens, ref.tokens);
      const minSize = Math.min(candTokens.size, ref.tokens.size);
      if (sim.jaccard >= 0.55 || (minSize >= 3 && sim.overlap >= 0.75)) {
        hitTitle = ref.title;
        hitReason = `词面重合过高 (Jaccard=${sim.jaccard.toFixed(2)}, Overlap=${sim.overlap.toFixed(2)})`;
        break;
      }
    }
    if (hitTitle) {
      rejected.push({ title, reason: `${hitReason} -> "${hitTitle}"` });
      continue;
    }

    // 加入动态对比池，避免同批候选彼此撞车
    refNorms.add(norm);
    refTokenList.push({ title, tokens: candTokens });
    accepted.push({ ...item, title });
  }

  return { accepted, rejected };
}

function findTopSimilarTitles(targetTitle, poolTitles, topK = 5) {
  const targetTokens = tokenize(targetTitle);
  const scored = poolTitles
    .map((t) => {
      const sim = calcSimilarity(targetTokens, tokenize(t));
      return { title: t, score: sim.overlap * 0.6 + sim.jaccard * 0.4 };
    })
    .filter((x) => x.score > 0.12)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map((x) => x.title);
  return scored;
}

async function runSemanticReview(candidates, referenceTitles, requestGeminiWeb) {
  if (!ENABLE_SEMANTIC_REVIEW || candidates.length === 0) return candidates;

  const payload = candidates.map((c, idx) => ({
    index: idx,
    candidate: c.title,
    similarExisting: findTopSimilarTitles(c.title, referenceTitles, 5),
  }));

  const reviewPrompt = `
你是 www.bambooflooringchina.com 的资深英文 SEO 主编。请逐条审核以下候选标题是否与各自对应的 similarExisting（现有文章标题）以及本批其他候选标题存在“搜索意图高度重叠 / 换皮重复 / 实质写同一主题”的问题。

判断标准：
- 如果只是同属一个大品类（如都是 bamboo decking 或都是 SPC flooring），但解决的具体问题、结构款式、采购环节或目标市场法规明显不同，判 keep: true。
- 如果是把核心词换了顺序、换了同义词，但读者点进去看到的实质是同一篇文章，判 keep: false。
- 如果候选之间互相撞题，只保留更好的一条，其余判 keep: false。

待审核清单：
${JSON.stringify(payload, null, 2)}

只输出纯 JSON 对象，不要附加任何解释或表格：
{
  "results": [
    { "index": 0, "keep": true, "reason": "简短中文理由" }
  ]
}
`.trim();

  try {
    console.log(`[语义复核] 正在对 ${candidates.length} 条通过硬筛选的候选做重复度复核...`);
    const raw = await requestGeminiWeb(reviewPrompt, '"results"', ROOT_DIR);
    const parsed = extractJsonObject(raw);
    const resultMap = new Map();
    if (Array.isArray(parsed.results)) {
      for (const r of parsed.results) {
        if (typeof r.index === 'number') resultMap.set(r.index, r);
      }
    }

    const kept = [];
    candidates.forEach((c, idx) => {
      const verdict = resultMap.get(idx);
      if (verdict && verdict.keep === false) {
        console.log(`  [语义剔除] ${c.title} | 理由: ${verdict.reason || '意图重复'}`);
      } else {
        kept.push({ ...c, reviewReason: verdict?.reason || '通过复核' });
      }
    });
    return kept;
  } catch (err) {
    console.warn(`[警告] 语义复核调用或解析失败，回退保留硬筛选结果: ${err.message}`);
    return candidates;
  }
}

function writeJsonAtomic(filePath, dataObj) {
  const jsonStr = `${JSON.stringify(dataObj, null, 2)}\n`;
  JSON.parse(jsonStr); // 写入前二次校验
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, jsonStr, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function gitPullSafe() {
  if (!AUTO_GIT_SYNC || DRY_RUN) return;
  try {
    console.log('[Git] 拉取仓库最新状态...');
    execSync('git pull --rebase --autostash', { cwd: ROOT_DIR, stdio: 'inherit' });
  } catch (err) {
    console.warn(`[Git] pull 失败（继续使用本地文件执行）: ${err.message}`);
  }
}

function gitCommitAndPush(files, addedCount) {
  if (!AUTO_GIT_SYNC || DRY_RUN) return;
  try {
    const existingFiles = files.filter((f) => fs.existsSync(f)).map((f) => path.relative(ROOT_DIR, f));
    if (existingFiles.length === 0) return;

    const addArgs = existingFiles.map((f) => `"${f}"`).join(' ');
    execSync(`git add -- ${addArgs}`, { cwd: ROOT_DIR, stdio: 'inherit' });

    const staged = execSync('git diff --cached --name-only', { cwd: ROOT_DIR, encoding: 'utf8' }).trim();
    if (!staged) {
      console.log('[Git] 无变更需要提交。');
      return;
    }

    execSync(`git commit -m "chore(titles): auto append ${addedCount} planned titles"`, {
      cwd: ROOT_DIR,
      stdio: 'inherit',
    });
    execSync('git pull --rebase --autostash', { cwd: ROOT_DIR, stdio: 'inherit' });
    execSync('git push', { cwd: ROOT_DIR, stdio: 'inherit' });
    console.log('[Git] 推送成功！');
  } catch (err) {
    console.error(`[Git] 自动提交/推送失败，可稍后手动处理: ${err.message}`);
  }
}

async function main() {
  console.log(`=== 自动补标题任务启动 (${getBeijingTimestamp()}) ===`);
  console.log(`模式: ${DRY_RUN ? '试运行(DRY_RUN，不修改 titles.json)' : '正式写入'} | 强制补货: ${FORCE_RUN ? '是' : '否'}`);

  gitPullSafe();

  if (!fs.existsSync(TITLES_FILE)) {
    throw new Error(`未找到 titles.json: ${TITLES_FILE}`);
  }
  if (!fs.existsSync(DEFAULT_PROMPT_FILE)) {
    throw new Error(`未找到 default-prompt.md: ${DEFAULT_PROMPT_FILE}`);
  }

  const titlesList = JSON.parse(stripBom(fs.readFileSync(TITLES_FILE, 'utf8')));
  const initialScan = scanExistingTitles(titlesList);

  console.log(`历史+待发去重标题池: ${initialScan.dedupTitles.length} 条 | 当前待发布: ${initialScan.pendingCount} 条 | 补货阈值: < ${LOW_WATERMARK}`);

  if (!FORCE_RUN && initialScan.pendingCount >= LOW_WATERMARK) {
    console.log(`当前库存充足（${initialScan.pendingCount} >= ${LOW_WATERMARK}），无需调用 Gemini，正常退出。`);
    if (!DRY_RUN) saveExistingSnapshot(initialScan);
    return;
  }

  const { requestGeminiWeb } = await import(GEMINI_CLIENT_URL);
  const template = stripBom(fs.readFileSync(DEFAULT_PROMPT_FILE, 'utf8'));
  const directions = loadDirections();
  const activeDirectionIdx = directions.findIndex((d) => d && d.status === 'pending' && d.direction);
  const activeDirection = activeDirectionIdx !== -1 ? directions[activeDirectionIdx] : null;
  const coveredBrands = detectCoveredBrands(initialScan.dedupTitles);

  console.log(`选题来源: ${activeDirection ? `新方向池 [${activeDirection.id || '未编号'}]` : 'default-prompt.md 默认兜底'}`);
  if (coveredBrands.length > 0) console.log(`已自动识别覆盖品牌: ${coveredBrands.join(', ')}`);

  const selected = [];
  let rollingReferenceTitles = [...initialScan.dedupTitles];

  for (let round = 1; round <= MAX_GENERATION_ROUNDS && selected.length < TARGET_ADD_COUNT; round++) {
    const need = TARGET_ADD_COUNT - selected.length;
    const askCount = Math.max(CANDIDATE_COUNT, need * 2);
    console.log(`\n[生成第 ${round}/${MAX_GENERATION_ROUNDS} 轮] 目标还差 ${need} 条，向 Gemini 请求 ${askCount} 条候选...`);

    const prompt = buildGenerationPrompt({
      template,
      dedupTitles: rollingReferenceTitles,
      coveredBrands,
      activeDirection,
      candidateCount: askCount,
      targetCount: need,
    });

    let candidates = [];
    try {
      const raw = await requestGeminiWeb(prompt, '"diffNote"', ROOT_DIR);
      candidates = extractJsonArray(raw);
      console.log(`收到候选 ${candidates.length} 条。`);
    } catch (err) {
      console.warn(`[警告] 第 ${round} 轮调用或解析失败: ${err.message}`);
      continue;
    }

    const { accepted, rejected } = filterByHardRules(candidates, rollingReferenceTitles);
    for (const r of rejected) {
      console.log(`  [硬过滤剔除] ${r.title} | ${r.reason}`);
    }
    console.log(`硬规则通过: ${accepted.length} 条（剔除 ${rejected.length} 条）`);

    const reviewed = await runSemanticReview(accepted, rollingReferenceTitles, requestGeminiWeb);
    for (const item of reviewed) {
      if (selected.length >= TARGET_ADD_COUNT) break;
      selected.push(item);
      rollingReferenceTitles.push(item.title);
      console.log(`  [入选 ${selected.length}/${TARGET_ADD_COUNT}] [${item.category || '?'}] ${item.title}`);
    }
  }

  if (selected.length === 0) {
    throw new Error('经过多轮生成与查重筛选，未获得任何可用标题，本次不修改 titles.json。');
  }

  if (selected.length < TARGET_ADD_COUNT) {
    console.warn(`[提示] 本次仅筛选出 ${selected.length}/${TARGET_ADD_COUNT} 条达标标题。`);
  }

  let slugNum = initialScan.nextSlugNumber;
  const newEntries = selected.map((item) => ({
    title: item.title,
    slug: `news-detail-${slugNum++}`,
    image: '',
    model: '',
    published: false,
    publishedAt: '',
  }));

  if (DRY_RUN) {
    const preview = {
      generatedAt: getBeijingTimestamp(),
      directionUsed: activeDirection ? activeDirection.direction : 'default-prompt.md',
      selectedDetails: selected,
      wouldAppendToTitlesJson: newEntries,
    };
    writeJsonAtomic(PREVIEW_FILE, preview);
    console.log(`\n[试运行完成] 未修改 titles.json，预览结果已保存至: ${PREVIEW_FILE}`);
    return;
  }

  // 备份原 titles.json
  fs.copyFileSync(TITLES_FILE, TITLES_BACKUP_FILE);

  const updatedTitlesList = [...titlesList, ...newEntries];
  if (updatedTitlesList.length !== titlesList.length + newEntries.length) {
    throw new Error('条数校验异常，放弃写入！');
  }
  writeJsonAtomic(TITLES_FILE, updatedTitlesList);
  console.log(`\n[写入成功] 已向 titles.json 追加 ${newEntries.length} 条标题（${newEntries[0].slug} ~ ${newEntries[newEntries.length - 1].slug}）。`);

  // 标记方向已使用
  const filesToCommit = [TITLES_FILE, EXISTING_TITLES_FILE];
  if (activeDirection && activeDirectionIdx !== -1) {
    directions[activeDirectionIdx] = {
      ...activeDirection,
      status: 'used',
      usedAt: getBeijingTimestamp(),
    };
    writeJsonAtomic(DIRECTIONS_FILE, directions);
    filesToCommit.push(DIRECTIONS_FILE);
    console.log(`[方向更新] 已标记方向 "${activeDirection.id || activeDirectionIdx}" 为 used。`);
  }

  // 刷新查重快照
  const finalScan = scanExistingTitles(updatedTitlesList);
  saveExistingSnapshot(finalScan);

  gitCommitAndPush(filesToCommit, newEntries.length);
  console.log('=== 补标题任务完成 ===');
}

main().catch((err) => {
  console.error('自动补标题任务终止：', err);
  process.exit(1);
});

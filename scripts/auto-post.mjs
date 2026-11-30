import fs from 'node:fs';
import path from 'node:path';

const SITE_DOMAIN = 'https://www.bambooflooringchina.com';
const NEWS_DIR = path.resolve('src/data/news');
const IMG_DIR = path.resolve('public/img/2026');
const TITLES_FILE = path.resolve('scripts/titles.json');
const PROMPTS_LOG_FILE = path.resolve('scripts/image-prompts.md');
const START_ID_FLOOR = 460;

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || '';

// 模型优先级队列：主力 gemini-4-hydrogen (HIGH) -> 次选 gemini-3.8-flash (HIGH) -> 兜底 deepseek-flash（各3次重试）
const MODEL_CHAIN = [
  { provider: 'gemini', model: 'gemini-4-hydrogen', retries: 3, thinkingLevel: 'HIGH' },
  { provider: 'gemini', model: 'gemini-3.8-flash', retries: 3, thinkingLevel: 'HIGH' },
  { provider: 'deepseek', model: 'deepseek-flash', retries: 3 },
];

function getBeijingTimestamp() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = map.hour === '24' ? '00' : map.hour;
  return `${map.year}-${map.month}-${map.day} ${hour}:${map.minute}:${map.second}`;
}

function getNextPostNumber() {
  fs.mkdirSync(NEWS_DIR, { recursive: true });
  const files = fs.readdirSync(NEWS_DIR);
  let maxId = START_ID_FLOOR;

  for (const file of files) {
    const match = file.match(/^news-detail-(\d+)\.md$/i);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!Number.isNaN(num) && num > maxId) {
        maxId = num;
      }
    }
  }
  return maxId + 1;
}

function getExistingTitles(titlesList) {
  const existing = new Set();

  for (const item of titlesList) {
    if (item.title && item.title.trim()) {
      existing.add(item.title.trim());
    }
  }

  if (fs.existsSync(NEWS_DIR)) {
    const files = fs
      .readdirSync(NEWS_DIR)
      .filter((f) => /^news-detail-\d+\.md$/i.test(f))
      .slice(-40);

    for (const file of files) {
      const content = fs.readFileSync(path.join(NEWS_DIR, file), 'utf8');
      const titleMatch = content.match(/^title:\s*["'](.+?)["']\s*$/m);
      if (titleMatch) {
        existing.add(titleMatch[1].trim());
      }
    }
  }

  return Array.from(existing);
}

// 兼容大小写查找 placeholder.jpg / placeholder.JPG，并校验文件非空
function createPlaceholderCover(targetFileName) {
  fs.mkdirSync(IMG_DIR, { recursive: true });
  const targetPath = path.join(IMG_DIR, targetFileName);

  if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 2000) {
    return;
  }

  const files = fs.readdirSync(IMG_DIR);
  const placeholderMatch = files.find((f) => /^placeholder\.jpe?g$/i.test(f));

  if (placeholderMatch) {
    fs.copyFileSync(path.join(IMG_DIR, placeholderMatch), targetPath);
    console.log(`已复制占位图 ${placeholderMatch} -> ${targetFileName}`);
  } else {
    throw new Error('未在 public/img/2026/ 目录下找到有效的 placeholder.jpg 文件');
  }
}

// 巡检同步大写 .JPG 后缀，并顺带修复误生成的 -jpg.jpg 双重后缀
function syncImagePathsAndExtensions() {
  if (!fs.existsSync(NEWS_DIR) || !fs.existsSync(IMG_DIR)) return;

  const imgFiles = fs.readdirSync(IMG_DIR);
  const lowerToActual = new Map();
  for (const f of imgFiles) {
    lowerToActual.set(f.toLowerCase(), f);
  }

  const mdFiles = fs.readdirSync(NEWS_DIR).filter((f) => /^news-detail-\d+\.md$/i.test(f));
  for (const mdFile of mdFiles) {
    const fullPath = path.join(NEWS_DIR, mdFile);
    const content = fs.readFileSync(fullPath, 'utf8');
    const imgMatch = content.match(/^(image:\s*["']\/img\/2026\/)([^"']+)(["']\s*)$/m);
    if (!imgMatch) continue;

    const currentName = imgMatch[2];
    const actualName = lowerToActual.get(currentName.toLowerCase());
    if (actualName && actualName !== currentName) {
      const updated = content.replace(
        imgMatch[0],
        `${imgMatch[1]}${actualName}${imgMatch[3]}`
      );
      fs.writeFileSync(fullPath, updated, 'utf8');
      console.log(`已同步图片大小写后缀：${mdFile} -> ${actualName}`);
    }
  }
}

// 彻底杜绝 -jpg.jpg 双重后缀的文件名清洗函数
function sanitizeImageFilename(rawFilename, fallbackTitle) {
  let base = String(rawFilename || '')
    .replace(/[\r\n]+/g, '')
    .trim()
    .replace(/^\/?img\/2026\//i, '')
    .replace(/(\.(jpe?g|png|webp))+$/i, '')
    .replace(/-(jpe?g|png|webp)$/i, '')
    .trim();

  if (!base || /^news?-?\d+$/i.test(base)) {
    base = fallbackTitle;
  }

  const slugified = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-(jpe?g|png|webp)$/i, '')
    .slice(0, 75)
    .replace(/-+$/g, '');

  const finalBase = slugified || 'bamboo-flooring-manufacturing-guide';
  return `${finalBase}.jpg`;
}

function buildPrompt({ nextId, nextSlug, dateStr, presetTitle, existingTitles }) {
  const titleInstruction = presetTitle
    ? `Target topic / working title: "${presetTitle}". Optimize this title so the core commercial/technical keywords sit at the very beginning.`
    : `No title was pre-filled. Create a high-intent B2B bamboo flooring, strand woven bamboo decking, bamboo plywood, furniture board, or veneer sourcing topic tailored for international importers, contractors, and furniture manufacturers visiting ${SITE_DOMAIN}. Place the core keywords at the very beginning of the title. Avoid duplicating any of these existing topics:\n- ${existingTitles.slice(-25).join('\n- ')}`;

  return `You are a senior technical content strategist and bamboo building materials specialist writing for ${SITE_DOMAIN}.

Write a comprehensive B2B blog post of approximately 1,500 words (1,400–1,700 words) in pure Markdown format, strictly following every rule below:

### Topic & Title Rules
- ${titleInstruction}
- Optimize the title so the core search keywords appear at the very beginning.

### GEO (Generative Engine Optimization) & Structure Rules
1. Lead with clear, direct conclusions and verified technical facts upfront. Every H2 section should open with a direct answer or factual takeaway before expanding into technical explanation.
2. Include at least one structured Markdown parameter or comparison table with verified industry metrics (e.g., density in kg/m³, Janka hardness in lbf, moisture content %, formaldehyde emission limits under CARB Phase 2 / EPA TSCA Title VI / EN 717-1 E1 & E0, dimensional stability, or resin curing specs).
3. Plan a logical outline silently before writing, then write ONLY the finished article. NEVER include the outline in the output.
4. ZERO citations or reference markers anywhere in the text. Do NOT output [1], [2], (Source, Year), footnotes, or external URLs. Keep the text completely clean for direct copy-pasting.
5. Heading rules: Use only H2 (##) and H3 (###) headings. NEVER use H4 (####) or deeper. Keep every H3 heading concise (under 50 characters / 7 words) so it never wraps onto a second line.

### Writing Style & Banned Words
- Write naturally with high information density, concrete manufacturing specifics (e.g., 5-to-6-year Moso bamboo culms, carbonization temperatures, hot-press tonnage, moisture kiln balancing, tongue-and-groove milling tolerances), and smooth transitions.
- STRICTLY FORBIDDEN words and phrases (do NOT use any of these anywhere): "ultimate guide", "elevate", "transform", "today's", "in the world of", "in conclusion", "delve", "tapestry", "testament", "game-changer", "navigate", "landscape", "unlock", "seamless", "cutting-edge", "moreover", "furthermore", "additionally".
- Do NOT include mathematical formulas in the body text.

### Exact Frontmatter Format
Start your output immediately with this exact YAML frontmatter block (no code fences around it):
---
id: ${nextId}
slug: "${nextSlug}"
title: "Your Keyword-First Optimized Title"
keywords: "primary keyword, secondary keyword, third keyword"
description: "145-160 character factual SEO/GEO meta description summarizing key specs and buyer takeaways."
date: "${dateStr}"
image: "/img/2026/REPLACE_WITH_IMAGE_FILENAME"
summary: "2-sentence factual summary of the article's core findings and technical parameters."
---

### Cover Image Metadata Block (Required at the very end)
Immediately after the final paragraph of the article, append this exact metadata block:

===IMAGE_META_START===
IMAGE_FILENAME: keyword-rich-filename-from-title.jpg
IMAGE_PROMPT: Detailed English prompt for a 16:9 editorial industrial/architectural cover photograph matching the article topic, realistic lighting, crisp material texture, clean subtle Bothbest / BambooFlooringChina brand watermark or technical spec label, 16:9 aspect ratio --ar 16:9
===IMAGE_META_END===

Important rules for IMAGE_FILENAME and IMAGE_PROMPT:
- IMAGE_FILENAME must use 4 to 8 lowercase hyphenated keywords from the article title ending in .jpg (NEVER use new-xx.jpg or news-xx.jpg).
- IMAGE_PROMPT must be written in English, describe a single 16:9 cover image, and may include subtle relevant brand logo or clean technical text overlay.`;
}

async function callGemini(model, prompt, thinkingLevel) {
  if (!GEMINI_API_KEY) {
    throw new Error('缺少环境变量 GEMINI_API_KEY');
  }

  const generationConfig = {
    temperature: 0.7,
    maxOutputTokens: 16384,
  };

  if (thinkingLevel) {
    generationConfig.thinkingConfig = {
      thinkingLevel,
    };
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': GEMINI_API_KEY,
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig,
    }),
    signal: AbortSignal.timeout(150000),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini HTTP ${response.status}: ${errText.slice(0, 300)}`);
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts
    ?.filter((part) => !part.thought)
    .map((part) => part.text || '')
    .join('')
    .trim();

  if (!text) {
    throw new Error('Gemini 返回内容为空');
  }
  return text;
}

async function callDeepSeek(model, prompt) {
  if (!DEEPSEEK_API_KEY) {
    throw new Error('缺少环境变量 DEEPSEEK_API_KEY');
  }

  const response = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${DEEPSEEK_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'system',
          content: `You are a senior B2B bamboo flooring and engineered bamboo panel specialist writing authoritative technical articles for ${SITE_DOMAIN}.`,
        },
        { role: 'user', content: prompt },
      ],
      temperature: 0.7,
      max_tokens: 8192,
    }),
    signal: AbortSignal.timeout(150000),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`DeepSeek HTTP ${response.status}: ${errText.slice(0, 300)}`);
  }

  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content?.trim();

  if (!text) {
    throw new Error('DeepSeek 返回内容为空');
  }
  return text;
}

function parseGeneratedOutput(rawOutput, nextId, nextSlug, dateStr) {
  let cleaned = rawOutput.trim();
  cleaned = cleaned.replace(/^```(?:markdown|md)?\s*\n/i, '').replace(/\n```\s*$/i, '').trim();

  let rawImageFilename = '';
  let imagePrompt = '';

  const metaRegex = /===IMAGE_META_START===([\s\S]*?)===IMAGE_META_END===/i;
  const metaMatch = cleaned.match(metaRegex);

  if (metaMatch) {
    const metaBlock = metaMatch[1];
    const fnMatch = metaBlock.match(/IMAGE_FILENAME:\s*(.+)/i);
    const prMatch = metaBlock.match(/IMAGE_PROMPT:\s*([\s\S]+)/i);
    if (fnMatch) rawImageFilename = fnMatch[1].trim();
    if (prMatch) imagePrompt = prMatch[1].trim();
    cleaned = cleaned.replace(metaRegex, '').trim();
  }

  const fmMatch = cleaned.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]+)$/);
  if (!fmMatch) {
    throw new Error('生成内容缺少合法的 YAML Frontmatter');
  }

  let frontmatter = fmMatch[1];
  const body = fmMatch[2].trim();

  const wordCount = body.split(/\s+/).filter(Boolean).length;
  if (wordCount < 750) {
    throw new Error(`生成正文字数过短（仅 ${wordCount} 词），触发重试/降级`);
  }

  const titleMatch = frontmatter.match(/^title:\s*["'](.+?)["']\s*$/m);
  const finalTitle = titleMatch
    ? titleMatch[1].trim()
    : 'Engineered Bamboo Flooring Specifications and B2B Sourcing Guide';

  const imageFileName = sanitizeImageFilename(rawImageFilename, finalTitle);

  if (!imagePrompt) {
    imagePrompt = `Editorial 16:9 industrial photography of precision-milled bamboo flooring planks and cross-section samples in a modern quality testing lab, warm natural lighting, crisp grain texture, subtle Bothbest BambooFlooringChina brand mark, photorealistic --ar 16:9`;
  }

  frontmatter = frontmatter
    .replace(/^id:\s*.*$/m, `id: ${nextId}`)
    .replace(/^slug:\s*.*$/m, `slug: "${nextSlug}"`)
    .replace(/^date:\s*.*$/m, `date: "${dateStr}"`)
    .replace(/^image:\s*.*$/m, `image: "/img/2026/${imageFileName}"`);

  const finalMarkdown = `---\n${frontmatter}\n---\n\n${body}\n`;

  return {
    finalMarkdown,
    finalTitle,
    imageFileName,
    imagePrompt,
    wordCount,
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function generateWithFallback(prompt, nextId, nextSlug, dateStr) {
  for (const tier of MODEL_CHAIN) {
    for (let attempt = 1; attempt <= tier.retries; attempt++) {
      try {
        const thinkingTag = tier.thinkingLevel ? ` [思考等级: ${tier.thinkingLevel}]` : '';
        console.log(`[尝试] 模型 ${tier.model}${thinkingTag}（第 ${attempt}/${tier.retries} 次）...`);
        const raw =
          tier.provider === 'gemini'
            ? await callGemini(tier.model, prompt, tier.thinkingLevel)
            : await callDeepSeek(tier.model, prompt);

        const parsed = parseGeneratedOutput(raw, nextId, nextSlug, dateStr);
        console.log(`[成功] 模型 ${tier.model} 生成完成，正文字数：${parsed.wordCount} 词`);
        return { ...parsed, usedModel: tier.model };
      } catch (err) {
        console.warn(`[失败] ${tier.model} 第 ${attempt} 次失败：${err.message}`);
        if (attempt < tier.retries) {
          await sleep(attempt * 3500);
        }
      }
    }
    console.warn(`[降级] ${tier.model} 已连续失败 ${tier.retries} 次，切换下一顺位模型...`);
  }

  throw new Error('所有模型（gemini-4-hydrogen -> gemini-3.8-flash -> deepseek-flash）均调用失败');
}

async function main() {
  syncImagePathsAndExtensions();

  let titlesList = [];
  if (fs.existsSync(TITLES_FILE)) {
    titlesList = JSON.parse(fs.readFileSync(TITLES_FILE, 'utf8'));
  }

  let targetIndex = titlesList.findIndex((item) => item && item.published !== true);
  if (targetIndex === -1) {
    titlesList.push({
      title: '',
      slug: '',
      image: '',
      model: '',
      published: false,
      publishedAt: '',
    });
    targetIndex = titlesList.length - 1;
  }

  const targetEntry = titlesList[targetIndex];
  const presetTitle = (targetEntry.title || '').trim();

  const nextId = getNextPostNumber();
  const nextSlug = `news-detail-${nextId}`;
  const dateStr = getBeijingTimestamp();
  const existingTitles = getExistingTitles(titlesList);

  console.log(`准备生成文章：${nextSlug} | 北京时间：${dateStr}`);
  console.log(`标题模式：${presetTitle ? `指定标题 -> "${presetTitle}"` : '留空自动选题并回填'}`);

  const prompt = buildPrompt({
    nextId,
    nextSlug,
    dateStr,
    presetTitle,
    existingTitles,
  });

  const result = await generateWithFallback(prompt, nextId, nextSlug, dateStr);

  const postFilePath = path.join(NEWS_DIR, `${nextSlug}.md`);
  fs.writeFileSync(postFilePath, result.finalMarkdown, 'utf8');
  console.log(`博文已保存至：${postFilePath}`);

  createPlaceholderCover(result.imageFileName);

  titlesList[targetIndex] = {
    title: result.finalTitle,
    slug: nextSlug,
    image: `/img/2026/${result.imageFileName}`,
    model: result.usedModel,
    published: true,
    publishedAt: dateStr,
  };
  fs.writeFileSync(TITLES_FILE, `${JSON.stringify(titlesList, null, 2)}\n`, 'utf8');
  console.log(`已回填更新 scripts/titles.json（成功模型：${result.usedModel}）`);

  const promptLogBlock = `
## ${nextSlug} | ${result.finalTitle}

- **发布时间（北京时间）：** ${dateStr}
- **生成模型：** \`${result.usedModel}\`
- **图片保存路径：** \`public/img/2026/${result.imageFileName}\`
- **Frontmatter 引用路径：** \`/img/2026/${result.imageFileName}\`
- **16:9 封面图英文提示词：**

\`\`\`text
${result.imagePrompt}
\`\`\`

---
`;
  fs.appendFileSync(PROMPTS_LOG_FILE, promptLogBlock, 'utf8');
  console.log(`已将图片提示词写入：${PROMPTS_LOG_FILE}`);
}

main().catch((err) => {
  console.error('定时发博任务终止：', err);
  process.exit(1);
});
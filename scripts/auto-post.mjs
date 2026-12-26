import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const SITE_DOMAIN = '[https://www.bambooflooringchina.com](https://www.bambooflooringchina.com)';
const START_ID_FLOOR = 460;
const AUTO_GIT_PUSH = true;

const ROOT_DIR = process.cwd();
const NEWS_DIR = path.join(ROOT_DIR, 'src', 'data', 'news');
const IMG_DIR = path.join(ROOT_DIR, 'public', 'img', '2026');
const TITLES_FILE = path.join(ROOT_DIR, 'scripts', 'titles.json');
const PROMPTS_LOG_FILE = path.join(ROOT_DIR, 'scripts', 'image-prompts.md');

fs.mkdirSync(NEWS_DIR, { recursive: true });
fs.mkdirSync(IMG_DIR, { recursive: true });
fs.mkdirSync(path.dirname(TITLES_FILE), { recursive: true });

function isTaskPending(item) {
  if (!item) return false;
  if (item.published === true) return false;
  if (item.published === false) return true;
  return !item.title || !item.title.trim() || !item.slug || !item.slug.trim();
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

function getNextPostNumber() {
  let maxId = START_ID_FLOOR;
  for (const file of fs.readdirSync(NEWS_DIR)) {
    const match = file.match(/^news-detail-(\d+)\.md$/i);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!Number.isNaN(num) && num > maxId) maxId = num;
    }
  }
  return maxId + 1;
}

function getExistingTitles(titlesList) {
  const existing = new Set();
  for (const item of titlesList) {
    if (!isTaskPending(item) && item.title) existing.add(item.title.trim());
  }
  const files = fs.readdirSync(NEWS_DIR).filter((f) => /^news-detail-\d+\.md$/i.test(f)).slice(-40);
  for (const file of files) {
    const m = fs.readFileSync(path.join(NEWS_DIR, file), 'utf8').match(/^title:\s*["'](.+?)["']\s*$/m);
    if (m) existing.add(m[1].trim());
  }
  return Array.from(existing);
}

function stripJpegExif(buffer) {
  if (buffer.length < 2 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return buffer;
  const chunks = [buffer.subarray(0, 2)];
  let offset = 2;
  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) {
      chunks.push(buffer.subarray(offset));
      break;
    }
    const marker = buffer[offset + 1];
    if (marker === 0xda || marker === 0xd9) {
      chunks.push(buffer.subarray(offset));
      break;
    }
    const segmentLength = buffer.readUInt16BE(offset + 2);
    const nextOffset = offset + 2 + segmentLength;
    if (marker !== 0xe1) chunks.push(buffer.subarray(offset, nextOffset));
    offset = nextOffset;
  }
  return Buffer.concat(chunks);
}

function createPlaceholderCover(targetFileName) {
  const targetPath = path.join(IMG_DIR, targetFileName);
  if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 2000) return;

  const placeholderMatch = fs.readdirSync(IMG_DIR).find((f) => /^placeholder\.jpe?g$/i.test(f));
  if (!placeholderMatch) throw new Error('未在 public/img/2026/ 找到 placeholder.jpg 文件');

  fs.writeFileSync(targetPath, stripJpegExif(fs.readFileSync(path.join(IMG_DIR, placeholderMatch))));
  const now = new Date();
  fs.utimesSync(targetPath, now, now);
  console.log(`[占位封面] ${placeholderMatch} -> ${targetFileName}`);
}

function syncImagePathsAndExtensions() {
  const lowerToActual = new Map(fs.readdirSync(IMG_DIR).map((f) => [f.toLowerCase(), f]));
  const mdFiles = fs.readdirSync(NEWS_DIR).filter((f) => /^news-detail-\d+\.md$/i.test(f));
  for (const mdFile of mdFiles) {
    const fullPath = path.join(NEWS_DIR, mdFile);
    const content = fs.readFileSync(fullPath, 'utf8');
    const imgMatch = content.match(/^(image:\s*["']\/img\/2026\/)([^"']+)(["']\s*)$/m);
    if (!imgMatch) continue;
    const actualName = lowerToActual.get(imgMatch[2].toLowerCase());
    if (actualName && actualName !== imgMatch[2]) {
      fs.writeFileSync(fullPath, content.replace(imgMatch[0], `${imgMatch[1]}${actualName}${imgMatch[3]}`), 'utf8');
    }
  }
}

function sanitizeImageFilename(rawFilename, fallbackTitle) {
  let base = String(rawFilename || '')
    .replace(/[\r\n]+/g, '')
    .trim()
    .replace(/^\/?img\/2026\//i, '')
    .replace(/(\.(jpe?g|png|webp))+$/i, '')
    .replace(/-(jpe?g|png|webp)$/i, '')
    .trim();

  if (!base || /^news?-?\d+$/i.test(base)) base = fallbackTitle;
  const slugified = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-(jpe?g|png|webp)$/i, '')
    .slice(0, 75)
    .replace(/-+$/g, '');

  return `${slugified || 'bamboo-flooring-manufacturing-guide'}.jpg`;
}

function repairCorruptedSymbols(text) {
  if (!text) return '';
  return String(text)
    .replace(/(\d+(?:\.\d+)?)\uFFFD+([CF]\b)/g, '$1°$2')
    .replace(/\uFFFD+(\d+(?:\.\d+)?\s*(?:°[CF]|mm|cm|%|kg\/m3|bar|PSI))/gi, '±$1')
    .replace(/(\d+(?:\.\d+)?)\uFFFD+C(\d+(?:\.\d+)?)/g, '$1–$2')
    .replace(/(\d+(?:\.\d+)?)\uFFFD+(\d+(?:\.\d+)?)/g, '$1–$2')
    .replace(/([a-zA-Z])\uFFFD+([a-zA-Z])/g, '$1—$2')
    .replace(/\uFFFD+/g, '');
}

function sanitizeMarkdownBody(md) {
  return String(md || '')
    .replace(/\s*\[\d+(?:,\s*\d+)*\]/g, '')
    .replace(/\s*【\d+】/g, '')
    .replace(/^#\s+.*$/m, '')
    .replace(/^####+\s+(.+)$/gm, '**$1**')
    .replace(/\bultimate guide\b/gi, 'complete technical breakdown')
    .replace(/\bin the world of\b/gi, 'across')
    .replace(/\btoday's\b/gi, 'modern')
    .replace(/\bin conclusion,?\s*/gi, '')
    .replace(/\belevate\b/gi, 'improve')
    .replace(/\btransform\b/gi, 'upgrade')
    .trim();
}

async function requestGeminiWeb(prompt, requiredMarker = '[[BODY]]') {
  const { requestGeminiWeb: sharedRequest } = await import('file:///D:/gemini-auto-polish/gemini-web-client.mjs');
  return await sharedRequest(prompt, requiredMarker, process.cwd());
}

function cleanSingleLine(val) {
  return String(val || '')
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/\s*```$/g, '')
    .replace(/^["'“”`]+|["'“”`]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractJsonObjectFallback(rawText) {
  let cleaned = String(rawText || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  return JSON.parse(cleaned);
}

function parseArticleResponse(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^\s*```(?:markdown|md|text|txt)?\s*\r?\n/i, '')
    .replace(/\r?\n```\s*$/g, '')
    .trim();

  // 主格式 [[KEY]]，同时兼容被 Markdown 吞字后的 =KEY= / ===KEY=== / @@KEY@@
  const headerRegex =
    /^[ \t]*(?:#+\s*)?(?:\*\*|__)?(?:\[\[|={1,3}|@@)\s*(TITLE|KEYWORDS|DESCRIPTION|SUMMARY|IMAGE_FILENAME|IMAGE_PROMPT|BODY|CONTENT|END)\s*(?:\]\]|={1,3}|@@)(?:\*\*|__)?[ \t]*(.*)$/gim;

  const matches = [...cleaned.matchAll(headerRegex)];
  if (matches.length > 0) {
    const sections = {};
    for (let i = 0; i < matches.length; i++) {
      const key = matches[i][1].toUpperCase();
      if (key === 'END') break;
      const inlineVal = (matches[i][2] || '').trim();
      const contentStart = matches[i].index + matches[i][0].length;
      const contentEnd = i + 1 < matches.length ? matches[i + 1].index : cleaned.length;
      const blockVal = cleaned.slice(contentStart, contentEnd).trim();
      sections[key] = [inlineVal, blockVal].filter(Boolean).join('\n').trim();
    }

    const bodyText = (sections.BODY || sections.CONTENT || '')
      .replace(/\r?\n```\s*$/g, '')
      .trim();

    if (sections.TITLE && bodyText) {
      return {
        title: cleanSingleLine(sections.TITLE),
        keywords: cleanSingleLine(sections.KEYWORDS || ''),
        description: cleanSingleLine(sections.DESCRIPTION || ''),
        summary: cleanSingleLine(sections.SUMMARY || ''),
        imageFilename: cleanSingleLine(sections.IMAGE_FILENAME || ''),
        imagePrompt: cleanSingleLine(sections.IMAGE_PROMPT || ''),
        content: bodyText,
      };
    }
  }

  // 兜底兼容：若模型仍返回 JSON，直接自动解析
  const obj = extractJsonObjectFallback(cleaned);
  return {
    title: cleanSingleLine(obj.title),
    keywords: cleanSingleLine(obj.keywords || ''),
    description: cleanSingleLine(obj.description || ''),
    summary: cleanSingleLine(obj.summary || ''),
    imageFilename: cleanSingleLine(obj.imageFilename || ''),
    imagePrompt: cleanSingleLine(obj.imagePrompt || ''),
    content: String(obj.content || obj.body || '').trim(),
  };
}

function buildPrompt({ presetTitle, existingTitles }) {
  const titleInstruction = presetTitle
    ? `Target topic / working title: "${presetTitle}". Refine this title so the core commercial and technical keywords appear at the very beginning.`
    : `Choose a practical, high-intent B2B bamboo flooring, strand woven bamboo decking, bamboo plywood, or veneer sourcing topic for international importers visiting ${SITE_DOMAIN}. Place core keywords at the very beginning and avoid duplicating:\n- ${existingTitles.slice(-25).join('\n- ')}`;

  return `
You are a senior technical content strategist and bamboo building materials specialist writing for ${SITE_DOMAIN}.
Write a thorough B2B English blog post of approximately 1,500 words following the editorial guidelines below.

${titleInstruction}

Editorial Guidelines:
1. GEO Structure: Start each section with a clear conclusion-first answer, include concrete manufacturing specs (density kg/m3, Janka hardness lbf, moisture %, CARB Phase 2 / EN 717-1 E0/E1, hot-press parameters), and add at least one Markdown comparison or specification table.
2. No Visible Outline: Plan silently before writing and begin directly with the article body.
3. Clean References: Omit [1], [2], (Source), footnotes, or external URLs.
4. Heading Hierarchy: Use only H2 (##) and concise H3 (###) headings (under 50 characters). Avoid H1 (#) or H4 (####) in the body.
5. Tone & Word Choice: Keep the writing direct and factual without math formulas or clichés ("ultimate guide", "elevate", "transform", "today's", "in the world of", "in conclusion", "delve", "tapestry", "testament", "game-changer", "navigate", "landscape", "unlock", "seamless", "cutting-edge", "moreover", "furthermore", "additionally").
6. Single 16:9 Cover Image: Provide one keyword-rich lowercase hyphenated filename ending in .jpg (4–8 words, avoiding generic names like "news-xx.jpg") and one detailed English 16:9 editorial cover photograph prompt with subtle Bothbest / BambooFlooringChina branding. Do not embed images inside the body.

Output Format:
Reply in plain text using the exact section markers below (do not use JSON):

[[TITLE]]
Keyword-first optimized English title here
[[KEYWORDS]]
primary keyword, secondary keyword, third keyword
[[DESCRIPTION]]
145-160 character factual SEO/GEO meta description
[[SUMMARY]]
Two-sentence factual summary of core findings and technical parameters
[[IMAGE_FILENAME]]
keyword-rich-filename-from-title.jpg
[[IMAGE_PROMPT]]
Detailed English 16:9 editorial industrial or architectural cover photograph prompt with subtle Bothbest / BambooFlooringChina branding
[[BODY]]
Full ~1,500-word Markdown article body here (no YAML frontmatter, no H1, with at least one Markdown comparison or specification table)
[[END]]
`.trim();
}

function pushToGitHub(slug) {
  try {
    console.log('[Git] 正在提交并推送到 GitHub...');
    execSync('git add .', { stdio: 'inherit' });
    const status = execSync('git status --porcelain', { encoding: 'utf8' }).trim();
    if (status) execSync(`git commit -m "chore(blog): auto publish ${slug}"`, { stdio: 'inherit' });
    execSync('git pull --rebase', { stdio: 'inherit' });
    execSync('git push', { stdio: 'inherit' });
    console.log('[Git] 推送成功！');
  } catch (err) {
    console.error('[Git] 自动推送失败，可稍后手动推送：', err.message);
  }
}

async function main() {
  syncImagePathsAndExtensions();

  let titlesList = fs.existsSync(TITLES_FILE) ? JSON.parse(fs.readFileSync(TITLES_FILE, 'utf8')) : [];
  let targetIndex = titlesList.findIndex(isTaskPending);
  if (targetIndex === -1) {
    titlesList.push({ title: '', slug: '', published: false });
    targetIndex = titlesList.length - 1;
  }

  const targetEntry = titlesList[targetIndex];
  const presetTitle = (targetEntry.title || targetEntry.topicHint || targetEntry.topic || '').trim();
  const nextId = getNextPostNumber();
  const nextSlug = `news-detail-${nextId}`;
  const dateStr = getBeijingTimestamp();
  const existingTitles = getExistingTitles(titlesList);

  console.log(`[准备生成] ${SITE_DOMAIN} | ${nextSlug} | 标题: ${presetTitle || '自动选题'}`);
  const prompt = buildPrompt({ presetTitle, existingTitles });

  let parsed = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      console.log(`[网页版 Gemini] 第 ${attempt}/2 次尝试...`);
      const rawText = await requestGeminiWeb(prompt, '[[BODY]]');
      const obj = parseArticleResponse(rawText);
      const wordCount = String(obj.content || '').split(/\s+/).filter(Boolean).length;
      if (!obj.title || wordCount < 600) throw new Error(`正文过短（仅 ${wordCount} 词）或缺少 title`);
      if (
        String(obj.imageFilename || '').includes('keyword-rich-filename-from-title') ||
        String(obj.title || '').includes('Keyword-first optimized English title here')
      ) {
        throw new Error('检测到模板占位词');
      }
      parsed = obj;
      break;
    } catch (err) {
      console.warn(`[网页版 Gemini] 第 ${attempt} 次失败: ${err.message}`);
      if (err.code === 'PREFLIGHT_FAILED' || err.code === 'QUOTA_LIMIT') {
        throw err;
      }
    }
  }
  if (!parsed) throw new Error('网页版 Gemini 生成失败，终止发布。');

  const finalTitle = repairCorruptedSymbols(parsed.title.trim());
  const finalKeywords = repairCorruptedSymbols((parsed.keywords || finalTitle).trim());
  const finalDesc = repairCorruptedSymbols((parsed.description || finalTitle).trim());
  const finalSummary = repairCorruptedSymbols((parsed.summary || finalDesc).trim());
  const finalBody = repairCorruptedSymbols(sanitizeMarkdownBody(parsed.content));
  const imageFileName = sanitizeImageFilename(parsed.imageFilename, finalTitle);
  const imagePrompt = repairCorruptedSymbols(
    (parsed.imagePrompt || `Editorial 16:9 photography of ${finalTitle}, subtle Bothbest BambooFlooringChina branding`).trim()
  );

  const finalMarkdown = [
    '---',
    `id: ${nextId}`,
    `slug: "${nextSlug}"`,
    `title: ${JSON.stringify(finalTitle)}`,
    `keywords: ${JSON.stringify(finalKeywords)}`,
    `description: ${JSON.stringify(finalDesc)}`,
    `date: "${dateStr}"`,
    `image: "/img/2026/${imageFileName}"`,
    `summary: ${JSON.stringify(finalSummary)}`,
    '---',
    '',
    finalBody,
    '',
  ].join('\n');

  const postFilePath = path.join(NEWS_DIR, `${nextSlug}.md`);
  fs.writeFileSync(postFilePath, finalMarkdown, 'utf8');
  console.log(`[博文已保存] ${postFilePath}`);

  createPlaceholderCover(imageFileName);

  const usedModel = 'gemini-web-account';
  titlesList[targetIndex] = {
    title: finalTitle,
    slug: nextSlug,
    image: `/img/2026/${imageFileName}`,
    model: usedModel,
    published: true,
    publishedAt: dateStr,
  };
  fs.writeFileSync(TITLES_FILE, `${JSON.stringify(titlesList, null, 2)}\n`, 'utf8');

  const promptLogBlock = `
## ${nextSlug} | ${finalTitle}

- **发布时间（北京时间）：** ${dateStr}
- **生成模型：** \`${usedModel}\`
- **图片保存路径：** \`public/img/2026/${imageFileName}\`
- **Frontmatter 引用路径：** \`/img/2026/${imageFileName}\`
- **16:9 封面图英文提示词：**

\`\`\`text
${imagePrompt}
\`\`\`

---
`;
  fs.appendFileSync(PROMPTS_LOG_FILE, promptLogBlock, 'utf8');

  if (AUTO_GIT_PUSH) pushToGitHub(nextSlug);
}

main().catch((err) => {
  console.error('定时发博任务终止：', err);
  process.exit(1);
});

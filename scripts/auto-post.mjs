import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';
import { chromium } from 'playwright';

const SITE_DOMAIN = 'https://www.bambooflooringchina.com';
const START_ID_FLOOR = 460;
const AUTO_GIT_PUSH = true;
const GEMINI_PROFILE_DIR = 'D:\\gemini-auto-polish\\gemini-profile';
const GEMINI_URL = 'https://gemini.google.com/app';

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

async function ensureDedicatedChrome() {
  const endpoint = 'http://127.0.0.1:9222';
  try {
    const res = await fetch(`${endpoint}/json/version`);
    if (res.ok) return endpoint;
  } catch (_) {}

  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  fs.mkdirSync(GEMINI_PROFILE_DIR, { recursive: true });
  const child = spawn(
    chromePath,
    [
      '--remote-debugging-port=9222',
      `--user-data-dir=${GEMINI_PROFILE_DIR}`,
      '--no-first-run',
      '--no-default-browser-check',
      GEMINI_URL,
    ],
    { detached: true, stdio: 'ignore' }
  );
  child.unref();

  for (let i = 0; i < 15; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    try {
      const res = await fetch(`${endpoint}/json/version`);
      if (res.ok) return endpoint;
    } catch (_) {}
  }
  throw new Error('启动独立 Chrome 调试端口 9222 失败，请检查 Chrome 安装路径。');
}

function readClipboardText() {
  try {
    return execSync(
      'powershell -NoProfile -Command "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-Clipboard -Raw"',
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
  } catch (_) {
    return '';
  }
}

async function requestGeminiWeb(prompt, requiredMarker = '"content"') {
  const endpoint = await ensureDedicatedChrome();
  const browser = await chromium.connectOverCDP(endpoint);
  let page = null;

  try {
    const context = browser.contexts()[0];
    page = await context.newPage();
    await page.goto(GEMINI_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(5000);

    if (page.url().includes('accounts.google.com')) {
      console.log('请在独立 Chrome 窗口中完成 Google 登录（最多等待 180 秒）...');
      await page.waitForURL((url) => !url.toString().includes('accounts.google.com'), { timeout: 180000 });
      await page.waitForTimeout(4000);
    }

    const selectors = ['div[contenteditable="true"]', '[role="textbox"]', 'rich-textarea div[contenteditable="true"]', 'textarea'];
    let inputBox = null;
    for (let round = 0; round < 8 && !inputBox; round++) {
      for (const sel of selectors) {
        const loc = page.locator(sel).last();
        if ((await loc.count()) > 0 && (await loc.isVisible().catch(() => false))) {
          inputBox = loc;
          break;
        }
      }
      if (!inputBox) await page.waitForTimeout(2000);
    }
    if (!inputBox) throw new Error('未找到网页版 Gemini 输入框。');

    await inputBox.click();
    await inputBox.fill(prompt).catch(async () => {
      await page.keyboard.insertText(prompt);
    });
    await page.waitForTimeout(600);

    const sendBtn = page.locator('button[aria-label*="Send"], button[aria-label*="发送"], button[aria-label*="Submit"]').last();
    if ((await sendBtn.count()) > 0 && (await sendBtn.isEnabled().catch(() => false))) {
      await sendBtn.click();
    } else {
      await page.keyboard.press('Enter');
    }

    console.log('[网页版 Gemini] 提示词已发送，等待生成（约 30~120 秒）...');
    await page.waitForTimeout(15000);

    const startTime = Date.now();
    let lastCodeText = '';
    let stableRounds = 0;

    while (Date.now() - startTime < 240000) {
      await page.waitForTimeout(3000);
      let currentCodeText = '';
      const codeCount = await page.locator('pre code, code').count();
      if (codeCount > 0) {
        currentCodeText = (await page.locator('pre code, code').nth(codeCount - 1).innerText().catch(() => '')).trim();
      }
      if (!currentCodeText) {
        const bodyText = (await page.locator('body').innerText().catch(() => '')).trim();
        if (bodyText.includes(requiredMarker)) currentCodeText = bodyText;
      }
      if (currentCodeText.length > 300 && currentCodeText === lastCodeText) {
        stableRounds += 1;
        if (stableRounds >= 3) break;
      } else {
        lastCodeText = currentCodeText;
        stableRounds = 0;
      }
    }

    const copyBtn = page.locator('button[aria-label*="Copy"], button[aria-label*="复制"]').last();
    if ((await copyBtn.count()) > 0 && (await copyBtn.isVisible().catch(() => false))) {
      await copyBtn.click().catch(() => {});
      await page.waitForTimeout(500);
      const clipText = readClipboardText();
      if (clipText && clipText.includes(requiredMarker)) return clipText;
    }
    if (lastCodeText && lastCodeText.includes(requiredMarker)) return lastCodeText;
    throw new Error('未能从网页版 Gemini 提取到有效 JSON。');
  } finally {
    if (page) await page.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

function extractJsonObject(rawText) {
  let cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  return JSON.parse(cleaned);
}

function buildPrompt({ presetTitle, existingTitles }) {
  const titleInstruction = presetTitle
    ? `Target topic / working title: "${presetTitle}". Optimize this title so core commercial/technical keywords sit at the very beginning.`
    : `Create a high-intent B2B bamboo flooring, strand woven bamboo decking, bamboo plywood, or veneer sourcing topic for international importers visiting ${SITE_DOMAIN}. Place core keywords at the very beginning. Avoid duplicating:\n- ${existingTitles.slice(-25).join('\n- ')}`;

  return `
You are a senior technical content strategist and bamboo building materials specialist writing for ${SITE_DOMAIN}.
Write a comprehensive B2B English blog post of approximately 1,500 words strictly following every rule below:

${titleInstruction}

STRICT RULES:
1. GEO Structure: Conclusion-first answers beneath headings, concrete manufacturing specs (density kg/m3, Janka hardness lbf, moisture %, CARB Phase 2 / EN 717-1 E0/E1, hot-press specs), and at least one Markdown comparison/specification table.
2. Outline Internally Only: Plan silently before writing; NEVER output the outline.
3. Zero Citations: Strictly NO [1], [2], (Source), footnotes, or external URLs.
4. Headings: Use ONLY H2 (##) and concise H3 (###) (under 50 characters). NEVER use H1 (#) or H4 (####) in the body.
5. Banned Words: "ultimate guide", "elevate", "transform", "today's", "in the world of", "in conclusion", "delve", "tapestry", "testament", "game-changer", "navigate", "landscape", "unlock", "seamless", "cutting-edge", "moreover", "furthermore", "additionally". No math formulas.
6. Single 16:9 Cover Image: Provide ONE keyword-rich image filename ending in .jpg (4-8 lowercase hyphenated words, NEVER "news-xx.jpg") and ONE detailed English 16:9 cover image prompt featuring subtle Bothbest / BambooFlooringChina branding. Do NOT embed images in the article body.

CRITICAL OUTPUT RULE:
Output ONLY a single valid JSON code block (\`\`\`json ... \`\`\`) with NO extra text:
{
  "title": "Your Keyword-First Optimized Title",
  "keywords": "primary keyword, secondary keyword, third keyword",
  "description": "145-160 character factual SEO/GEO meta description",
  "summary": "2-sentence factual summary of core findings and technical parameters",
  "imageFilename": "keyword-rich-filename-from-title.jpg",
  "imagePrompt": "Detailed English 16:9 editorial industrial/architectural cover photograph prompt with subtle Bothbest / BambooFlooringChina branding",
  "content": "Full ~1500-word Markdown article body (no YAML frontmatter, no H1, with Markdown tables)"
}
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
      const rawText = await requestGeminiWeb(prompt, '"content"');
      const obj = extractJsonObject(rawText);
      const wordCount = String(obj.content || '').split(/\s+/).filter(Boolean).length;
      if (!obj.title || wordCount < 600) throw new Error(`正文过短（仅 ${wordCount} 词）或缺少 title`);
      if (String(obj.imageFilename || '').includes('keyword-rich-filename-from-title')) throw new Error('检测到模板占位词');
      parsed = obj;
      break;
    } catch (err) {
      console.warn(`[网页版 Gemini] 第 ${attempt} 次失败: ${err.message}`);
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

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const NEWS_DIR = path.join(ROOT_DIR, 'src', 'data', 'news');
const TITLES_JSON_PATH = path.join(ROOT_DIR, 'scripts', 'titles.json');
const OUTPUT_PATH = path.join(ROOT_DIR, 'scripts', 'existing-titles.json');
const LOW_WATERMARK = 15;
const START_ID_FLOOR = 460;

function stripBom(str) {
  return str.replace(/^\uFEFF/, '');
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

function isTaskPending(item) {
  if (!item) return false;
  if (item.published === true) return false;
  if (item.published === false) return true;
  return !item.title || !item.title.trim() || !item.slug || !item.slug.trim();
}

function main() {
  if (!fs.existsSync(NEWS_DIR)) {
    throw new Error(`找不到文章目录: ${NEWS_DIR}`);
  }

  const files = fs.readdirSync(NEWS_DIR).filter((f) => f.toLowerCase().endsWith('.md'));
  const bySlug = new Map();
  const failed = [];
  let maxSlugNum = START_ID_FLOOR;

  for (const file of files) {
    const slug = file.replace(/\.md$/i, '');
    const numMatch = slug.match(/(\d+)$/);
    if (numMatch) maxSlugNum = Math.max(maxSlugNum, Number(numMatch[1]));

    const content = fs.readFileSync(path.join(NEWS_DIR, file), 'utf8');
    const title = extractTitleFromMarkdown(content);
    if (title) {
      bySlug.set(slug, {
        slug,
        finalTitle: title,
        plannedTitle: '',
        published: true,
      });
    } else {
      failed.push(file);
    }
  }

  let unpublishedCount = 0;
  if (fs.existsSync(TITLES_JSON_PATH)) {
    const list = JSON.parse(stripBom(fs.readFileSync(TITLES_JSON_PATH, 'utf8')));
    for (const row of list) {
      const m = String(row.slug || '').match(/(\d+)$/);
      if (m) maxSlugNum = Math.max(maxSlugNum, Number(m[1]));
      if (isTaskPending(row)) unpublishedCount++;

      const rowTitle = String(row.title || row.topicHint || row.topic || '').trim();
      const existing = row.slug ? bySlug.get(row.slug) : null;
      if (existing) {
        if (rowTitle && rowTitle !== existing.finalTitle) {
          existing.plannedTitle = rowTitle;
        }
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
  } else {
    throw new Error(`未找到 titles.json: ${TITLES_JSON_PATH}`);
  }

  const allEntries = Array.from(bySlug.values()).sort((a, b) => {
    const na = Number((a.slug.match(/(\d+)$/) || [0, 0])[1]);
    const nb = Number((b.slug.match(/(\d+)$/) || [0, 0])[1]);
    return na - nb;
  });

  const uniqueTitleSet = new Set();
  for (const e of allEntries) {
    if (e.finalTitle) uniqueTitleSet.add(e.finalTitle);
    if (e.plannedTitle) uniqueTitleSet.add(e.plannedTitle);
  }

  const output = {
    updatedAt: new Date().toISOString(),
    stats: {
      mdFiles: files.length,
      mdExtracted: files.length - failed.length,
      mdFailed: failed.length,
      totalSlugs: allEntries.length,
      uniqueTitlesForDedup: uniqueTitleSet.size,
      unpublishedInQueue: unpublishedCount,
      lowWatermark: LOW_WATERMARK,
      needReplenish: unpublishedCount < LOW_WATERMARK,
      nextSlugNumber: maxSlugNum + 1,
    },
    entries: allEntries,
    dedupTitles: Array.from(uniqueTitleSet),
  };

  fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`, 'utf8');

  console.log('=== 扫描完成 ===');
  console.log(`MD 文件总数: ${output.stats.mdFiles} | 成功提取标题: ${output.stats.mdExtracted} | 失败: ${output.stats.mdFailed}`);
  if (failed.length > 0) console.log('提取失败文件（前10个）:', failed.slice(0, 10));
  console.log(`合并后总篇数(含待发): ${output.stats.totalSlugs} | 去重标题池: ${output.stats.uniqueTitlesForDedup}`);
  console.log(`当前待发布条数: ${unpublishedCount}（阈值 < ${LOW_WATERMARK}，是否需要补货: ${output.stats.needReplenish ? '是' : '否'}）`);
  console.log(`下一个可用 slug: news-detail-${output.stats.nextSlugNumber}`);
  console.log(`已输出至: ${OUTPUT_PATH}`);
}

main();

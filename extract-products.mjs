import fs from 'fs';
import path from 'path';

const PRODUCTS_DIR = './src/data/products';
const OUTPUT_FILE = './products-list.json';

if (!fs.existsSync(PRODUCTS_DIR)) {
  console.error('❌ 未找到目录:', PRODUCTS_DIR);
  process.exit(1);
}

function parseField(fmText, key) {
  const regex = new RegExp(`^${key}:\\s*(.+)$`, 'm');
  const match = fmText.match(regex);
  if (!match) return '';
  const raw = match[1].trim();
  try {
    return JSON.parse(raw);
  } catch {
    return raw.replace(/^['"]|['"]$/g, '');
  }
}

const files = fs.readdirSync(PRODUCTS_DIR).filter((f) => f.endsWith('.md')).sort();
const list = [];
const categoryStats = {};

for (const file of files) {
  const fullPath = path.join(PRODUCTS_DIR, file);
  const content = fs.readFileSync(fullPath, 'utf-8');
  const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fmMatch) continue;

  const fm = fmMatch[1];
  const slug = parseField(fm, 'slug') || path.basename(file, '.md');
  const title = parseField(fm, 'pageTitle') || parseField(fm, 'title') || slug;
  const categoryName = parseField(fm, 'categoryName') || 'Unknown';
  const summary = parseField(fm, 'summary') || parseField(fm, 'description') || '';
  const attributes = parseField(fm, 'attributes');

  categoryStats[categoryName] = (categoryStats[categoryName] || 0) + 1;

  list.push({
    file,
    slug,
    title,
    categoryName,
    attributes: Array.isArray(attributes) ? attributes : [],
    summary: String(summary).slice(0, 180),
    hasPrice: /^price:/m.test(fm),
    hasReviews: /^reviews:/m.test(fm),
  });
}

fs.writeFileSync(OUTPUT_FILE, JSON.stringify(list, null, 2), 'utf-8');

console.log(`✅ 提取完成！共扫描 ${list.length} 个产品，已保存至 ${OUTPUT_FILE}`);
console.log('📊 分类统计:', categoryStats);
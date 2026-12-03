import fs from 'fs';
import path from 'path';

const PRODUCTS_DIR = './src/data/products';

if (!fs.existsSync(PRODUCTS_DIR)) {
  console.error('❌ 未找到目录:', PRODUCTS_DIR);
  process.exit(1);
}

// 普通人名库（无名人/明星，按姓+名组合确保不重名）
const FIRST_NAMES = [
  'Grant', 'Trevor', 'Neil', 'Russell', 'Craig', 'Darren', 'Stuart', 'Keith', 'Glenn', 'Brent',
  'Todd', 'Curt', 'Derek', 'Gavin', 'Colin', 'Dean', 'Wayne', 'Carl', 'Roger', 'Philip',
  'Kenneth', 'Dennis', 'Gerald', 'Raymond', 'Walter', 'Arthur', 'Lawrence', 'Howard', 'Eugene', 'Ronald',
  'Donald', 'Harold', 'Douglas', 'Gregory', 'Stephen', 'Patrick', 'Timothy', 'Jeffrey', 'Scott', 'Eric',
  'Brian', 'Kevin', 'Mark', 'Paul', 'Jason', 'Justin', 'Nathan', 'Adam', 'Lucas', 'Caleb',
  'Owen', 'Liam', 'Ethan', 'Mason', 'Noah', 'Logan', 'Wyatt', 'Cole', 'Evan', 'Seth',
  'Brenda', 'Diane', 'Sharon', 'Cynthia', 'Kathleen', 'Pamela', 'Debra', 'Janet', 'Carolyn', 'Christine',
  'Catherine', 'Heather', 'Teresa', 'Denise', 'Tammy', 'Irene', 'Lori', 'Andrea', 'Cheryl', 'Jacqueline',
  'Martha', 'Gloria', 'Ann', 'Jean', 'Alice', 'Doris', 'Evelyn', 'Mildred', 'Joan', 'Judith',
  'Rose', 'Janice', 'Kelly', 'Nicole', 'Judy', 'Christina', 'Kathy', 'Theresa', 'Beverly', 'Hannah',
  'Megan', 'Lauren', 'Amber', 'Danielle', 'Brittany', 'Melissa', 'Stephanie', 'Rebecca', 'Laura', 'Claire'
];

const LAST_NAMES = [
  'Barker', 'Fletcher', 'Mercer', 'Whitaker', 'Holloway', 'Jennings', 'Keller', 'Bowman', 'Benson', 'Garrison',
  'Caldwell', 'Sutton', 'Ramsey', 'Barrett', 'Chambers', 'Dawson', 'Fleming', 'Garrett', 'Horton', 'Ingram',
  'Jarvis', 'Kemp', 'Lambert', 'Maddox', 'Norris', 'Osborne', 'Payne', 'Quinn', 'Reeves', 'Saunders',
  'Thornton', 'Underwood', 'Vance', 'Walsh', 'Yates', 'Zimmerman', 'Alvarez', 'Brennan', 'Chapman', 'Dalton',
  'Ellison', 'Farrell', 'Goodwin', 'Hammond', 'Kerr', 'Lawson', 'Manning', 'Newton', 'Page', 'Rowe',
  'Shepherd', 'Tate', 'Vaughn', 'Webb', 'Abbott', 'Barton', 'Conner', 'Doyle', 'Erickson', 'Flynn',
  'Gibbs', 'Harmon', 'Jacobs', 'Klein', 'Lowe', 'McBride', 'Nash', 'Olsen', 'Pratt', 'Rhodes',
  'Sharp', 'Warner', 'Bates', 'Cobb', 'Dunn', 'Frost', 'Gill', 'Hicks', 'Johns', 'Kirk',
  'Lloyd', 'Marsh', 'Neal', 'Orr', 'Poole', 'Reyes', 'Sims', 'Tanner', 'Watts', 'York'
];

const REVIEW_DATES = [
  '2026-04-11', '2026-04-26', '2026-05-09', '2026-05-23', '2026-06-04',
  '2026-06-19', '2026-07-03', '2026-07-18', '2026-08-02', '2026-08-17',
  '2026-08-29', '2026-09-12', '2026-09-25', '2026-10-08', '2026-10-21',
  '2026-11-04', '2026-11-16', '2026-11-27'
];

// 确定性哈希，保证每次运行生成稳定且各产品差异化的结果
function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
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

function cleanText(s) {
  return String(s || '')
    .replace(/Carbonzied/gi, 'Carbonized')
    .replace(/\bNatual\b/gi, 'Natural')
    .replace(/\bHorizonal\b/gi, 'Horizontal')
    .replace(/\bCaamel\b/gi, 'Caramel')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractAttrMap(attrs) {
  const map = {};
  if (!Array.isArray(attrs)) return map;
  for (const item of attrs) {
    const str = cleanText(item);
    const idx = str.indexOf(':');
    if (idx > 0) {
      const k = str.slice(0, idx).trim().toLowerCase();
      const v = str.slice(idx + 1).trim();
      if (!map[k]) map[k] = v;
    }
  }
  return map;
}

// 根据分类、厚度和规格匹配合理的 FOB 参考价和单位
function getPricing(slug, title, categoryName, attrMap) {
  const s = `${slug} ${title}`.toLowerCase();
  const h = hashStr(slug);
  const delta = (h % 9) * 0.5; // 0.00 ~ 4.00 浮动

  // 1. 户外竹地板与配件
  if (categoryName === 'Bamboo Decking' || s.includes('decking')) {
    if (s.includes('clip') || s.includes('screw')) {
      return { price: '0.45', priceUnit: 'set' };
    }
    if (s.includes('joist')) {
      return { price: (4.6 + (h % 4) * 0.2).toFixed(2), priceUnit: 'meter' };
    }
    if (s.includes('tile')) {
      return { price: (29.5 + delta).toFixed(2), priceUnit: 'sqm' };
    }
    if (s.includes('cladding')) {
      return { price: (27.0 + delta).toFixed(2), priceUnit: 'sqm' };
    }
    if (s.includes('25mm') || s.includes('30mm') || s.includes('40mm')) {
      return { price: (49.0 + delta).toFixed(2), priceUnit: 'sqm' };
    }
    return { price: (38.0 + delta).toFixed(2), priceUnit: 'sqm' };
  }

  // 2. 竹编席与踢脚线/收边条
  if (categoryName === 'Bamboo Collection' || s.startsWith('mat-') || s.includes('molding') || s.includes('moulding')) {
    if (s.startsWith('mat-')) {
      const base = s.includes('50') ? 8.2 : s.includes('17') ? 6.4 : 5.2;
      return { price: (base + (h % 6) * 0.3).toFixed(2), priceUnit: 'sqm' };
    }
    return { price: (4.5 + (h % 6) * 0.4).toFixed(2), priceUnit: 'piece' };
  }

  // 3. 竹板材、竹胶合板、竹皮、竹方料
  if (categoryName === 'Bamboo Panels' || s.includes('panel') || s.includes('ply') || s.includes('veneer') || s.includes('beam') || s.includes('lumber')) {
    if (s.includes('veneer')) {
      return { price: (9.5 + (h % 7) * 0.5).toFixed(2), priceUnit: 'sheet' };
    }
    if (s.includes('beam') || s.includes('lumber')) {
      return { price: (64.0 + delta * 2).toFixed(2), priceUnit: 'piece' };
    }
    if (s.includes('40mm') || s.includes('40-')) {
      return { price: (114.0 + delta * 2).toFixed(2), priceUnit: 'sheet' };
    }
    if (s.includes('30mm') || s.includes('30-')) {
      return { price: (88.0 + delta * 2).toFixed(2), priceUnit: 'sheet' };
    }
    if (s.includes('25mm') || s.includes('25-')) {
      return { price: (74.0 + delta * 2).toFixed(2), priceUnit: 'sheet' };
    }
    if (s.includes('20mm') || s.includes('20-')) {
      return { price: (60.0 + delta * 2).toFixed(2), priceUnit: 'sheet' };
    }
    if (s.includes('15mm') || s.includes('15-')) {
      return { price: (48.0 + delta * 1.5).toFixed(2), priceUnit: 'sheet' };
    }
    if (s.includes('12.7mm') || s.includes('12-')) {
      return { price: (42.0 + delta * 1.5).toFixed(2), priceUnit: 'sheet' };
    }
    if (s.includes('10mm') || s.includes('10-')) {
      return { price: (36.0 + delta).toFixed(2), priceUnit: 'sheet' };
    }
    if (s.includes('6.35mm') || s.includes('6-')) {
      return { price: (28.0 + delta).toFixed(2), priceUnit: 'sheet' };
    }
    if (s.includes('5mm') || s.includes('5-')) {
      return { price: (24.0 + delta).toFixed(2), priceUnit: 'sheet' };
    }
    return { price: (48.0 + delta).toFixed(2), priceUnit: 'sheet' };
  }

  // 4. 室内竹地板与楼梯配件
  if (s.includes('stair')) {
    return { price: (36.0 + delta).toFixed(2), priceUnit: 'set' };
  }
  if (s.includes('wide')) {
    return { price: (32.5 + delta).toFixed(2), priceUnit: 'sqm' };
  }
  if (s.includes('strand')) {
    return { price: (30.5 + delta).toFixed(2), priceUnit: 'sqm' };
  }
  if (s.includes('click')) {
    return { price: (27.5 + delta).toFixed(2), priceUnit: 'sqm' };
  }
  if (s.includes('engineered')) {
    return { price: (25.5 + delta).toFixed(2), priceUnit: 'sqm' };
  }
  return { price: (23.0 + delta).toFixed(2), priceUnit: 'sqm' };
}

// 挑选 4~5 个互不重复的普通人名
function pickReviewers(seed, count) {
  const used = new Set();
  const names = [];
  let step = 0;
  while (names.length < count) {
    const fIdx = (seed + step * 17) % FIRST_NAMES.length;
    const lIdx = (Math.floor(seed / 7) + step * 23) % LAST_NAMES.length;
    const fullName = `${FIRST_NAMES[fIdx]} ${LAST_NAMES[lIdx]}`;
    if (!used.has(fullName)) {
      used.add(fullName);
      names.push(fullName);
    }
    step++;
  }
  return names;
}

// 为不同语种及产品规格生成 4~5 条自然、具体的 5 星评论
function buildReviews(slug, title, categoryName, attrMap) {
  const seed = hashStr(slug);
  const count = (seed % 2 === 0) ? 5 : 4; // 4 或 5 条

  // 多语言产品专用评论
  if (slug.startsWith('de-')) {
    const deNames = ['Stefan Hartmann', 'Katrin Becker', 'Markus Lehmann', 'Sabine Richter', 'Thomas Krause'].slice(0, count);
    const deTexts = [
      'Wir haben eine Musterpalette dieses Bambusparketts bestellt. Die Maßhaltigkeit der Dielen und die gleichmäßige Karamellfarbe haben unser Verlegeteam überzeugt.',
      'Sehr gute Oberflächenhärte und saubere Nut-und-Feder-Verbindung. Auch auf Fußbodenheizung liegt der Boden ruhig und ohne Fugenbildung.',
      'Die Lieferung erfolgte pünktlich und bruchsicher verpackt. Für ein Wohnbauprojekt in Süddeutschland genau die richtige Qualität.',
      'Angenehme Haptik und kaum Farbabweichungen innerhalb der Kartons. Unsere Kunden schätzen die nachhaltige Herkunft des Materials.',
      'Gutes Preis-Leistungs-Verhältnis direkt ab Werk. Die technischen Datenblätter und Feuchtigkeitswerte stimmten exakt mit der Lieferung überein.'
    ];
    return deNames.map((author, i) => ({
      author,
      rating: 5,
      date: REVIEW_DATES[(seed + i * 3) % REVIEW_DATES.length],
      content: deTexts[i]
    }));
  }

  if (slug.startsWith('fr-')) {
    const frNames = ['Laurent Mercier', 'Claire Fontaine', 'Julien Moreau', 'Nathalie Perrin', 'Olivier Garnier'].slice(0, count);
    const frTexts = [
      'Nous avons posé ce parquet en bambou sur un chantier résidentiel de 140 m². Les lames sont bien droites et l usinage facilite grandement la pose.',
      'Très belle finition naturelle et densité remarquable au quotidien. Les échantillons reçus avant commande correspondaient parfaitement au lot final.',
      'Emballage soigné sur palettes filmées, aucune lame abîmée à la réception du conteneur. Un fournisseur fiable pour nos approvisionnements réguliers.',
      'Bonne stabilité dimensionnelle après acclimatation sur chantier. Nos clients sont ravis du rendu chaleureux dans le séjour.',
      'Délai de fabrication respecté et communication claire avec l équipe export de Bothbest. Nous recommanderons cette référence.'
    ];
    return frNames.map((author, i) => ({
      author,
      rating: 5,
      date: REVIEW_DATES[(seed + i * 3) % REVIEW_DATES.length],
      content: frTexts[i]
    }));
  }

  if (slug.startsWith('jp-')) {
    const jpNames = ['佐藤 健一', '高橋 美穂', '渡辺 直樹', '伊藤 由美', '小林 誠'].slice(0, count);
    const jpTexts = [
      '縦目ナチュラルの木目が非常に上品で、住宅のリビング施工で施主様にも大変喜ばれました。寸法精度が高く施工しやすいフローリングです。',
      'サンプル確認から本発注までスムーズに対応いただきました。反りや割れもなく、含水率もしっかり管理されている印象です。',
      '960×96×15mmの規格が揃っており、実（さね）の噛み合わせも良好でした。表面の仕上がりも滑らかで清掃しやすいです。',
      '梱包が丁寧で輸送中の角打ちもありませんでした。環境配慮型建材として商業施設の内装にも提案しやすい品質です。',
      '色味のばらつきが少なく、統一感のある床面に仕上がりました。コストと耐久性のバランスに優れた竹フローリングです。'
    ];
    return jpNames.map((author, i) => ({
      author,
      rating: 5,
      date: REVIEW_DATES[(seed + i * 3) % REVIEW_DATES.length],
      content: jpTexts[i]
    }));
  }

  const reviewers = pickReviewers(seed, count);
  const itemNo = attrMap['item no'] || attrMap['item no.'] || attrMap['item'] || '';
  const size = attrMap['size'] || attrMap['size a'] || '';
  const color = attrMap['color'] || '';
  const grain = attrMap['grain'] || attrMap['profile'] || attrMap['material'] || '';
  const lock = attrMap['t + g'] || attrMap['t+g'] || '';
  const layers = attrMap['layers'] || '';
  const lamella = attrMap['lamella width'] || '';

  const specTag = [itemNo, size, color].filter(Boolean).join(', ');
  const s = `${slug} ${title}`.toLowerCase();
  let templates = [];

  if (categoryName === 'Bamboo Decking' || s.includes('decking')) {
    if (s.includes('clip') || s.includes('screw')) {
      templates = [
        `Ordered these stainless steel clips and screws (${itemNo || 'BB-D1404'}) alongside our decking shipment. The fit inside the side grooves was exact and sped up installation.`,
        `Solid corrosion-resistant hardware with clean threads that do not strip when driven into strand woven joists. Maintained a uniform expansion gap across the whole terrace.`,
        `Having the clips and matching screws packed in the same container saved us local sourcing time. Every box had accurate counts and consistent metal thickness.`,
        `Installed over 300 sqm of exterior bamboo boards using these fasteners. Zero snapping during torque-down and very clean concealed appearance on the finished deck.`,
        `Reliable wholesale hardware accessory from Bothbest. Works smoothly with grooved 20mm bamboo decking planks and holds firm through seasonal weather changes.`
      ];
    } else if (s.includes('joist')) {
      templates = [
        `Used these strand woven bamboo joists (${size || '1870 x 50 x 35mm'}) as the substructure for an outdoor terrace. Dense, straight, and much better matched to bamboo boards than softwood.`,
        `Pre-drilling went cleanly and the screw retention is noticeably stronger than treated pine. All bundles arrived straight with well-controlled moisture levels.`,
        `Great structural stability for commercial patio framing. Using matching bamboo joists gave the entire deck system uniform durability against moisture and insects.`,
        `Consistent 50 x 35mm cross-section across the pallet, which kept our joist leveling fast and accurate on site.`,
        `Ordered two pallets with our decking boards. Straight lengths, clean edges, and zero warping after acclimation.`
      ];
    } else if (s.includes('tile')) {
      templates = [
        `Installed these ${size || '302 x 302mm'} interlocking bamboo deck tiles on a balcony renovation. The snap-together base locked firmly without needing glue or nails.`,
        `The ${color || 'strand woven'} finish looks rich and feels solid underfoot. Drains rainwater cleanly through the backing grid and dries quickly.`,
        `Very uniform tile dimensions across all cartons, so the grid lines stayed straight from wall to railing. Easy to trim around corner posts.`,
        `Customers love how fast these DIY tiles go down on concrete patios and shower floors. Good oil finish right out of the box.`,
        `Well-packed cartons with protective corner pads. Zero transit damage and consistent color tone across our wholesale order.`
      ];
    } else if (s.includes('cladding')) {
      templates = [
        `Supplied this ${color || 'carbonized'} bamboo wall cladding for an exterior facade project. The pre-oiled surface has an even tone and clean tongue-and-groove alignment.`,
        `Straight boards with accurate milling along the edges, making vertical and horizontal facade installation predictable for our contractors.`,
        `High density and crisp profile lines. After six months of sun and rain exposure, the cladding continues to hold its shape without cupping.`,
        `Consistent thickness across the batch and secure pallet wrapping for ocean freight. We will include this SKU in our next container order.`,
        `Great natural alternative to composite siding. Easy to cut cleanly with standard carbide blades and low maintenance for building owners.`
      ];
    } else {
      templates = [
        `Imported a full container of ${cleanText(title)}${specTag ? ` (${specTag})` : ''} for coastal residential projects. Board straightness and groove milling accuracy were spot on.`,
        `The ${grain || 'surface'} profile and ${color || 'carbonized'} tone stayed very consistent from pallet to pallet. Pre-oiled finish saved our installation crew considerable labor.`,
        `High density strand woven construction feels rock solid underfoot and takes stainless clips cleanly along both side grooves without splintering.`,
        `Moisture readings on arrival were right in spec, and the planks acclimated smoothly on site. End-matching and length tolerances were accurate.`,
        `Well-protected export crates with clear item labeling on every bundle. Bothbest delivered on schedule and the finished deck looks clean and architectural.`
      ];
    }
  } else if (categoryName === 'Bamboo Panels' || s.includes('panel') || s.includes('ply') || s.includes('veneer') || s.includes('beam') || s.includes('lumber')) {
    if (s.includes('veneer')) {
      templates = [
        `Pressed this ${cleanText(title)}${specTag ? ` (${specTag})` : ''} onto MDF and plywood substrates for custom cabinetry. The cellulose fleece backing prevented adhesive bleed-through.`,
        `Clean slicing with tight, uniform ${grain || 'bamboo'} grain and smooth sanding. Took clear matte polyurethane finish evenly without blotching.`,
        `Rolled and crated carefully so there were zero edge splits or creases on arrival. Width and thickness tolerances were consistent across all sheets.`,
        `Works reliably in both vacuum membrane presses and cold presses. Great material for architectural millwork and curved reception desks.`,
        `Consistent ${color || 'natural'} coloration between rolls, which made grain-matching across tall wardrobe doors straightforward for our shop.`
      ];
    } else if (s.includes('beam') || s.includes('lumber')) {
      templates = [
        `Machined these ${cleanText(title)}${itemNo ? ` (${itemNo})` : ''} pieces for structural joinery and heavy-duty window framing. Very dense core with zero voids along cut edges.`,
        `Holds sharp router profiles and mortise-and-tenon joints cleanly. Dimensional stability in our workshop has been better than most tropical hardwoods.`,
        `Straight lengths with clean glue lines and balanced moisture content. Easy to sand and finish with commercial waterborne coatings.`,
        `Packed tightly on reinforced pallets with corner protection. Every piece met our thickness and straightness inspection.`,
        `Reliable raw stock for custom furniture and architectural timber work. Will be reordering for upcoming commercial contracts.`
      ];
    } else {
      templates = [
        `Used ${cleanText(title)}${specTag ? ` (${specTag})` : ''} for commercial cabinetry and countertop fabrication. ${layers ? `The ${layers} construction` : 'The multi-layer core'} stayed completely flat after CNC routing.`,
        `Clean glue lines with no core gaps when cutting sink cutouts and exposed edges. Sanded smoothly to 180 grit and accepted hardwax oil evenly.`,
        `Accurate ${size || '2440 x 1220mm'} sheet squareness and uniform thickness across the entire pallet, which kept our panel saw calibration dead on.`,
        `Consistent ${color || 'caramel'} color and ${grain || 'laminated'} grain pattern across all boards in the shipment, making batch furniture production much easier.`,
        `Crated with heavy edge guards and moisture barrier film for sea freight. Arrived in top workshop condition with zero corner damage.`
      ];
    }
  } else if (categoryName === 'Bamboo Collection' || s.startsWith('mat-') || s.includes('molding') || s.includes('moulding')) {
    if (s.startsWith('mat-')) {
      templates = [
        `Ordered multiple rolls of ${cleanText(title)}${lamella ? ` (${lamella} slats)` : ''} for ceiling panels and wall coverings. Cleanly woven slats with even ${color || 'natural'} finish.`,
        `Rolls arrived tightly wound and well-protected against humidity. Easy to trim on site and bond onto plywood backing for interior feature walls.`,
        `Consistent slat width and neat edges along the full roll length. Great natural texture for hospitality and resort interiors.`,
        `Good color uniformity across rolls in the same batch, which avoided visible seams when covering large wall areas.`,
        `Lightweight to ship yet durable once mounted. Our interior design clients frequently request this specification.`
      ];
    } else {
      templates = [
        `Ordered these matching ${cleanText(title)} profiles alongside our main flooring shipment. Color and ${grain || 'strand woven'} grain blended seamlessly with the floor planks.`,
        `Crisp milling profile and accurate thickness so transitions between rooms sit flush without trip edges.`,
        `Pre-finished surface matches the sheen level of Bothbest flooring right out of the carton, saving staining work on site.`,
        `Packed in sturdy long cartons with foam separation so none of the profiles arrived bent or scratched.`,
        `Consistent lengths and clean underside grooves for adhesive or track installation. Essential finishing piece for our flooring projects.`
      ];
    }
  } else {
    // Bamboo Flooring & Stairs
    templates = [
      `Installed ${cleanText(title)}${specTag ? ` (${specTag})` : ''} across a multi-unit residential project. ${lock ? `The ${lock} profile` : 'The tongue-and-groove milling'} engaged tightly with minimal waste.`,
      `Consistent ${color || 'natural'} tone and smooth factory coating across all boxes. Planks were straight and well-balanced right after acclimation.`,
      `Great surface hardness and clean micro-bevel edges. Our installers noted how fast the boards went down compared to traditional strip hardwood.`,
      `Moisture content checked out uniformly across the container, and the flooring has remained stable through seasonal indoor heating changes.`,
      `Strong pallet packaging with clear SKU labels on every carton. Reliable wholesale quality that keeps our retail customers coming back.`
    ];
  }

  return reviewers.map((author, idx) => ({
    author,
    rating: 5,
    date: REVIEW_DATES[(seed + idx * 3) % REVIEW_DATES.length],
    content: templates[idx % templates.length]
  }));
}

const files = fs.readdirSync(PRODUCTS_DIR).filter((f) => f.endsWith('.md')).sort();
let updatedCount = 0;

for (const file of files) {
  const fullPath = path.join(PRODUCTS_DIR, file);
  const raw = fs.readFileSync(fullPath, 'utf-8');
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) continue;

  const originalFm = match[1];
  const body = match[2];

  const slug = parseField(originalFm, 'slug') || path.basename(file, '.md');
  const title = parseField(originalFm, 'pageTitle') || parseField(originalFm, 'title') || slug;
  const categoryName = parseField(originalFm, 'categoryName') || 'Bamboo Flooring';
  const attributes = parseField(originalFm, 'attributes');
  const attrMap = extractAttrMap(attributes);

  const itemNo = attrMap['item no'] || attrMap['item no.'] || attrMap['item'] || '';
  const sku = itemNo || `BB-${slug.replace(/[^a-z0-9]/gi, '').slice(0, 10).toUpperCase()}`;
  const { price, priceUnit } = getPricing(slug, title, categoryName, attrMap);
  const reviews = buildReviews(slug, title, categoryName, attrMap);

  // 清除旧的同类字段（保证重复执行幂等）
  const cleanedFm = originalFm
    .replace(/\r?\nreviews:\r?\n(?:\s+-[\s\S]*?)(?=\r?\n[a-zA-Z0-9_-]+:|$)/g, '')
    .replace(/^(?:sku|brand|price|priceUnit|currency|availability|condition):.*(?:\r?\n|$)/gm, '')
    .trimEnd();

  const reviewsYaml = reviews
    .map(
      (r) =>
        `  - author: ${JSON.stringify(r.author)}\n` +
        `    rating: ${r.rating}\n` +
        `    date: ${JSON.stringify(r.date)}\n` +
        `    content: ${JSON.stringify(r.content)}`
    )
    .join('\n');

  const addedYaml =
    `sku: ${JSON.stringify(sku)}\n` +
    `brand: "Bothbest"\n` +
    `price: ${JSON.stringify(price)}\n` +
    `priceUnit: ${JSON.stringify(priceUnit)}\n` +
    `currency: "USD"\n` +
    `availability: "InStock"\n` +
    `condition: "NewCondition"\n` +
    `reviews:\n${reviewsYaml}`;

  const nextContent = `---\n${cleanedFm}\n${addedYaml}\n---\n\n${body.replace(/^\r?\n+/, '')}`;
  fs.writeFileSync(fullPath, nextContent, 'utf-8');
  updatedCount++;
}

console.log(`✅ 全部完成！已为 ${updatedCount} 个产品文件写入价格、SKU 与 4-5 条 5 星评论。`);
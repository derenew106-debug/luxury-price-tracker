/**
 * 商品品牌、型號、面盤、年份、配件、包款、顏色、尺寸、材質標準化解析器
 * 目標：
 *  1. 手錶精準區分型號、面盤、年份、配件、使用狀況
 *  2. 精品包精準區分品牌、款式、尺寸、顏色（中/日/英對齊）、皮質、五金、刻印、品相
 *  3. 產生跨店橫向對比用 compare_key
 */

export function normalizeWatchBrand(text) {
  const s = String(text || '').toUpperCase();
  if (/ROLEX|勞力士|ロレックス/.test(s)) return 'ROLEX';
  if (/PATEK\s*PHILIPPE|百達翡麗|百逹翡麗|\bPP\b|パテック/.test(s)) return 'PATEK PHILIPPE';
  if (/AUDEMARS\s*PIGUET|愛彼|\bAP\b|オーデマ/.test(s)) return 'AUDEMARS PIGUET';
  if (/A\.?\s*LANGE|LANGE\s*\.?\s*&\s*\.?\s*S[OÖ]HNE|朗格|蘭格|ランゲ/.test(s)) return 'A. LANGE & SOHNE';
  return null;
}

export function normalizeBagBrand(text) {
  const s = String(text || '').toUpperCase();
  if (/HERM[EÈ]S|愛馬仕|爱马仕|エルメス/.test(s)) return 'HERMES';
  if (/CHANEL|香奈兒|香奈儿|シャネル/.test(s)) return 'CHANEL';
  return null;
}

// ======================= 手錶解析 =======================

const WATCH_SERIES_RULES = [
  // Rolex
  [/SUBMARINER|水鬼|潛航者/i, 'Submariner'],
  [/GMT[\s-]*MASTER|格林威治|百事圈|可樂圈|國米圈|蝙蝠俠|雪碧圈|沙士圈/i, 'GMT-Master II'],
  [/DAYTONA|迪通拿|地通拿|宇宙計型/i, 'Daytona'],
  [/DAY[\s-]*DATE|星期日曆|總統錶/i, 'Day-Date'],
  [/DATEJUST|日誌型|日志型/i, 'Datejust'],
  [/SKY[\s-]*DWELLER|天行者/i, 'Sky-Dweller'],
  [/DEEPSEA|鬼王|深海使者/i, 'Deepsea'],
  [/SEA[\s-]*DWELLER|海使/i, 'Sea-Dweller'],
  [/YACHT[\s-]*MASTER|遊艇名仕|游艇/i, 'Yacht-Master'],
  [/EXPLORER\s*II|探險家\s*二|探二/i, 'Explorer II'],
  [/EXPLORER|探險家|探一/i, 'Explorer'],
  [/OYSTER\s*PERPETUAL|蠔式恆動|蚝式恒动/i, 'Oyster Perpetual'],
  [/AIR[\s-]*KING|空中霸王|空霸/i, 'Air-King'],
  [/MILGAUSS|閃電針|綠玻璃/i, 'Milgauss'],
  [/1908|CELLINI|切利尼/i, '1908 / Cellini'],
  [/LAND[\s-]*DWELLER/i, 'Land-Dweller'],
  // AP（Code 11.59 必須在 Royal Oak 之前，避免標題描述「中層錶殼為皇家橡樹八角形錶身」被誤判）
  [/CODE\s*11\.?59/i, 'Code 11.59'],
  [/ROYAL\s*OAK\s*OFFSHORE|皇家橡樹.*離岸|離岸型|ROO\b/i, 'Royal Oak Offshore'],
  [/ROYAL\s*OAK\s*CONCEPT|皇家橡樹.*概念/i, 'Royal Oak Concept'],
  [/ROYAL\s*OAK|皇家橡樹/i, 'Royal Oak'],
  [/MILLENARY|千禧/i, 'Millenary'],
  [/JULES\s*AUDEMARS/i, 'Jules Audemars'],
  // PP
  [/NAUTILUS|金鷹|鸚鵡螺/i, 'Nautilus'],
  [/AQUANAUT|海底探險家|手雷/i, 'Aquanaut'],
  [/CUBITUS/i, 'Cubitus'],
  [/CALATRAVA|卡拉卓華/i, 'Calatrava'],
  [/TWENTY~?4/i, 'Twenty~4'],
  [/GONDOLO/i, 'Gondolo'],
  [/ELLIPSE/i, 'Golden Ellipse'],
  [/GRAND\s*COMPLICATIONS|超級複雜|萬年曆|三問/i, 'Grand Complications'],
  [/COMPLICATIONS|複雜功能|年曆|世界時間/i, 'Complications'],
  // A. Lange & Söhne
  [/ODYSSEUS|奧德修斯/i, 'Odysseus'],
  [/ZEITWERK|貓頭鷹/i, 'Zeitwerk'],
  [/DATOGRAPH/i, 'Datograph'],
  [/TRIPLE\s*SPLIT/i, 'Triple Split'],
  [/DOUBLE\s*SPLIT/i, 'Double Split'],
  [/TOURBOGRAPH/i, 'Tourbograph'],
  [/RICHARD\s*LANGE|理查朗格/i, 'Richard Lange'],
  [/GRAND\s*LANGE\s*1/i, 'Grand Lange 1'],
  [/LITTLE\s*LANGE\s*1/i, 'Little Lange 1'],
  [/LANGE\s*1\b|朗格\s*1/i, 'Lange 1'],
  [/LANGE\s*31\b/i, 'Lange 31'],
  [/SAXONIA|薩克森/i, 'Saxonia'],
  [/\b1815\b/i, '1815'],
  [/CABARET/i, 'Cabaret'],
];

const DIAL_RULES = [
  [/隕石面|隕石盤|METEORITE/i, '隕石面'],
  [/漸藍|D-BLUE|漸層藍/i, '漸藍面 (D-Blue)'],
  [/冰藍|ICE\s*BLUE/i, '冰藍面'],
  [/蒂芬妮|TIFFANY|松石藍|綠松石|TURQUOISE/i, '松石藍/蒂芬妮面'],
  [/熊貓|PANDA/i, '熊貓面'],
  [/溫布頓|WIMBLEDON|綠羅馬/i, '溫布頓灰面綠羅馬'],
  [/慶典|CELEBRATION|氣泡面|彩色氣泡/i, '慶典氣泡面'],
  [/糖果粉|CANDY\s*PINK|粉紅|粉色|PINK/i, '粉紅面'],
  [/煙燻綠|漸層綠|OLIVE|橄欖綠/i, '煙燻/橄欖綠面'],
  [/薄荷綠|MINT\s*GREEN/i, '薄荷綠面'],
  [/棕櫚葉|PALM/i, '棕櫚葉面'],
  [/坑紋藍|FLUTED.*BLUE/i, '坑紋藍面'],
  [/滿天星|全鑽面|密鑲鑽|PAVE/i, '滿天星鑽面'],
  [/珍珠母貝|貝殼面|MOP|MOTHER\s*OF\s*PEARL/i, '珍珠母貝面'],
  [/鏤空|OPENWORKED|SKELETON/i, '鏤空面'],
  [/巧克力|CHOCOLATE|咖啡面|棕面|棕色/i, '巧克力/棕面'],
  [/香檳金|香檳面|CHAMPAGNE|金面|金色面/i, '香檳/金面'],
  [/茄紫|紫面|紫色|PURPLE|AUBERGINE/i, '紫面'],
  [/珊瑚紅|紅面|酒紅|RED|CHERRY/i, '紅面'],
  [/黃面|黃色面|YELLOW/i, '黃面'],
  [/銀白|銀面|銀色面|SILVER/i, '銀白面'],
  [/白面|白色面|白色錶面|WHITE\s*DIAL|象牙白|蛋白石白/i, '白面'],
  [/綠面|綠色面|綠色錶面|GREEN\s*DIAL/i, '綠面'],
  [/灰面|灰色面|板岩灰|銠灰|煙燻灰|SLATE|RHODIUM|GREY|GRAY/i, '灰面'],
  [/藍面|藍色面|藍色錶面|深藍|湛藍|海藍|亮藍|BLUE\s*DIAL/i, '藍面'],
  [/黑面|黑色面|黑色錶面|亮黑|墨黑|BLACK\s*DIAL/i, '黑面'],
  [/三文魚|鮭魚面|SALMON/i, '鮭魚面'],
];

export function extractWatchModel(brand, text) {
  const s = String(text || '').replace(/\s+/g, ' ');
  let modelRef = null;
  let modelBase = null;

  if (brand === 'AUDEMARS PIGUET') {
    // 例：15510ST.OO.1320ST.10, 26240OR.OO.D315CR.01, 15550ST, 26420SO, 26715ST
    const full = s.match(/\b(\d{5}[A-Z]{2}(?:\.[A-Z0-9]{2,6}){1,3})\b/i);
    if (full) {
      modelRef = full[1].toUpperCase();
      modelBase = modelRef.split('.')[0];
    } else {
      const short = s.match(/\b(\d{5}[A-Z]{2}(?:-\d{2,4})?)\b/i);
      if (short) {
        modelRef = short[1].toUpperCase();
        modelBase = modelRef.split('-')[0];
      }
    }
  } else if (brand === 'PATEK PHILIPPE') {
    // 例：5711/1A-010, 5712/1A-001, 7118/1A-001, 5167A-001, 5396G-011, 5270P-014, 5990/1A
    const full = s.match(/\b(\d{4}(?:\/\d{1,3})?[A-Z]{0,2}(?:-\d{3})?)\b/i);
    // 過濾掉單純年份如 2024, 2025, 1998 或 40mm
    const allMatches = [...s.matchAll(/\b(\d{4}(?:\/\d{1,3}[A-Z]{0,2}|[A-Z]{1,2})(?:-\d{3})?)\b/gi)];
    if (allMatches.length) {
      modelRef = allMatches[0][1].toUpperCase();
      modelBase = modelRef.replace(/-\d{3}$/, '');
    } else if (full && !/^(19|20)\d{2}$/.test(full[1])) {
      modelRef = full[1].toUpperCase();
      modelBase = modelRef.replace(/-\d{3}$/, '');
    }
  } else if (brand === 'ROLEX') {
    // 例：126610LN, 126718GRNR-0001, 124200-0009, 116505G, 16610LV, 5513, 1601, 326934, 228239, M126610LN-0001
    const m = s.match(/\bM?(\d{4,6}[A-Z]{0,5}(?:-\d{4})?)\b/gi);
    if (m) {
      const candidate = m
        .map((x) => x.replace(/^M(?=\d{5,6})/i, '').toUpperCase())
        .find((x) => {
          // 排除年份 (1950-2030)、純機芯 3235/3135/4130/3285/3255/9001/9002、價格片段、防水 100M/300M
          if (/^(19|20)\d{2}$/.test(x)) return false;
          if (/^(3135|3235|3255|3285|3230|4130|4131|9001|9002|2236|2232|3186|3187)$/.test(x)) return false;
          if (/^\d{2,4}M$/i.test(x)) return false;
          if (/^\d{4}$/.test(x) && !/^(16\d\d|18\d\d|55\d\d|62\d\d|65\d\d|10\d\d|14\d\d|15\d\d|17\d\d|50\d\d)$/.test(x)) return false;
          // 勞力士現代型號多為 5-6 位數字開頭
          return /^(1\d{4,5}|2\d{4,5}|3\d{4,5}|5\d{3,4}|6\d{3,4}|7\d{4}|8\d{4})/.test(x);
        });
      if (candidate) {
        modelRef = candidate;
        modelBase = candidate.replace(/-\d{4}$/, '');
      }
    }
  } else if (brand === 'A. LANGE & SOHNE') {
    // 例：139.032, 148.038, 142.031, 363.179, 405.035, 191.032, 101.021, 139.032F, LS1394AA
    const dotted = s.match(/\b(\d{3}\.\d{3}[A-Z]?)\b/i);
    if (dotted) {
      modelRef = dotted[1].toUpperCase();
      modelBase = modelRef.replace(/[A-Z]$/, '');
    } else {
      const ls = s.match(/\b(LS(?:LS)?\d{3,4}[A-Z]{2})\b/i);
      if (ls) {
        modelRef = ls[1].toUpperCase();
        modelBase = modelRef;
      }
    }
  }

  return { modelRef, modelBase };
}

export function extractWatchDial(text) {
  const s = String(text || '');
  const parts = [];
  for (const [re, label] of DIAL_RULES) {
    if (re.test(s)) {
      parts.push(label);
      if (parts.length >= 2) break;
    }
  }
  // 若有「鑲鑽時標 / 鑽標 / 羅馬時標 / 條釘」且主面盤還沒包含鑽字，可補充細節
  if (/鑽石時標|鑽標|十鑽|八鑽|鑲鑽|包鑽/i.test(s) && !parts.some((p) => p.includes('鑽'))) {
    parts.push('鑽標');
  } else if (/羅馬/i.test(s) && !parts.some((p) => p.includes('羅馬'))) {
    parts.push('羅馬');
  }
  return parts.length ? parts.join('·') : null;
}

export function extractWatchYear(text) {
  const maxYear = new Date().getFullYear();
  // 先排除「延長保固至2028年 / 保固至2027/11月」等未來保固到期日，避免誤當出廠年份
  const s = String(text || '').replace(/(?:延長)?保固(?:期)?(?:至|到)\s*20\d{2}(?:[年.\/]\d{1,2}月?)?/g, ' ');
  const isValid = (y) => {
    const n = Number(y);
    return n >= 1950 && n <= maxYear;
  };
  const m1 = s.match(/(20[0-2]\d|19[5-9]\d)\s*[年.\/]\s*(?:(\d{1,2})\s*月?)?\s*(?:保卡|保單|新式保卡|舊式保卡|購買|出廠|二手|全新)?/);
  if (m1 && isValid(m1[1])) {
    const fullCtx = s.match(/(?:保卡|保單|年份|出廠|二手|全新|西元)?\s*(20[0-2]\d|19[5-9]\d)(?:\.(\d{1,2}))?\s*(?:年|保卡|保單|二手|全新)?/);
    if (fullCtx && isValid(fullCtx[1])) {
      return fullCtx[2] ? `${fullCtx[1]}.${fullCtx[2]}` : fullCtx[1];
    }
    return m1[1];
  }
  const matches = s.match(/\b(20[0-2]\d|19[6-9]\d)\b/g) || [];
  const valid = matches.find(isValid);
  return valid || null;
}

export function extractWatchCondition(text) {
  const s = String(text || '');
  const mNew = s.match(/全新(?:未配戴|未使用|品)?|未使用(?:品|保存品)?|全新品/);
  if (mNew) return mNew[0];
  const mPct = s.match(/[89]\s*成\s*[0-9半]?\s*新|9[0-9]%\s*新|如新|近全新|極新|A\+美品|A美品|美品/);
  if (mPct) return mPct[0].replace(/\s+/g, '');
  if (/已貼膜/.test(s)) return '二手（已貼膜）';
  if (/二手|中古/.test(s)) return '二手';
  return null;
}

export function extractWatchAccessories(text) {
  const s = String(text || '');
  const tags = [];
  if (/原廠盒單|盒單齊全|全套|大全套|full\s*set/i.test(s)) tags.push('原廠盒單齊全');
  else {
    if (/原廠盒|附盒|盒子[:：\s]*有/.test(s)) tags.push('附原廠盒');
    if (/保卡|保單|證書|保證書|保單[:：\s]*有/.test(s)) tags.push('附保卡/保單');
  }
  if (/單錶|單表|無盒單|無保卡/.test(s)) tags.push('單錶/無盒單');
  if (/貼膜/.test(s)) tags.push('已貼膜');
  if (/多附|附.*錶帶|膠帶/.test(s)) tags.push('附額外錶帶');
  return tags.length ? [...new Set(tags)].join('、') : null;
}

export function extractWatchCaseSize(text) {
  const m = String(text || '').match(/\b(2[4-9]|3[0-9]|4[0-6](?:\.\d)?)\s*mm\b/i);
  return m ? `${m[1]}mm` : null;
}

export function extractWatchMaterial(text) {
  const s = String(text || '');
  if (/鉑金|950鉑|PLATINUM|PT950/i.test(s)) return '鉑金';
  if (/半金|金鋼|鋼金|ROLESOR/i.test(s)) return '半金';
  if (/玫瑰金|永恒玫瑰金|永恆玫瑰金|ROSE\s*GOLD|EVEROSE/i.test(s)) return '玫瑰金';
  if (/白金|白K金|WHITE\s*GOLD/i.test(s)) return '18K白金';
  if (/18K黃金|全金|黃金|YELLOW\s*GOLD/i.test(s)) return '18K黃金';
  if (/陶瓷|CERAMIC/i.test(s)) return '陶瓷';
  if (/鈦金屬|鈦|TITANIUM/i.test(s)) return '鈦金屬';
  if (/不鏽鋼|不銹鋼|精鋼|904L|STEEL|鋼帶|鋼殼/i.test(s)) return '不鏽鋼';
  return null;
}

export function parseWatchMetadata(brand, title, specsText = '') {
  const combined = `${title || ''} ${specsText || ''}`;
  const resolvedBrand = brand || normalizeWatchBrand(combined) || 'UNKNOWN';
  const { modelRef, modelBase } = extractWatchModel(resolvedBrand, combined);

  let series = null;
  for (const [re, name] of WATCH_SERIES_RULES) {
    if (re.test(combined)) {
      series = name;
      break;
    }
  }

  const dial = extractWatchDial(combined);
  const watchYear = extractWatchYear(combined);
  const condition = extractWatchCondition(combined);
  const accessories = extractWatchAccessories(combined);
  const caseSize = extractWatchCaseSize(combined);
  const material = extractWatchMaterial(combined);
  const compareKey = modelBase ? `${resolvedBrand}|${modelBase}` : `${resolvedBrand}|${series || 'OTHER'}`;

  return {
    brand: resolvedBrand,
    model_ref: modelRef,
    model_base: modelBase,
    series,
    dial,
    watch_year: watchYear,
    case_size: caseSize,
    material,
    condition,
    accessories,
    compare_key: compareKey,
  };
}

/**
 * 嚴格排除非整隻手錶的配件／改裝零件（鑽框、鑽圈改裝件、錶耳、錶節、錶盒、上鍊盒、單售錶帶／錶扣／面盤）
 */
export function isNonWatchItem(title, specsText = '', priceTwd = null) {
  const t = String(title || '').trim();
  const s = `${t} ${specsText || ''}`;

  // 1. 專用改裝鑽框／鑽圈／錶耳／外圈／套件（例：「5712G 專用 升級5724G 精鑲梯鑽鑽框 精鑲梯鑽錶耳」）
  if (/專用\s*.*(?:鑽框|鑽圈|錶框|錶圈|外圈|錶耳|錶帶|錶扣|面盤|字面|套件|零件)|(?:鑽框|鑽圈|錶框|錶圈|外圈|錶耳)\s*.*專用/i.test(t)) {
    return true;
  }
  if (/升級\s*\d{4,6}[A-Z]{0,3}.*(?:鑽框|鑽圈|錶框|錶圈|錶耳|套件)/i.test(t)) {
    return true;
  }
  if (/單售\s*.*(?:鑽框|鑽圈|錶框|錶圈|外圈|錶耳|錶帶|錶扣|錶節|錶盒|面盤|字面|指針)/i.test(t)) {
    return true;
  }
  // 2. 明確錶節、錶盒、收納盒、上鍊盒、搖錶器、單獨配件、配飾袖扣
  if (/微雕錶節|單賣錶節|原廠錶節|錶節$|手錶收藏盒|隨身攜帶錶盒|便攜錶盒|旅行單?錶盒|收納錶盒|自動上鍊盒|搖錶器|袖扣|領帶夾|配飾系列|ACCESSORIES|CUFFLINKS/i.test(t)) {
    return true;
  }
  // 3. 標題主體開頭即為零件／配件名詞
  if (/^(?:ROLEX|勞力士|PP|百達翡麗|PATEK\s*PHILIPPE|AP|愛彼|AUDEMARS\s*PIGUET|A\.?\s*LANGE(?:\s*&\s*S[OÖ]HNE)?|朗格|原廠|全新|二手|\s)*(?:錶節|錶盒|收藏盒|便攜錶盒|旅行錶盒|錶帶|皮帶|膠帶|鋼帶|錶扣|摺疊扣|針扣|鑽框|鑽圈|錶圈|外圈|面盤|字面|指針|龍頭|錶冠)/i.test(t)) {
    return true;
  }
  // 4. 規格明確寫「適用於 ... 套件」或極低價 (<25,000 TWD) 的非整錶配件
  if (/適用於.*(?:錶款套件|改裝套件)/i.test(s)) {
    return true;
  }
  if (priceTwd != null && priceTwd > 0 && priceTwd < 25000) {
    return true;
  }
  return false;
}

// ======================= 精品包解析 =======================

const HERMES_BAG_MODELS = [
  [/MINI\s*KELLY\s*(?:II|2|二代)|ミニケリー\s*(?:2|II)?/i, 'Mini Kelly II'],
  [/KELLY\s*POCHETTE|ケリー\s*ポシェット|ポシェット\s*ケリー/i, 'Kelly Pochette'],
  [/KELLY\s*CUT|ケリー\s*カット/i, 'Kelly Cut'],
  [/KELLY\s*DANSE|ケリー\s*ダンス/i, 'Kelly Danse'],
  [/KELLY\s*TO\s*GO|ケリー\s*トゥーゴー/i, 'Kelly To Go'],
  [/KELLY\s*ADO|ケリー\s*アド/i, 'Kelly Ado'],
  [/KELLY\s*ELAN|ケリー\s*エラン/i, 'Kelly Elan'],
  [/KELLY\s*DEPECHES|ケリー\s*デペッシュ/i, 'Kelly Depeches'],
  [/KELLY|凱莉|凯莉|ケリー/i, 'Kelly'],
  [/BIRKIN\s*POCHETTE|ポシェット\s*バーキン/i, 'Birkin Pochette'],
  [/BIRKIN\s*CARGO|バーキン\s*カーゴ/i, 'Birkin Cargo'],
  [/BIRKIN\s*SELLIER|外縫柏金/i, 'Birkin Sellier'],
  [/BIRKIN|柏金|バーキン/i, 'Birkin'],
  [/CONSTANCE\s*TO\s*GO|コンスタンス\s*トゥーゴー/i, 'Constance To Go'],
  [/CONSTANCE\s*ELAN|コンスタンス\s*エラン/i, 'Constance Elan'],
  [/CONSTANCE|康康|康斯坦|コンスタンス/i, 'Constance'],
  [/PICOTIN|菜籃子|ピコタン/i, 'Picotin'],
  [/MINI\s*LINDY|ミニリンディ/i, 'Mini Lindy'],
  [/LINDY|琳迪|リンディ/i, 'Lindy'],
  [/MINI\s*EVELYNE|エヴリン\s*(?:TPM|16|ミニ)/i, 'Mini Evelyne'],
  [/EVELYNE|エヴリン|エブリン|伊芙琳/i, 'Evelyne'],
  [/NEO\s*GARDEN|ネオガーデン|GARDEN\s*PARTY|花園派對|花園包|ガーデンパーティ/i, 'Garden Party'],
  [/BOLIDE\s*1923|ボリード1923/i, 'Bolide 1923'],
  [/BOLIDE|保齡球|ボリード/i, 'Bolide'],
  [/HALZAN|アルザン/i, 'Halzan'],
  [/HERBAG|エールバッグ/i, 'Herbag'],
  [/ROULIS|豬鼻|ルリ/i, 'Roulis'],
  [/24\/24|24\s*24|ヴァンキャトル/i, '24/24'],
  [/GETA|ゲタ/i, 'Geta'],
  [/IN[\s-]*THE[\s-]*LOOP|インザループ/i, 'In-the-Loop'],
  [/JYPSIERE|ジプシエール/i, 'Jypsiere'],
  [/DELLA\s*CAVALLERIA|デッラカヴァッレリア/i, 'Della Cavalleria'],
  [/BRIDE[\s-]*A[\s-]*BRAC|ブリッドアブラック/i, 'Bride-a-Brac'],
  [/VERROU|ヴェルー/i, 'Verrou'],
  [/VICTORIA|ヴィクトリア/i, 'Victoria'],
  [/HAC\s*A\s*DOS|アッカド/i, 'Hac a Dos'],
  [/VIDEPOCHES|ヴィドポッシュ/i, 'Videpoches'],
  [/CABAS|カバ|FOURRE\s*TOUT|フールトゥ/i, 'Tote / Cabas'],
];

const CHANEL_BAG_MODELS = [
  [/WALLET\s*ON\s*CHAIN|\bWOC\b|チェーンウォレット|鏈帶錢包|鍊帶發財包|發財包/i, 'WOC'],
  [/BOY\s*CHANEL|ボーイシャネル|BOY\s*2[058]/i, 'Boy Chanel'],
  [/CHANEL\s*22|シャネル\s*22|\b22\s*(?:BAG|ミニ|迷你|小號|中號|大號|垃圾袋)/i, 'Chanel 22'],
  [/CHANEL\s*19|シャネル\s*19|\b19\s*(?:口蓋|翻蓋|FLAP|包)/i, 'Chanel 19'],
  [/CHANEL\s*25|シャネル\s*25/i, 'Chanel 25'],
  [/2\.55|REISSUE|復刻/i, '2.55 Reissue'],
  [/COCO\s*HANDLE|ココハンドル/i, 'Coco Handle'],
  [/GABRIELLE|ガブリエル|流浪包/i, 'Gabrielle'],
  [/VANITY|ヴァニティ|化妝包|盒子包/i, 'Vanity Case'],
  [/TRENDY\s*CC|トレンディ/i, 'Trendy CC'],
  [/BUSINESS\s*AFFINITY/i, 'Business Affinity'],
  [/DEAUVILLE|ドーヴィル/i, 'Deauville'],
  [/KELLY|ケリー/i, 'Chanel Kelly'],
  [/MINI\s*(?:FLAP|翻蓋|口蓋|方胖|マトラッセ)|方胖子|A35200|A69900/i, 'Mini Flap'],
  [/CLASSIC\s*FLAP|TIMELESS\s*CLASSIC|\bCF\s*\d{2}|\bCOCO\s*2[035]|マトラッセ.*(?:チェーン|ショルダー|フラップ)|經典.*(?:口蓋|翻蓋)|A01112|A01113|A58600|A58601/i, 'Classic Flap'],
  [/BACKPACK|リュック|バックパック|後背包|雙肩/i, 'Backpack'],
  [/BUCKET|巾着|水桶包/i, 'Bucket Bag'],
  [/CAMERA|カメラバッグ|相機包/i, 'Camera Bag'],
  [/HOBO|ホーボー/i, 'Hobo'],
  [/BOWLING|ボーリング|保齡球/i, 'Bowling Bag'],
  [/TOTE|トート|托特|GST|購物包/i, 'Tote'],
  [/CLUTCH|クラッチ|手拿包/i, 'Clutch'],
  [/TOP\s*HANDLE|トップハンドル|手提/i, 'Top Handle'],
  [/マトラッセ|菱格紋|FLAP|口蓋包|翻蓋包/i, 'Matelasse / Flap'],
];

const COLOR_NORM_RULES = [
  // 愛馬仕核心熱門專色（優先精準拆出，避免柏金/凱莉不同專色混在一起）
  [/大象灰|ETOUPE|エトゥープ|エトープ|\b18\s*(?:大象灰|ETOUPE)/i, '大象灰 (Etoupe)'],
  [/^金色\s*\(Gold\)$|金色(?!扣|五金|金具)|香檳金|ドレ|DORE/i, '金色 (Gold)'],
  [/金棕|\b37\s*(?:金棕|GOLD)|GOLD(?!\s*(?:HARDWARE|HW|扣|金具|扣件))|ゴールド(?!金具|系|ハードウェア)/i, '金棕 (Gold)'],
  [/奶昔白|NATA|ナタ|\bI2\b/i, '奶昔白 (Nata)'],
  [/奶油白|粉筆白|CRAIE|クレ|\b10\s*(?:奶油白|CRAIE)/i, '奶油白 (Craie)'],
  [/冰川白|水泥白|BETON|ベトン|\b8L\b/i, '冰川白 (Beton)'],
  [/錫器灰|ETAIN|エタン|\b8F\b/i, '錫器灰 (Etain)'],
  [/珍珠灰|GRIS\s*PERLE|グリペール|\b80\s*(?:珍珠灰|GRIS)/i, '珍珠灰 (Gris Perle)'],
  [/霧霾灰|石磨灰|GRIS\s*MEYER|グリメイヤー|グリミスティ|グリパンタン|グリネヴェ|\b0L\b/i, '霧霾灰 (Gris Meyer/Misty)'],
  [/石板灰|ARDOISE|アルドワーズ|石墨灰|GRAPHITE|グラファイト/i, '石板/石墨灰'],
  [/大象白|雪白|GRIS\s*PALE|GRIS\s*NEVE|グリペール|ニューホワイト|MUSHROOM|蘑菇白/i, '淺灰白 (Gris Pale/Neve)'],
  [/風衣灰|TRENCH|トレンチ|\bS2\b/i, '風衣灰 (Trench)'],
  [/奶茶|餅乾|CHAI|チャイ|BISCUIT|ビスキュイ|芝麻|SESAME|セサミ|クラフト|フォーブ|フォーヴ/i, '奶茶/餅乾 (Chai/Biscuit)'],
  [/櫻花粉|ROSE\s*SAKURA|ローズサクラ|\b3Q\b/i, '櫻花粉 (Rose Sakura)'],
  [/玫瑰粉|杜鵑粉|ROSE\s*AZALEE|ROSE\s*CONFETTI|ROSE\s*EXTREME|ROSE\s*POURPRE|ROSE\s*TYRIEN|ROSE\s*TEXAS|德克薩斯粉|ローズ|粉色|粉紅|ROSE|PINK|ピンク/i, '粉色系 (Rose)'],
  [/愛馬仕紅|ROUGE\s*H|ルージュアッシュ|ルージュH/i, '愛馬仕紅 (Rouge H)'],
  [/卡薩克紅|中國紅|正紅|ルージュ|紅色|酒紅|棗紅|ROUGE|RED|レッド|BORDEAUX|ボルドー/i, '紅色系 (Rouge)'],
  [/愛馬仕橘|橘色|橙色|ORANGE|オレンジ|アプリコット|ポティロン|タンジェリン|TANGERINE/i, '橘色系 (Orange)'],
  [/午夜藍|BLEU\s*NUIT|ブルーニュイ|キャバン|CABAN|\b2Z\b/i, '午夜藍 (Bleu Nuit/Caban)'],
  [/牛仔藍|BLEU\s*JEAN|ブルージーン/i, '牛仔藍 (Bleu Jean)'],
  [/普魯士藍|深海藍|海軍藍|群青藍|寶石藍|天藍|水藍|ブルー|藍色|BLEU|BLUE|NAVY|ネイビー/i, '藍色系 (Bleu)'],
  [/氣泡綠|VERT\s*FIZZ|ヴェール|酪梨綠|鼠尾草|柏樹綠|竹子綠|祖母綠|軍綠|綠色|VERT|GREEN|グリーン|SAUGE|セージ|グラニー|GRANNY|バンブー|BAMBOO/i, '綠色系 (Vert)'],
  [/小雞黃|檸檬黃|芒果黃|ジョーヌ|黃色|JAUNE|YELLOW|イエロー|LIME|ライム|パイユ|PAILLE|リモンチェッロ|LIMONCELLO|カナリ|CANARI/i, '黃色系 (Jaune)'],
  [/薰衣草|淡紫|モーヴ|紫色|MAUVE|PURPLE|VIOLET|パープル|アネモネ|カシス/i, '紫色系 (Mauve/Violet)'],
  [/巧克力|黑檀|福寶|深棕|棕色|咖啡|褐|マロン|CHOCOLAT|ショコラ|EBENE|エベンヌ|エベーヌ|FAUVE|MARRON|BROWN|ブラウン|NOISETTE|ノワゼット|カフェ/i, '棕色系 (Brown)'],
  [/黑色|純黑|NOIR|BLACK|ブラック|ノワール|\b89\s*(?:黑色|NOIR)/i, '黑色 (Noir)'],
  [/米白|象牙白|IVORY|アイボリー|白色|純白|ブラン|BLANC|WHITE|ホワイト|ヴァニーユ|VANILLE/i, '白色系 (White)'],
  [/灰色|グリ|GRIS|GRAY|GREY|グレー|プシエール|POUSSIERE/i, '灰色系 (Gris)'],
  [/米色|卡其|駝色|BEIGE|ベージュ|カーキ|CAMEL|キャメル|デュンヌ|DUNE/i, '米色系 (Beige)'],
  [/銀色|SILVER|シルバー|アルジャン|ARGENT/i, '銀色 (Silver)'],
];

const LEATHER_RULES = [
  // 珍稀皮革（優先判定，避免鱷魚/鴕鳥/蜥蜴拼牛皮時被誤歸為小牛皮）
  [/CROCODILE|ALLIGATOR|クロコ|アリゲーター|ニロティカス|ポロサス|鱷魚皮|短吻鱷|尼羅鱷|灣鱷/i, '鱷魚皮'],
  [/OSTRICH|オーストリッチ|鴕鳥皮/i, '鴕鳥皮'],
  [/LIZARD|リザード|蜥蜴皮/i, '蜥蜴皮'],
  // 愛馬仕核心經典皮種
  [/TOGO|トゴ/i, 'Togo'],
  [/EPSOM|エプソン/i, 'Epsom'],
  [/CLEMENCE|トリヨンクレマンス|クレマンス/i, 'Clemence'],
  [/SWIFT|スイフト/i, 'Swift'],
  [/CHEVRE|シェーブル|シェブル|シャムキラ|シャムキライト|コロマンデル|山羊皮/i, 'Chevre 山羊皮'],
  [/BOX\s*CALF|ボックスカーフ|BOX皮/i, 'Box Calf'],
  [/EVERCOLOR|エヴァーカラー|エバーカラー/i, 'Evercolor'],
  [/EVERGRAIN|エヴァーグレイン|エバーグレイン/i, 'Evergrain'],
  [/EVERCALF|エヴァーカーフ|エバーカーフ|エヴァカーフ/i, 'Evercalf'],
  [/NEGONDA|ネゴンダ/i, 'Negonda'],
  [/BARENIA|バレニア|福寶馬鞍皮/i, 'Barenia'],
  [/COURCHEVEL|クシュベル/i, 'Courchevel'],
  [/ARDENNES|アルデンヌ/i, 'Ardennes'],
  [/MADAME|マダム/i, 'Madame'],
  [/COUNTRY|カントリー/i, 'Country'],
  [/FJORD|フィヨルド/i, 'Fjord'],
  [/GULLIVER|ガリバー/i, 'Gulliver'],
  [/TADELAKT|タデラクト|ダテラクト/i, 'Tadelakt'],
  [/MAURICE|トリヨンモーリス|モーリス/i, 'Maurice'],
  [/NOVILLO|トリヨンノヴィーヨ|トリヨンノビーヨ|ノヴィーヨ/i, 'Novillo'],
  [/CHAMONIX|シャモニー/i, 'Chamonix'],
  [/BUTLER|バトラー/i, 'Butler'],
  [/VIBRATO|ヴィブラート|ヴィヴラート/i, 'Vibrato'],
  [/DALMATIAN|ダルメシアン/i, 'Dalmatian'],
  // 香奈兒與通用皮種
  [/CAVIAR|キャビアスキン|グレインドカーフ|荔枝紋|顆粒小牛皮/i, 'Caviar 荔枝牛皮'],
  [/LAMBSKIN|ラムスキン|アニョーミロ|(?:^|\s)ラム(?:\s|$)|小羊皮|羊皮|羊革/i, 'Lambskin 羊皮'],
  [/PATENT|パテント|エナメル|漆皮/i, '漆皮 (Patent)'],
  [/DOBLIS|ドブリス|SUEDE|スエード|スウェード|麂皮/i, '麂皮 (Suede/Doblis)'],
  // 帆布與織物（放在愛馬仕主要皮革之後，但優先於泛稱小牛皮，讓 Toile+Vache 歸入帆布拼皮）
  [/TWEED|ツイード|斜紋軟呢|毛呢/i, '斜紋軟呢'],
  [/FELT|フェルト|毛氈/i, '毛氈 (Felt)'],
  [/DENIM|デニム|牛仔/i, '牛仔布'],
  [/CANVAS|キャンバス|帆布|TOILE|トワル|ファブリック|コットン|セルロース/i, '帆布'],
  [/SILK|シルク|絲綢/i, '絲綢'],
  // 泛稱牛皮／其他小牛皮
  [/CALFSKIN|カーフスキン|カーフ|ヴァッシュ|ブッフル|ヴォリュプト|ヴォーグレネ|ヴィランドリー|ジョナサン|シッキム|ソンブレロ|トロイカ|デルマ|シェリ|リセ|リエージュ|タウリヨン|TAURILLON|牛皮|小牛皮|牛革/i, '小牛皮'],
  [/エキゾチックレザー/i, '珍稀皮革'],
];

export function normalizeBagLeather(text, fallbackRaw = null) {
  const s = String(text || '');
  for (const [re, name] of LEATHER_RULES) {
    if (re.test(s)) return name;
  }
  if (fallbackRaw) {
    const raw = String(fallbackRaw).trim();
    if (!raw || /^(?:レザー|その他|925|シルバー925|SV925)/i.test(raw) || raw.length > 24) {
      return /レザー|革|皮革/i.test(raw) ? '其他皮革' : null;
    }
    return raw;
  }
  return null;
}

export const HERMES_MODERN_STAMP_YEAR = {
  T: 2015, X: 2016, A: 2017, C: 2018, D: 2019, Y: 2020,
  Z: 2021, U: 2022, B: 2023, W: 2024, K: 2025, G: 2026,
};

// 香奈兒雷標 8 碼前兩碼 / 7 碼首碼對應出廠代表年份（業內通用對照表）
const CHANEL_SERIAL_PREFIX_YEAR = {
  31: '2021', 30: '2020', 29: '2020', 28: '2019', 27: '2019',
  26: '2018', 25: '2018', 24: '2017', 23: '2017', 22: '2016',
  21: '2015', 20: '2014', 19: '2014', 18: '2013', 17: '2012',
  16: '2012', 15: '2011', 14: '2010', 13: '2009', 12: '2008',
  11: '2007', 10: '2005',
};
const CHANEL_7DIGIT_YEAR = {
  9: '2004', 8: '2003', 7: '2002', 6: '2000',
  5: '1998', 4: '1996', 3: '1994', 2: '1992', 1: '1990',
};

/**
 * 依精品包品牌、刻印/序號、標題規格精準推算年份（供查詢篩選用）
 * - Hermès：回傳西元 4 碼字串（如 '2026'、'2025'、'2014'、'1996'）
 * - Chanel：晶片／隨機碼回傳 '2021+ (晶片款)'；雷標序號回傳西元 4 碼字串（如 '2021'、'2020'）
 */
export function extractBagYear(brand, stamp, text = '') {
  const s = String(stamp || '').trim();
  const maxYear = new Date().getFullYear() + 1;
  const isValidYear = (y) => {
    const n = Number(y);
    return n >= 1970 && n <= maxYear;
  };

  if (brand === 'HERMES') {
    if (s && s !== '-' && !/不鮮明|不明|^S$/i.test(s)) {
      // 1. 明確含製造年份（如 K刻印（2025年製造）、G刻印（2026年頃製造）、□L刻印（2008年製造））
      const mExplicit = s.match(/((?:19|20)\d{2})\s*年/);
      if (mExplicit && isValidYear(mExplicit[1])) return mExplicit[1];

      // 2. □A~□R（含誤打成中文字「口J」的情況）
      const mSq = s.match(/[□口]\s*([A-R])/i);
      if (mSq) {
        return String(1997 + (mSq[1].toUpperCase().charCodeAt(0) - 65));
      }

      // 3. ○A~○Z
      const mCi = s.match(/○\s*([A-Z])/i);
      if (mCi) {
        return String(1971 + (mCi[1].toUpperCase().charCodeAt(0) - 65));
      }

      // 4. 單字母刻印：G刻 / K刻 / R刻 / W刻印
      const mPlain = s.match(/^([A-Z])\s*刻印?$/i);
      if (mPlain) {
        const ch = mPlain[1].toUpperCase();
        if (HERMES_MODERN_STAMP_YEAR[ch]) return String(HERMES_MODERN_STAMP_YEAR[ch]);
        const code = ch.charCodeAt(0);
        if (code >= 65 && code <= 82) return String(1997 + (code - 65));
      }

      // 5. 2015 年起現代完整工匠刻印（如 GPI407MN、KPY256IH、TS006AU）
      const mCraft = s.match(/^([TXACDYZUBWKG])[A-Z]{1,2}\d{3,4}[A-Z]{2}$/i);
      if (mCraft) {
        const yr = HERMES_MODERN_STAMP_YEAR[mCraft[1].toUpperCase()];
        if (yr) return String(yr);
      }
    }

    // 6. Fallback：從標題／規格抓「2024年製造」等明確西元年
    const mTxt = String(text || '').match(/(20[0-2]\d|19[7-9]\d)\s*年(?:頃)?(?:製造|製|購入|購買|限定)/);
    if (mTxt && isValidYear(mTxt[1])) return mTxt[1];
    return null;
  }

  if (brand === 'CHANEL') {
    if (s) {
      // 1. 明確晶片款或 8 碼隨機英數混合晶片碼（須同時含英文字母與數字）
      if (/晶片|ランダム|隨機|RFID|MICROCHIP/i.test(s)) return '2021+ (晶片款)';
      if (/^[A-Z0-9]{8}$/i.test(s) && /[A-Z]/i.test(s) && /\d/.test(s)) return '2021+ (晶片款)';

      // 2. 兩碼開頭（例：31開、30開、25開、13開）
      const mKai = s.match(/^(\d{2})開$/);
      if (mKai && CHANEL_SERIAL_PREFIX_YEAR[Number(mKai[1])]) {
        return CHANEL_SERIAL_PREFIX_YEAR[Number(mKai[1])];
      }

      // 3. 8 位純數字雷標序號（例：31665954 → 31開）
      if (/^\d{8}$/.test(s)) {
        const prefix = Number(s.slice(0, 2));
        if (CHANEL_SERIAL_PREFIX_YEAR[prefix]) return CHANEL_SERIAL_PREFIX_YEAR[prefix];
      }

      // 4. 7 位純數字雷標序號（例：9556459 → 9開）
      if (/^\d{7}$/.test(s)) {
        const first = Number(s[0]);
        if (CHANEL_7DIGIT_YEAR[first]) return CHANEL_7DIGIT_YEAR[first];
      }
    }

    // 5. Fallback：從標題／規格抓晶片關鍵字、開頭或限定年份
    const t = String(text || '');
    if (/晶片款|隨機碼|ランダム品番|ICチップ|MICROCHIP/i.test(t)) return '2021+ (晶片款)';
    const mYearTxt = t.match(/(20[0-2]\d|19[8-9]\d)\s*年(?:クルーズ|限定|春夏|秋冬|製造|購入|購買|コレクション)/);
    if (mYearTxt && isValidYear(mYearTxt[1])) return mYearTxt[1];
    return null;
  }

  return null;
}

const HARDWARE_RULES = [
  [/SO\s*BLACK|黑扣|黑色五金|ブラック金具|ソーブラック/i, '黑扣 (So Black)'],
  [/玫瑰金扣|ROSE\s*GOLD|ローズゴールド|ピンクゴールド/i, '玫瑰金扣 (RGHW)'],
  [/淡金扣|香檳金扣|シャンパンゴールド|LIGHT\s*GOLD/i, '淡金扣 (LGHW)'],
  [/PALLADIUM\s*\(\s*GOLD\s*\)|パラジウム\s*\(\s*ゴールド\s*\)/i, '金扣 (GHW)'],
  [/銀扣|銀色五金|シルバー|パラジウム|PALLADIUM|\bPHW\b/i, '銀扣 (PHW)'],
  [/金扣|金色五金|ゴールド金具|GOLD\s*\(\s*ゴールド\s*\)\s*金具|GOLD\s*HARDWARE|\bGHW\b|^ゴールド$/i, '金扣 (GHW)'],
];

/**
 * 判斷是否為「非包款」（如小皮夾、絲巾、服飾、珠寶、吊飾、鞋子）
 */
export function isNonBagItem(title, categoryHint = '') {
  const s = `${title || ''} ${categoryHint || ''}`;
  // 明確為小皮件、吊飾、絲巾、鑰匙包等非包款，直接排除（但保留 Kelly To Go / Constance To Go / WOC / 胸包）
  if (
    /(?:長夾|中夾|短夾|二折|兩折|三折|零錢包|卡片夾|卡夾|名片夾|財布|コインケース|カードケース|キーケース|小馬|RODEO|PEGASE|ロデオ|ペガサス|チャーム|掛飾|吊飾|ベアン|アザップ|シルクイン|カルヴィ|バスティア|TWILLY|ツイリー|絲巾|スカーフ|手環|手鍊|項鍊|耳環|戒指|胸針|皮帶|腰帶|帽子|鞋子|靴|Tシャツ|ジャケット|カーディガン|ニット|ワンピース|腕錶|手錶|腕表|腕時計|時計|ウォッチ)/i.test(s) &&
    !/TO\s*GO|トゥーゴー|WOC|チェーンウォレット|WALLET\s*ON\s*CHAIN|胸包|腰包|肩背包/i.test(s)
  ) {
    return true;
  }
  // 若明確包含知名包款關鍵字，一定是包
  if (/BIRKIN|KELLY|CONSTANCE|PICOTIN|LINDY|EVELYNE|GARDEN\s*PARTY|ネオガーデン|BOLIDE|HALZAN|HERBAG|ROULIS|24\/24|GETA|IN-THE-LOOP|JYPSIERE|BRIDE-A-BRAC|HAC\s*A\s*DOS|アッカド|FLAP|BOY\s*CHANEL|HANDLE\s*BOY|BOY\s*(?:20|25|28|30)|TOP\s*HANDLE|CHANEL\s*19|CHANEL\s*22|CHANEL\s*25|WOC|COCO\s*HANDLE|GABRIELLE|VANITY|DEAUVILLE|柏金|凱莉|康康|菜籃子|琳迪|花園|保齡球|口蓋包|翻蓋包|兩用包|圓筒包|腕包|腰包|胸包|肩背包|手提包|斜背包|後背包|托特包|水桶包|手拿包|バッグ|バーキン|ケリー|ピコタン|リンディ|エヴリン|ボリード|コンスタンス|マトラッセ/i.test(s)) {
    return false;
  }
  return true;
}

export function extractBagSize(brand, model, text) {
  const s = String(text || '');
  // 1. 固定尺寸特殊包型
  if (model === 'Mini Kelly II') return '20 (Mini)';
  if (model === 'Mini Lindy') return '18 (Mini)';
  if (model === 'Mini Evelyne') return '16 (TPM)';
  if (model === 'Kelly To Go' || model === 'Constance To Go' || model === 'WOC') return 'To Go / WOC';

  // 2. 優先抓緊跟在包款名稱後的數字（避免被 raw_specs 的 (D)16cm 深度誤抓）
  const mAfterModel = s.match(
    /(?:Birkin|柏金|バーキン|Kelly|凱莉|ケリー|Constance|康康|コンスタンス|Picotin|菜籃子|ピコタン|Lindy|リンディ|Evelyne|エヴリン|Neo\s*Garden|ネオガーデン|Garden\s*Party|花園(?:派對包)?|ガーデンパーティ|Bolide\s*1923|ボリード1923|Bolide|ボリード|Halzan|アルザン|Herbag|エールバッグ|Roulis|ルリ|Classic\s*Flap|Coco\s*Handle|Coco|Boy\s*Chanel|Boy|CF|2\.55|Chanel\s*19|Chanel\s*22|口蓋包|翻蓋包|マトラッセ)\s*(?:Lock|Zip|Sellier|Retourne|Touch|タッチ|Cargo|カーゴ|Mini|PM|MM|GM|TPM|二代|2|3|Ⅲ)?\s*(14|16|17|18|19|20|22|23|24|25|26|27|28|29|30|31|32|34|35|36|38|40)(?![\d])/i
  );
  if (mAfterModel) return mAfterModel[1];

  // 3. 明確標示的寬度 (W)30 / 横30cm / 獨立 30cm（排除 ×(H)22×(D)16cm 的高/深）
  const mW = s.match(/(?:\(W\)|W|橫|横|寬|幅)\s*(?:約)?\s*(14|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|40)(?:\.\d)?\s*(?:cm|×)/i);
  if (mW) return mW[1];

  const mCm = s.match(/(?<![×xX\(H\)\(D\)高深マチ])\b(14|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|40)\s*cm\b/i);
  if (mCm) return mCm[1];

  // 4. TPM / PM / MM / GM / Mini / Small / Medium / Jumbo / Maxi
  const mCode = s.match(/\b(TPM|PM|MM|GM|TGM|MINI|SMALL|MEDIUM|LARGE|JUMBO|MAXI)\b/i);
  if (mCode) return mCode[1].toUpperCase();
  if (/迷你|ミニ/.test(s)) return 'MINI';
  if (/小號|小型|スモール/.test(s)) return 'SMALL';
  if (/中號|中型|ミディアム/.test(s)) return 'MEDIUM';
  if (/大號|大型|ラージ/.test(s)) return 'LARGE';

  return null;
}

export function extractBagStamp(brand, text) {
  const s = String(text || '');
  if (brand === 'HERMES') {
    const m1 = s.match(/([A-Z])\s*刻(?:印)?(?:\s*\(?20\d{2}年?\)?)?/i);
    if (m1) return `${m1[1].toUpperCase()}刻`;
    const mSq = s.match(/([□○]\s*[A-Z])\s*刻/i);
    if (mSq) return `${mSq[1].replace(/\s+/g, '')}刻`;
    const mJp = s.match(/(?:刻印|製造刻印)[：:\s]*([□○]?[A-Z])/i);
    if (mJp) return `${mJp[1]}刻`;
  } else if (brand === 'CHANEL') {
    if (/晶片|ランダム|隨機碼|RFID|MICROCHIP/i.test(s)) return '晶片款';
    const mSer = s.match(/(\d{2})開|(\d{7,8})番台/);
    if (mSer) return mSer[1] ? `${mSer[1]}開` : `${mSer[2]}番台`;
  }
  return null;
}

export function stripHardwareFromColorText(colorText) {
  return String(colorText || '')
    // 剝除括號內五金說明，例如 (金具：ゴールド金具)、（金具：シルバー金具）
    .replace(/[（(]\s*金具[：:][^）)]*[）)]/gi, ' ')
    // 剝除 KOMEHYO 斜線後的五金欄，例如 / PALLADIUM(GOLD)/パラジウム(ゴールド)金具、/ GOLD(ゴールド)金具、/ YELLOW GOLD(ダイヤ)、/ PERMA BRASS(GOLD)金具
    .replace(/\/\s*(?:PALLADIUM|PARADIUM|SILVER|GOLD|YELLOW\s*GOLD|WHITE\s*GOLD|PINK\s*GOLD|ROSE\s*GOLD|CHAMPAGNE\s*GOLD|LIGHT\s*GOLD|MAT\s*GOLD|MATTE\s*GOLD|BRUSHED\s*GOLD|PERMA\s*BRASS|RUTHENIUM|BLACK|パラジウム|シルバー|ゴールド|ピンクゴールド|ローズゴールド|シャンパンゴールド|ルテニウム|ブラック)[^/]*(?:\/\s*[^/]*金具|金具|\([^)]*\))/gi, ' ')
    // 剝除單段金具字樣
    .replace(/[^/\s,、]*?(?:ゴールド|シルバー|ピンクゴールド|ローズゴールド|シャンパンゴールド|パラジウム|ブラック|GOLD|SILVER|ROSE\s*GOLD|PALLADIUM|RUTHENIUM|PERMA\s*BRASS)(?:\s*\([^)]*\))?\s*金具/gi, ' ')
    .replace(/\b(?:GOLD|SILVER|ROSE\s*GOLD|CHAMPAGNE\s*GOLD|LIGHT\s*GOLD|MAT\s*GOLD|YELLOW\s*GOLD|PALLADIUM|RUTHENIUM)\s*(?:HARDWARE|HW)\b/gi, ' ')
    .replace(/\b(?:PHW|GHW|RGHW|LGHW|SHW|BHW)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeBagColor(colorText) {
  const cleaned = stripHardwareFromColorText(colorText);
  if (!cleaned) return null;
  // 雙色／多色包（例：BLACK+BORDEAUX(ブラック+ボルドー)）優先取第一段主色
  if (/[+＋]/.test(cleaned)) {
    const primary = cleaned.split(/[+＋]/)[0].trim();
    if (primary) {
      for (const [re, label] of COLOR_NORM_RULES) {
        if (re.test(primary)) return label;
      }
    }
  }
  for (const [re, label] of COLOR_NORM_RULES) {
    if (re.test(cleaned)) return label;
  }
  return null;
}

export function extractBagCondition(text) {
  const s = String(text || '');
  const m = s.match(/未使用保存品|未使用品|全新品|全新|新品|ランク\s*[NSABC][+-]?|中古品\s*[SABC]|中古\s*ランク\s*[SABC]|[SABC]\+?\s*美品|美品|[89]\s*成\s*[0-9半]?\s*新|[89]\.?[0-9]?\s*成新|極美品|近全新/i);
  return m ? m[0].replace(/\s+/g, '') : null;
}

export function parseBagMetadata(brand, title, specsText = '', explicit = {}) {
  const combined = `${title || ''} ${specsText || ''}`;
  const resolvedBrand = brand || normalizeBagBrand(combined) || 'UNKNOWN';

  const rules = resolvedBrand === 'HERMES' ? HERMES_BAG_MODELS : CHANEL_BAG_MODELS;
  let bagModel = null;
  // 先將 explicit.bag_model（如日文「バーキン」「ケリー」）與標題一起對應到標準款名
  const modelSearchText = `${explicit.bag_model || ''} ${title || ''} ${specsText || ''}`;
  for (const [re, name] of rules) {
    if (re.test(modelSearchText)) {
      bagModel = name;
      break;
    }
  }
  if (!bagModel && explicit.bag_model) {
    bagModel = explicit.bag_model;
  }

  const rawExplicitSize = explicit.bag_size ? String(explicit.bag_size).trim() : '';
  const isCleanExplicitSize =
    rawExplicitSize &&
    rawExplicitSize.length <= 12 &&
    !/[ぁ-んァ-ヶ一-龥×xX]/.test(rawExplicitSize);
  const bagSize = isCleanExplicitSize
    ? rawExplicitSize
    : extractBagSize(resolvedBrand, bagModel, `${title || ''} ${rawExplicitSize} ${specsText || ''}`);
  const rawColor = explicit.color || null;
  const colorNorm = normalizeBagColor(rawColor || combined);
  const color = rawColor || colorNorm;

  const leatherSearch = `${explicit.leather || ''} ${title || ''} ${specsText || ''}`;
  const leather = normalizeBagLeather(leatherSearch, explicit.leather || null);

  let hardware = null;
  const hwSearch = `${explicit.hardware || ''} ${title || ''} ${specsText || ''}`;
  for (const [re, name] of HARDWARE_RULES) {
    if (re.test(hwSearch)) {
      hardware = name;
      break;
    }
  }
  if (!hardware && explicit.hardware) hardware = explicit.hardware;

  const stamp = explicit.stamp || extractBagStamp(resolvedBrand, combined);
  const bagYear = explicit.bag_year || extractBagYear(resolvedBrand, stamp, combined);
  const condition = explicit.condition || extractBagCondition(combined);
  const accessories = explicit.accessories || null;

  const modelPart = bagModel || 'OTHER';
  const sizePart = bagSize ? bagSize.replace(/\s+/g, '') : 'STD';
  const compareKey = `${resolvedBrand}|${modelPart}|${sizePart}`;

  return {
    brand: resolvedBrand,
    bag_model: bagModel,
    bag_size: bagSize,
    color,
    color_norm: colorNorm,
    leather,
    hardware,
    stamp,
    bag_year: bagYear,
    condition,
    accessories,
    compare_key: compareKey,
  };
}

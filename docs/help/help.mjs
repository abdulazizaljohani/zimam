// Static offline documented help search grounded only in public guide-data.json.
// Zero network calls outside same-origin ./guide-data.json, zero Web Storage writes.
const STOP = new Set([
  'في', 'من', 'على', 'عن', 'الى', 'الي', 'كيف', 'وش', 'ما', 'ماذا', 'هل',
  'هو', 'هي', 'هذا', 'هذه', 'ذلك', 'ان', 'مع', 'او', 'ثم', 'كل', 'عند', 'لي', 'لك',
  'فقط', 'ابحث', 'تبحث', 'ابغي', 'ابي', 'اريد', 'تريد', 'اعطني', 'عطني', 'عطيني', 'هات',
  'اعرض', 'اظهر', 'وريني', 'ركز', 'المطلوب', 'مطلوب', 'المقصود', 'اقصد', 'بل', 'انما', 'لكن',
  'only', 'just', 'search', 'find', 'show', 'give', 'focus', 'instead', 'but', 'rather'
]);

const toAsciiDigits = text =>
  String(text ?? '').replace(/[٠-٩۰-۹০-৯]/gu, ch => {
    const cp = ch.codePointAt(0);
    return String(cp >= 0x09E6 ? cp - 0x09E6 : cp & 0x0F);
  });

const normalize = text =>
  toAsciiDigits(text)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640\u061c\u200e\u200f]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s_-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const stem = tok => {
  if (tok.length >= 4 && tok.startsWith('وال')) return tok.slice(3);
  if (tok.length >= 4 && (tok.startsWith('بال') || tok.startsWith('كال') || tok.startsWith('فال'))) return tok.slice(3);
  if (tok.length >= 3 && tok.startsWith('لل')) return tok.slice(2);
  if (tok.length >= 4 && tok.startsWith('ال')) return tok.slice(2);
  return tok;
};

const termsOf = text => {
  const out = new Set();
  for (const tok of normalize(text).split(' ')) {
    if (tok.length < 2 || STOP.has(tok)) continue;
    out.add(tok);
    const st = stem(tok);
    if (st.length >= 2 && !STOP.has(st)) out.add(st);
    if (/^\d+$/.test(tok)) {
      continue;
    }
  }
  return [...out];
};

function renderCards(container, items) {
  container.replaceChildren();
  for (const item of items) {
    const card = document.createElement('article');
    card.className = 'record';
    const row = document.createElement('div');
    row.className = 'row';
    const title = document.createElement('h3');
    title.textContent = item.title;
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = item.source;
    row.append(title, badge);
    const body = document.createElement('p');
    body.textContent = item.answer;
    const meta = document.createElement('small');
    meta.className = 'muted';
    meta.textContent = `المرجع: ${item.citation}`;
    card.append(row, body, meta);
    container.append(card);
  }
}

const normalizeNumericText = text =>
  toAsciiDigits(text)
    .replace(/\u066B/g, '.')        // Arabic decimal separator ٫ -> .
    .replace(/\u066C/g, '')         // Arabic thousands separator ٬ -> remove
    .replace(/(^|[\s,،;؛(\[])([وبلف])(?=\d)/gu, '$1$2 ') // و00073 -> و 00073
    .replace(/(?<=\b[1-9]\d{0,2}),(?=\d{3}(?!\d))/g, '') // 1,234 -> 1234 (never merges 00073,00074)
    .replace(/(?<=\d),(?=\d{1,2}(?!\d))/g, '.');         // Decimal comma 50,50 -> 50.50

const canonicalDecimal = raw => {
  if (!raw.includes('.')) return raw.replace(/^0+/, '') || '0';
  const [intPart, fracPart] = raw.split('.');
  const cleanInt = intPart.replace(/^0+/, '') || '0';
  const cleanFrac = fracPart.replace(/0+$/, '');
  return cleanFrac ? `${cleanInt}.${cleanFrac}` : cleanInt;
};

const normCueWord = w => {
  const s = w.replace(/[\u064B-\u065F\u0670\u0640\u061c\u200e\u200f]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase();
  if (/^[وف]?للوح/.test(s)) return s.replace(/^[وف]?للوح/, 'لوح');
  if (/^[وف]?للتر/.test(s)) return s.replace(/^[وف]?للتر/, 'لتر');
  return s.replace(/^(?:وال|بال|كال|فال|ولل|فلل|لل|ال)/, '');
};

const normIntentWord = w =>
  w.replace(/[\u064B-\u065F\u0670\u0640\u061c\u200e\u200f]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .toLowerCase();

const NEG_SINGLE = new Set([
  'تجاهل', 'متجاهل', 'متجاهلا', 'تجنب', 'استبعد', 'مستبعد', 'مستبعدا', 'باستبعاد',
  'استثن', 'باستثناء', 'عدا', 'سوي', 'بخلاف', 'بغير', 'بدون', 'دون', 'بدل', 'بدلا', 'عوضا',
  'تخط', 'تخطي', 'انس', 'اترك', 'دع', 'ليس', 'ليست', 'مو', 'مش', 'الا',
  'ignore', 'ignoring', 'skip', 'skipping', 'exclude', 'excluding', 'except',
  'without', 'omit', 'omitting', 'drop', 'disregard', 'forget', 'nor'
]);

const NEG_VERB_AFTER_LA = new Set([
  'تبحث', 'ابحث', 'تشمل', 'يشمل', 'تدخل', 'تقصد', 'اقصد', 'اريد', 'تريد',
  'تطابق', 'تربط', 'تعتمد', 'تاخذ', 'تستخدم', 'تضف', 'تحسب', 'تعتبر',
  'تخلط', 'تهتم', 'تركز', 'تلتفت', 'تجعل', 'تشترط', 'تفرض', 'تنظر',
  'تضمن', 'تظهر', 'تعرض', 'تقرن', 'تحصر', 'تضيف', 'تستعمل', 'تلتزم', 'تتضمن',
  'اشترط', 'نشترط', 'يشترط', 'الزم', 'نلزم', 'تلزم', 'يلزم', 'يجب'
]);

const NEG_TARGET_AFTER_LA = new Set([
  'رقم', 'لوحه', 'اللوحه', 'شاحنه', 'الشاحنه', 'مركبه', 'المركبه', 'سياره', 'السياره',
  'مبلغ', 'المبلغ', 'قيمه', 'القيمه', 'سعر', 'السعر', 'اجمالي', 'الاجمالي',
  'فرق', 'الفرق', 'فارق', 'الفارق', 'رحله', 'الرحله', 'سند', 'السند',
  'فاتوره', 'الفاتوره', 'بوليصه', 'البوليصه', 'معرف', 'المعرف', 'سجل', 'السجل',
  'شرط', 'الشرط', 'البيانات'
]);

const POS_PIVOT = new Set([
  'ابحث', 'ابغي', 'ابي', 'اريد', 'اعطني', 'عطني', 'عطيني', 'هات', 'اعرض', 'اظهر', 'وريني',
  'ركز', 'المطلوب', 'مطلوب', 'السؤال', 'المقصود', 'مقصود', 'اقصد',
  'بل', 'انما', 'لكن', 'كم', 'وش', 'اين', 'وين', 'وضح', 'اشرح', 'استخرج', 'احسب', 'جد', 'طلع', 'قارن',
  'search', 'find', 'show', 'give', 'return', 'focus', 'but', 'rather', 'what', 'how', 'where'
]);

const SKIP_UNWRAP = new Set([
  'فقط', 'فرق', 'فارق', 'فاتوره', 'فواتير', 'فحص', 'فتره', 'فوق',
  'وضع', 'وضح', 'وقت', 'وصول', 'وزن', 'وين', 'وريني', 'واحد', 'واحده', 'وحده'
]);

const UNWRAP_PREFIX = w => {
  if (POS_PIVOT.has(w) || NEG_SINGLE.has(w) || SKIP_UNWRAP.has(w) || (typeof FOCUS_ONLY_WORDS !== 'undefined' && FOCUS_ONLY_WORDS.has(w)) || (typeof FOCUS_VERB_HEADS !== 'undefined' && FOCUS_VERB_HEADS.has(w))) {
    return { conj: false, base: w };
  }
  if (w.length >= 3 && (w.startsWith('و') || w.startsWith('ف'))) {
    return { conj: true, base: w.slice(1) };
  }
  return { conj: false, base: w };
};

const isIgnoreWord = w => w === 'تجاهل' || w === 'تتجاهل' || w === 'ignore' || w === 'ignoring';

const matchDoubleNegGuard = (words, idx) => {
  const b0 = UNWRAP_PREFIX(words[idx] || '').base;
  const b1 = words[idx + 1] || '';
  const b2 = words[idx + 2] || '';
  if ((b0 === 'لا' || b0 === 'دون' || b0 === 'بدون' || b0 === 'عدم') && isIgnoreWord(b1)) return 2;
  if ((b0 === 'dont' || b0 === "don't" || b0 === 'without') && isIgnoreWord(b1)) return 2;
  if (b0 === 'do' && b1 === 'not' && isIgnoreWord(b2)) return 3;
  return 0;
};

const matchNegTrigger = (words, idx) => {
  const w0 = words[idx] || '';
  const u0 = UNWRAP_PREFIX(w0);
  const b0 = u0.base;
  const b1 = words[idx + 1] || '';
  const b2 = words[idx + 2] || '';

  if (b0 === 'مع' && b1 === 'تجاهل') return 2;
  if (b0 === 'ما' && b1 === 'عدا') return 2;
  if (b0 === 'من' && (b1 === 'دون' || b1 === 'غير')) return 2;
  if ((b0 === 'بغض' || b0 === 'بصرف') && b1 === 'النظر' && b2 === 'عن') return 3;
  if (b0 === 'دون' && b1 === 'النظر' && (b2 === 'الي' || b2 === 'عن')) return 3;
  if ((b0 === 'بعيدا' || b0 === 'بمعزل') && b1 === 'عن') return 2;
  if ((b0 === 'احذف' || b0 === 'ازل' || b0 === 'الغي') && (b1 === 'شرط' || b1 === 'الشرط' || NEG_TARGET_AFTER_LA.has(b1) || /^\d/.test(b1))) return 1;
  if (b0 === 'بدل' && b1 === 'ذلك') return 0; // positive pivot phrase
  if (b0 === 'instead' && b1 === 'of') return 2;
  if (b0 === 'rather' && b1 === 'than') return 2;
  if ((b0 === 'other' || b0 === 'aside' || b0 === 'apart') && (b1 === 'than' || b1 === 'from')) return 2;
  if (b0 === 'never' && b1 === 'mind') return 2;
  if (b0 === 'do' && b1 === 'not') {
    if (['search', 'include', 'match', 'use', 'return', 'show', 'filter', 'require', 'consider', 'add'].includes(b2)) return 3;
    return 2;
  }
  if (b0 === 'dont' || b0 === "don't" || b0 === 'not') {
    if (['search', 'include', 'match', 'use', 'return', 'show', 'filter', 'require', 'consider', 'add'].includes(b1)) return 2;
    return 1;
  }
  if (b0 === 'لا') {
    if (NEG_VERB_AFTER_LA.has(b1) && b2 === 'عن') return 3;
    if (NEG_VERB_AFTER_LA.has(b1)) return 2;
    if (NEG_TARGET_AFTER_LA.has(b1) || /^\d/.test(b1)) return 1;
    if (u0.conj && b1 === '') return 1;
    return 0;
  }
  if (b0 === 'غير' && (NEG_TARGET_AFTER_LA.has(b1) || /^\d/.test(b1))) return 1;
  if (NEG_SINGLE.has(b0)) return 1;
  return 0;
};

const matchPosPivot = (words, idx) => {
  const w0 = words[idx] || '';
  const u0 = UNWRAP_PREFIX(w0);
  const b0 = u0.base;
  const b1 = words[idx + 1] || '';
  const b2 = words[idx + 2] || '';

  if (b0 === 'بدل' && b1 === 'ذلك') return 2;
  if (b0 === 'بدلا' && b1 === 'من') return 0; // handled by NEG_SINGLE
  if (b0 === 'instead' && b1 !== 'of') return 1;
  if (b0 === 'rather' && b1 !== 'than') return 1;
  if ((b0 === 'only' || b0 === 'just') && ['search', 'find', 'show', 'give', 'focus', 'match', 'return'].includes(b1)) return 2;
  if (b0 === 'ما' && ['فرق', 'الفرق', 'فارق', 'الفارق', 'هو', 'هي', 'رقم', 'قيمه', 'مبلغ'].includes(b1)) return 1;
  if (b0 === 'في' && b1 === 'المقابل') return 2;
  if (POS_PIVOT.has(b0)) return 1;
  if (b0 === 'بخصوص' || b0 === 'بالنسبه') return 1;
  return 0;
};

const FOCUS_VERB_HEADS = new Set([
  'ابحث', 'المطلوب', 'مطلوب', 'المقصود', 'مقصود', 'ركز', 'السؤال',
  'اريد', 'ابغي', 'ابي', 'اعطني', 'عطني', 'عطيني', 'هات', 'اعرض', 'اظهر', 'وريني',
  'search', 'find', 'show', 'give', 'focus', 'return', 'check', 'match', 'ask', 'want', 'need'
]);

const FOCUS_ONLY_WORDS = new Set(['فقط', 'حصرا', 'only', 'just']);

const matchFocusMarker = (words, idx) => {
  const b0 = UNWRAP_PREFIX(words[idx] || '').base;
  const b1 = words[idx + 1] || '';
  const b2 = words[idx + 2] || '';

  // Restrictive multi-word head: "ابحث فقط", "المطلوب فقط", "ركز فقط", "search only", "only search", etc.
  if (FOCUS_VERB_HEADS.has(b0) && FOCUS_ONLY_WORDS.has(b1)) return 2;
  if (FOCUS_ONLY_WORDS.has(b0) && FOCUS_VERB_HEADS.has(b1)) return 2;
  if (b0 === 'ابحث' && (b1 === 'عن' || b1 === 'في') && FOCUS_ONLY_WORDS.has(b2)) return 3;
  // Clause-leading "فقط <هدف>" / "حصرا <هدف>" / "only <target>" / "just <target>" when followed by non-empty target.
  if (idx === 0 && words.length > 1 && FOCUS_ONLY_WORDS.has(b0)) return 1;
  return 0;
};

const COLON_CLAUSE_HEADS = new Set([
  'ابحث', 'المطلوب', 'مطلوب', 'المقصود', 'مقصود', 'ركز', 'السؤال',
  'اريد', 'ابغي', 'ابي', 'اعطني', 'عطني', 'عطيني', 'هات', 'اعرض', 'اظهر', 'وريني',
  'فقط', 'حصرا', 'تجاهل', 'استبعد', 'باستثناء', 'بدون', 'دون', 'لا',
  'search', 'find', 'show', 'give', 'focus', 'only', 'just', 'ignore', 'exclude', 'without'
]);

const MANDATORY_WORDS = new Set([
  'شرط', 'بشرط', 'شرطا', 'الشرط', 'شرطي', 'بشرطي', 'شرطنا', 'بشرطنا', 'شرطك', 'شرطه', 'شرطها',
  'شروط', 'بشروط', 'شروطي', 'الشروط',
  'الزامي', 'الزاميه', 'الزاميا', 'الزام', 'الالزام', 'الزاما',
  'اجباري', 'اجباريه', 'اجباريا', 'ملزم', 'ملزمه', 'ملزما', 'ملزوم', 'يلزم', 'يلزمنا', 'يلزمني',
  'الزم', 'الزمت', 'نلزم', 'تلزم', 'لزوم', 'لزوما', 'بلزوم',
  'اشترط', 'اشترطت', 'اشترطنا', 'نشترط', 'تشترط', 'يشترط', 'يشترطون',
  'مشترط', 'مشترطه', 'مشروط', 'مشروطه', 'مشروطا', 'اشتراط', 'اشتراطي', 'اشتراطا', 'باشتراط', 'واشتراط',
  'يجب', 'لابد', 'تحتم', 'يتحتم', 'محتم', 'مقترن', 'مقترنا', 'مقرون', 'مقرونا',
  'ضروري', 'ضروريه', 'ضروريا', 'ضروره', 'لازم', 'لازمه', 'لازما',
  'اساسي', 'اساسيه', 'اساسيا', 'حتمي', 'ثابت', 'مؤكد',
  'mandatory', 'required', 'require', 'requires', 'requiring',
  'must', 'enforce', 'enforced', 'binding', 'obligatory', 'strictly'
]);

const MANDATORY_FLIP_HEADS = new Set([
  'اشترط', 'نشترط', 'تشترط', 'يشترط', 'شرطي', 'بشرطي', 'شرطنا', 'بشرطنا', 'بشرط',
  'يجب', 'يلزم', 'الزم', 'نلزم', 'تلزم', 'الزامي', 'اجباري', 'ملزم',
  'mandatory', 'required', 'must', 'require', 'requires'
]);

const STRONG_CONDITION_MARKERS = new Set([
  'اشترط', 'اشترطت', 'اشترطنا', 'نشترط', 'تشترط', 'يشترط', 'مشترط', 'مشروط',
  'شرط', 'بشرط', 'شرطا', 'شرطي', 'بشرطي', 'شرطنا', 'بشرطنا',
  'الزامي', 'الزاميه', 'الزاميا', 'اجباري', 'ملزم',
  'mandatory', 'required', 'must', 'require', 'requires'
]);

const PLATE_FIELD_NOUNS = new Set(['لوحه', 'شاحنه', 'مركبه', 'سياره', 'plate', 'truck', 'vehicle']);
const AMOUNT_FIELD_NOUNS = new Set(['مبلغ', 'قيمه', 'سعر', 'اجمالي', 'فرق', 'فارق', 'amount', 'price', 'total', 'diff']);
const TRIP_FIELD_NOUNS = new Set(['رحله', 'سند', 'بوليصه', 'معرف', 'trip', 'waybill', 'ref', 'reference']);
const FIELD_LABEL_AR = { plate: 'اللوحة', amount: 'المبلغ', trip_id: 'معرّف الرحلة/السند' };

const LEADING_COND_MARKERS = new Set([
  'اشترط', 'اشترطت', 'اشترطنا', 'نشترط', 'تشترط', 'يشترط', 'مشترط', 'مشروط', 'مشروطا',
  'شرط', 'بشرط', 'شرطا', 'شرطي', 'بشرطي', 'شرطنا', 'بشرطنا', 'اشتراط', 'باشتراط', 'واشتراط',
  'يجب', 'يلزم', 'الزم', 'نلزم', 'تلزم',
  'require', 'requires', 'requiring', 'must'
]);

const TRAILING_COND_MARKERS = new Set([
  'الزامي', 'الزاميه', 'الزاميا', 'اجباري', 'اجباريه', 'اجباريا', 'ملزم', 'ملزمه', 'ملزما',
  'شرط', 'بشرط', 'شرطا', 'اساسي', 'اساسيه', 'اساسيا', 'ضروري', 'ضروريه', 'ضروريا', 'لازم', 'لازمه', 'لازما',
  'ثابت', 'مؤكد', 'حتمي', 'only', 'mandatory', 'required'
]);

const isMandatoryClause = text => {
  const words = String(text || '').split(/\s+/).filter(Boolean).map(normIntentWord);
  for (let i = 0; i < words.length; i++) {
    const b0 = UNWRAP_PREFIX(words[i] || '').base;
    const b1 = words[i + 1] || '';
    if (b0 === 'لا' && b1 === 'بد') return true;
    if (MANDATORY_WORDS.has(words[i]) || MANDATORY_WORDS.has(b0)) return true;
  }
  return false;
};

const matchMandatoryFlip = (words, idx) => {
  const b0 = UNWRAP_PREFIX(words[idx] || '').base;
  const b1 = words[idx + 1] || '';
  if (MANDATORY_FLIP_HEADS.has(b0)) return 1;
  if (['اني', 'انني', 'باني', 'لانني', 'فاني'].includes(b0) && MANDATORY_FLIP_HEADS.has(b1)) return 2;
  return 0;
};

const detectFieldKind = w => {
  const b = UNWRAP_PREFIX(w).base;
  const cue = normCueWord(w);
  if (PLATE_FIELD_NOUNS.has(cue) || PLATE_FIELD_NOUNS.has(b)) return 'plate';
  if (AMOUNT_FIELD_NOUNS.has(cue) || AMOUNT_FIELD_NOUNS.has(b)) return 'amount';
  if (TRIP_FIELD_NOUNS.has(cue) || TRIP_FIELD_NOUNS.has(b)) return 'trip_id';
  return null;
};

const isDiffNoun = w => {
  const b = UNWRAP_PREFIX(w).base;
  const cue = normCueWord(w);
  return cue === 'فرق' || cue === 'فارق' || b === 'فرق' || b === 'فارق' || b === 'diff';
};

// Check each condition span independently by (fieldType, fieldValue):
// a number from another field (e.g., trip_id 00073) MUST NEVER complete a missing plate/amount condition.
const findMissingConditionFields = clause => {
  const rawTokens = String(clause || '').split(/\s+/).filter(Boolean);
  if (!rawTokens.length) return [];
  const normTokens = rawTokens.map(normIntentWord);

  const spans = [];
  const leadPositions = [];
  for (let i = 0; i < normTokens.length; i++) {
    const b = UNWRAP_PREFIX(normTokens[i]).base;
    if (LEADING_COND_MARKERS.has(normTokens[i]) || LEADING_COND_MARKERS.has(b)) {
      leadPositions.push(i);
    }
  }
  if (leadPositions.length) {
    for (let li = 0; li < leadPositions.length; li++) {
      const startIdx = leadPositions[li];
      const nextLead = li + 1 < leadPositions.length ? leadPositions[li + 1] : rawTokens.length;
      const rightTokens = rawTokens.slice(startIdx + 1, nextLead);
      const rightText = rightTokens.join(' ').trim();
      const rightIsOnlyQualifiers = rightTokens.length > 0
        && rightTokens.every(t => {
          const nw = normIntentWord(t);
          const b = UNWRAP_PREFIX(nw).base;
          return TRAILING_COND_MARKERS.has(nw) || TRAILING_COND_MARKERS.has(b) || nw === 'و';
        });
      if (rightText && !rightIsOnlyQualifiers) {
        spans.push(rightText);
      } else {
        const prevStart = li > 0 ? leadPositions[li - 1] + 1 : 0;
        const leftText = rawTokens.slice(prevStart, startIdx).join(' ').trim();
        if (leftText) spans.push(leftText);
      }
    }
  } else {
    let trailIdx = -1;
    for (let i = 0; i < normTokens.length; i++) {
      const b = UNWRAP_PREFIX(normTokens[i]).base;
      if (TRAILING_COND_MARKERS.has(normTokens[i]) || TRAILING_COND_MARKERS.has(b)) {
        trailIdx = i;
        break;
      }
    }
    if (trailIdx > 0) {
      const leftText = rawTokens.slice(0, trailIdx).join(' ').trim();
      if (leftText) spans.push(leftText);
    } else if (trailIdx === 0 && rawTokens.length > 1) {
      spans.push(rawTokens.slice(1).join(' ').trim());
    }
  }

  const missing = [];
  const seen = new Set();
  for (const span of spans) {
    const spanWords = span.split(/\s+/).filter(Boolean).map(normIntentWord);
    const spanToks = classifyNumericTokens(span);
    const hasKind = new Set(spanToks.map(t => t.kind));
    const hasTripId = hasKind.has('trip_id');
    for (const w of spanWords) {
      const kind = detectFieldKind(w);
      if (!kind) continue;
      // Treat "فرق فاتورة الرحلة 00073" as a target phrase when paired with a trip_id, not a missing amount value.
      if (kind === 'amount' && isDiffNoun(w) && hasTripId) continue;
      if (!hasKind.has(kind) && !seen.has(kind)) {
        seen.add(kind);
        missing.push(kind);
      }
    }
  }
  return missing;
};

const splitAtClauseColons = text => {
  const out = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== ':') continue;
    const after = text.slice(i + 1).trimStart();
    // Never split label:value bindings such as "رقم اللوحة: 00073", "الرحلة: ٢٤٠", or timestamps "12:30".
    if (!after || /^\d/.test(after)) continue;
    const firstNorm = normIntentWord(after.split(/\s+/)[0] || '');
    const firstBase = UNWRAP_PREFIX(firstNorm).base;
    if (COLON_CLAUSE_HEADS.has(firstNorm) || COLON_CLAUSE_HEADS.has(firstBase)) {
      const head = text.slice(start, i).trim();
      if (head) out.push(head);
      start = i + 1;
    }
  }
  const tail = text.slice(start).trim();
  if (tail) out.push(tail);
  return out;
};

const splitClausesWithParens = s => {
  const out = [];
  const pushSplit = (chunk, forceNegPrefix = false) => {
    const coarse = chunk.split(/[,،;؛؟?!\n—–]+|\.\s+|\.$/)
      .map(p => p.trim())
      .filter(Boolean);
    const parts = [];
    for (const seg of coarse) {
      parts.push(...splitAtClauseColons(seg));
    }
    for (let i = 0; i < parts.length; i++) {
      out.push(forceNegPrefix && !clauseHasPosPivot(parts[i]) ? `تجاهل ${parts[i]}` : parts[i]);
    }
  };
  let buf = '';
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '(' || ch === '[') {
      const closeCh = ch === '(' ? ')' : ']';
      const end = s.indexOf(closeCh, i + 1);
      if (end === -1) {
        buf += ' ';
        i += 1;
        continue;
      }
      const beforeWords = buf.trim().split(/\s+/).filter(Boolean).map(normIntentWord);
      const lastWord = UNWRAP_PREFIX(beforeWords[beforeWords.length - 1] || '').base;
      const attachNeg = NEG_SINGLE.has(lastWord);
      if (buf.trim()) pushSplit(buf);
      const inner = s.slice(i + 1, end).trim();
      if (inner) pushSplit(inner, attachNeg);
      buf = '';
      i = end + 1;
      continue;
    }
    buf += ch;
    i += 1;
  }
  if (buf.trim()) pushSplit(buf);
  return out;
};

const clauseHasPosPivot = clause => {
  const words = clause.split(/\s+/).filter(Boolean).map(normIntentWord);
  for (let i = 0; i < words.length; i++) {
    if (matchDoubleNegGuard(words, i)) return true;
    if (matchNegTrigger(words, i)) continue;
    if (matchFocusMarker(words, i) || matchPosPivot(words, i)) return true;
  }
  return false;
};

function extractQueryIntent(query) {
  const normalized = normalizeNumericText(query);
  const rawClauses = splitClausesWithParens(normalized);
  let posClauses = [];
  let posClauseMandatory = [];
  const negClauses = [];
  let prevEndedNeg = false;
  let hasNegation = false;
  let hasFocusScope = false;
  const rawEndsQuestion = /[؟?]\s*$/.test(normalized);

  const retainMandatoryOnly = (curBuf, curMandatory) => {
    const kept = [];
    const keptFlags = [];
    for (let idx = 0; idx < posClauses.length; idx++) {
      if (posClauseMandatory[idx] || isMandatoryClause(posClauses[idx])) {
        kept.push(posClauses[idx]);
        keptFlags.push(true);
      }
    }
    const curText = curBuf.join(' ').trim();
    const keepCur = Boolean(curText) && (curMandatory || isMandatoryClause(curText));
    posClauses = kept;
    posClauseMandatory = keptFlags;
    return keepCur ? curBuf : [];
  };

  for (let ci = 0; ci < rawClauses.length; ci++) {
    const clause = rawClauses[ci];
    const rawTokens = clause.split(/\s+/).filter(Boolean);
    const normTokens = rawTokens.map(normIntentWord);
    if (!rawTokens.length) continue;

    const firstRaw = normTokens[0] || '';
    const firstUnwrap = UNWRAP_PREFIX(firstRaw);
    const lastBase = normTokens[normTokens.length - 1] || '';
    const startsWithConj = firstUnwrap.conj || firstRaw === 'و' || firstRaw === 'ف' || firstRaw === 'and' || firstRaw === 'or';
    const hasLaterPivot = rawClauses.slice(ci + 1).some(clauseHasPosPivot);
    const startsWithFocus = matchFocusMarker(normTokens, 0) > 0;
    const startsWithPosPivot = startsWithFocus || matchPosPivot(normTokens, 0) > 0;
    const startsWithNeg = matchNegTrigger(normTokens, 0) > 0;
    const startsWithDoubleNeg = matchDoubleNegGuard(normTokens, 0) > 0;
    const isLastQuestionClause = ci === rawClauses.length - 1 && rawEndsQuestion;

    // Inherit negation across coordinated ", و..." clauses when part of a negation list
    // or before a later positive pivot, while letting a final question clause like "، والرحلة 00073؟" stay positive.
    let mode = 'pos';
    if (prevEndedNeg && startsWithConj && !startsWithPosPivot && !startsWithDoubleNeg && !startsWithNeg) {
      if (hasLaterPivot || posClauses.length > 0 || !isLastQuestionClause) {
        mode = 'neg';
      }
    }

    // Separate clause with a request verb head and trailing "فقط"/"حصرا" (e.g., "رقم اللوحة 1234، المطلوب فرق الرحلة 00073 فقط").
    // Preserve any prior clause explicitly marked mandatory ("شرط إلزامي", "يجب", "لا تتجاهل", "mandatory").
    if (!hasFocusScope && ci > 0 && FOCUS_VERB_HEADS.has(firstUnwrap.base) && FOCUS_ONLY_WORDS.has(lastBase) && rawTokens.length >= 3 && !startsWithNeg) {
      retainMandatoryOnly([], false);
      hasFocusScope = true;
      rawTokens.pop();
      normTokens.pop();
    }

    let posBuf = [];
    let negBuf = [];
    let curPosMandatory = false;
    const flushPos = () => {
      if (posBuf.length) {
        const joined = posBuf.join(' ');
        posClauses.push(joined);
        posClauseMandatory.push(curPosMandatory || isMandatoryClause(joined));
        posBuf = [];
        curPosMandatory = false;
      }
    };
    const flushNeg = () => {
      if (negBuf.length) { negClauses.push(negBuf.join(' ')); negBuf = []; }
    };

    for (let i = 0; i < rawTokens.length; i++) {
      const dg = matchDoubleNegGuard(normTokens, i);
      if (dg > 0) {
        flushNeg();
        mode = 'pos';
        curPosMandatory = true;
        i += dg - 1;
        continue;
      }
      const negLen = matchNegTrigger(normTokens, i);
      if (negLen > 0) {
        flushPos();
        mode = 'neg';
        hasNegation = true;
        for (let k = 0; k < negLen && i + k < rawTokens.length; k++) negBuf.push(rawTokens[i + k]);
        i += negLen - 1;
        continue;
      }
      const prevBase = i > 0 ? UNWRAP_PREFIX(normTokens[i - 1] || '').base : '';
      const blockedAfterNegWord = ['لا', 'ليس', 'ليست', 'تجاهل', 'دون', 'بدون', 'غير', 'ما', 'not', 'no', 'dont', "don't", 'never'].includes(prevBase);
      if (mode === 'neg' && !blockedAfterNegWord) {
        const mandLen = matchMandatoryFlip(normTokens, i);
        if (mandLen > 0) {
          flushNeg();
          mode = 'pos';
          curPosMandatory = true;
          for (let k = 0; k < mandLen && i + k < rawTokens.length; k++) posBuf.push(rawTokens[i + k]);
          i += mandLen - 1;
          continue;
        }
      }
      const blockedFocusAfterNeg = mode === 'neg' && ['لا', 'تجاهل', 'دون', 'بدون', 'not', 'dont', "don't"].includes(prevBase);
      const focusLen = blockedFocusAfterNeg ? 0 : matchFocusMarker(normTokens, i);
      if (focusLen > 0) {
        if (!hasFocusScope) {
          // Scope restrictive phrases ("ابحث فقط", "المطلوب فقط") to the target itself,
          // dropping non-mandatory background context while preserving mandatory prior conditions
          // and every explicit condition inside/after the request.
          posBuf = retainMandatoryOnly(posBuf, curPosMandatory);
          curPosMandatory = false;
          hasFocusScope = true;
        }
        flushNeg();
        mode = 'pos';
        i += focusLen - 1;
        continue;
      }
      const posLen = matchPosPivot(normTokens, i);
      if (posLen > 0 && mode === 'neg') {
        flushNeg();
        mode = 'pos';
        for (let k = 0; k < posLen && i + k < rawTokens.length; k++) posBuf.push(rawTokens[i + k]);
        i += posLen - 1;
        continue;
      }
      if (mode === 'neg') negBuf.push(rawTokens[i]);
      else posBuf.push(rawTokens[i]);
    }
    flushPos();
    flushNeg();
    prevEndedNeg = mode === 'neg';
  }

  const missingFields = [];
  const missingSeen = new Set();
  for (let idx = 0; idx < posClauses.length; idx++) {
    const c = posClauses[idx];
    for (const f of findMissingConditionFields(c)) {
      if (!missingSeen.has(f)) {
        missingSeen.add(f);
        missingFields.push(f);
      }
    }
    if (idx > 0 && isMandatoryClause(posClauses[idx - 1])) {
      const toks = c.split(/\s+/).filter(Boolean).map(normIntentWord);
      const u0 = UNWRAP_PREFIX(toks[0] || '');
      if (u0.conj && toks.length <= 3 && !isMandatoryClause(c)) {
        const cNums = classifyNumericTokens(c);
        const hasKind = new Set(cNums.map(t => t.kind));
        for (const w of toks) {
          const kind = detectFieldKind(w);
          if (kind && !hasKind.has(kind) && !missingSeen.has(kind)) {
            missingSeen.add(kind);
            missingFields.push(kind);
          }
        }
      }
    }
  }

  return {
    positiveText: posClauses.join(' ، '),
    negatedText: negClauses.join(' ، '),
    hasNegation,
    hasFocusScope,
    missingFields,
    unresolvedMandatory: missingFields.length > 0
  };
}

const TRIP_PREV = new Set(['رحله', 'رحلتي', 'لرحله', 'برحله', 'سند', 'لسند', 'بسند', 'بوليصه', 'لبوليصه', 'معرف', 'trip', 'waybill', 'ref', 'reference', 'id']);
const PLATE_PREV = new Set(['لوحه', 'بلوحه', 'للوحه', 'شاحنه', 'لشاحنه', 'بشاحنه', 'مركبه', 'لمركبه', 'سياره', 'لسياره', 'سجل', 'بيانات', 'plate', 'truck', 'vehicle']);
const AMOUNT_PREV = new Set(['مبلغ', 'بمبلغ', 'لمبلغ', 'قيمه', 'بقيمه', 'لقيمه', 'تكلفه', 'سعر', 'لسعر', 'اجمالي', 'باجمالي', 'لاجمالي', 'فرق', 'لفرق', 'فارق', 'بفارق', 'لفارق', 'نقص', 'زياده', 'قدره', 'قدرها', 'حوالي', 'amount', 'price', 'total', 'diff']);
const AMOUNT_NEXT = new Set(['ريال', 'ريالا', 'ريالات', 'هلله', 'هللات', 'رس', 'sar', 'usd', 'قبل', 'بعد']);
const UNIT_NEXT = new Set(['لتر', 'لترا', 'ثانيه', 'ثوان', 'يوم', 'ايام', 'فاتوره', 'شاحنات', 'سائق', 'صفحه', 'سطر', 'بايت']);

const extractContextTokens = (slice, fromEnd) => {
  // Stop at punctuation/clause breaks so a previous amount/plate never bleeds into a later trip ID.
  const cut = fromEnd
    ? slice.split(/[,،;؛؟?!\n]|\d/).pop() || ''
    : slice.split(/[,،;؛؟?!\n]|\d/)[0] || '';
  return cut
    .replace(/(?<![\p{L}\d])ر\s*\.\s*س(?![\p{L}\d])/gu, 'رس')
    .replace(/[^\p{L}\s]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(normCueWord);
};

const classifyNumericTokens = text => {
  const s = normalizeNumericText(text);
  const out = [];
  // Atomic numeric scan: keeps 50.50 / ٥٠٫٥٠ / 240.00 / 000073 intact as ONE unit.
  // Reject malformed dotted chains like 1.2.3 by matching optional extra dot-segments and skipping them.
  const re = /(?<![\p{L}\d])(\d+(?:\.\d+)*)(?![\p{L}\d])/gu;
  for (const m of s.matchAll(re)) {
    const raw = m[1];
    if ((raw.match(/\./g) || []).length > 1) continue;
    const start = m.index;
    const end = start + raw.length;
    const prevWords = extractContextTokens(s.slice(Math.max(0, start - 32), start), true).slice(-3);
    const nextWords = extractContextTokens(s.slice(end, Math.min(s.length, end + 28)), false).slice(0, 2);
    const prev1 = prevWords[prevWords.length - 1] || '';
    const prev2 = prevWords[prevWords.length - 2] || '';
    const next1 = nextWords[0] || '';

    // Check closest explicit cue first.
    if (raw.includes('.')) {
      out.push({ kind: 'amount', raw, value: canonicalDecimal(raw) });
    } else if (TRIP_PREV.has(prev1) || (TRIP_PREV.has(prev2) && ['رقم', 'معرف', 'فاتوره', 'في'].includes(prev1))) {
      out.push({ kind: 'trip_id', raw, value: raw });
    } else if (PLATE_PREV.has(prev1) || (PLATE_PREV.has(prev2) && ['رقم', 'على', 'في', 'عن'].includes(prev1))) {
      out.push({ kind: 'plate', raw, value: raw });
    } else if (AMOUNT_NEXT.has(next1) || AMOUNT_PREV.has(prev1) || (AMOUNT_PREV.has(prev2) && ['في', 'على', 'من', 'قيمه', 'نحو', 'فاتوره', 'سند'].includes(prev1))) {
      out.push({ kind: 'amount', raw, value: canonicalDecimal(raw) });
    } else if (UNIT_NEXT.has(next1)) {
      out.push({ kind: 'other', raw, value: canonicalDecimal(raw) });
    } else if (/^0\d+$/.test(raw)) {
      // Unlabeled leading-zero token is treated strictly as a full trip/record ID with zeros preserved.
      out.push({ kind: 'trip_id', raw, value: raw });
    } else if (raw.length >= 2) {
      out.push({ kind: 'plain', raw, value: raw });
    }
  }
  return out;
};

const indexNumericFields = text => {
  const tripIds = new Set();
  const plates = new Set();
  const amounts = new Set();
  const plain = new Set();
  const other = new Set();
  for (const tok of classifyNumericTokens(text)) {
    if (tok.kind === 'trip_id') tripIds.add(tok.value);
    else if (tok.kind === 'plate') { plates.add(tok.value); plain.add(tok.value); }
    else if (tok.kind === 'amount') { amounts.add(tok.value); plain.add(tok.value); }
    else if (tok.kind === 'other') { other.add(tok.value); plain.add(tok.value); }
    else { plain.add(tok.value); }
  }
  return { tripIds, plates, amounts, plain, other };
};

const queryHasMatch = (tok, idx) => {
  if (tok.kind === 'trip_id') return idx.tripIds.has(tok.value);
  if (tok.kind === 'plate') return idx.plates.has(tok.value);
  if (tok.kind === 'amount') return idx.amounts.has(tok.value);
  if (tok.kind === 'other') return idx.other.has(tok.value) || idx.plain.has(tok.value);
  return idx.plates.has(tok.value) || idx.amounts.has(tok.value) || idx.plain.has(tok.value);
};

function searchEntries(query, entries) {
  const qNorm = normalize(query);
  if (!qNorm) {
    return {
      matches: entries.slice(0, 6),
      intent: { positiveText: '', negatedText: '', hasNegation: false, hasFocusScope: false, missingFields: [] },
      numToks: [],
      outcome: 'default',
      missingFields: []
    };
  }
  // Separate explicitly ignored/excluded clauses from positive search intent BEFORE numeric matching.
  const intent = extractQueryIntent(query);
  const terms = termsOf(intent.positiveText);
  const numToks = classifyNumericTokens(intent.positiveText);
  if (intent.unresolvedMandatory) {
    return { matches: [], intent, numToks, outcome: 'missing_condition', missingFields: intent.missingFields || [] };
  }
  if ((intent.hasNegation || intent.hasFocusScope) && !numToks.length && !terms.some(t => !/^\d+$/.test(t))) {
    return { matches: [], intent, numToks, outcome: 'empty_intent', missingFields: [] };
  }
  const scored = [];
  for (const e of entries) {
    let score = 0;
    // Evaluate EVERY classified positive numeric token strictly from the SAME entry (fieldType, fieldValue, proofSource).
    // Negated plates/amounts never become conditions; unnegated decimals/plates never drop a trip_id.
    if (numToks.length) {
      let allMatched = true;
      for (const tok of numToks) {
        if (queryHasMatch(tok, e._numIdx)) {
          score += tok.kind === 'trip_id' ? 24 : tok.kind === 'amount' || tok.kind === 'plate' ? 14 : 10;
        } else {
          allMatched = false;
        }
      }
      if (!allMatched) continue;
    }
    for (const t of terms) {
      if (/^\d+$/.test(t)) continue;
      if (e._terms.has(t)) score += t.length >= 4 ? 4 : 2;
      else if (t.length >= 4 && e._norm.includes(t)) score += 2;
    }
    if (score > 0) scored.push({ score, e });
  }
  scored.sort((a, b) => b.score - a.score);
  if (scored.length) {
    return { matches: scored.map(x => x.e), intent, numToks, outcome: 'matched', missingFields: [] };
  }
  if (numToks.length >= 2 && numToks.every(tok => entries.some(e => queryHasMatch(tok, e._numIdx)))) {
    return { matches: [], intent, numToks, outcome: 'unlinked_records', missingFields: [] };
  }
  return { matches: [], intent, numToks, outcome: 'unmatched', missingFields: [] };
}

async function init() {
  const input = document.getElementById('help-q');
  const status = document.getElementById('help-status');
  const box = document.getElementById('help-results');
  const resp = await fetch('./guide-data.json', { cache: 'no-store' });
  const data = await resp.json();
  const entries = (data.entries || []).map(e => {
    const kwIdx = indexNumericFields(e.keywords || '');
    const txtIdx = indexNumericFields([e.title, e.answer].join(' '));
    // Bare numbers in keywords help match plain amount/plate queries ONLY if not a trip_id.
    const merged = {
      tripIds: new Set([...kwIdx.tripIds, ...txtIdx.tripIds]),
      plates: new Set([...txtIdx.plates]),
      amounts: new Set([...txtIdx.amounts]),
      plain: new Set([...kwIdx.plain, ...txtIdx.plain]),
      other: new Set([...kwIdx.other, ...txtIdx.other])
    };
    const blob = [e.title, e.keywords, e.answer].join(' ');
    return {
      ...e,
      _norm: normalize(blob),
      _terms: new Set(termsOf(blob)),
      _numIdx: merged
    };
  });

  const update = () => {
    const q = input.value.trim();
    const { matches, intent, numToks, outcome, missingFields } = searchEntries(q, entries);
    if (!matches.length) {
      const hasRef = numToks.some(t => t.kind === 'trip_id');
      const hasNum = numToks.length > 0;
      const distinctKinds = new Set(numToks.map(t => t.kind)).size;
      if (outcome === 'missing_condition') {
        const labels = missingFields.map(f => FIELD_LABEL_AR[f] || f).join(' و');
        status.textContent = labels
          ? `غير موجود (شرط ناقص): يجب تحديد قيمة ${labels} لإثبات المطابقة؛ لا يُستخدَم رقم من حقل آخر لإكمال شرط مفقود.`
          : 'غير موجود (شرط ناقص): ذكرت شرطًا إلزاميًا غير مكتمل دون قيمة محددة لإثبات المطابقة.';
      } else if (outcome === 'empty_intent') {
        status.textContent = 'غير موجود (شرط ناقص): ذكرت عبارة تجاهل أو حصر فقط دون تحديد هدف البحث المطلوب.';
      } else if (outcome === 'unlinked_records') {
        status.textContent = distinctKinds >= 3
          ? 'غير موجود (غير مثبت في السجل نفسه): وُجدت القيم الثلاث المطلوبة في سجلات متفرقة، لكن لا يوجد دليل على أنها من السجل نفسه.'
          : 'غير موجود (غير مثبت في السجل نفسه): وُجدت القيم المطلوبة في سجلات متفرقة، لكن لا يوجد دليل على أنها من السجل نفسه.';
      } else {
        status.textContent = hasRef
          ? 'غير موجود (غير مطابق): لم يُعثر على معرّف رحلة أو سند مطابق تمامًا بالأصفار الأولى داخل الدليل العام.'
          : hasNum
            ? 'غير موجود (غير مطابق): لم يُعثر على سجل أو مبلغ أو لوحة مطابقة داخل الدليل العام.'
            : 'غير موجود (غير مطابق): لم توجد إجابة مطابقة داخل الدليل العام. جرّب كلمة مفتاحية عامة مثل: الديزل أو قيود أو التتبّع الحي.';
      }
      box.replaceChildren();
      return;
    }
    status.textContent = q
      ? (intent.hasNegation || intent.hasFocusScope)
        ? `متطابق — نتائج الدليل العام (${matches.length}) — محلية وثابتة دون API حي (وفق نطاق الحصر والتجاهل المحدد).`
        : `متطابق — نتائج الدليل العام (${matches.length}) — محلية وثابتة دون API حي.`
      : `أبرز إجابات الدليل العام (${matches.length} من ${entries.length}).`;
    renderCards(box, matches);
  };

  input.addEventListener('input', update);
  for (const btn of document.querySelectorAll('[data-q]')) {
    btn.addEventListener('click', () => {
      input.value = btn.dataset.q || '';
      update();
      input.focus();
    });
  }
  update();
}

init().catch(() => {
  const status = document.getElementById('help-status');
  if (status) status.textContent = 'تعذّر تحميل بيانات الدليل المحلي.';
});

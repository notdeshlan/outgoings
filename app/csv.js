// Statement parsing and keyword categorising. Pure functions, no DOM, so they can be tested in Node.
(function (root) {
  const pad = n => String(n).padStart(2, '0');
  function validIso(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    const x = new Date(y, m - 1, d);
    return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d;
  }

  function parseCSV(text) {
    text = String(text).replace(/^﻿/, '');
    const head = text.split(/\r?\n/).slice(0, 10).join('\n');
    const delim = [',', ';', '\t'].map(d => [d, head.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.map(r => r.map(c => c.trim())).filter(r => r.some(c => c));
  }

  function parseNum(raw) {
    let s = String(raw == null ? '' : raw).trim();
    if (!s) return NaN;
    let neg = /^\(.*\)$/.test(s) || /\bDR\b/i.test(s) || /-\s*$/.test(s);
    s = s.replace(/[^\d,.\-]/g, '');
    if (s.includes('-')) neg = true;
    s = s.replace(/-/g, '');
    if (!/\d/.test(s)) return NaN;
    const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
    if (lc > -1 && ld > -1) s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (lc > -1) s = s.replace(/,(?=\d{1,2}$)/, '.').replace(/,/g, '');
    const v = parseFloat(s);
    return isNaN(v) ? NaN : neg ? -v : v;
  }

  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  // South African statements write day first, so 05/11/2026 is 5 November.
  function parseAnyDate(raw, fallbackYear) {
    const s = String(raw || '').trim(); let m;
    const mk = (y, mo, d) => { if (y < 100) y += 2000; const v = y + '-' + pad(mo) + '-' + pad(d); return validIso(v) ? v : ''; };
    if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/))) return mk(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(\d{4})(\d{2})(\d{2})$/))) return mk(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/))) return mk(+m[3], +m[2], +m[1]);
    if ((m = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3})[A-Za-z]*[\s,-]*(\d{2,4})?/)) && MON[m[2].toLowerCase()])
      return mk(m[3] ? +m[3] : (fallbackYear || new Date().getFullYear()), MON[m[2].toLowerCase()], +m[1]);
    return '';
  }

  function detectMap(table) {
    for (let r = 0; r < Math.min(25, table.length); r++) {
      const cells = table[r].map(c => c.toLowerCase());
      const find = (re, not) => cells.findIndex((c, i) => !(not || []).includes(i) && re.test(c));
      const date = find(/date|datum/);
      if (date < 0) continue;
      const debit = find(/debit|withdraw|money out|paid out/, [date]);
      const credit = find(/credit|deposit|money in|paid in/, [date]);
      const amount = find(/amount|value|bedrag/, [date, debit, credit]);
      if (amount < 0 && debit < 0) continue;
      let description = find(/desc|narrat|detail|particular|reference|beskrywing|transaction/, [date, debit, credit, amount]);
      if (description < 0) description = textiestColumn(table, r + 1, [date, debit, credit, amount]);
      return { headerRow: r, date, description, amount, debit, credit, debitsNegative: true };
    }
    return null;
  }
  function textiestColumn(table, from, skip) {
    const data = table.slice(from, from + 20);
    const width = Math.max(0, ...data.map(r => r.length));
    let best = -1, bestLen = 0;
    for (let i = 0; i < width; i++) {
      if (skip.includes(i)) continue;
      const len = data.reduce((a, row) => a + (row[i] && isNaN(parseNum(row[i])) && !parseAnyDate(row[i]) ? row[i].length : 0), 0);
      if (len > bestLen) { bestLen = len; best = i; }
    }
    return best;
  }

  function csvRows(table, map) {
    const col = n => Number.isInteger(n) && n >= 0 ? n : -1;
    const di = col(map.date), de = col(map.description), am = col(map.amount), db = col(map.debit), cr = col(map.credit);
    if (di < 0 || (am < 0 && db < 0)) return null;
    const rows = [];
    for (const r of table.slice(Math.max(0, (Number(map.headerRow) || 0) + 1))) {
      const date = parseAnyDate(r[di]);
      if (!date) continue;
      const description = ((de >= 0 ? r[de] : '') || r.filter((c, i) => i !== di && isNaN(parseNum(c))).join(' ')).replace(/\s+/g, ' ').trim();
      if (am >= 0) {
        const v = parseNum(r[am]);
        if (isNaN(v) || v === 0) continue;
        rows.push({ date, description, amount: Math.abs(v), out: map.debitsNegative === false ? v > 0 : v < 0 });
      } else {
        const d = parseNum(r[db]), c = cr >= 0 ? parseNum(r[cr]) : NaN;
        if (!isNaN(d) && d !== 0) rows.push({ date, description, amount: Math.abs(d), out: true });
        else if (!isNaN(c) && c !== 0) rows.push({ date, description, amount: Math.abs(c), out: false });
      }
    }
    return rows;
  }

  // Order matters: the first match wins (Uber Eats before Uber, gyms before generic health).
  const CATEGORY_RULES = [
    [/uber ?eats|mr ?d\b|mr ?delivery|kfc|mcdonald|nando|steers|wimpy|spur\b|debonairs|roman'?s|ocean basket|starbucks|vida e|seattle coffee|kauai|fishaways|burger king|restaurant|cafe|coffee|pizza|sushi/i, 'Eating out'],
    [/checkers|pick ?n ?pay|\bpnp\b|woolworths|woolies|\bspar\b|shoprite|food lover|boxer|makro|usave|ok foods|food ?zone|fruit ?& ?veg/i, 'Groceries'],
    [/engen|\bshell\b|\bbp\b|caltex|sasol|totalenergies|\btotal\b|astron|fuel|petrol|garage/i, 'Fuel'],
    [/\buber\b|\bbolt\b|gautrain|taxi|e-?toll|sanral|parking|\btoll\b|flysafair|lift airline|airlink|safair/i, 'Transport'],
    [/netflix|showmax|dstv|multichoice|disney|youtube|spotify|apple ?music|deezer|prime video|amazon prime|bbc|britbox/i, 'Streaming'],
    [/vodacom|\bmtn\b|telkom|cell ?c|\brain\b|airtime|data bundle|afrihost|webafrica|vumatel|openserve|fibre/i, 'Airtime & data'],
    [/eskom|electricity|prepaid elec|municipal|city of|\brates\b|water ?&|joburg water|city power/i, 'Utilities'],
    [/virgin active|planet fitness|\bgym\b|clicks|dis-?chem|pharm|doctor|\bdr\b|medical|hospital|netcare|mediclinic|life healthcare|discovery health|bonitas|momentum health|dentist|optometr/i, 'Health'],
    [/insur|outsurance|santam|old mutual|sanlam|discovery insure|king price|miway|hollard|assupol|1life|clientele|budget ins|dialdirect|first for women|premium/i, 'Insurance'],
    [/\brent\b|\bbond\b|levy|home ?loan|body corporate/i, 'Housing'],
    [/google|microsoft|apple\.com|icloud|adobe|github|openai|anthropic|dropbox|canva|notion|steam games|playstation net/i, 'Software'],
    [/ster ?kinekor|nu ?metro|computicket|quicket|howler|ticket|steam|playstation|xbox|nintendo|betway|hollywoodbets/i, 'Entertainment'],
    [/takealot|amazon|shein|temu|superbalist|mr ?price|\bpep\b|ackermans|edgars|truworths|foschini|\bgame\b|incredible|builders|cashbuild|bash\b|h ?& ?m|zara|cotton on/i, 'Shopping'],
    [/unisa|university|\bwits\b|\bup\b tuition|tuition|school fee|udemy|coursera/i, 'Education'],
    [/\bfee\b|fees|charge|admin|monthly acc|service fee|bank charges|notific|sms|cash ?send fee|atm/i, 'Bank fees'],
  ];
  const RECURRING = /debit order|\bacb\b|\bd\/o\b|netflix|showmax|dstv|spotify|youtube premium|disney|apple ?music|icloud|google one|insur|premium|subscription|virgin active|planet fitness|\bgym\b|medical aid|policy|vodacom contract|contract/i;
  const TRANSFER = /transfer|\btrf\b|\bib (payment|transfer)|own account|credit ?card (payment|repay)|savings|invest|\btfsa\b|easy ?equities|satrix|unit trust|\bshyft\b/i;
  const NOISE = /\b(pos|ib|card|purchase|debit order|acb debit|acb|debit|cheque card|chq card|internet|digital|notific\w*|settlement|recurring|international|transaction|local|pmt|payment to|payment)\b/gi;

  function cleanMerchant(desc) {
    let s = String(desc || '').replace(NOISE, ' ').replace(/\b[\dxX*#\/:.-]{3,}\b/g, ' ').replace(/[*#|]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    if (!s) s = String(desc || '').trim();
    s = s.split(' ').slice(0, 4).join(' ').toLowerCase();
    return s.replace(/(^|[\s(&-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).slice(0, 80) || 'Bank payment';
  }
  function categorise(desc, learned) {
    const merchant = cleanMerchant(desc);
    const known = learned && learned.get(merchant.toLowerCase());
    const rule = CATEGORY_RULES.find(([re]) => re.test(desc));
    return {
      merchant,
      category: known || (rule ? rule[1] : 'Other'),
      recurring: RECURRING.test(desc),
      transfer: TRANSFER.test(desc),
    };
  }

  const api = { parseCSV, parseNum, parseAnyDate, detectMap, csvRows, cleanMerchant, categorise, validIso };
  if (typeof module !== 'undefined') module.exports = api; else root.OutgoingsCSV = api;
})(typeof self !== 'undefined' ? self : this);

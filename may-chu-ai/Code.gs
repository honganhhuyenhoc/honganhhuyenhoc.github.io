/**
 * HỒNG ANH HUYỀN HỌC – MÁY CHỦ AI TRUNG GIAN (Google Apps Script Web App)
 * Tác giả: Dương Hồng Anh · 0936326983
 *
 * Việc của tệp này: nhận lá số từ app, gọi Gemini hoặc Claude bằng KHOÁ CỦA BẠN
 * (khoá cất trong Script Properties, người dùng không nhìn thấy), trả lời luận giải về app.
 *
 * CÀI ĐẶT (làm một lần):
 *  1. script.google.com → Dự án mới → xoá hết code mẫu → dán toàn bộ tệp này → Lưu.
 *  2. Chọn hàm "setup" ở thanh trên → Chạy → cấp quyền. Hàm này tạo sẵn các thuộc tính mẫu.
 *  3. Cài đặt dự án (bánh răng) → Thuộc tính tập lệnh (Script Properties) → điền:
 *       PROVIDER        gemini (Gemini trước, Claude dự phòng) hoặc claude (Claude trước, Gemini dự phòng)
 *       GEMINI_API_KEY  khoá từ aistudio.google.com/apikey (nếu dùng Gemini)
 *       GEMINI_MODEL    gemini-3.5-flash   (nhanh, ổn định; đổi tên model khi Google ra bản mới)
 *       CLAUDE_API_KEY  khoá từ console.anthropic.com (nếu dùng Claude)
 *       CLAUDE_MODEL    claude-haiku-5-5  (nhanh, rẻ; muốn hay hơn dùng claude-sonnet-5-5)
 *       DAILY_LIMIT     300   (tổng lượt luận giải mỗi ngày cho mọi người)
 *       ACCESS_CODE     để trống = ai cũng dùng; điền mã = chỉ ai có mã mới dùng
 *  4. Chọn hàm "testAI" → Chạy → xem Nhật ký thực thi có lời chào là khoá đúng.
 *  5. Triển khai → Tùy chọn triển khai mới → Loại: Ứng dụng web
 *       Thực thi với tư cách: Tôi · Người có quyền truy cập: Bất kỳ ai → Triển khai
 *     Chép link kết thúc bằng /exec, dán vào tệp config.js trên GitHub.
 *  Sửa code xong: Triển khai → Quản lý bản triển khai → bút chì → Phiên bản: Mới → Triển khai
 *  (giữ nguyên link /exec, không phải sửa config.js).
 */

const P = () => PropertiesService.getScriptProperties();
const TZ = 'Asia/Ho_Chi_Minh';
const MAX_PROMPT = 60000; // ký tự – lá số đầy đủ của app khoảng 15–25 nghìn

/** App gọi vào đây */
function doPost(e) {
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const p = P();
    if (req.app !== 'hahh') throw new Error('Yêu cầu không đến từ app Hồng Anh Huyền Học.');
    if (req.action === 'kt_update' || req.action === 'kt_start') return json_(ktUpdateFromApp_(req));
    const code = (p.getProperty('ACCESS_CODE') || '').trim();
    if (code && String(req.code || '').trim() !== code) throw new Error('Cần mã truy cập đúng. Vào “Cài đặt AI” trong app để nhập mã tác giả cấp.');
    const order = order_(p);
    if (!order.length) throw new Error('Máy chủ chưa có khoá AI nào (GEMINI_API_KEY hoặc CLAUDE_API_KEY).');
    if (req.ping) {
      // thử từng nhà cung cấp có khoá, báo cái nào dùng được
      const rep = order.map(function (pv) {
        try { const t = run_(pv, 'Chỉ trả lời đúng hai chữ: "Sẵn sàng".', p, true); return NAME_[pv] + ': ✓ ' + String(t).trim().slice(0, 40); }
        catch (e) { return NAME_[pv] + ': ✗ ' + e.message; }
      });
      ['gemini', 'claude'].forEach(function (pv) { if (order.indexOf(pv) < 0) rep.push(NAME_[pv] + ': chưa có khoá'); });
      return json_({ ok: /✓/.test(rep.join()), text: 'Kết nối thành công. ' + rep.join(' · '), error: rep.join(' · '), order: order, left: left_(p) });
    }
    const prompt = String(req.prompt || '');
    if (!prompt) throw new Error('Không có nội dung lá số.');
    if (prompt.length > MAX_PROMPT) throw new Error('Lá số quá dài, hãy hỏi từng phần.');
    count_(p);
    // gọi lần lượt: nhà cung cấp chính → dự phòng (chỉ những bên đã có khoá)
    let text = '', used = '', errs = [];
    const t0 = Date.now(); LAST_USAGE_ = { inTok: 0, outTok: 0 };
    for (let i = 0; i < order.length && !text; i++) {
      try { text = run_(order[i], prompt, p, false); used = order[i]; }
      catch (e) { errs.push(NAME_[order[i]] + ': ' + e.message); console.warn(errs[errs.length - 1]); }
    }
    const pr = price_(text ? LAST_MODEL_ : '', LAST_USAGE_.inTok, p);
    const usd = Math.round((LAST_USAGE_.inTok * pr[0] + LAST_USAGE_.outTok * pr[1]) / 1e6 * 1e6) / 1e6;
    stat_(p, { used: used, fallback: !!used && used !== order[0], ms: Date.now() - t0, len: prompt.length, ver: req.ver, err: text ? '' : errs.join(' | '),
      inTok: text ? LAST_USAGE_.inTok : 0, outTok: text ? LAST_USAGE_.outTok : 0, usd: text ? usd : 0 });
    if (!text) throw new Error(errs.join(' | '));
    const provider = used;
    out = { ok: true, text: text, provider: provider, fallback: used !== order[0] };
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return json_(out);
}

/** Mở link /exec trên trình duyệt để xem máy chủ còn sống không */
function doGet(e) {
  const p = P();
  if (e && e.parameter && e.parameter.kt_status) return json_(ktStatusPublic_());
  if (e && e.parameter && e.parameter.kt) return json_(ktRules_());
  return json_({ ok: true, app: 'Hồng Anh Huyền Học – máy chủ AI', order: order_(p), left_today: left_(p) });
}

/* ---------- Chọn nhà cung cấp ---------- */
const NAME_ = { gemini: 'Gemini', claude: 'Claude' };
// PROVIDER = gemini (mặc định: Gemini trước, Claude dự phòng) | claude (Claude trước, Gemini dự phòng)
function order_(p) {
  const first = (p.getProperty('PROVIDER') || 'gemini').toLowerCase() === 'claude' ? 'claude' : 'gemini';
  const list = first === 'claude' ? ['claude', 'gemini'] : ['gemini', 'claude'];
  return list.filter(function (pv) { return !!p.getProperty(pv === 'claude' ? 'CLAUDE_API_KEY' : 'GEMINI_API_KEY'); });
}
function run_(pv, prompt, p, short) {
  return pv === 'claude' ? callClaude_(prompt, p, short ? 30 : 6000) : callGemini_(prompt, p);
}

/* ---------- Gọi Gemini ---------- */
// Thử model chính; nếu Google báo quá tải/hết hạn mức (429, 5xx) thì đợi chút rồi thử model dự phòng.
function callGemini_(prompt, p) {
  const key = p.getProperty('GEMINI_API_KEY');
  if (!key) throw new Error('Máy chủ chưa có GEMINI_API_KEY.');
  const main = p.getProperty('GEMINI_MODEL') || 'gemini-3.5-flash';
  const backup = p.getProperty('GEMINI_FALLBACK') || 'gemini-3.5-flash-lite';
  const plan = [main, main, backup, backup];
  let last = '';
  for (let i = 0; i < plan.length; i++) {
    if (i) Utilities.sleep(i * 1200);
    const res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(plan[i]) + ':generateContent', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { 'x-goog-api-key': key },
      payload: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }] })
    });
    const st = res.getResponseCode(), body = parse_(res.getContentText());
    if (st === 200) {
      LAST_MODEL_ = plan[i];
      const u = body.usageMetadata || {};
      LAST_USAGE_ = { inTok: u.promptTokenCount || 0, outTok: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
      const parts = (((body.candidates || [])[0] || {}).content || {}).parts || [];
      const text = parts.filter(function (x) { return x.text && !x.thought; }).map(function (x) { return x.text; }).join('');
      if (text) return text;
      last = 'Gemini không trả lời (có thể bị bộ lọc an toàn chặn). Thử đổi câu hỏi.';
      continue;
    }
    last = httpMsg_('Gemini', st, body && body.error && body.error.message);
    console.warn('Gemini ' + plan[i] + ' HTTP ' + st + ': ' + ((body && body.error && body.error.message) || '').slice(0, 200));
    if (!(st === 429 || st >= 500)) break;   // lỗi khoá/model thì không thử lại
  }
  throw new Error(last || 'Gemini đang quá tải, thử lại sau ít phút.');
}

/* ---------- Gọi Claude ---------- */
function callClaude_(prompt, p, maxTokens) {
  const key = p.getProperty('CLAUDE_API_KEY');
  if (!key) throw new Error('Máy chủ chưa có CLAUDE_API_KEY.');
  const model = p.getProperty('CLAUDE_MODEL') || 'claude-haiku-5-5';
  let res, st, body;
  for (let i = 0; i < 2; i++) {
    if (i) Utilities.sleep(1500);
    res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      // thinking: tắt chế độ suy nghĩ ngầm – nếu bật, Haiku 5.5 có thể dùng hết token để nghĩ mà không viết được bài
      payload: JSON.stringify({ model: model, max_tokens: maxTokens || 6000, thinking: { type: 'disabled' }, messages: [{ role: 'user', content: prompt }] })
    });
    st = res.getResponseCode(); body = parse_(res.getContentText());
    if (!(st === 429 || st === 529 || st >= 500)) break;
  }
  if (st !== 200) throw new Error(httpMsg_('Claude', st, body && body.error && body.error.message));
  LAST_MODEL_ = model;
  LAST_USAGE_ = { inTok: (body.usage && body.usage.input_tokens) || 0, outTok: (body.usage && body.usage.output_tokens) || 0 };
  const text = (body.content || []).filter(function (x) { return x.type === 'text'; }).map(function (x) { return x.text; }).join('');
  if (!text) throw new Error(body.stop_reason === 'max_tokens' ? 'Claude hết số token cho phép trước khi viết xong.' : 'Claude không trả lời. Thử lại sau.');
  return text;
}

/* ---------- Giới hạn lượt mỗi ngày ---------- */
function count_(p) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const day = Utilities.formatDate(new Date(), TZ, 'yyyyMMdd'), k = 'COUNT_' + day;
    const lim = Number(p.getProperty('DAILY_LIMIT') || 300), n = Number(p.getProperty(k) || 0);
    if (n >= lim) throw new Error('Hôm nay máy chủ đã dùng hết ' + lim + ' lượt luận giải chung. Mai thử lại, hoặc nhập khoá Gemini riêng trong “Cài đặt AI”.');
    p.setProperty(k, String(n + 1));
    Object.keys(p.getProperties()).forEach(function (x) { if (x.indexOf('COUNT_') === 0 && x !== k) p.deleteProperty(x); });
  } finally { lock.releaseLock(); }
}
function left_(p) {
  const k = 'COUNT_' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd');
  return Math.max(0, Number(p.getProperty('DAILY_LIMIT') || 300) - Number(p.getProperty(k) || 0));
}

/* ---------- Thống kê lượt dùng ra Google Sheet ----------
 * Chỉ ghi số liệu kỹ thuật: thời điểm, AI nào luận, có phải dự phòng không, thời gian, độ dài.
 * KHÔNG ghi tên, ngày giờ sinh hay nội dung lá số của người dùng.
 * Chạy hàm initStats một lần để tạo bảng tính (cần cấp quyền Google Sheets).
 */
let LAST_MODEL_ = '', LAST_USAGE_ = { inTok: 0, outTok: 0 };
const STAT_HEAD = ['Thời điểm', 'Ngày', 'Kết quả', 'Dự phòng?', 'Model', 'Thời gian (giây)', 'Độ dài lá số', 'Phiên bản app', 'Lỗi (nếu có)',
  'Token vào', 'Token ra', 'Chi phí (USD)', 'Chi phí (đ)'];
// Giá USD cho 1 triệu token [vào, ra] theo bảng giá Claude API (12/2026). Gemini gói miễn phí = 0.
// Muốn sửa giá: thêm thuộc tính CLAUDE_PRICE_IN / CLAUDE_PRICE_OUT; đổi tỷ giá: thuộc tính USD_VND (mặc định 26000).
function price_(model, inTok, p) {
  const m = String(model || '').toLowerCase();
  if (!/claude/.test(m)) return [0, 0];
  const pin = Number(p.getProperty('CLAUDE_PRICE_IN') || 0), pout = Number(p.getProperty('CLAUDE_PRICE_OUT') || 0);
  if (pin || pout) return [pin, pout];
  if (/haiku-5/.test(m)) return inTok > 100000 ? [0.5, 2.5] : [0.1, 0.5];
  if (/haiku/.test(m)) return [1, 5];
  if (/sonnet/.test(m)) return [2, 10];
  if (/opus/.test(m)) return [4, 20];
  return [2, 10];
}
function stat_(p, s) {
  const id = p.getProperty('STATS_SHEET_ID'); if (!id) return;
  try {
    const sh = SpreadsheetApp.openById(id).getSheetByName('Nhật ký');
    const now = new Date();
    sh.appendRow([now, Utilities.formatDate(now, TZ, 'yyyy-MM-dd'), s.used ? NAME_[s.used] : 'Lỗi', s.fallback ? 'có' : '',
      s.used ? LAST_MODEL_ : '', Math.round(s.ms / 100) / 10, s.len, String(s.ver || '').split(' ')[0], String(s.err || '').slice(0, 300),
      s.inTok, s.outTok, s.usd, Math.round(s.usd * Number(p.getProperty('USD_VND') || 26000))]);
  } catch (e) { console.warn('Không ghi được thống kê: ' + e.message); }
}
/** Chạy 1 lần: tạo bảng tính thống kê (hoặc dùng lại nếu đã có) */
function initStats() {
  const p = P();
  let ss = null, id = p.getProperty('STATS_SHEET_ID');
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) { ss = SpreadsheetApp.create('Hồng Anh Huyền Học – Thống kê AI'); p.setProperty('STATS_SHEET_ID', ss.getId()); }
  ss.setSpreadsheetTimeZone(TZ);
  let log = ss.getSheetByName('Nhật ký');
  if (!log) { log = ss.getSheets()[0]; log.setName('Nhật ký'); }
  log.getRange(1, 1, 1, STAT_HEAD.length).setValues([STAT_HEAD]).setFontWeight('bold').setBackground('#0b1738').setFontColor('#f0d28a');
  log.setFrozenRows(1); log.getRange('A:A').setNumberFormat('dd/MM/yyyy HH:mm:ss'); 
  log.setColumnWidths(1, STAT_HEAD.length, 120); log.setColumnWidth(9, 300);
  let sum = ss.getSheetByName('Tổng hợp') || ss.insertSheet('Tổng hợp', 0);
  sum.clear();
  sum.getRange('A1').setValue('HỒNG ANH HUYỀN HỌC – THỐNG KÊ LUẬN GIẢI AI').setFontWeight('bold').setFontSize(14);
  sum.getRange('A3:B3').setValues([['Chỉ số', 'Giá trị']]).setFontWeight('bold').setBackground('#0b1738').setFontColor('#f0d28a');
  sum.getRange('A4:B16').setValues([
    ['Tổng lượt luận giải', "=COUNTA('Nhật ký'!C2:C)"],
    ['Gemini luận', "=COUNTIF('Nhật ký'!C2:C;\"Gemini\")"],
    ['Claude luận', "=COUNTIF('Nhật ký'!C2:C;\"Claude\")"],
    ['Phải dùng dự phòng', "=COUNTIF('Nhật ký'!D2:D;\"có\")"],
    ['Lỗi (không AI nào trả lời)', "=COUNTIF('Nhật ký'!C2:C;\"Lỗi\")"],
    ['Hôm nay', "=COUNTIF('Nhật ký'!B2:B;TEXT(TODAY();\"yyyy-mm-dd\"))"],
    ['Thời gian trung bình (giây)', "=IFERROR(ROUND(AVERAGE('Nhật ký'!F2:F);1);0)"],
    ['Tổng token Claude (vào + ra)', "=SUMIFS('Nhật ký'!J2:J;'Nhật ký'!C2:C;\"Claude\")+SUMIFS('Nhật ký'!K2:K;'Nhật ký'!C2:C;\"Claude\")"],
    ['Chi phí Claude hôm nay (đ)', "=SUMIFS('Nhật ký'!M2:M;'Nhật ký'!A2:A;\">=\"&TODAY())"],
    ['Chi phí Claude tháng này (đ)', "=SUMIFS('Nhật ký'!M2:M;'Nhật ký'!A2:A;\">=\"&(EOMONTH(TODAY();-1)+1))"],
    ['Chi phí Claude từ trước tới nay (đ)', "=SUM('Nhật ký'!M2:M)"],
    ['Chi phí trung bình mỗi lượt Claude (đ)', "=IFERROR(ROUND(SUM('Nhật ký'!M2:M)/COUNTIF('Nhật ký'!C2:C;\"Claude\"));0)"],
    ['Tổng token Gemini (miễn phí)', "=SUMIFS('Nhật ký'!J2:J;'Nhật ký'!C2:C;\"Gemini\")+SUMIFS('Nhật ký'!K2:K;'Nhật ký'!C2:C;\"Gemini\")"]
  ]);
  sum.getRange('D3').setValue('Theo ngày').setFontWeight('bold');
  sum.getRange('D4').setFormula("=IFERROR(QUERY('Nhật ký'!B2:C;\"select B, count(B) where B is not null group by B pivot C order by B desc label B 'Ngày'\";0);\"Chưa có lượt nào\")");
  sum.setColumnWidth(1, 260); sum.setColumnWidth(4, 110);
  sum.getRange('D5:D1000').setNumberFormat('dd/MM/yyyy'); log.getRange('B2:B').setNumberFormat('dd/MM/yyyy');
  sum.getRange('B11:B16').setNumberFormat('#,##0'); log.getRange('J2:K').setNumberFormat('#,##0'); log.getRange('L2:L').setNumberFormat('0.000000'); log.getRange('M2:M').setNumberFormat('#,##0');
  sum.getRange('A18').setValue('Gemini dùng gói miễn phí nên tính 0 đ. Giá Claude: Haiku 5.5 = 0,10/0,50 USD, Sonnet 5.5 = 2/10 USD cho 1 triệu token vào/ra. Tỷ giá: thuộc tính USD_VND (mặc định 26.000).').setFontStyle('italic').setFontColor('#666666');
  // trang mẫu ngôn ngữ có thể dùng dấu phẩy thay chấm phẩy: thử lại nếu công thức lỗi
  SpreadsheetApp.flush();
  if (/#ERROR|#NAME/.test(String(sum.getRange('B4').getDisplayValue()))) {
    sum.getRange('B4:B16').getFormulas().forEach(function (r, i) { sum.getRange(4 + i, 2).setFormula(r[0].replace(/;/g, ',')); });
    sum.getRange('D4').setFormula(sum.getRange('D4').getFormula().replace(/;/g, ','));
  }
  Logger.log('Bảng thống kê: ' + ss.getUrl());
  return ss.getUrl();
}

/* ---------- Tiện ích ---------- */
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function parse_(t) { try { return JSON.parse(t); } catch (e) { return {}; } }
function httpMsg_(who, st, m) {
  if (st === 400 && /key/i.test(m || '')) return who + ': khoá API trên máy chủ không hợp lệ.';
  if (st === 401 || st === 403) return who + ': khoá API trên máy chủ sai hoặc chưa được cấp quyền.';
  if (st === 404) return who + ': không tìm thấy model, kiểm tra GEMINI_MODEL / CLAUDE_MODEL.';
  if (st === 429) return who + ' đang hết hạn mức hoặc quá tải, thử lại sau ít phút.';
  if (st >= 500) return who + ' đang quá tải, thử lại sau ít phút.';
  return who + ' báo lỗi ' + st + (m ? ': ' + m : '');
}

/** Chạy 1 lần: tạo các thuộc tính mẫu (không ghi đè cái đã có) */
function setup() {
  const p = P(), cur = p.getProperties();
  // Ô Thuộc tính tập lệnh không cho lưu giá trị trống, nên chỉ tạo các dòng có sẵn giá trị.
  // Khi cần: tự thêm GEMINI_API_KEY, CLAUDE_API_KEY, ACCESS_CODE bằng nút "Thêm thuộc tính tập lệnh".
  const def = { PROVIDER: 'gemini', GEMINI_MODEL: 'gemini-3.5-flash', CLAUDE_MODEL: 'claude-haiku-5-5', DAILY_LIMIT: '300' };
  Object.keys(def).forEach(function (k) { if (!(k in cur)) p.setProperty(k, def[k]); });
  Logger.log('Đã tạo thuộc tính mẫu. Vào Cài đặt dự án → Thuộc tính tập lệnh để điền khoá API.');
}

/** Chạy thử khoá trước khi triển khai */
function testAI() {
  const p = P();
  order_(p).forEach(function (pv) {
    try { Logger.log(NAME_[pv] + ' trả lời: ' + run_(pv, 'Chào bằng một câu tiếng Việt.', p, true)); }
    catch (e) { Logger.log(NAME_[pv] + ' lỗi: ' + e.message); }
  });
}

/** Đặt model Gemini đang dùng (chạy 1 lần khi muốn đổi model) */
function setModel() { P().setProperty('GEMINI_MODEL', 'gemini-3.5-flash'); Logger.log('GEMINI_MODEL = ' + P().getProperty('GEMINI_MODEL')); }


/* =====================================================================
 * KHO KIẾN THỨC – đọc bài trong thư mục Google Drive, rút cách luận, đưa vào app
 * ---------------------------------------------------------------------
 * Tải vào thư mục Drive bất kỳ: ảnh, PDF, Word, Google Docs, tệp chữ, ghi âm, video (nặng cũng được).
 * Khi đủ tài liệu, BẤM MỘT LẦN:
 *   • trong app: Cài đặt AI → "Cập nhật kiến thức" (cần mã KT_ADMIN_CODE), hoặc
 *   • trong Apps Script: chọn hàm capNhatNgay → Chạy.
 * Máy chủ tự đọc hết thư mục, chia nhiều lượt nối nhau (mỗi lượt ≤ 5 phút) cho tới khi xong.
 * Tệp nặng được chuyển từng đoạn 8 MB sang kho tệp của Gemini, nên ghi âm / video dài vẫn đọc được.
 * Không có lịch tự chạy theo giờ.
 * KHOÁ RIÊNG: thêm Thuộc tính tập lệnh KT_GEMINI_API_KEY = khoá Gemini tạo trong MỘT DỰ ÁN GOOGLE MỚI
 *   (aistudio.google.com/apikey → Create API key → "in new project"). Hạn mức tính theo dự án, nên việc đọc kho
 *   không ăn vào lượt luận giải của người dùng app. Chưa có khoá riêng thì dùng chung GEMINI_API_KEY.
 * GIỚI HẠN CHI TIÊU: mỗi tháng tối đa KT_MAIN_CAP lượt gọi model chính (mặc định 300); quá thì tự dùng bản nhẹ tới hết tháng.
 * Muốn tắt một cách luận: bỏ dấu tích ở cột "Bật" trong Sheet. Muốn sửa lời: sửa thẳng trong Sheet.
 * ===================================================================== */
const KT_FOLDER_DEFAULT = '1E5NdBSP65PumEthcxl2FZhxIQVpGQfy2';
const KT_HEAD = ['Mã', 'Bật', 'Chủ đề', 'Tiêu đề', 'Lời luận', 'Điều kiện (JSON)', 'Tệp nguồn', 'File ID', 'Ngày thêm', 'Ghi chú'];
const KT_DONE_HEAD = ['File ID', 'Tên tệp', 'Ngày xử lý', 'Số cách luận', 'Kết quả'];
const KT_TOPICS = ['Con người bạn', 'Tiền bạc và công việc', 'Tình cảm, hôn nhân', 'Gia đình, người thân', 'Nhà cửa, sức khỏe', 'Đời sống tinh thần', 'Năm đang xem'];
const KT_CUNG = ['Mệnh', 'Phụ Mẫu', 'Phúc Đức', 'Điền Trạch', 'Quan Lộc', 'Nô Bộc', 'Thiên Di', 'Tật Ách', 'Tài Bạch', 'Tử Tức', 'Phu Thê', 'Huynh Đệ', 'Thân', 'Tiểu hạn', 'Đại hạn', 'Lưu đại hạn', 'Nguyệt hạn', 'bất kỳ'];
const KT_LUU = ['Lưu Thái Tuế', 'Lưu Tang Môn', 'Lưu Bạch Hổ', 'Lưu Điếu Khách', 'Lưu Tuế Phá', 'Lưu Lộc Tồn', 'Lưu Kình Dương', 'Lưu Đà La',
  'Lưu Hóa Lộc', 'Lưu Hóa Quyền', 'Lưu Hóa Khoa', 'Lưu Hóa Kỵ', 'Lưu Thiên Mã', 'Lưu Đào Hoa', 'Lưu Hồng Loan', 'Lưu Thiên Hỷ', 'Lưu Thiên Khốc', 'Lưu Thiên Hư',
  'Lưu Thiên Khôi', 'Lưu Thiên Việt', 'Lưu Văn Xương', 'Lưu Văn Khúc',
  'Đại vận Hóa Lộc', 'Đại vận Hóa Quyền', 'Đại vận Hóa Khoa', 'Đại vận Hóa Kỵ',
  'Nguyệt Hóa Lộc', 'Nguyệt Hóa Quyền', 'Nguyệt Hóa Khoa', 'Nguyệt Hóa Kỵ'];
const KT_STARS = 'Tử Vi, Thiên Cơ, Thái Dương, Vũ Khúc, Thiên Đồng, Liêm Trinh, Thiên Phủ, Thái Âm, Tham Lang, Cự Môn, Thiên Tướng, Thiên Lương, Thất Sát, Phá Quân, ' +
  'Hóa Lộc, Hóa Quyền, Hóa Khoa, Hóa Kỵ, Lộc Tồn, Kình Dương, Đà La, Hỏa Tinh, Linh Tinh, Địa Không, Địa Kiếp, Thiên Không, Văn Xương, Văn Khúc, Tả Phù, Hữu Bật, ' +
  'Thiên Khôi, Thiên Việt, Thiên Mã, Đào Hoa, Hồng Loan, Thiên Hỷ, Thiên Diêu (Thiên Riêu), Thiên Hình, Cô Thần, Quả Tú, Long Trì, Phượng Các, Hoa Cái, Giải Thần, ' +
  'Ân Quang, Thiên Quý, Tam Thai, Bát Tọa, Thai Phụ, Phong Cáo, Thiên Quan, Thiên Phúc, Thiên Đức, Nguyệt Đức, Quốc Ấn, Đường Phù, Thiên Giải, Địa Giải, Thiên Y, ' +
  'Thiên Khốc, Thiên Hư, Thiên Tài, Thiên Thọ, Thiên Trù, Phá Toái, Kiếp Sát, Đẩu Quân, Lưu Hà, Thiên La, Địa Võng, Thiên Thương, Thiên Sứ, ' +
  'vòng Bác sĩ: Bác Sĩ, Lực Sĩ, Thanh Long, Tiểu Hao, Tướng Quân, Tấu Thư, Phi Liêm, Hỷ Thần, Bệnh Phù, Đại Hao, Phục Binh, Quan Phủ; ' +
  'vòng Thái tuế: Thái Tuế, Thiếu Dương, Tang Môn, Thiếu Âm, Quan Phù, Tử Phù, Tuế Phá, Long Đức, Bạch Hổ, Phúc Đức, Điếu Khách, Trực Phù; ' +
  'vòng Tràng sinh: Tràng Sinh, Mộc Dục, Quan Đới, Lâm Quan, Đế Vượng, Suy, Bệnh, Tử, Mộ, Tuyệt, Thai, Dưỡng; ' +
  'Tuần, Triệt (cung bị Tuần Không / Triệt Lộ án ngữ); ' +
  'SAO LƯU của năm đang xem và TỨ HÓA ĐẠI VẬN (theo can cung đại hạn 10 năm) – chỉ dùng đúng các tên này: ' + KT_LUU.join(', ');
const KT_LUU_SET = {}; KT_LUU.forEach(function (x) { KT_LUU_SET[x] = 1; });

function ktSheet_() {
  const p = P();
  let ss = null, id = p.getProperty('KT_SHEET_ID');
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) { ss = SpreadsheetApp.create('Hồng Anh Huyền Học – Kho kiến thức'); p.setProperty('KT_SHEET_ID', ss.getId()); }
  let sh = ss.getSheetByName('Kiến thức');
  if (!sh) { sh = ss.getSheets()[0]; sh.setName('Kiến thức'); }
  if (!sh.getRange(1, 1).getValue()) {
    sh.getRange(1, 1, 1, KT_HEAD.length).setValues([KT_HEAD]).setFontWeight('bold').setBackground('#0b1738').setFontColor('#f0d28a');
    sh.setFrozenRows(1); sh.setColumnWidths(1, KT_HEAD.length, 130); sh.setColumnWidth(5, 420); sh.setColumnWidth(6, 320);
  }
  let yt = ss.getSheetByName('Link YouTube');
  if (!yt) { yt = ss.insertSheet('Link YouTube'); yt.getRange(1, 1, 1, 3).setValues([['Link YouTube (dán mỗi dòng một link)', 'Ghi chú', 'Ngày thêm']]).setFontWeight('bold'); yt.setFrozenRows(1); yt.setColumnWidth(1, 420); yt.setColumnWidth(2, 300); }
  let dn = ss.getSheetByName('Đã xử lý');
  if (!dn) { dn = ss.insertSheet('Đã xử lý'); dn.getRange(1, 1, 1, KT_DONE_HEAD.length).setValues([KT_DONE_HEAD]).setFontWeight('bold'); dn.setFrozenRows(1); }
  return { ss: ss, sh: sh, dn: dn, yt: yt };
}

/** Link YouTube → mã video (11 ký tự), hoặc '' */
function ktYtId_(u) { const m = String(u || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/))([\w-]{11})/); return m ? m[1] : ''; }
function ktYtLinks_(txt) { const out = [], seen = {}; (String(txt).match(/https?:\/\/[^\s"'<>]+/g) || []).forEach(function (u) { const id = ktYtId_(u); if (id && !seen[id]) { seen[id] = 1; out.push(id); } }); return out; }
/** Thêm link vào tab Link YouTube (bỏ link đã có) */
function ktAddLinks_(ids, note) {
  const k = ktSheet_(), have = {};
  if (k.yt.getLastRow() > 1) k.yt.getRange(2, 1, k.yt.getLastRow() - 1, 1).getValues().forEach(function (r) { const id = ktYtId_(r[0]); if (id) have[id] = 1; });
  const rows = ids.filter(function (id) { return !have[id]; }).map(function (id) { return ['https://www.youtube.com/watch?v=' + id, note || '', new Date()]; });
  if (rows.length) k.yt.getRange(k.yt.getLastRow() + 1, 1, rows.length, 3).setValues(rows);
  return rows.length;
}
/** Một link YouTube giả làm "tệp" để đi chung đường đọc với tệp Drive */
const KT_YT_SEG = 25;   // phút mỗi đoạn video
function ktYtItem_(id, note, t, seg) {
  const url = 'https://www.youtube.com/watch?v=' + id, sfx = seg ? '#' + (seg.j + 1) + '/' + seg.n : '';
  return { yt: true, url: url, seg: seg || null, getId: function () { return 'yt:' + id + sfx; },
    getName: function () { return 'YouTube ' + id + (note ? ' – ' + String(note).slice(0, 60) : '') + (seg ? ' (phút ' + seg.a + '–' + seg.b + ')' : ''); },
    getMimeType: function () { return 'video/youtube'; }, getSize: function () { return 1e12; }, getDateCreated: function () { return t || new Date(); } };
}

/** Chạy 1 lần: tạo Sheet kho kiến thức, gắn thư mục (không đặt lịch tự chạy) */
function setupKienThuc() {
  const p = P();
  if (!p.getProperty('KT_FOLDER_ID')) p.setProperty('KT_FOLDER_ID', KT_FOLDER_DEFAULT);
  DriveApp.getFolderById(p.getProperty('KT_FOLDER_ID')).getName(); // kiểm quyền đọc thư mục
  const k = ktSheet_();
  if (k.dn.getLastRow() < 2) { // lần đầu: các tệp đang có đã được đưa vào app bản 7.3, chỉ đọc tệp tải lên từ nay
    const it = DriveApp.getFolderById(p.getProperty('KT_FOLDER_ID')).getFiles(), now = new Date(), rows = [];
    while (it.hasNext()) { const f = it.next(); rows.push([f.getId(), f.getName(), now, 0, 'Đã có sẵn trong app v7.3']); }
    if (rows.length) k.dn.getRange(2, 1, rows.length, 5).setValues(rows);
  }
  tatTuDongMoiGio();
  Logger.log('Kho kiến thức: ' + k.ss.getUrl() + ' · Thư mục: ' + p.getProperty('KT_FOLDER_ID'));
  return k.ss.getUrl();
}

/** Xoá lịch tự chạy mỗi giờ (bản cũ) */
function tatTuDongMoiGio() {
  let n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'capNhatKienThuc') { ScriptApp.deleteTrigger(t); n++; } });
  Logger.log('Đã xoá ' + n + ' lịch tự chạy mỗi giờ.');
}

/** LỆNH ĐƠN GIẢN: chọn hàm này → Chạy. Đọc hết thư mục, tự nối lượt tới khi xong. */
function capNhatNgay() { const r = ktStart_(); Logger.log(r.text); return r; }

/* ---------- Trạng thái & nối lượt ---------- */
function ktStatus_() { try { return JSON.parse(P().getProperty('KT_STATUS') || '{}'); } catch (e) { return {}; } }
function ktSetStatus_(o) { const s = Object.assign(ktStatus_(), o, { at: new Date().toISOString() }); P().setProperty('KT_STATUS', JSON.stringify(s)); return s; }
function ktClearChain_() { ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'ktChayNen') ScriptApp.deleteTrigger(t); }); P().deleteProperty('KT_LOOP'); }
function ktLoop_() { ktClearChain_(); ScriptApp.newTrigger('ktChayNen').timeBased().everyMinutes(1).create(); P().setProperty('KT_LOOP', '1'); }

function ktTodo_() {
  const p = P(), k = ktSheet_(), done = {};
  if (k.dn.getLastRow() > 1) k.dn.getRange(2, 1, k.dn.getLastRow() - 1, 1).getValues().forEach(function (r) { if (r[0]) done[r[0]] = 1; });
  const it = DriveApp.getFolderById(p.getProperty('KT_FOLDER_ID') || KT_FOLDER_DEFAULT).getFiles(), todo = [];
  while (it.hasNext()) { const f = it.next(); if (!done[f.getId()]) todo.push(f); }
  if (k.yt && k.yt.getLastRow() > 1) k.yt.getRange(2, 1, k.yt.getLastRow() - 1, 4).getValues().forEach(function (r) {
    const id = ktYtId_(r[0]); if (!id) return;
    const t = r[2] instanceof Date ? r[2] : new Date(), min = Number(r[3]) || 0;
    // video dài: chia đoạn ~25 phút, mỗi đoạn một lượt đọc (nghe kỹ hơn, không quá giờ chạy)
    const n = min > KT_YT_SEG ? Math.ceil(min / KT_YT_SEG) : 1, L = Math.ceil(min / n);
    for (let j = 0; j < n; j++) {
      const seg = n > 1 ? { j: j, n: n, a: j * L, b: Math.min(min, (j + 1) * L), min: min } : null;
      const it = ktYtItem_(id, r[1], new Date(t.getTime() + j), seg);
      if (!done[it.getId()]) todo.push(it);
    }
  });
  todo.sort(function (a, b) { return a.getDateCreated() - b.getDateCreated(); });
  return { k: k, todo: todo };
}

function ktStart_() {
  tatTuDongMoiGio();
  const st = ktStatus_();
  if (st.running && Date.now() - new Date(st.at).getTime() < 8 * 60000) return { ok: true, running: true, text: 'Máy chủ đang đọc rồi: ' + (st.text || '') };
  const n = ktTodo_().todo.length;
  if (!n) { ktSetStatus_({ running: false, text: 'Không có tệp mới trong thư mục.', left: 0 }); return { ok: true, running: false, text: 'Không có tệp mới trong thư mục.' }; }
  ktClearChain_();
  ktSetStatus_({ running: true, total: n, files: 0, rules: 0, left: n, now: '', text: 'Đã bắt đầu đọc ' + n + ' tệp.', errors: [] });
  ktLoop_();   // lặp mỗi phút trong lúc đọc; xong tự xoá
  return { ok: true, running: true, text: 'Đã bắt đầu đọc ' + n + ' tệp. Máy chủ tự chạy tiếp, chị có thể đóng trang.' };
}

/** Một lượt chạy nền (lặp mỗi phút do ktStart_ đặt; tự xoá khi đọc xong). Không gọi tay. */
function ktChayNen() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(2000)) return;   // lượt trước còn đang chạy
  let st = ktStatus_();
  try {
    if (!st.running) { ktClearChain_(); return; }
    const r = capNhatKienThuc(99);
    st = ktSetStatus_({ files: (st.files || 0) + r.files, rules: (st.rules || 0) + r.rules, left: r.left, now: '',
      errors: (st.errors || []).concat(r.errors || []).slice(-10) });
    if (r.paused) { ktClearChain_(); ktSetStatus_({ running: false, text: 'Gemini đã hết lượt miễn phí trong ngày (cả bản chính và bản nhẹ). Đã đọc ' + st.files + ' tệp, thêm ' + st.rules + ' cách luận; còn ' + r.left + ' tệp. Bấm "Cập nhật kiến thức" lại vào ngày mai để đọc tiếp.' }); }
    else if (r.left > 0) {
      ktSetStatus_({ running: true, text: 'Đã đọc ' + st.files + '/' + st.total + ' tệp, thêm ' + st.rules + ' cách luận. Còn ' + r.left + ' tệp, đang chạy tiếp…' });
      if (P().getProperty('KT_LOOP') !== '1') ktLoop_();   // giữ đúng một lịch lặp mỗi phút
    }
    else { ktClearChain_(); ktSetStatus_({ running: false, text: 'Xong: đọc ' + st.files + ' tệp, thêm ' + st.rules + ' cách luận.' + ((st.errors || []).length ? ' Lỗi: ' + st.errors.join('; ') : '') }); }
  } catch (e) {
    ktSetStatus_({ running: true, text: 'Lượt vừa rồi gặp lỗi (' + e.message + '), máy chủ tự thử lại.' });
    if (/too much computer time|quá nhiều thời gian|Service invoked too many times/i.test(e.message)) { ktClearChain_(); ktSetStatus_({ running: false, text: 'Google giới hạn thời gian chạy trong ngày. Đã đọc ' + (st.files || 0) + ' tệp. Bấm lại vào ngày mai để đọc tiếp.' }); }
  } finally { lock.releaseLock(); }
}

/** Đọc các tệp mới trong thư mục, rút cách luận. Dừng nhận việc mới khi lượt chạy đã dùng ~4 phút. */
function capNhatKienThuc(maxFiles) {
  const p = P(), t0 = Date.now(), limit = Number(maxFiles) || 99;
  const T = ktTodo_(), k = T.k, todo = T.todo;
  let nFile = 0, nRule = 0, errors = [];
  const think = p.getProperty('KT_NO_THINK_CFG') !== '1';
  const save = function (f, rules, note) {
    const now = new Date(), name = f.getName();
    if (rules.length) {
      const md = ktModel_(p);
      const rows = rules.map(function (r, j) { return ['KT-' + (f.yt ? f.getId().slice(3).replace(/[^\w-]/g, '') : f.getId().slice(-6)) + '-' + (j + 1), true, r.chu_de, r.tieu_de, r.loi_luan, JSON.stringify(r.dieu_kien), name, f.getId(), now, 'Đọc bằng ' + md]; });
      const r0 = k.sh.getLastRow() + 1;
      k.sh.getRange(r0, 1, rows.length, KT_HEAD.length).setValues(rows);
      k.sh.getRange(r0, 2, rows.length, 1).insertCheckboxes().setValue(true);
    }
    if (f.yt && !/^Lỗi/.test(note) && (f.tomTat || []).length) ktBaiHoc_().appendRow([f.getId(), name, now, rules.length, f.tomTat.map(function (x) { return '• ' + x; }).join('\n')]);
    if (!/^Lỗi/.test(note)) { k.dn.appendRow([f.getId(), name, now, rules.length, note]); p.deleteProperty('KT_TRY_' + f.getId()); ktCleanUpload_(f.getId(), p); }
    else errors.push(name + ': ' + note.slice(5, 125));
    console.log(name + ': ' + note + (rules.length ? ' (' + rules.length + ')' : ''));
    nFile++; nRule += rules.length;
  };
  const okNote = function (rules) { return rules.length ? 'Đã thêm' : 'Không có cách luận cụ thể (ảnh tiêu đề hoặc nội dung chung)'; };
  const errNote = function (e) { return /^KT_SKIP /.test(e.message) ? 'Bỏ qua: ' + e.message.slice(8) : 'Lỗi: ' + e.message; };
  const tryInc = function (f) { const tk = 'KT_TRY_' + f.getId(), n = Number(p.getProperty(tk) || 0); p.setProperty(tk, String(n + 1)); return n; };
  let i = 0, paused = false, busy = false, switched = false;
  while (!paused && !busy && i < todo.length && nFile < limit && Date.now() - t0 < 150000) {
    const f0 = todo[i];
    // Tệp nặng: đọc riêng, tuần tự
    if (f0.getSize() > KT_INLINE_MAX) {
      i++;
      const tries = tryInc(f0);
      ktSetStatus_({ now: f0.getName() });
      try {
        if (tries >= 4) throw new Error('KT_SKIP Đã thử 4 lần chưa đọc xong. Hãy tách tệp ngắn hơn rồi tải lại.');
        const rules = ktExtract_(f0, f0.getMimeType(), p, t0);
        if (rules === null) { p.setProperty('KT_TRY_' + f0.getId(), String(tries)); break; }
        save(f0, rules, okNote(rules));
      } catch (e) {
        if (/^KT_(QUOTA|BUSY)/.test(e.message)) { if (/QUOTA/.test(e.message) && !ktSwitchLite_(p)) paused = true; else busy = true; p.setProperty('KT_TRY_' + f0.getId(), String(tries)); break; }
        save(f0, [], errNote(e));
      }
      continue;
    }
    // Tệp nhẹ: gom tối đa 4 tệp (vừa giới hạn số lượt mỗi phút của gói miễn phí), gửi Gemini cùng lúc
    const batch = [];
    while (i < todo.length && batch.length < 4 && todo[i].getSize() <= KT_INLINE_MAX) {
      const f = todo[i++], tries = tryInc(f);
      try {
        if (tries >= 4) throw new Error('KT_SKIP Đã thử 4 lần chưa đọc xong. Hãy tách tệp ngắn hơn rồi tải lại.');
        const b = ktParts_(f, f.getMimeType(), p, t0);
        batch.push({ f: f, req: ktReq_(p, b.parts, b.isVideo, think), b: b });
      } catch (e) { save(f, [], errNote(e)); }
    }
    if (!batch.length) continue;
    ktSetStatus_({ now: batch.map(function (x) { return x.f.getName(); }).join(', ').slice(0, 200) });
    const t1 = Date.now(), res = UrlFetchApp.fetchAll(batch.map(function (x) { return x.req; }));
    console.log('Đọc cùng lúc ' + batch.length + ' tệp sau ' + Math.round((Date.now() - t1) / 1000) + ' giây');
    res.forEach(function (r, j) {
      const x = batch[j], st = r.getResponseCode(), body = parse_(r.getContentText());
      if (st === 200) { try { const rules = ktFilter_(body); save(x.f, rules, okNote(rules)); } catch (e) { save(x.f, [], errNote(e)); } return; }
      if (st === 429) {   // Gemini bận: theo phút thì để lượt sau; hết lượt trong ngày thì dừng hẳn. Không tính là thử.
        const msg = JSON.stringify((body.error || {}).details || []);
        if (KT_QUOTA_RE.test(msg)) { if (!switched && ktSwitchLite_(p)) { switched = true; busy = true; } else if (!switched) paused = true; } else busy = true;
        p.setProperty('KT_TRY_' + x.f.getId(), String(Math.max(0, Number(p.getProperty('KT_TRY_' + x.f.getId()) || 1) - 1)));
        console.log('Gemini 429 (' + (paused ? 'hết lượt ngày' : 'bận theo phút') + '): ' + msg.slice(0, 300)); return;
      }
      if (!paused && !busy && Date.now() - t0 < 200000) {   // lỗi tạm (quá tải, cấu hình): thử lại riêng tệp này
        try { const rules = ktExtract_(x.f, x.f.getMimeType(), p, t0); if (rules !== null) { save(x.f, rules, okNote(rules)); return; } }
        catch (e) {
          if (/^KT_(QUOTA|BUSY)/.test(e.message)) { if (/QUOTA/.test(e.message) && !switched && !ktSwitchLite_(p)) paused = true; else { switched = switched || /QUOTA/.test(e.message); busy = true; } p.setProperty('KT_TRY_' + x.f.getId(), String(Math.max(0, Number(p.getProperty('KT_TRY_' + x.f.getId()) || 1) - 1))); return; }
          save(x.f, [], errNote(e)); return;
        }
      }
      // để lượt sau (lần thử đã được đếm, quá 4 lần sẽ bỏ qua)
    });
  }
  CacheService.getScriptCache().remove('KT_RULES');
  const left = ktTodo_().todo.length;
  console.log('Lượt này đọc ' + nFile + ' tệp, thêm ' + nRule + ' cách luận, còn ' + left + ' tệp.');
  const nb = busy && !nFile && !switched ? Number(p.getProperty('KT_BUSY') || 0) + 1 : 0;
  p.setProperty('KT_BUSY', String(nb));
  if (nb >= 5) { paused = true; p.setProperty('KT_BUSY', '0'); }   // Gemini bận 5 lượt liền: coi như hết hạn mức, dừng
  return { ok: true, files: nFile, rules: nRule, left: left, errors: errors, paused: paused,
    text: 'Đã đọc ' + nFile + ' tệp, thêm ' + nRule + ' cách luận.' + (left ? ' Còn ' + left + ' tệp.' : ' Đã đọc hết thư mục.') };
}

function ktUpdateFromApp_(req) {
  const code = (P().getProperty('KT_ADMIN_CODE') || '').trim();
  if (!code) return { ok: false, error: 'Máy chủ chưa đặt KT_ADMIN_CODE nên chưa mở nút cập nhật.' };
  if (String(req.admin || '').trim() !== code) return { ok: false, error: 'Mã quản trị không đúng.' };
  return ktStart_();
}

/** App gọi GET ?kt_status=1 để xem tiến độ (không lộ dữ liệu riêng) */
function ktStatusPublic_() {
  const s = ktStatus_();
  return { ok: true, running: !!s.running, text: s.text || '', now: s.now || '', total: s.total || 0, files: s.files || 0, rules: s.rules || 0, left: s.left || 0, at: s.at || '', adminSet: !!(P().getProperty('KT_ADMIN_CODE') || '').trim(), rieng: !!(P().getProperty('KT_GEMINI_API_KEY') || '').trim(),
    mainUsed: ktMainUsed_(), mainCap: ktMainCap_(), model: ktModel_() };
}

/** App gọi GET ?kt=1 để lấy các cách luận đang bật */
function ktRules_() {
  const c = CacheService.getScriptCache(), hit = c.get('KT_RULES');
  if (hit) return JSON.parse(hit);
  const id = P().getProperty('KT_SHEET_ID');
  if (!id) return { ok: true, rules: [], ver: 0 };
  const sh = SpreadsheetApp.openById(id).getSheetByName('Kiến thức'), n = sh.getLastRow() - 1;
  const rows = n > 0 ? sh.getRange(2, 1, n, KT_HEAD.length).getValues() : [];
  const rules = [];
  rows.forEach(function (r) {
    if (r[1] !== true || !r[3] || !r[4]) return;
    let dk = {}; try { dk = JSON.parse(r[5]); } catch (e) { return; }
    rules.push({ id: r[0], chu_de: r[2], tieu_de: r[3], loi_luan: r[4], dieu_kien: dk });
  });
  const out = { ok: true, rules: rules, ver: rows.length, at: new Date().toISOString() };
  const s = JSON.stringify(out); if (s.length < 95000) c.put('KT_RULES', s, 3600);
  return out;
}

/* ---------- Đọc một tệp bằng Gemini ---------- */
/** Khoá Gemini riêng cho việc đọc kho kiến thức (dự án Google riêng → hạn mức riêng). Chưa có thì dùng khoá chung. */
/** Model đọc kho: model chính; khi model chính hết lượt trong ngày thì dùng bản nhẹ (hạn mức tính riêng từng model). */
function ktToday_() { return Utilities.formatDate(new Date(), 'America/Los_Angeles', 'yyyy-MM-dd'); }   // Google làm mới hạn mức theo giờ Thái Bình Dương
/** Đếm lượt gọi model chính trong tháng (giờ VN). Quá KT_MAIN_CAP (mặc định 300) thì dùng bản nhẹ tới hết tháng. */
function ktMonth_() { return Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM'); }
function ktMainUsed_(p) { let u = {}; try { u = JSON.parse((p || P()).getProperty('KT_MAIN_USED') || '{}'); } catch (e) {} return u.m === ktMonth_() ? Number(u.n) || 0 : 0; }
function ktMainCap_(p) { return Number((p || P()).getProperty('KT_MAIN_CAP')) || 300; }
function ktModel_(p) {
  p = p || P();
  const main = p.getProperty('KT_GEMINI_MODEL') || p.getProperty('GEMINI_MODEL') || 'gemini-3.5-flash';
  const lite = p.getProperty('KT_GEMINI_MODEL_LITE') || p.getProperty('GEMINI_FALLBACK') || 'gemini-3.5-flash-lite';
  return (p.getProperty('KT_LITE_DAY') === ktToday_() || ktMainUsed_(p) >= ktMainCap_(p)) ? lite : main;
}
/** Model hiện tại hết lượt ngày: nếu còn bản nhẹ thì chuyển sang, trả true; nếu đã là bản nhẹ thì trả false (dừng hẳn). */
function ktSwitchLite_(p) {
  if (p.getProperty('KT_LITE_DAY') === ktToday_()) return false;
  p.setProperty('KT_LITE_DAY', ktToday_()); console.log('Model chính hết lượt hôm nay, chuyển sang ' + ktModel_(p)); return true;
}
function ktKey_(p) { return ((p || P()).getProperty('KT_GEMINI_API_KEY') || '').trim() || (p || P()).getProperty('GEMINI_API_KEY'); }
// Google dùng cùng câu "exceeded your current quota" cho cả giới hạn theo phút và theo ngày; phân biệt bằng quotaId trong details.
const KT_QUOTA_RE = /PerDay|per day|daily/i;   // hết lượt trong ngày (không phải bận theo phút)
const KT_INLINE_MAX = 14 * 1024 * 1024;   // nhỏ hơn thì gửi thẳng, lớn hơn thì qua kho tệp Gemini
const KT_CHUNK = 8 * 1024 * 1024;
const KT_EXT_MIME = { m4a: 'audio/mp4', mp3: 'audio/mp3', wav: 'audio/wav', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', flac: 'audio/flac', amr: 'audio/amr', opus: 'audio/ogg',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', avi: 'video/x-msvideo', mkv: 'video/x-matroska', '3gp': 'video/3gpp', mpeg: 'video/mpeg', mpg: 'video/mpeg', pdf: 'application/pdf' };

/** Trả về mảng cách luận; trả null nếu tệp nặng đang tải dở (lượt sau làm tiếp). */
/** Dựng phần nội dung gửi Gemini cho một tệp. null = tệp nặng đang tải dở. */
function ktParts_(f, mt, p, t0) {
  const key = ktKey_(p);
  if (!key) throw new Error('Máy chủ chưa có khoá Gemini (KT_GEMINI_API_KEY hoặc GEMINI_API_KEY)');
  if (f.yt) {
    return { parts: [{ text: ktPrompt_() },
      { text: 'Tài liệu là một VIDEO YOUTUBE (bài giảng, nội dung chủ yếu nằm ở LỜI NÓI và chữ trên bảng/lá số mẫu)' + (f.seg ? ', bạn chỉ nhận ĐOẠN từ phút ' + f.seg.a + ' đến phút ' + f.seg.b + ' của video dài ' + f.seg.min + ' phút (đoạn ' + (f.seg.j + 1) + '/' + f.seg.n + ')' : '') + ': hãy NGHE HẾT đoạn được giao, không bỏ câu nào, rút ra MỌI cách luận kiểm được (nhất là về vận hạn, sao lưu, đại hạn, tiểu hạn, lưu niên, tứ hóa các tầng, Tuần Triệt). Khi giảng viên luận một lá số mẫu, rút ra QUY TẮC CHUNG đằng sau lời luận đó. Không chép lời thoại.\n' +
        'Với video, trả về MỘT ĐỐI TƯỢNG JSON (không phải mảng): {"tom_tat": ["5–15 ý: phương pháp luận, nguyên tắc, thứ tự xem, lưu ý của giảng viên, viết bằng lời của bạn, mỗi ý 1–2 câu; gồm cả những ý KHÔNG đổi được thành điều kiện trên lá số"], "rules": [mảng cách luận đúng định dạng ở trên]}.' },
      Object.assign({ fileData: { fileUri: f.url } }, f.seg ? { videoMetadata: { startOffset: (f.seg.a * 60) + 's', endOffset: (f.seg.b * 60) + 's' } } : {})], isVideo: true };
  }
  const ext = (f.getName().split('.').pop() || '').toLowerCase(), size = f.getSize();
  const media = /^(audio|video)\//.test(mt) || /^(m4a|mp3|wav|aac|ogg|oga|flac|amr|opus|mp4|m4v|mov|webm|avi|mkv|3gp|mpeg|mpg)$/.test(ext);
  const parts = [{ text: ktPrompt_() }];
  let isVideo = false;
  if (media || /^image\//.test(mt) || mt === 'application/pdf') {
    const m2 = KT_EXT_MIME[ext] || mt;
    isVideo = /^video\//.test(m2);
    if (media) parts.push({ text: 'Tệp kèm theo là bản ghi âm hoặc video: hãy NGHE HẾT lời nói từ đầu đến cuối (và đọc chữ trên hình nếu có) rồi làm như trên.' });
    if (size <= KT_INLINE_MAX) parts.push({ inlineData: { mimeType: m2, data: Utilities.base64Encode(f.getBlob().getBytes()) } });
    else {
      const up = ktUploadBig_(f, m2, key, p, t0);
      if (!up) return null;
      parts.push({ fileData: { mimeType: up.mime, fileUri: up.uri } });
    }
  }
  else if (mt === 'application/vnd.google-apps.document') parts.push({ text: 'BÀI VIẾT:\n' + ktLinksOrText_(DocumentApp.openById(f.getId()).getBody().getText(), f) });
  else if (ext === 'docx' || mt === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    const z = Utilities.unzip(f.getBlob().setContentType('application/zip')).filter(function (b) { return b.getName() === 'word/document.xml'; })[0];
    if (!z) throw new Error('KT_SKIP Không mở được tệp Word này.');
    const txt = z.getDataAsString('UTF-8').replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, ' ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\n{3,}/g, '\n\n');
    parts.push({ text: 'BÀI VIẾT:\n' + txt.slice(0, 600000) });
  }
  else if (/^text\//.test(mt) || /^(txt|md|csv|url)$/.test(ext)) parts.push({ text: 'BÀI VIẾT:\n' + ktLinksOrText_(f.getBlob().getDataAsString('UTF-8'), f) });
  else throw new Error('KT_SKIP Loại tệp chưa hỗ trợ (' + mt + '). Dùng ảnh, PDF, Word, Google Docs, tệp chữ, ghi âm hoặc video.');
  return { parts: parts, isVideo: isVideo };
}

/** Tệp chữ / Google Docs chủ yếu là link YouTube → chuyển link sang tab "Link YouTube" để đọc từng video */
function ktLinksOrText_(txt, f) {
  const ids = ktYtLinks_(txt);
  if (ids.length && String(txt).replace(/https?:\/\/[^\s]+/g, '').replace(/\s+/g, ' ').trim().length < 300 + 120 * ids.length) {
    const n = ktAddLinks_(ids, 'từ tệp ' + f.getName());
    throw new Error('KT_SKIP Tệp chứa ' + ids.length + ' link YouTube, đã chuyển ' + n + ' link mới sang tab "Link YouTube" để đọc từng video.');
  }
  return String(txt).slice(0, 600000);
}

function ktReq_(p, parts, isVideo, think) {
  const md = ktModel_(p);
  if (md === (p.getProperty('KT_GEMINI_MODEL') || p.getProperty('GEMINI_MODEL') || 'gemini-3.5-flash')) p.setProperty('KT_MAIN_USED', JSON.stringify({ m: ktMonth_(), n: ktMainUsed_(p) + 1 }));
  const gc = { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: 32768 };
  if (think) gc.thinkingConfig = { thinkingLevel: 'low' };
  if (isVideo) gc.mediaResolution = 'MEDIA_RESOLUTION_LOW';   // video dài: ít điểm ảnh mỗi khung, vẫn nghe đủ tiếng
  return { url: 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(md) + ':generateContent',
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { 'x-goog-api-key': ktKey_(p) },
    payload: JSON.stringify({ contents: [{ role: 'user', parts: parts }], generationConfig: gc }) };
}

/** Đọc một tệp, tuần tự (dùng cho tệp nặng và khi đọc song song bị lỗi). null = để lượt sau. */
function ktExtract_(f, mt, p, t0) {
  const b = ktParts_(f, mt, p, t0);
  if (!b) return null;
  if (Date.now() - t0 > 200000) return null;   // không đủ giờ cho lượt gọi dài: để lượt sau
  let parts = b.parts, isVideo = b.isVideo;
  let body = {}, st = 0, think = p.getProperty('KT_NO_THINK_CFG') !== '1';
  for (let i = 0; i < 3; i++) {
    if (i) Utilities.sleep(3000 * i);
    const t1 = Date.now();
    const rq = ktReq_(p, parts, isVideo, think), url = rq.url; delete rq.url;
    const res = UrlFetchApp.fetch(url, rq);
    st = res.getResponseCode(); body = parse_(res.getContentText());
    console.log(f.getName() + ': Gemini HTTP ' + st + ' sau ' + Math.round((Date.now() - t1) / 1000) + ' giây');
    if (st === 400 && /thinking|mediaResolution|media_resolution/i.test(JSON.stringify(body))) {
      if (/think/i.test(JSON.stringify(body))) { think = false; p.setProperty('KT_NO_THINK_CFG', '1'); } else isVideo = false;
      i--; continue;
    }
    if (st === 200 || !(st === 429 || st >= 500)) break;
  }
  if (st === 429) throw new Error(KT_QUOTA_RE.test(JSON.stringify((body.error || {}).details || [])) ? 'KT_QUOTA Gemini hết lượt trong ngày' : 'KT_BUSY Gemini bận theo phút');
  if (st !== 200) throw new Error(httpMsg_('Gemini', st, body && body.error && body.error.message));
  const out = ktFilter_(body), dg = ktFilter_.diag; f.tomTat = ktFilter_.tomTat;
  console.log(f.getName() + ': finish=' + dg.finish + ', token vào ' + dg.vao + ', ra ' + dg.ra + ', ' + dg.len + ' ký tự' + (dg.ok ? '' : ' (không đọc được JSON): ' + dg.dau));
  if (f.yt && !out.length && !(f.tomTat || []).length) throw new Error('Gemini chưa trả kết quả dùng được (finish=' + dg.finish + ', ' + dg.len + ' ký tự). Sẽ thử lại.');
  return out;
}

/** Tab "Bài học video": tóm tắt phương pháp luận của từng video/đoạn */
function ktBaiHoc_() {
  const ss = SpreadsheetApp.openById(P().getProperty('KT_SHEET_ID'));
  let sh = ss.getSheetByName('Bài học video');
  if (!sh) { sh = ss.insertSheet('Bài học video'); sh.getRange(1, 1, 1, 5).setValues([['File ID', 'Video / đoạn', 'Ngày đọc', 'Số cách luận', 'Ý chính học được']]).setFontWeight('bold'); sh.setFrozenRows(1); sh.setColumnWidth(2, 320); sh.setColumnWidth(5, 700); }
  return sh;
}

/** Hỏi riêng một câu về một video YouTube (đọc kỹ phương pháp an sao, cách đếm). Không ghi Sheet; xem Nhật ký thực thi. */
function ktHoiVideo_(id, q) {
  const p = P(), key = ktKey_(p);
  const md = p.getProperty('KT_GEMINI_MODEL') || p.getProperty('GEMINI_MODEL') || 'gemini-3.5-flash';
  p.setProperty('KT_MAIN_USED', JSON.stringify({ m: ktMonth_(), n: ktMainUsed_(p) + 1 }));
  const res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(md) + ':generateContent', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { 'x-goog-api-key': key },
    payload: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: q }, { fileData: { fileUri: 'https://www.youtube.com/watch?v=' + id } }] }],
      generationConfig: { temperature: 0.1, maxOutputTokens: 8192, mediaResolution: 'MEDIA_RESOLUTION_LOW' } }) });
  const body = parse_(res.getContentText()) || {};
  const txt = ((((body.candidates || [])[0] || {}).content || {}).parts || []).filter(function (x) { return x.text && !x.thought; }).map(function (x) { return x.text; }).join('');
  return 'HTTP ' + res.getResponseCode() + '\n' + (txt || JSON.stringify(body).slice(0, 400));
}

/** Chạy tay: hỏi 3 video cách an Lưu niên đại hạn, in câu trả lời ra Nhật ký thực thi */
function ktHoiLuuDaiHan() {
  const q = 'Bạn là người ghi chép kỹ thuật Tử vi. Hãy XEM và NGHE HẾT video này rồi trả lời bằng tiếng Việt, chỉ dựa vào video (nếu video không nói thì ghi "video không nói"):\n' +
    '1) Cách an Lưu niên đại hạn: liệt kê CHÍNH XÁC từng năm thứ 1 đến thứ 10 của một đại hạn nằm ở cung nào (so với cung đại hạn: cùng cung, xung chiếu, lùi/tiến bao nhiêu cung). Nói rõ "tiến/lùi" là theo chiều kim đồng hồ hay ngược chiều, và có đổi theo Dương Nam/Âm Nữ (đại hạn đi thuận) với Âm Nam/Dương Nữ (đại hạn đi nghịch) hay không.\n' +
    '2) Chép lại VÍ DỤ lá số mẫu trong video: giới tính, âm dương, cục, đại hạn bắt đầu ở cung/địa chi nào, tuổi nào; rồi từng tuổi → địa chi cung lưu niên đại hạn mà giảng viên đếm.\n' +
    '3) Năm thứ 10 rơi vào đâu và có kiểm tra gì (ví dụ đếm tiếp phải về cung đại hạn kế tiếp).\n' +
    '4) Lưu niên đại hạn dùng để luận gì (khác tiểu hạn thế nào), có an thêm sao hay tứ hóa theo cung lưu niên đại hạn không.';
  ['uoLekT_Gdcw', '8oDCmO3lnyY', 'EbKRCOoOog0'].forEach(function (id) { Logger.log('===== ' + id + ' =====\n' + ktHoiVideo_(id, q)); });
}

/** Chạy tay để kiểm tra một đoạn video (xem Nhật ký thực thi), không ghi vào Sheet */
function ktThuDoan() {
  const p = P(), f = ktYtItem_('PDKYNRKp-I4', 'thử', new Date(), { j: 0, n: 2, a: 0, b: 23, min: 46 });
  const out = ktExtract_(f, f.getMimeType(), p, Date.now());
  Logger.log('Số cách luận: ' + (out || []).length + ' · Ý chính: ' + (f.tomTat || []).length);
  Logger.log(JSON.stringify(ktFilter_.diag));
  Logger.log(JSON.stringify((out || []).slice(0, 3)));
}

/** Chạy tay khi đã bật trả phí: bỏ chế độ "bản nhẹ hôm nay", dùng lại model chính (vẫn giữ giới hạn lượt/tháng) */
function datLaiBanChinh() {
  const p = P(); p.deleteProperty('KT_LITE_DAY'); p.setProperty('KT_BUSY', '0');
  Logger.log('Đã bật lại model chính. Tháng này đã dùng ' + ktMainUsed_(p) + '/' + ktMainCap_(p) + ' lượt.');
}

/** Lọc, chuẩn hoá các cách luận Gemini trả về */
function ktFilter_(body) {
  const txt = ((((body.candidates || [])[0] || {}).content || {}).parts || []).filter(function (x) { return x.text && !x.thought; }).map(function (x) { return x.text; }).join('');
  let arr = parse_(txt);
  if (!arr || (!Array.isArray(arr) && !Object.keys(arr).length)) {   // Gemini đôi khi bọc JSON trong ```json … ```
    const t2 = txt.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, ''), i = t2.search(/[\[{]/), j = Math.max(t2.lastIndexOf('}'), t2.lastIndexOf(']'));
    arr = parse_(t2); if ((!arr || !Object.keys(arr).length) && i >= 0 && j > i) arr = parse_(t2.slice(i, j + 1));
  }
  const c0 = (body.candidates || [])[0] || {}, um = body.usageMetadata || {};
  ktFilter_.diag = { finish: c0.finishReason || (body.promptFeedback && body.promptFeedback.blockReason) || '?', len: txt.length, ok: !!(arr && (Array.isArray(arr) || Object.keys(arr).length)), vao: um.promptTokenCount || 0, ra: um.candidatesTokenCount || 0, dau: txt.slice(0, 160) };
  ktFilter_.tomTat = (arr && !Array.isArray(arr) && Array.isArray(arr.tom_tat)) ? arr.tom_tat.filter(function (x) { return typeof x === 'string' && x.trim(); }).slice(0, 20) : [];
  if (!Array.isArray(arr)) arr = (arr && (arr.rules || arr.cach_luan)) || [];
  const seen = {};
  return arr.filter(function (r) {
    if (!r || !r.tieu_de || !r.loi_luan || !r.dieu_kien) return false;
    if (KT_TOPICS.indexOf(r.chu_de) < 0) r.chu_de = KT_TOPICS[0];
    const d = r.dieu_kien;
    if (KT_CUNG.indexOf(d.cung) < 0) return false;
    d.pham_vi = d.pham_vi === 'tam_phuong' || d.pham_vi === 'xung_chieu' ? d.pham_vi : 'cung';
    d.nhom = (Array.isArray(d.nhom) ? d.nhom : []).filter(function (g) { return Array.isArray(g) && g.length; });
    if (!d.nhom.length) delete d.nhom;
    const mo = (d.sao_mot_trong || []).length;
    d.it_nhat = Math.max(Number(d.it_nhat) || 1, mo >= 6 ? 3 : mo >= 4 ? 2 : 1);
    if (mo && d.it_nhat > mo) d.it_nhat = mo;
    if (d.do_sang && !(d.sao_tat_ca || []).concat(d.sao_mot_trong || []).some(function (x) { return KT_CHINH.indexOf(x) >= 0; })) d.do_sang = '';
    if ((d.sao_tat_ca || []).length + mo + (d.chi || []).length + (d.nhom || []).length === 0) return false;
    const all = (d.sao_tat_ca || []).concat(d.sao_mot_trong || []);
    const CT = ['Tử Vi', 'Thiên Cơ', 'Thái Dương', 'Vũ Khúc', 'Thiên Đồng', 'Liêm Trinh', 'Thiên Phủ', 'Thái Âm', 'Tham Lang', 'Cự Môn', 'Thiên Tướng', 'Thiên Lương', 'Thất Sát', 'Phá Quân'];
    const req = d.sao_tat_ca || [];
    // sao an cố định: luật chỉ có chúng thì lá số nào cũng khớp, không phân biệt được ai
    const onlyReq = req.length && !(d.sao_mot_trong || []).length && !(d.chi || []).length && !(d.nhom || []).length;
    if (onlyReq && req.length === 1 && ((req[0] === 'Thiên Thương' && d.cung === 'Nô Bộc') || (req[0] === 'Thiên Sứ' && d.cung === 'Tật Ách'))) return false;
    if (onlyReq && d.cung === 'bất kỳ' && req.every(function (x) { return ['Bác Sĩ', 'Lộc Tồn', 'Thái Tuế', 'Thiên Thương', 'Thiên Sứ'].indexOf(x) >= 0; })) return false;
    const nCT = req.filter(function (x) { return CT.indexOf(x) >= 0; }).length;
    if (d.pham_vi === 'cung' && nCT > 2) return false;   // một cung có tối đa hai chính tinh
    if (d.pham_vi === 'xung_chieu' && nCT > 4) return false;
    if (d.pham_vi === 'cung' && req.indexOf('Kình Dương') >= 0 && req.indexOf('Đà La') >= 0) return false;          // Kình, Đà luôn kẹp hai bên Lộc Tồn, không đồng cung
    if (d.cung === 'bất kỳ' && !(d.chi || []).length && !(d.giap || []).length && (d.sao_tat_ca || []).length + Math.min(1, (d.sao_mot_trong || []).length) <= 1 && (d.sao_tat_ca || []).length <= 1 && (d.sao_mot_trong || []).length <= 1 && !d.do_sang) return false;   // một sao đơn lẻ ở cung bất kỳ: lá số nào cũng có
    if (d.cung === 'bất kỳ' && !(d.chi || []).length && all.length && all.every(function (x) { return /^(Lưu|Đại vận|Nguyệt) /.test(x); }) && (d.sao_tat_ca || []).length <= 1) return false;   // sao lưu năm nào cũng đóng ở đâu đó: luật luôn đúng, không giúp phân biệt
    if ((d.sao_tat_ca || []).concat(d.sao_mot_trong || [], [].concat.apply([], d.nhom || [])).some(function (x) { return /^(Lưu|Đại vận|Đại hạn|ĐV|Nguyệt|Tháng) /i.test(x) && !KT_LUU_SET[x]; })) return false;   // sao lưu / tứ hóa app chưa tính
    const key2 = d.cung + '|' + (d.sao_tat_ca || []).concat(d.sao_mot_trong || []).sort().join(',') + '|' + (d.chi || []).join(',') + '|' + d.pham_vi + '|' + JSON.stringify(d.nhom || []);
    if (seen[key2]) return false; seen[key2] = 1;   // trong cùng một tệp, mỗi điều kiện giữ một cách luận
    return true;
  }).slice(0, 80);
}

/** Tải tệp nặng sang kho tệp Gemini từng đoạn 8 MB (đọc thẳng từ Drive theo khoảng byte). Nhớ tiến độ giữa các lượt. */
function ktUploadBig_(f, mime, key, p, t0) {
  const sk = 'KT_UP_' + f.getId(), size = f.getSize();
  let s = {}; try { s = JSON.parse(p.getProperty(sk) || '{}'); } catch (e) { s = {}; }
  if (s.uri && s.exp && Date.now() > s.exp) s = {};   // tệp trên Gemini đã hết hạn 48 giờ
  if ((s.u || s.uri) && s.k !== key.slice(-6)) s = {};   // đã đổi khoá (dự án khác): tải lại từ đầu
  if (!s.uri) {
    if (!s.u) {
      const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/upload/v1beta/files', {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { 'x-goog-api-key': key, 'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start',
          'X-Goog-Upload-Header-Content-Length': String(size), 'X-Goog-Upload-Header-Content-Type': mime },
        payload: JSON.stringify({ file: { display_name: f.getName().slice(0, 100) } })
      });
      const h = r.getAllHeaders(); let u = '';
      Object.keys(h).forEach(function (k) { if (k.toLowerCase() === 'x-goog-upload-url') u = h[k]; });
      if (!u) throw new Error('Không mở được phiên tải lên Gemini (HTTP ' + r.getResponseCode() + ')');
      s = { u: u, o: 0, k: key.slice(-6) }; p.setProperty(sk, JSON.stringify(s));
    }
    const tok = ScriptApp.getOAuthToken();
    while (s.o < size) {
      if (Date.now() - t0 > 240000) { ktSetStatus_({ now: f.getName() + ' (đã tải ' + Math.round(s.o / size * 100) + '%)' }); return null; }
      const end = Math.min(s.o + KT_CHUNK, size) - 1, last = end === size - 1;
      const bytes = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + f.getId() + '?alt=media&supportsAllDrives=true', {
        headers: { Authorization: 'Bearer ' + tok, Range: 'bytes=' + s.o + '-' + end }, muteHttpExceptions: true
      });
      if (bytes.getResponseCode() >= 300) throw new Error('Không đọc được tệp trên Drive (HTTP ' + bytes.getResponseCode() + ')');
      const r = UrlFetchApp.fetch(s.u, {
        method: 'post', contentType: mime, muteHttpExceptions: true, payload: bytes.getContent(),
        headers: { 'X-Goog-Upload-Command': last ? 'upload, finalize' : 'upload', 'X-Goog-Upload-Offset': String(s.o) }
      });
      if (r.getResponseCode() >= 300) { p.deleteProperty(sk); throw new Error('Tải đoạn lên Gemini lỗi (HTTP ' + r.getResponseCode() + ')'); }
      s.o = end + 1;
      if (last) { const fi = (parse_(r.getContentText()).file) || {}; s.n = fi.name; s.uri = fi.uri; s.mime = fi.mimeType || mime; s.exp = Date.now() + 46 * 3600e3; }
      p.setProperty(sk, JSON.stringify(s));
      ktSetStatus_({ now: f.getName() + ' (đã tải ' + Math.round(s.o / size * 100) + '%)' });
    }
  }
  // chờ Gemini xử lý xong tệp (video cần vài phút)
  for (;;) {
    const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/' + s.n, { headers: { 'x-goog-api-key': key }, muteHttpExceptions: true });
    const fi = parse_(r.getContentText());
    if (fi.state === 'ACTIVE') break;
    if (fi.state === 'FAILED') { p.deleteProperty(sk); throw new Error('Gemini không xử lý được tệp này.'); }
    if (Date.now() - t0 > 200000) { ktSetStatus_({ now: f.getName() + ' (Gemini đang xử lý tệp)' }); return null; }
    Utilities.sleep(5000);
  }
  return { uri: s.uri, mime: s.mime || mime };
}

function ktCleanUpload_(id, p) {
  const sk = 'KT_UP_' + id, raw = p.getProperty(sk);
  if (!raw) return;
  try { const s = JSON.parse(raw); if (s.n) UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/' + s.n, { method: 'delete', headers: { 'x-goog-api-key': ktKey_(p) }, muteHttpExceptions: true }); } catch (e) {}
  p.deleteProperty(sk);
}

const KT_CHINH = ['Tử Vi','Thiên Cơ','Thái Dương','Vũ Khúc','Thiên Đồng','Liêm Trinh','Thiên Phủ','Thái Âm','Tham Lang','Cự Môn','Thiên Tướng','Thiên Lương','Thất Sát','Phá Quân'];
function ktPrompt_() {
  return [
    'Bạn là người biên tập kiến thức Tử vi cho app Hồng Anh Huyền Học. Đọc bài (ảnh, PDF hoặc chữ) kèm theo, rút ra các CÁCH LUẬN cụ thể có thể kiểm trên lá số.',
    'Trả về DUY NHẤT một mảng JSON. Mỗi phần tử: {"chu_de": một trong ' + JSON.stringify(KT_TOPICS) + ', "tieu_de": "tên ngắn, ví dụ: Địa Kiếp ở Điền Trạch", "loi_luan": "2–4 câu", "dieu_kien": {"cung": một trong ' + JSON.stringify(KT_CUNG) + ', "sao_tat_ca": [sao phải có đủ trong cung], "sao_mot_trong": [có ít nhất "it_nhat" sao trong danh sách], "it_nhat": số, "do_sang": "sáng" | "hãm" | "", "chi": [địa chi của cung nếu bài yêu cầu, ví dụ "Hợi"], "giap": [hai sao kẹp hai bên cung, nếu bài nói "giáp"], "pham_vi": "cung" | "tam_phuong" | "xung_chieu", "nhom": [[nhóm sao A], [nhóm sao B]] (tuỳ chọn: mỗi nhóm phải có ít nhất 1 sao)}}.',
    'NHÓM ("nhom"): dùng khi bài nói hai loại sao PHẢI cùng có mặt mà mỗi loại có nhiều tên, ví dụ "Lộc Kỵ giao tranh" → "nhom": [["Hóa Lộc","Lưu Hóa Lộc","Đại vận Hóa Lộc"],["Hóa Kỵ","Lưu Hóa Kỵ","Đại vận Hóa Kỵ"]]. KHÔNG gộp hai loại vào một "sao_mot_trong" với it_nhat 2 (vì như thế hai sao Lộc không có Kỵ cũng khớp). Chỉ ghi cách luận về tính cách theo giới tính khi app phân biệt được: app KHÔNG biết giới tính trong điều kiện, nên bỏ các cách luận chỉ đúng cho nam hoặc nữ.',
    'PHẠM VI ("pham_vi"): bài nói sao "ở", "tọa", "tại", "nhập", "đồng cung" → "cung" (các sao nằm ngay trong cung). Bài nói "hội", "hội chiếu", "tam phương tứ chính", "tam hợp chiếu về", "gặp bộ …" ở vận hạn → "tam_phuong" (các sao có thể nằm ở cung đó, hai cung tam hợp và cung xung chiếu). Bài nói "xung chiếu", "đối cung chiếu" → "xung_chieu". Các bộ sao KHÔNG BAO GIỜ cùng một cung (Sát Phá Tham, Tử Phủ Vũ Tướng, Cơ Nguyệt Đồng Lương, Kình Dương với Đà La, ba chính tinh trở lên) bắt buộc dùng "tam_phuong".',
    'Tên sao phải viết đúng như danh sách: ' + KT_STARS + '. "Tả Hữu" = Tả Phù, Hữu Bật; "Khôi Việt" = Thiên Khôi, Thiên Việt; "Thiên Riêu" ghi là Thiên Diêu; "Không Kiếp" = Địa Không, Địa Kiếp; "Hỏa Linh" = Hỏa Tinh, Linh Tinh. "Tứ sinh" = chi Dần, Thân, Tỵ, Hợi; "Tứ chính" = Tý, Ngọ, Mão, Dậu; "Tứ mộ" = Thìn, Tuất, Sửu, Mùi.',
    'ĐIỀU KIỆN phải hẹp đúng như bài: bài nói "nhiều", "hội tụ", "bộ" thì "it_nhat" từ 2–3 trở lên; không gom cả nhóm cát tinh hay hung tinh với it_nhat = 1. "do_sang" chỉ dùng khi bài nói độ sáng của CHÍNH TINH (14 sao chính); sao phụ thì để "".',
    'ĐỌC KỸ TOÀN BỘ tài liệu từ đầu đến cuối và rút ra TẤT CẢ cách luận kiểm được, không bỏ sót (bài dài, ghi âm, video có thể có vài chục cách luận). Mỗi ý về một sao/bộ sao ở một cung là một cách luận riêng. Tối đa 80.',
    'VẬN HẠN: cách luận về năm/hạn dùng chủ đề "Năm đang xem" (hoặc chủ đề của mảng đời bị ảnh hưởng). Cung "Tiểu hạn" = cung tiểu hạn của năm đang xem, "Đại hạn" = cung đại hạn 10 năm hiện tại, "Lưu đại hạn" = cung lưu niên đại hạn của năm đang xem (app đã tính: năm 1 tại cung đại hạn, năm 2 xung chiếu, năm 3 lùi một cung, năm 4 về xung chiếu, rồi theo chiều đại hạn). Sao lưu của năm ghi đúng tên trong danh sách SAO LƯU, ví dụ "Lưu Thái Tuế nhập Mệnh" → cung "Mệnh", sao_tat_ca ["Lưu Thái Tuế"]; "tiểu hạn gặp lưu Kình Đà" → cung "Tiểu hạn", sao_mot_trong ["Lưu Kình Dương","Lưu Đà La"]. HẠN THÁNG: cung "Nguyệt hạn" = cung hạn của tháng âm lịch đang xem (app đã tính, theo cách đếm từ tiểu hạn hoặc từ Lưu Thái Tuế); tứ hóa theo can của tháng ghi "Nguyệt Hóa Lộc/Quyền/Khoa/Kỵ". Ví dụ "tháng hạn gặp Hóa Kỵ của tháng" → cung "Nguyệt hạn", sao_tat_ca ["Nguyệt Hóa Kỵ"]; "Nguyệt Hóa Lộc nhập Tài Bạch" → cung "Tài Bạch", sao_tat_ca ["Nguyệt Hóa Lộc"]. Hạn ngày, hạn giờ app chưa tính: chỉ ghi vào tom_tat. Riêng phần hướng dẫn cách an sao, đếm cung, tính tháng/ngày/giờ hạn thì không đổi thành cách luận mà tóm vào tom_tat (nêu đủ các bước, kể cả các trường phái khác nhau). Sao lưu không có trong danh sách SAO LƯU (ví dụ lưu Thiên Hình, lưu Thiên Riêu) app chưa tính thì bỏ qua; tứ hóa đại vận thì ghi theo mục TẦNG TỨ HÓA bên dưới.',
    'TẦNG TỨ HÓA: tứ hóa gốc (lá số gốc) ghi "Hóa Lộc/Hóa Quyền/Hóa Khoa/Hóa Kỵ"; tứ hóa ĐẠI VẬN (phi theo can cung đại hạn) ghi "Đại vận Hóa Lộc"…; tứ hóa LƯU NIÊN ghi "Lưu Hóa Lộc"…. Ví dụ "đại vận Hóa Kỵ nhập Tài Bạch" → cung "Tài Bạch", sao_tat_ca ["Đại vận Hóa Kỵ"]. TUẦN/TRIỆT: "Mệnh gặp Triệt" → cung "Mệnh", sao_tat_ca ["Triệt"]. Cách luận theo cặp cung xung chiếu (Mệnh–Di, Phúc–Tài, Quan–Phu…) thì ghi theo cung chính đang xét.',
    'BÀI XEM HẠN CHO MỘT NĂM CỤ THỂ (ví dụ "năm 2027 Đinh Mùi"): mọi sao lưu và tứ hóa của năm đó PHẢI ghi tên "Lưu …" (Lưu Hóa Lộc, Lưu Hóa Kỵ, Lưu Lộc Tồn, Lưu Thiên Mã, Lưu Đào Hoa…), KHÔNG ghi như sao gốc ("Thái Âm hóa Lộc" của năm → sao_tat_ca ["Lưu Hóa Lộc"]; "Cự Môn hóa Kỵ" của năm → ["Lưu Hóa Kỵ"]). KHÔNG dùng "chi" để chỉ chỗ đóng của sao lưu năm đó (sai với năm khác); hãy viết theo CUNG mà sao lưu nhập (Mệnh, Tài Bạch, Phu Thê…) để dùng được cho mọi năm. Luận riêng cho từng con giáp/tuổi trong năm đó thì bỏ.',
    'Nếu bài là hồ sơ hay bài luận cho MỘT NGƯỜI CỤ THỂ: chỉ rút ra quy tắc chung (sao nào ở cung nào thì thường ra sao), TUYỆT ĐỐI không ghi tên người, ngày giờ sinh, nơi ở, nghề nghiệp, chuyện riêng của họ vào tiêu đề hay lời luận.',
    'Nếu bài nói một sao ở nhiều cung khác nhau thì tách mỗi cung thành một cách luận. Bài chỉ có tiêu đề, câu hỏi, lời chào hoặc ý chung chung không kiểm được thì trả về [].',
    'LỜI LUẬN: viết lại hoàn toàn bằng lời của bạn, không chép câu chữ gốc; giọng người từng trải khuyên người thân; nói cả cái được và cái cần giữ, kèm một việc nên làm. Mở bằng điều về con người hoặc đời sống, không mở bằng tên sao.',
    'Cách luận chỉ nói ý nghĩa chung của MỘT sao lưu ("Lưu Đà La nhập cung nào thì…") phải ghi theo từng cung cụ thể bài nhắc tới (Mệnh, Tiểu hạn, Tài Bạch…); không dùng cung "bất kỳ" cho một sao lưu đơn lẻ vì năm nào nó cũng có mặt.',
    'KHÔNG được: nêu tuổi thọ, chuyện mang thai/sảy thai, năm mất, "mất trẻ", "tù tội", "trời phạt", "nợ tiền kiếp", "khắc chết"; hạ thấp một giới ("nữ mệnh át chồng" phải viết thành nét tính cách không phân biệt nam nữ); khẳng định chắc chắn; không nêu tên bệnh hay bộ phận cơ thể cụ thể (xương khớp, huyết áp, gan, thận…), chỉ nói chung về sức khỏe, nghỉ ngơi, khám định kỳ (dùng "thường", "dễ", "có xu hướng"; không phán hoàn cảnh cụ thể như "nhà bên kia khá giả"). Chuyện bệnh tật chỉ nói phần cơ thể nên để ý và nếp sống nên giữ.',
    'Không thêm chữ nào ngoài mảng JSON.'
  ].join('\n');
}

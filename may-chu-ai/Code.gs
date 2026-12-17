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
    if (req.action === 'kt_update') return json_(ktUpdateFromApp_(req));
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
 * Bạn chỉ cần tải ảnh, PDF, Google Docs hoặc tệp chữ vào thư mục Drive.
 * Máy chủ đọc bằng Gemini, viết lại thành "cách luận" (điều kiện sao – cung + lời luận),
 * lưu vào Google Sheet "Kho kiến thức". App lấy danh sách này và đối chiếu với từng lá số.
 *
 * CÀI ĐẶT (một lần):
 *  1. Chọn hàm setupKienThuc → Chạy → cấp quyền (Drive, Sheets). Hàm tạo Sheet và giờ tự chạy.
 *  2. Thuộc tính tập lệnh KT_ADMIN_CODE: đặt một mã riêng để dùng nút "Cập nhật kiến thức" trong app.
 *  3. Triển khai → Quản lý bản triển khai → bút chì → Phiên bản: Mới → Triển khai.
 * CẬP NHẬT: tự chạy mỗi giờ; hoặc bấm nút trong app (Cài đặt AI), hoặc chạy hàm capNhatKienThuc.
 * Muốn tắt một cách luận: bỏ dấu tích ở cột "Bật" trong Sheet. Muốn sửa lời: sửa thẳng trong Sheet.
 * ===================================================================== */
const KT_FOLDER_DEFAULT = '1E5NdBSP65PumEthcxl2FZhxIQVpGQfy2';
const KT_HEAD = ['Mã', 'Bật', 'Chủ đề', 'Tiêu đề', 'Lời luận', 'Điều kiện (JSON)', 'Tệp nguồn', 'File ID', 'Ngày thêm', 'Ghi chú'];
const KT_DONE_HEAD = ['File ID', 'Tên tệp', 'Ngày xử lý', 'Số cách luận', 'Kết quả'];
const KT_TOPICS = ['Con người bạn', 'Tiền bạc và công việc', 'Tình cảm, hôn nhân', 'Gia đình, người thân', 'Nhà cửa, sức khỏe', 'Đời sống tinh thần', 'Năm đang xem'];
const KT_CUNG = ['Mệnh', 'Phụ Mẫu', 'Phúc Đức', 'Điền Trạch', 'Quan Lộc', 'Nô Bộc', 'Thiên Di', 'Tật Ách', 'Tài Bạch', 'Tử Tức', 'Phu Thê', 'Huynh Đệ', 'Thân', 'Tiểu hạn', 'Đại hạn', 'bất kỳ'];
const KT_STARS = 'Tử Vi, Thiên Cơ, Thái Dương, Vũ Khúc, Thiên Đồng, Liêm Trinh, Thiên Phủ, Thái Âm, Tham Lang, Cự Môn, Thiên Tướng, Thiên Lương, Thất Sát, Phá Quân, ' +
  'Hóa Lộc, Hóa Quyền, Hóa Khoa, Hóa Kỵ, Lộc Tồn, Kình Dương, Đà La, Hỏa Tinh, Linh Tinh, Địa Không, Địa Kiếp, Thiên Không, Văn Xương, Văn Khúc, Tả Phù, Hữu Bật, ' +
  'Thiên Khôi, Thiên Việt, Thiên Mã, Đào Hoa, Hồng Loan, Thiên Hỷ, Thiên Diêu (Thiên Riêu), Thiên Hình, Cô Thần, Quả Tú, Long Trì, Phượng Các, Hoa Cái, Giải Thần, ' +
  'Ân Quang, Thiên Quý, Tam Thai, Bát Tọa, Thai Phụ, Phong Cáo, Thiên Quan, Thiên Phúc, Thiên Đức, Nguyệt Đức, Quốc Ấn, Đường Phù, Thiên Giải, Địa Giải, Thiên Y, ' +
  'Thiên Khốc, Thiên Hư, Thiên Tài, Thiên Thọ, Thiên Trù, Phá Toái, Kiếp Sát, Đẩu Quân, Lưu Hà, Thiên La, Địa Võng, Thiên Thương, Thiên Sứ, ' +
  'vòng Bác sĩ: Bác Sĩ, Lực Sĩ, Thanh Long, Tiểu Hao, Tướng Quân, Tấu Thư, Phi Liêm, Hỷ Thần, Bệnh Phù, Đại Hao, Phục Binh, Quan Phủ; ' +
  'vòng Thái tuế: Thái Tuế, Thiếu Dương, Tang Môn, Thiếu Âm, Quan Phù, Tử Phù, Tuế Phá, Long Đức, Bạch Hổ, Phúc Đức, Điếu Khách, Trực Phù; ' +
  'vòng Tràng sinh: Tràng Sinh, Mộc Dục, Quan Đới, Lâm Quan, Đế Vượng, Suy, Bệnh, Tử, Mộ, Tuyệt, Thai, Dưỡng';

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
  let dn = ss.getSheetByName('Đã xử lý');
  if (!dn) { dn = ss.insertSheet('Đã xử lý'); dn.getRange(1, 1, 1, KT_DONE_HEAD.length).setValues([KT_DONE_HEAD]).setFontWeight('bold'); dn.setFrozenRows(1); }
  return { ss: ss, sh: sh, dn: dn };
}

/** Chạy 1 lần: tạo Sheet kho kiến thức, gắn thư mục, đặt giờ tự cập nhật mỗi giờ */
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
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'capNhatKienThuc') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('capNhatKienThuc').timeBased().everyHours(1).create();
  Logger.log('Kho kiến thức: ' + k.ss.getUrl() + ' · Thư mục: ' + p.getProperty('KT_FOLDER_ID') + ' · Đã đặt tự cập nhật mỗi giờ.');
  return k.ss.getUrl();
}

/** Đọc các tệp mới trong thư mục, rút cách luận. Gọi tay, theo giờ, hoặc từ nút trong app. */
function capNhatKienThuc(maxFiles) {
  const p = P(), lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return { ok: false, error: 'Đang có một lượt cập nhật khác chạy, thử lại sau ít phút.' };
  try {
    const k = ktSheet_(), t0 = Date.now(), limit = Number(maxFiles) || 12;
    const done = {}; k.dn.getRange(2, 1, Math.max(1, k.dn.getLastRow() - 1), 1).getValues().forEach(function (r) { if (r[0]) done[r[0]] = 1; });
    const it = DriveApp.getFolderById(p.getProperty('KT_FOLDER_ID') || KT_FOLDER_DEFAULT).getFiles();
    const todo = [];
    while (it.hasNext()) { const f = it.next(); if (!done[f.getId()]) todo.push(f); }
    todo.sort(function (a, b) { return a.getDateCreated() - b.getDateCreated(); });
    let nFile = 0, nRule = 0, skipped = [];
    for (let i = 0; i < todo.length && nFile < limit && Date.now() - t0 < 120000; i++) {
      const f = todo[i], mt = f.getMimeType(), name = f.getName(), tk = 'KT_TRY_' + f.getId();
      let rules = [], note = '';
      const tries = Number(p.getProperty(tk) || 0);
      p.setProperty(tk, String(tries + 1));   // nếu lượt này bị dừng vì quá 6 phút, lần sau biết tệp đã thử
      try {
        if (tries >= 2) throw new Error('KT_SKIP Tệp đọc quá lâu 2 lần, hãy tách thành tệp ngắn hơn rồi tải lại.');
        rules = ktExtract_(f, mt, p); note = rules.length ? 'Đã thêm' : 'Không có cách luận cụ thể (ảnh tiêu đề hoặc nội dung chung)';
      } catch (e) {
        if (/^KT_SKIP /.test(e.message)) { note = 'Bỏ qua: ' + e.message.slice(8); console.log(name + ': ' + note); }
        else { note = 'Lỗi: ' + e.message; skipped.push(name); console.log('Lỗi đọc ' + name + ': ' + e.message); }
      }
      const now = new Date();
      rules.forEach(function (r, j) {
        k.sh.appendRow(['KT-' + f.getId().slice(-6) + '-' + (j + 1), true, r.chu_de, r.tieu_de, r.loi_luan, JSON.stringify(r.dieu_kien), name, f.getId(), now, '']);
      });
      if (rules.length) k.sh.getRange(k.sh.getLastRow() - rules.length + 1, 2, rules.length, 1).insertCheckboxes();
      if (!/^Lỗi/.test(note)) { k.dn.appendRow([f.getId(), name, now, rules.length, note]); p.deleteProperty(tk); }
      nFile++; nRule += rules.length;
    }
    CacheService.getScriptCache().remove('KT_RULES');
    console.log('Tệp chờ đọc: ' + todo.length + ' · đã đọc: ' + nFile + ' · cách luận thêm: ' + nRule);
    const left = todo.length - nFile;
    return { ok: true, text: 'Đã đọc ' + nFile + ' tệp mới, thêm ' + nRule + ' cách luận.' + (left > 0 ? ' Còn ' + left + ' tệp, bấm cập nhật lần nữa (hoặc đợi lượt tự chạy).' : ' Đã đọc hết thư mục.') + (skipped.length ? ' Lỗi: ' + skipped.join(', ') : ''), files: nFile, rules: nRule, left: left };
  } finally { lock.releaseLock(); }
}

function ktUpdateFromApp_(req) {
  const code = (P().getProperty('KT_ADMIN_CODE') || '').trim();
  if (!code) return { ok: false, error: 'Máy chủ chưa đặt KT_ADMIN_CODE nên chưa mở nút cập nhật.' };
  if (String(req.admin || '').trim() !== code) return { ok: false, error: 'Mã quản trị không đúng.' };
  return capNhatKienThuc(8);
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

function ktExtract_(f, mt, p) {
  const key = p.getProperty('GEMINI_API_KEY');
  if (!key) throw new Error('Máy chủ chưa có GEMINI_API_KEY');
  const parts = [{ text: ktPrompt_() }];
  const ext = (f.getName().split('.').pop() || '').toLowerCase();
  if (/^(audio|video)\//.test(mt)) {
    if (f.getSize() > 18 * 1024 * 1024) throw new Error('KT_SKIP Tệp nghe/nhìn quá 18 MB, hãy cắt ngắn hoặc chụp màn hình phần chữ.');
    const am = { m4a: 'audio/mp4', mp3: 'audio/mp3', wav: 'audio/wav', aac: 'audio/aac', ogg: 'audio/ogg', flac: 'audio/flac', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }[ext] || mt;
    parts.push({ text: 'Tệp kèm theo là bản ghi âm hoặc video: hãy nghe lời nói (và đọc chữ trên hình nếu có) rồi làm như trên.' });
    parts.push({ inlineData: { mimeType: am, data: Utilities.base64Encode(f.getBlob().getBytes()) } });
  }
  else if (/^image\//.test(mt) || mt === 'application/pdf') parts.push({ inlineData: { mimeType: mt, data: Utilities.base64Encode(f.getBlob().getBytes()) } });
  else if (mt === 'application/vnd.google-apps.document') parts.push({ text: 'BÀI VIẾT:\n' + DocumentApp.openById(f.getId()).getBody().getText().slice(0, 30000) });
  else if (ext === 'docx' || mt === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    const z = Utilities.unzip(f.getBlob().setContentType('application/zip')).filter(function (b) { return b.getName() === 'word/document.xml'; })[0];
    if (!z) throw new Error('KT_SKIP Không mở được tệp Word này.');
    const txt = z.getDataAsString('UTF-8').replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, ' ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\n{3,}/g, '\n\n');
    parts.push({ text: 'BÀI VIẾT:\n' + txt.slice(0, 30000) });
  }
  else if (/^text\//.test(mt)) parts.push({ text: 'BÀI VIẾT:\n' + f.getBlob().getDataAsString('UTF-8').slice(0, 30000) });
  else throw new Error('KT_SKIP Loại tệp chưa hỗ trợ (' + mt + '). Dùng ảnh, PDF, Word, Google Docs, tệp chữ, ghi âm hoặc video ngắn.');
  const model = p.getProperty('GEMINI_MODEL') || 'gemini-3.5-flash';
  let body = {}, st = 0, think = p.getProperty('KT_NO_THINK_CFG') !== '1';
  for (let i = 0; i < 3; i++) {
    if (i) Utilities.sleep(2000 * i);
    const gc = { responseMimeType: 'application/json', temperature: 0.2 };
    if (think) gc.thinkingConfig = { thinkingLevel: 'low' };   // rút cách luận không cần suy nghĩ sâu → nhanh hơn nhiều
    const t1 = Date.now();
    const res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { 'x-goog-api-key': key },
      payload: JSON.stringify({ contents: [{ role: 'user', parts: parts }], generationConfig: gc })
    });
    st = res.getResponseCode(); body = parse_(res.getContentText());
    console.log(f.getName() + ': Gemini HTTP ' + st + ' sau ' + Math.round((Date.now() - t1) / 1000) + ' giây');
    if (st === 400 && think && /think/i.test(JSON.stringify(body))) { think = false; p.setProperty('KT_NO_THINK_CFG', '1'); i--; continue; }
    if (st === 200 || !(st === 429 || st >= 500)) break;
  }
  if (st !== 200) throw new Error(httpMsg_('Gemini', st, body && body.error && body.error.message));
  const txt = ((((body.candidates || [])[0] || {}).content || {}).parts || []).filter(function (x) { return x.text && !x.thought; }).map(function (x) { return x.text; }).join('');
  let arr = parse_(txt); if (!Array.isArray(arr)) arr = arr.rules || [];
  return arr.filter(function (r) {
    if (!r || !r.tieu_de || !r.loi_luan || !r.dieu_kien) return false;
    if (KT_TOPICS.indexOf(r.chu_de) < 0) r.chu_de = KT_TOPICS[0];
    const d = r.dieu_kien;
    if (KT_CUNG.indexOf(d.cung) < 0) return false;
    const mo = (d.sao_mot_trong || []).length;
    d.it_nhat = Math.max(Number(d.it_nhat) || 1, mo >= 6 ? 3 : mo >= 4 ? 2 : 1);
    if (mo && d.it_nhat > mo) d.it_nhat = mo;
    if (d.do_sang && !(d.sao_tat_ca || []).concat(d.sao_mot_trong || []).some(function (x) { return KT_CHINH.indexOf(x) >= 0; })) d.do_sang = '';
    return (r.dieu_kien.sao_tat_ca || []).length + (r.dieu_kien.sao_mot_trong || []).length + (r.dieu_kien.chi || []).length > 0;
  }).slice(0, 15);
}

const KT_CHINH = ['Tử Vi','Thiên Cơ','Thái Dương','Vũ Khúc','Thiên Đồng','Liêm Trinh','Thiên Phủ','Thái Âm','Tham Lang','Cự Môn','Thiên Tướng','Thiên Lương','Thất Sát','Phá Quân'];
function ktPrompt_() {
  return [
    'Bạn là người biên tập kiến thức Tử vi cho app Hồng Anh Huyền Học. Đọc bài (ảnh, PDF hoặc chữ) kèm theo, rút ra các CÁCH LUẬN cụ thể có thể kiểm trên lá số.',
    'Trả về DUY NHẤT một mảng JSON. Mỗi phần tử: {"chu_de": một trong ' + JSON.stringify(KT_TOPICS) + ', "tieu_de": "tên ngắn, ví dụ: Địa Kiếp ở Điền Trạch", "loi_luan": "2–4 câu", "dieu_kien": {"cung": một trong ' + JSON.stringify(KT_CUNG) + ', "sao_tat_ca": [sao phải có đủ trong cung], "sao_mot_trong": [có ít nhất "it_nhat" sao trong danh sách], "it_nhat": số, "do_sang": "sáng" | "hãm" | "", "chi": [địa chi của cung nếu bài yêu cầu, ví dụ "Hợi"], "giap": [hai sao kẹp hai bên cung, nếu bài nói "giáp"]}}.',
    'Tên sao phải viết đúng như danh sách: ' + KT_STARS + '. "Tả Hữu" = Tả Phù, Hữu Bật; "Khôi Việt" = Thiên Khôi, Thiên Việt; "Thiên Riêu" ghi là Thiên Diêu; "Không Kiếp" = Địa Không, Địa Kiếp; "Hỏa Linh" = Hỏa Tinh, Linh Tinh. "Tứ sinh" = chi Dần, Thân, Tỵ, Hợi; "Tứ chính" = Tý, Ngọ, Mão, Dậu; "Tứ mộ" = Thìn, Tuất, Sửu, Mùi.',
    'ĐIỀU KIỆN phải hẹp đúng như bài: bài nói "nhiều", "hội tụ", "bộ" thì "it_nhat" từ 2–3 trở lên; không gom cả nhóm cát tinh hay hung tinh với it_nhat = 1. "do_sang" chỉ dùng khi bài nói độ sáng của CHÍNH TINH (14 sao chính); sao phụ thì để "".',
    'Nếu bài là hồ sơ hay bài luận cho MỘT NGƯỜI CỤ THỂ: chỉ rút ra quy tắc chung (sao nào ở cung nào thì thường ra sao), TUYỆT ĐỐI không ghi tên người, ngày giờ sinh, nơi ở, nghề nghiệp, chuyện riêng của họ vào tiêu đề hay lời luận.',
    'Nếu bài nói một sao ở nhiều cung khác nhau thì tách mỗi cung thành một cách luận. Bài chỉ có tiêu đề, câu hỏi, lời chào hoặc ý chung chung không kiểm được thì trả về [].',
    'LỜI LUẬN: viết lại hoàn toàn bằng lời của bạn, không chép câu chữ gốc; giọng người từng trải khuyên người thân; nói cả cái được và cái cần giữ, kèm một việc nên làm. Mở bằng điều về con người hoặc đời sống, không mở bằng tên sao.',
    'KHÔNG được: nêu tuổi thọ, năm mất, "mất trẻ", "tù tội", "trời phạt", "nợ tiền kiếp", "khắc chết"; hạ thấp một giới ("nữ mệnh át chồng" phải viết thành nét tính cách không phân biệt nam nữ); khẳng định chắc chắn (dùng "thường", "dễ", "có xu hướng"; không phán hoàn cảnh cụ thể như "nhà bên kia khá giả"). Chuyện bệnh tật chỉ nói phần cơ thể nên để ý và nếp sống nên giữ.',
    'Không thêm chữ nào ngoài mảng JSON.'
  ].join('\n');
}

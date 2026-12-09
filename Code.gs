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
    for (let i = 0; i < order.length && !text; i++) {
      try { text = run_(order[i], prompt, p, false); used = order[i]; }
      catch (e) { errs.push(NAME_[order[i]] + ': ' + e.message); console.warn(errs[errs.length - 1]); }
    }
    if (!text) throw new Error(errs.join(' | '));
    const provider = used;
    out = { ok: true, text: text, provider: provider, fallback: used !== order[0] };
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return json_(out);
}

/** Mở link /exec trên trình duyệt để xem máy chủ còn sống không */
function doGet() {
  const p = P();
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
  return pv === 'claude' ? callClaude_(prompt, p, short ? 30 : 3500) : callGemini_(prompt, p);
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
      payload: JSON.stringify({ model: model, max_tokens: maxTokens || 3500, messages: [{ role: 'user', content: prompt }] })
    });
    st = res.getResponseCode(); body = parse_(res.getContentText());
    if (!(st === 429 || st === 529 || st >= 500)) break;
  }
  if (st !== 200) throw new Error(httpMsg_('Claude', st, body && body.error && body.error.message));
  const text = (body.content || []).filter(function (x) { return x.type === 'text'; }).map(function (x) { return x.text; }).join('');
  if (!text) throw new Error('Claude không trả lời. Thử lại sau.');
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

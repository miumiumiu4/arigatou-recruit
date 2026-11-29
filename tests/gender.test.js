/**
 * 応募フォームの性別が任意で、空のまま・「答えない」でも送れることの単体テスト。
 * 画面の送信処理（index.html の script）と受付係（Code.gs）を、にせものの部品で動かす。
 * 本番の GAS にもフォームにも送らない。動かし方：node tests/gender.test.js （依存なし）
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const ROOT = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

let n = 0;
async function test(name, fn) { await fn(); n++; console.log("ok -", name); }

/* 画面の送信処理を動かして、GAS へ送る中身を取り出す */
async function submit(form) {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('addEventListener("submit"'));
  let handler, sent;
  const el = () => ({ disabled: false, textContent: "", className: "", innerHTML: "", reset() {} });
  const els = { submit: el(), msg: el() };
  const f = { addEventListener: (_, h) => { handler = h; }, reset() {} };
  const ctx = {
    document: { getElementById: (id) => (id === "f" ? f : els[id]), querySelector: () => null },
    FormData: function () { return { entries: () => Object.entries(form) }; },
    fetch: async (_, opt) => { sent = JSON.parse(opt.body); return { text: async () => JSON.stringify({ ok: true, id: "S1130-001" }) }; },
    Object, JSON, Date,
  };
  vm.createContext(ctx);
  vm.runInContext(script, ctx);
  await handler({ preventDefault() {} });
  return { sent, msg: els.msg };
}

/* 受付係（Code.gs）に送る */
function gas(d) {
  const rows = [];
  const sheet = { getLastRow: () => 1 + rows.length, appendRow: (r) => rows.push(r), getRange: () => ({ setValues() { return this; }, setFontWeight() { return this; }, setBackground() { return this; } }), setFrozenRows() {} };
  const ctx = {
    console,
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (s) => ({ setMimeType() { return this; }, body: JSON.parse(s) }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => sheet, insertSheet: () => sheet, getUrl: () => "" }) },
    Utilities: { formatDate: () => "1130" },
    MailApp: { sendEmail() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "Code.gs"), "utf8"), ctx);
  return { res: ctx.doPost({ postData: { contents: JSON.stringify(d) } }).body, rows };
}

const base = { name: "テスト", phone: "000", email: "test@example.invalid", area: "東京都", age: "30", experience: "未経験", cand1: "2026-12-10", cand2: "", cand3: "", goal: "", referrer: "", contact: "メール", message: "", kind: "recruit" };

(async () => {
  await test("性別の欄は必須でなく、「答えない」を選べる", () => {
    const sel = html.match(/<select name="gender"[^>]*>[\s\S]*?<\/select>/)[0];
    assert.doesNotMatch(sel, /required/);
    assert.match(sel, /<option value="">/);
    assert.match(sel, /<option>答えない<\/option>/);
    const label = html.match(/<label>性別[^<]*<small>([^<]*)<\/small>/)[1];
    assert.strictEqual(label, "任意");
  });

  await test("性別を空のまま送れて、受付係が記録する", async () => {
    const { sent, msg } = await submit(Object.assign({}, base, { gender: "" }));
    assert.match(msg.innerHTML, /受け付けました/);
    assert.doesNotMatch(sent.message, /【性別】/);
    const { res, rows } = gas(sent);
    assert.strictEqual(res.ok, true); assert.strictEqual(rows.length, 1);
  });

  await test("「答えない」を選んでも送れる", async () => {
    const { sent } = await submit(Object.assign({}, base, { gender: "答えない" }));
    assert.match(sent.message, /【性別】答えない/);
    assert.strictEqual(gas(sent).res.ok, true);
  });

  await test("性別の項目がまるごと無くても受付係は断らない", () => {
    const d = Object.assign({}, base); delete d.gender;
    assert.strictEqual(gas(d).res.ok, true);
  });

  console.log(`\n${n} 件すべて通りました`);
})().catch((e) => { console.error(e); process.exit(1); });

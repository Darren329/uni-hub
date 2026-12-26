/* Sample data for demo mode. Not used once config.js holds the server link. All customers here are invented. */
(function () {
  const d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString(); };
  const people = {
    'UNI-D1': { staff_id: 'UNI-D1', name: 'Sample Rep', position: 'Sales', role: 'SALES', location: 'Yangon', rights: [] },
    'UNI-D2': { staff_id: 'UNI-D2', name: 'Sample Engineer', position: 'Service', role: 'SERVICE', location: 'Yangon', rights: [] },
    'UNI-D3': { staff_id: 'UNI-D3', name: 'Sample Manager', position: 'Sales Manager', role: 'MGMT', location: 'Yangon', rights: ['APPROVE_SALES'] }
  };
  const card = (n, name, region, model, priority, days, en, my, ae, am) => ({ card_id: 'S' + n + '-' + model, customer: name, region, model, priority, serial: '', days_en: days + ' days since last order', days_my: 'နောက်ဆုံးအော်ဒါမှ ' + days + ' ရက်', reason_en: en, reason_my: my, action_en: ae, action_my: am, last_order: '' });
  const usual = (item, x, g) => ['No ' + item + ' order for ' + x + ' days. This customer usually orders every ' + g + ' days.', item + ' ကို မမှာယူသည်မှာ ' + x + ' ရက် ရှိပါပြီ။ ဤ Customer သည် ပုံမှန်အားဖြင့် ' + g + ' ရက်ခြား မှာယူလေ့ရှိပါသည်။'];
  const call = ['Call the Lab in-charge this week. Ask about reagent stock and test volume.', 'ယခုအပတ်အတွင်း Lab in-charge ကို ဖုန်းဆက်ပြီး Reagent လက်ကျန်နဲ့ Test အရေအတွက်ကို မေးပါ။'];
  const stock = ['Ask the Med Tech how many bottles are left and take the next order early.', 'Med Tech ကို လက်ကျန် ဘယ်နှပုလင်းရှိလဲ မေးပြီး နောက်အော်ဒါကို ကြိုယူပါ။'];
  const cards = [
    card(1, 'Sample Lab A', 'Yangon', 'i3', 'P1', 96, ...usual('HbA1c', 96, 45), ...call), card(2, 'Sample Lab B', 'Mandalay', 'Clinlyte', 'P1', 104, ...usual('Cal A', 104, 60), ...call),
    card(3, 'Sample Lab C', 'Yangon', 'Clinlyte', 'P2', 72, ...usual('Cal A', 72, 60), ...stock), card(4, 'Sample Lab D', 'Shan', 'i3', 'P2', 66, ...usual('CRP', 66, 50), ...stock), card(5, 'Sample Lab E', 'Nay Pyi Taw', 'i3', 'P3', 31, ...usual('HbA1c', 31, 30), ...stock)];
  const lesson = (id, category, en, sum, minutes, roles) => ({ content_id: id, category, title_en: en, title_my: en, summary_en: sum, summary_my: sum, minutes, version: 1, roles });
  const content = [
    lesson('atlas', 'foundations', 'Marketing Atlas', 'Core marketing ideas in English and Burmese', 10, 'SALES'), lesson('i60', 'battle', 'Mispa i60 Fieldbook', 'Lab, doctor and distributor cards', 15, 'SALES'),
    lesson('maestro-cards', 'battle', 'Mispa Maestro Battle Cards', 'Entry, mid, product and reagent cards', 15, 'SALES'), lesson('maestro-guide', 'product', 'Maestro Guide', 'Read an HbA1c chromatogram step by step', 12, 'SALES,SERVICE'),
    lesson('prompt', 'ai', 'Prompt Academy', '37 short lessons on using AI at work', 5, 'ALL')];
  let reports = [
    { report_id: 'r1', card_id: 'S3-Clinlyte', customer: 'Sample Lab C', model: 'Clinlyte', staff_id: 'UNI-D1', staff_name: 'Sample Rep', role: 'SALES', channel: 'phone', result: 'soon', note: 'Two bottles left. Will order after the holiday.', next_date: d(0).slice(0, 10), created_at: d(-4), status: 'confirmed' },
    { report_id: 'r2', card_id: 'S4-i3', customer: 'Sample Lab D', model: 'i3', staff_id: 'UNI-D9', staff_name: 'Another Rep', role: 'SALES', channel: 'visit', result: 'service', note: 'Reagent is in stock, but the printer does not work.', next_date: d(3).slice(0, 10), created_at: d(-1), status: 'sent' }];
  const read = {};
  window.HUB_DEMO = async function (op, a, token) {
    if (op === 'login') return people[a.id] ? { ok: true, token: a.id } : { ok: false, code: 'bad' };
    const me = people[token]; if (!me) return { ok: false, code: 'auth' };
    if (op === 'home') return JSON.parse(JSON.stringify({ ok: true, me, cards_on: true, cards_as_of: 'sample data', cards, reports, apps: [], content: content.filter(c => c.roles === 'ALL' || me.role === 'MGMT' || c.roles.includes(me.role)).map(c => ({ ...c, read: !!read[me.staff_id + c.content_id] })) }));
    if (op === 'content') { const c = content.find(x => x.content_id === a.content_id); return { ok: true, html: '<body style="font:18px/1.6 system-ui;margin:0;padding:24px;color:#14161F"><h1 style="font-size:26px;line-height:1.2">' + c.title_en + '</h1><p>' + c.summary_en + '.</p><p>In the real app, your finished HTML file opens here and stays on the phone for offline reading.</p>' }; }
    if (op === 'read') { read[me.staff_id + a.content_id] = 1; return { ok: true }; }
    if (op === 'report') { reports.unshift({ ...a, staff_id: me.staff_id, staff_name: me.name, role: me.role, status: 'sent' }); return { ok: true }; }
    if (op === 'decide') { reports = reports.map(r => r.report_id === a.report_id ? { ...r, status: a.ok ? 'confirmed' : 'returned', decide_note: a.note } : r); return { ok: true }; }
    return { ok: false, code: 'srv' };
  };
})();

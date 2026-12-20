/**
 * Tests sign-in, roles, My Work, ranking, job descriptions, CVs shared and results against a throwaway database on this computer.
 * It never reads MONGO_URI, so it cannot touch the live planner.
 *
 *   node scripts/testLoginAndRoles.js        (needs MongoDB running on 127.0.0.1:27017)
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const mongoose = require('mongoose');

const DB = `mongodb://127.0.0.1:27017/capacity_planner_autotest_${process.pid}`;
const PORT = 5099;
const BASE = `http://127.0.0.1:${PORT}/api`;

const User = require('../models/User');
const Session = require('../models/Session');
const TA = require('../models/TA');
const Client = require('../models/Client');
const Position = require('../models/Position');
const WeeklyAllocation = require('../models/WeeklyAllocation');
const SubmissionSet = require('../models/SubmissionSet');
const CandidateSubmission = require('../models/CandidateSubmission');
const { Interview } = require('../models/Interview');
const JobDescription = require('../models/JobDescription');
const { hashPassword } = require('../utils/password');

const FIRST = 'first-password-test';
const OWN = 'own-password-test';

async function call(method, url, { token, body } = {}) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

const signIn = (email, password) => call('POST', '/auth/login', { body: { email, password } });

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${BASE}/ping`)).ok) return; } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Test server did not start');
}

// Every admin-only address, so a route added without protection is noticed
function adminRoutes() {
  const index = fs.readFileSync(path.join(__dirname, '../index.js'), 'utf8');
  const open = ['/api/auth', '/api/events', '/api/job-descriptions']; // job descriptions are checked in planning()
  const files = Object.fromEntries([...index.matchAll(/const (\w+) = require\('\.\/routes\/(\w+)'\)/g)].map(m => [m[1], m[2]]));
  const routes = [];
  for (const [, mount, name, inline] of index.matchAll(/app\.use\('(\/api\/[\w-]+)', (?:(\w+)|require\('\.\/routes\/(\w+)'\))\)/g)) {
    if (open.includes(mount)) continue;
    const source = fs.readFileSync(path.join(__dirname, '../routes', `${files[name] || inline}.js`), 'utf8');
    for (const [, method, url] of source.matchAll(/router\.(get|post|put|patch|delete)\('([^']+)'/g)) {
      routes.push([method.toUpperCase(), (mount.replace('/api', '') + url).replace(/:\w+/g, '0123456789abcdef01234567')]);
    }
  }
  for (const [, method, url] of index.matchAll(/app\.(get|post|put|delete)\('\/api(\/[^']+)'/g)) {
    if (!['/ping', '/my-work'].includes(url)) routes.push([method.toUpperCase(), url.replace(/:\w+/g, '0123456789abcdef01234567')]);
  }
  return routes;
}

// Files go to memory in this test, never to the real file storage
const FAKE_STORAGE = `
  const storage = require(${JSON.stringify(path.join(__dirname, '../utils/r2Storage.js'))});
  const files = new Map();
  storage.uploadFileToR2 = async ({ key, buffer }) => { files.set(key, buffer); };
  storage.deleteFileFromR2 = async ({ key }) => { files.delete(key); };
  storage.getFileBufferFromR2 = async ({ key }) => { if (!files.has(key)) throw new Error('not stored'); return files.get(key); };
`;

async function planning({ admin, token, sam, lee, client, main, others, closed, call }) {
  const asAdmin = (method, url, body) => call(method, url, { token: admin, body });
  const id = (doc) => String(doc._id);
  const refused = async (message, request) => assert.strictEqual((await request).status, 400, message);

  // Ranking: plain order, one list per TA per week
  const monday = new Date();
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const week = monday.toISOString().slice(0, 10);
  const rank = (positions, ta = id(sam), forWeek = week) => asAdmin('PUT', '/rankings', { week: forWeek, ta, positions });
  await refused('a bad week', rank([], id(sam), 'next week'));
  await refused('an unknown TA', rank([], id(main)));
  await refused('the same position twice', rank([id(main), id(main)]));
  await refused('an unknown position', rank([id(sam)]));
  await refused('not a list', rank('JO-1'));
  assert.strictEqual((await rank([id(others), id(closed), id(main)])).status, 200);
  const month = week.slice(0, 7);
  const ranks = async () => Object.fromEntries((await call('GET', `/my-work?month=${month}`, { token })).data.positions.filter(p => p.rank).map(p => [p.jobOrderId, p.rank]));
  assert.deepStrictEqual(await ranks(), { 'JO-3': 1, 'JO-1': 2 }, 'closed positions leave no gap');
  assert.strictEqual((await rank([id(main), id(others)])).status, 200);
  assert.deepStrictEqual(await ranks(), { 'JO-1': 1, 'JO-3': 2 }, 'a new order replaces the old one');
  const saved = (await asAdmin('GET', `/rankings?week=${week}`)).data;
  assert.strictEqual(saved.rankings.length, 1);
  assert.deepStrictEqual((await asAdmin('GET', '/rankings?week=2020-01-06')).data.rankings, [], 'every week has its own ranking');
  console.log('ok  weekly ranking is saved per TA, and the TA sees 1, 2, 3');

  // Job description
  const jdUrl = `/job-descriptions/${id(main)}`;
  assert.strictEqual((await call('GET', jdUrl)).status, 401);
  assert.strictEqual((await asAdmin('PUT', jdUrl, { text: 'Must know Excel' })).status, 200);
  assert.strictEqual((await call('GET', jdUrl, { token })).data.text, 'Must know Excel', 'the TA can read it');
  assert.strictEqual((await call('PUT', jdUrl, { token, body: { text: 'x' } })).status, 403, 'a TA cannot change it');
  assert.strictEqual((await call('GET', `/job-descriptions/${id(others)}`, { token })).status, 403, 'not for positions of other TAs');
  const upload = (name, bytes, who = admin) => {
    const form = new FormData();
    form.append('files', new Blob([Buffer.from(bytes)]), name);
    return fetch(`${BASE}${jdUrl}/files`, { method: 'POST', headers: { Authorization: `Bearer ${who}` }, body: form });
  };
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4];
  assert.strictEqual((await upload('page.png', Buffer.from('<html>not a photo</html>'))).status, 400, 'the content is checked, not the name');
  assert.strictEqual((await upload('page.png', png, token)).status, 403);
  const added = await (await upload('page.png', png)).json();
  assert.strictEqual(added.files.length, 1);
  assert(!JSON.stringify(added).includes('job-descriptions/'), 'the storage address stays on the server');
  const fileUrl = `${jdUrl}/files/${added.files[0]._id}`;
  const file = await fetch(BASE + fileUrl, { headers: { Authorization: `Bearer ${token}` } });
  assert.strictEqual(file.headers.get('content-type'), 'image/png');
  assert.deepStrictEqual([...Buffer.from(await file.arrayBuffer())], png);
  assert.strictEqual((await call('DELETE', fileUrl, { token })).status, 403);
  assert.strictEqual((await asAdmin('DELETE', fileUrl)).data.files.length, 0);
  assert.strictEqual((await asAdmin('GET', jdUrl)).data.text, 'Must know Excel');
  console.log('ok  job description: text and photos, TAs read only their own');

  // CVs shared
  const share = (body) => asAdmin('POST', '/ta-shares', { position: id(main), ta: id(sam), sharedOn: '2026-12-01', count: 5, ...body });
  for (const count of [0, -1, 2.5, 'abc', 501]) await refused(`count ${count}`, share({ count }));
  await refused('no date', share({ sharedOn: '' }));
  await refused('no TA', share({ ta: '' }));
  const shareId = (await share()).data._id;
  assert.strictEqual((await asAdmin('PUT', `/ta-shares/${shareId}`, { ta: id(sam), sharedOn: '2026-12-02', count: 6 })).data.count, 6);

  // Results
  const [first] = await CandidateSubmission.find({ position: main._id, sourcedBy: sam._id, internalShortlistStatus: 'Shortlisted' });
  await CandidateSubmission.collection.updateOne({ _id: first._id }, { $set: { sentToClient: true, clientShortlistStatus: 'Shortlisted' } });
  const soon = new Date(Date.now() + 2 * 864e5);
  await Interview.collection.insertOne({ interviewId: 'INT-T1', candidateSubmission: first._id, position: main._id, client: client._id, round: 'First Round', interviewDate: soon, status: 'Scheduled' });
  const results = (await asAdmin('GET', '/results')).data;
  assert.strictEqual(results.shares[0].count, 6);
  assert.strictEqual(results.cvs.length, 3);
  assert.strictEqual(results.cvs.filter(cv => cv.int).length, 2, 'rejected inside is not Int');
  assert.deepStrictEqual(results.cvs.filter(cv => cv.ext).map(cv => [cv.ta, cv.interviews.length, cv.withdrew]), [['Sam', 1, false]]);

  // Where a position stands
  const standing = async () => (await asAdmin('GET', '/position-progress')).data.find(p => p.position === id(main));
  assert.strictEqual((await standing()).inProcess, 1);
  assert((await standing()).nextInterview);
  await CandidateSubmission.collection.updateOne({ _id: first._id }, { $set: { isWithdrawn: true } });
  const after = await standing();
  assert.strictEqual(after.inProcess, 0);
  assert(after.needsAttention && after.problems.includes('Everyone the client chose is out'));
  assert(!('score' in after), 'no scores');
  assert(!(await asAdmin('GET', '/position-progress')).data.some(p => p.position === id(closed)), 'closed positions are left out');
  assert.strictEqual((await asAdmin('DELETE', `/ta-shares/${shareId}`)).status, 200);
  console.log('ok  CVs shared, results and progress');

  // Sets: nothing is guessed, and the usual mistakes are pointed out
  const set = (name, { tas = [id(sam)], sentOn = '2026-12-03', number = '' } = {}) => {
    const form = new FormData();
    form.append('files', new Blob([Buffer.from(`%PDF-1.4 ${name}`)]), name);
    form.append('positionId', id(main));
    form.append('sentToClientAt', sentOn);
    form.append('setNumber', number);
    form.append('sourcingTAs', JSON.stringify(tas));
    return fetch(`${BASE}/submission-sets/create-with-upload`, { method: 'POST', headers: { Authorization: `Bearer ${admin}` }, body: form });
  };
  const check = async (body) => (await asAdmin('POST', '/submission-sets/check', { positionId: id(main), ...body })).data.warnings.map(w => w.text).join('\n');
  await refused('a set without a TA', set('Nimal Perera.pdf', { tas: [] }));
  await refused('a set without a date', set('Nimal Perera.pdf', { sentOn: '' }));
  await refused('a date in the future', set('Nimal Perera.pdf', { sentOn: '2099-01-01' }));
  const firstSet = await set('Nimal Perera CV.pdf', { number: '2' });
  assert.strictEqual(firstSet.status, 201, await firstSet.clone().text());
  const setId = (await firstSet.json()).set._id;
  await refused('taking the last TA away', asAdmin('PUT', `/submission-sets/${setId}`, { sourcingTAs: [] }));
  const found = await check({ sentToClientAt: '2026-12-03', setNumber: '4', sourcingTAs: [id(lee)], files: ['Updated CV - nimal perera.docx', 'Kamal Silva.pdf'] });
  assert.match(found, /Nimal Perera Cv is already in Set 02/);
  assert.doesNotMatch(found, /Kamal/);
  assert.match(found, /Set 02 was sent on the same day/);
  assert.match(found, /Not in the planner yet: Set 03\./);
  assert.match(await check({ sentToClientAt: '2026-11-01', setNumber: '3' }), /Set 02 was sent later/);
  assert.strictEqual(await check({ setId, files: ['Kamal Silva.pdf'] }), '');
  const loose = new FormData();
  loose.append('files', new Blob([Buffer.from('%PDF-1.4 loose')]), 'Loose One.pdf');
  assert.strictEqual((await fetch(`${BASE}/cvs/positions/${id(main)}/upload`, { method: 'POST', headers: { Authorization: `Bearer ${admin}` }, body: loose })).status, 400, 'a CV needs a set');
  console.log('ok  sets need a date and a TA, and the usual mistakes are pointed out');

  // Deleting a position must not leave CVs behind
  assert.strictEqual((await asAdmin('DELETE', `/positions/${id(main)}`)).status, 409);
  assert(await Position.exists({ _id: main._id }));
  await asAdmin('PUT', `/job-descriptions/${id(others)}`, { text: 'x' });
  assert.strictEqual((await asAdmin('DELETE', `/positions/${id(others)}`)).status, 200);
  assert(!await JobDescription.exists({ position: others._id }));
  assert.deepStrictEqual((await asAdmin('GET', `/rankings?week=${week}`)).data.rankings[0].positions, [id(main)]);
  console.log('ok  a position with CVs cannot be deleted, an empty one is cleaned up fully');
}

async function run() {
  const [sam, lee, gone] = await TA.create([{ name: 'Sam' }, { name: 'Lee' }, { name: 'Gone', status: 'Left' }]);
  const client = await Client.create({ clientId: 'C1', clientName: 'Acme' });
  const pos = (n, extra) => ({ jobOrderId: `JO-${n}`, client: client._id, position: `Job ${n}`, pLevel: 'P1', status: 'A&P', ...extra });
  const [main, parallel, others, board, closed] = await Position.create([
    pos(1, { assignee: sam._id, packageRange: 'LKR 100,000', salary: { currency: 'LKR', minAmount: 100000, maxAmount: 200000 }, remarks: 'private remark' }),
    pos(2, { assignee: lee._id, parallelAssignees: [sam._id] }),
    pos(3, { assignee: lee._id }),
    pos(4, { assignee: lee._id }),
    pos(5, { assignee: sam._id, status: 'Lost' })
  ]);
  // Week of Mon 30 Nov 2026: Monday belongs to November, Tuesday to December
  const week = { weekStart: new Date('2026-11-30'), weekEnd: new Date('2026-12-06') };
  await WeeklyAllocation.create([
    { ta: sam._id, ...week, days: { mon: { position: main._id }, tue: { position: main._id, addOns: [board._id] }, wed: { leave: { type: 'leave' } } } },
    { ta: lee._id, ...week, days: { tue: { position: others._id } } }
  ]);
  await SubmissionSet.create({ submissionSetId: 'SET-1', position: main._id, jobOrderId: 'JO-1', setNumber: 'Set 01', setSequence: 1, sentToClientAt: new Date('2026-12-01'), cvCount: 0 });

  // Three CVs on Job 1: one by Sam, one by Sam but rejected inside, one by Lee
  const cv = (n, ta, status) => ({
    position: main._id, attempt: new mongoose.Types.ObjectId(), originalFileName: `cv${n}.pdf`, fileHash: `h${n}`, fileSize: 1,
    mimeType: 'application/pdf', r2StorageKey: `k${n}`, sourcedBy: ta, internalShortlistStatus: status
  });
  await CandidateSubmission.insertMany([cv(1, sam._id, 'Shortlisted'), cv(2, sam._id, 'Rejected'), cv(3, lee._id, 'Shortlisted')]);

  const passwordHash = await hashPassword(FIRST);
  await User.create([
    { email: 'Admin@Test.local', name: 'Admin', role: 'admin', passwordHash },
    { email: 'sam@test.local', name: 'Sam', role: 'ta', ta: sam._id, passwordHash },
    { email: 'lee@test.local', name: 'Lee', role: 'ta', ta: lee._id, passwordHash, mustChangePassword: false },
    { email: 'gone@test.local', name: 'Gone', role: 'ta', ta: gone._id, passwordHash, mustChangePassword: false }
  ]);

  const routes = adminRoutes();
  assert(routes.length > 60, `expected to find all routes, found ${routes.length}`);

  // Not signed in
  for (const [method, url] of [...routes, ['GET', '/my-work?month=2026-12'], ['GET', '/events/stream'], ['GET', '/auth/me']]) {
    assert.strictEqual((await call(method, url)).status, 401, `${method} ${url} must need a sign-in`);
  }
  assert.strictEqual((await call('GET', '/positions', { token: 'made-up' })).status, 401);
  console.log(`ok  ${routes.length} admin routes refuse people who are not signed in`);

  // Sign-in
  assert.strictEqual((await signIn('sam@test.local', 'wrong-password')).status, 401);
  assert.strictEqual((await signIn('nobody@test.local', FIRST)).status, 401);
  assert.strictEqual((await signIn('gone@test.local', FIRST)).status, 401, 'a TA who left cannot sign in');
  assert.strictEqual((await call('POST', '/auth/login', { body: { email: { $ne: null }, password: { $ne: null } } })).status, 400);
  const first = await signIn(' SAM@test.local ', FIRST);
  assert.strictEqual(first.status, 200);
  assert(!JSON.stringify(first.data).includes('scrypt'), 'password hash must never be sent');
  let token = first.data.token;
  assert(!(await Session.findOne({ tokenHash: token })), 'the token itself must not be stored');
  console.log('ok  sign-in accepts the right password only');

  // First password has to be replaced
  assert.strictEqual((await call('GET', '/my-work?month=2026-12', { token })).data.code, 'PASSWORD_CHANGE_REQUIRED');
  const change = (currentPassword, newPassword) => call('POST', '/auth/change-password', { token, body: { currentPassword, newPassword } });
  assert.strictEqual((await change(FIRST, FIRST)).status, 400);
  assert.strictEqual((await change(FIRST, 'short')).status, 400);
  assert.strictEqual((await change('wrong-password', OWN)).status, 400);
  const otherDevice = (await signIn('sam@test.local', FIRST)).data.token;
  assert.strictEqual((await change(FIRST, OWN)).status, 200);
  assert.strictEqual((await call('GET', '/auth/me', { token: otherDevice })).status, 401, 'other devices are signed out');
  assert.strictEqual((await signIn('sam@test.local', FIRST)).status, 401, 'the first password stops working');
  console.log('ok  first password must be replaced, and stops working');

  // TA: view only, own work only
  for (const [method, url] of routes) {
    const res = await call(method, url, { token, body: method === 'GET' ? undefined : { name: 'x' } });
    assert.strictEqual(res.status, 403, `${method} ${url} must be refused for a TA`);
  }
  console.log(`ok  ${routes.length} admin routes refuse a TA`);

  const dec = (await call('GET', `/my-work?month=2026-12&ta=${lee._id}&taId=${lee._id}`, { token })).data;
  assert.strictEqual(dec.ta.name, 'Sam', 'the request cannot ask for another TA');
  assert.deepStrictEqual(dec.days, [
    { date: '2026-12-01', main: [String(main._id)], addOns: [String(board._id)], leave: null },
    { date: '2026-12-02', main: [], addOns: [], leave: 'leave' }
  ]);
  const ids = dec.positions.map(p => p.jobOrderId).sort();
  assert.deepStrictEqual(ids, ['JO-1', 'JO-2', 'JO-4']);
  const byJo = Object.fromEntries(dec.positions.map(p => [p.jobOrderId, p]));
  assert.strictEqual(byJo['JO-1'].assignedAs, 'Main');
  assert.strictEqual(byJo['JO-2'].assignedAs, 'Parallel');
  assert.strictEqual(byJo['JO-4'].assignedAs, null);
  assert.strictEqual(byJo['JO-1'].salary.maxAmount, 200000);
  assert.strictEqual(byJo['JO-1'].sets.length, 1);
  assert(!JSON.stringify(dec).includes('private remark'));
  const nov = (await call('GET', '/my-work?month=2026-11', { token })).data;
  assert.deepStrictEqual(nov.days.map(d => d.date), ['2026-11-30']);
  assert.strictEqual((await call('GET', '/my-work?month=2026-13', { token })).status, 400);
  console.log('ok  My Work shows only that TA, with packages, on the right dates');

  // Admin
  let admin = (await signIn('admin@test.local', FIRST)).data.token;
  await call('POST', '/auth/change-password', { token: admin, body: { currentPassword: FIRST, newPassword: OWN } });
  assert.strictEqual((await call('GET', '/positions', { token: admin })).status, 200);
  assert.strictEqual((await call('PUT', `/tas/${lee._id}/name`, { token: admin, body: { name: 'Lee B' } })).status, 200);
  // The TA Board only takes positions that are under that TA in Positions
  const put = (body, path = '') => call('PUT', `/weekly-allocations/${sam._id}/2026-11-30${path}`, { token: admin, body: { day: 'fri', ...body } });
  const refused = await put({ positionId: others._id });
  assert.strictEqual(refused.status, 400);
  assert.match(refused.data.error, /is not under Sam/);
  assert.strictEqual((await put({ positionId: others._id, addOnAction: 'add' }, '/add-ons')).status, 400);
  assert.strictEqual((await put({ positionId: main._id })).status, 200, 'main TA');
  assert.strictEqual((await put({ positionId: parallel._id, slot: 2 })).status, 200, 'helping TA');
  assert.strictEqual((await put({ day: 'tue', positionId: board._id, addOnAction: 'remove' }, '/add-ons')).status, 200, 'an old one can be taken off');
  assert.strictEqual((await put({ day: 'tue', positionId: board._id, addOnAction: 'add', undo: true }, '/add-ons')).status, 200, 'and put back with Undo');
  assert.strictEqual((await put({ positionId: null, slot: 2 })).status, 200);
  assert.strictEqual((await put({ positionId: null })).status, 200);

  await planning({ admin, token, sam, lee, client, main, others, closed, call });

  const list = await call('GET', '/users', { token: admin });
  assert.strictEqual(list.data.length, 4);
  assert(!JSON.stringify(list.data).includes('scrypt'));
  const add = (body) => call('POST', '/users', { token: admin, body });
  assert.strictEqual((await add({ email: 'new@test.local', name: 'New', role: 'ta', password: FIRST })).status, 400, 'a TA login needs a TA');
  assert.strictEqual((await add({ email: 'SAM@test.local', name: 'Copy', role: 'admin', password: FIRST })).status, 409);
  assert.strictEqual((await add({ email: 'new@test.local', name: 'New', role: 'ta', ta: lee._id, password: FIRST })).status, 201);
  const samUser = list.data.find(u => u.email === 'sam@test.local');
  const adminUser = list.data.find(u => u.role === 'admin');
  const edit = (id, body) => call('PUT', `/users/${id}`, { token: admin, body });
  assert.strictEqual((await edit(adminUser._id, { role: 'ta', ta: lee._id })).status, 400, 'no locking yourself out');
  assert.strictEqual((await edit(samUser._id, { isActive: false })).status, 200);
  assert.strictEqual((await call('GET', '/auth/me', { token })).status, 401, 'switching off signs out at once');
  await edit(samUser._id, { isActive: true, password: FIRST });
  token = (await signIn('sam@test.local', FIRST)).data.token;
  assert.strictEqual((await call('GET', '/auth/me', { token })).data.user.mustChangePassword, true);
  await TA.updateOne({ _id: sam._id }, { status: 'Left' });
  assert.strictEqual((await call('GET', '/auth/me', { token })).status, 401, 'marking a TA as Left blocks them at once');
  console.log('ok  admins can work as before and manage logins');

  // Staying signed in, and signing out
  const session = await Session.findOne({ user: adminUser._id });
  assert(session.expiresAt - Date.now() > 89 * 864e5);
  await Session.updateOne({ _id: session._id }, { expiresAt: new Date(Date.now() + 10 * 864e5) });
  await call('GET', '/auth/me', { token: admin });
  assert((await Session.findById(session._id)).expiresAt - Date.now() > 89 * 864e5, 'using the planner renews the 90 days');
  await Session.updateOne({ _id: session._id }, { expiresAt: new Date(Date.now() - 1000) });
  assert.strictEqual((await call('GET', '/auth/me', { token: admin })).status, 401);
  admin = (await signIn('admin@test.local', OWN)).data.token;
  assert.strictEqual((await call('POST', '/auth/logout', { token: admin })).status, 200);
  assert.strictEqual((await call('GET', '/auth/me', { token: admin })).status, 401);
  console.log('ok  stays signed in, expires and signs out');

  // Guessing
  let last;
  for (let i = 0; i < 9; i++) last = await signIn('lee@test.local', `guess-${i}-password`);
  assert.strictEqual(last.status, 429);
  assert.strictEqual((await signIn('lee@test.local', FIRST)).status, 429);
  console.log('ok  guessing is stopped after 8 wrong tries');
}

(async () => {
  let server;
  const preload = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'planner-test-')), 'storage.js');
  try {
    fs.writeFileSync(preload, FAKE_STORAGE);
    await mongoose.connect(DB, { serverSelectionTimeoutMS: 5000 });
    server = spawn(process.execPath, ['--require', preload, 'index.js'], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, MONGO_URI: DB, PORT: String(PORT) },
      stdio: ['ignore', 'ignore', 'inherit']
    });
    await waitForServer();
    await User.init();
    await run();
    console.log('All login and role tests passed.');
  } catch (err) {
    console.error('FAILED:', err.message);
    process.exitCode = 1;
  } finally {
    server?.kill();
    fs.rmSync(path.dirname(preload), { recursive: true, force: true });
    if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase(); // only the throwaway database above
    await mongoose.disconnect();
  }
})();

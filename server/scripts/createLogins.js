/**
 * Creates planner logins from a JSON file. Existing logins are never changed.
 *
 *   node scripts/createLogins.js <logins.json>           shows what would be created
 *   node scripts/createLogins.js <logins.json> --write   creates them
 *
 * File: { "firstPassword": "...", "logins": [{ "email", "name", "role": "admin"|"ta", "ta": "<TA name in the planner>" }] }
 * Keep the file out of git.
 */
require('dotenv').config({ quiet: true });
const fs = require('fs');
const mongoose = require('mongoose');
const TA = require('../models/TA');
const User = require('../models/User');
const { hashPassword, passwordProblem } = require('../utils/password');

async function main() {
  const [file, flag] = process.argv.slice(2);
  if (!file) throw new Error('Give the path of the logins file.');
  const { firstPassword, logins } = JSON.parse(fs.readFileSync(file, 'utf8'));
  const problem = passwordProblem(firstPassword);
  if (problem) throw new Error(problem);

  await mongoose.connect(process.env.MONGO_URI);
  const tas = await TA.find().lean();
  const users = [];
  for (const entry of logins) {
    const ta = entry.ta ? tas.find(t => t.name === entry.ta) : null;
    if (entry.ta && !ta) throw new Error(`No TA called "${entry.ta}".`);
    const user = new User({
      email: entry.email, name: entry.name, role: entry.role, ta: ta?._id || null,
      passwordHash: await hashPassword(firstPassword)
    });
    await user.validate();
    const exists = await User.exists({ email: user.email });
    console.log(`${exists ? 'exists ' : 'create '} ${user.role.padEnd(5)} ${user.email} -> ${ta ? ta.name : 'no TA'}`);
    if (!exists) users.push(user);
  }
  if (flag === '--write') {
    for (const user of users) await user.save();
    console.log(`${users.length} logins created.`);
  } else {
    console.log('Nothing saved. Add --write to create them.');
  }
}

main()
  .catch(err => { console.error(err.name === 'Error' ? err.message : err.name); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());

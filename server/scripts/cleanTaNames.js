/**
 * Removes the letters in front of the TA names: "B - Name" becomes "Name".
 * Without --write it only shows what would change. Without --live it uses the demo copy on this computer.
 *
 *   node scripts/cleanTaNames.js [--live] [--write]
 */
const mongoose = require('mongoose');

const DEMO = 'mongodb://127.0.0.1:27017/capacity_planner_login_demo';
const live = process.argv.includes('--live');
const write = process.argv.includes('--write');
if (live) require('dotenv').config();

const clean = (name) => {
  const short = name.replace(/^[A-Z]{1,2}\s*-\s*/, '').trim();
  // A name typed in capitals only is written like the others
  return /^[A-Z]{3,}$/.test(short) ? short[0] + short.slice(1).toLowerCase() : short;
};

async function run() {
  await mongoose.connect(live ? process.env.MONGO_URI : DEMO);
  const tas = mongoose.connection.collection('tas');
  const weeks = mongoose.connection.collection('archivesnapshots');
  const all = await tas.find().toArray();
  const changes = all.map(ta => ({ id: ta._id, from: ta.name, to: clean(ta.name) })).filter(c => c.from !== c.to);

  const after = all.map(ta => clean(ta.name).toLowerCase());
  const twice = after.filter((name, i) => after.indexOf(name) !== i);
  if (twice.length > 0) throw new Error(`Two TAs would have the same name: ${twice.join(', ')}. Nothing was changed.`);

  changes.forEach(c => console.log(`${c.from}  ->  ${c.to}`));
  if (write) {
    for (const c of changes) {
      await tas.updateOne({ _id: c.id }, { $set: { name: c.to } });
      await weeks.updateMany({ 'snapshot.taName': c.from }, { $set: { 'snapshot.$[row].taName': c.to } }, { arrayFilters: [{ 'row.taName': c.from }] });
    }
  }
  console.log(`${live ? 'Live planner' : 'Demo'}: ${changes.length} names ${write ? 'changed' : 'would change'}.`);
}

run()
  .catch(err => { console.error(err.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());

const PositionHistory = require('../models/PositionHistory');
const TA = require('../models/TA');
const Client = require('../models/Client');

const ID = /[0-9a-fA-F]{24}/g;
const DAY = /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z)?$/;
// Fields saved as ids: people read names, so the ids are looked up here
const NAMED = { assignee: TA, parallelAssignees: TA, client: Client };

const readable = (field, value, names) => {
  if (!value) return value;
  if (NAMED[field]) return (value.match(ID) || []).map(id => names[id.toLowerCase()] || 'Unknown').join(', ') || 'None';
  if (field === 'expectedCloseDate' && DAY.test(value)) {
    return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  return value;
};

// GET full change history for one position
async function getHistoryForPosition(req, res) {
  try {
    const { positionId } = req.params;
    const history = await PositionHistory.find({ position: positionId })
      .sort({ changedAt: -1 })
      .lean();

    const idsFor = (model) => [...new Set(history
      .filter(h => NAMED[h.field] === model)
      .flatMap(h => `${h.oldValue || ''} ${h.newValue || ''}`.match(ID) || []))];
    const [tas, clients] = await Promise.all([
      TA.find({ _id: { $in: idsFor(TA) } }).select('name').lean(),
      Client.find({ _id: { $in: idsFor(Client) } }).select('clientName').lean()
    ]);
    const names = Object.fromEntries([...tas, ...clients].map(x => [String(x._id), x.name || x.clientName]));

    // The raw values stay; the readable ones are added beside them
    res.json(history.map(h => ({
      ...h,
      resolvedOldValue: readable(h.field, h.oldValue, names),
      resolvedNewValue: readable(h.field, h.newValue, names)
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

module.exports = { getHistoryForPosition };

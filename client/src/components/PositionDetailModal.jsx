import { useState, useEffect, useMemo } from 'react';
import { deletePosition, updatePosition } from '../api/positions';
import { getClients } from '../api/clients';
import { formatSalary } from '../utils/salaryFormatter';
import DeleteDialog from './DeleteDialog';
import SalaryPackagePicker from './SalaryPackagePicker';
import PositionTeam from './PositionTeam';
import CandidateCvSection from './CandidateCvSection';
import JobDescriptionCard from './JobDescriptionCard';
import TaShares from './TaShares';
import TabPill from './TabPill';
import PositionInterviewTrackingSection from './PositionInterviewTrackingSection';
import PositionActivityHistory from './PositionActivityHistory';
import DateInput from './DateInput';
import './PositionDetailModal.css';

const ALL_STATUS_OPTIONS = [
  'Yet to Activate',
  'A&P',
  'Fence',
  'Hold',
  'Paused',
  'Placed',
  'Lost',
  'Focus',
  'Client Decision',
  'Reactivated'
];

const PLEVEL_OPTIONS = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'];

const STAGE_OPTIONS = [
  { value: 'Hunting', label: 'Hunting' },
  { value: 'Shortlisted', label: 'Shortlisting' },
  { value: 'Client Review', label: 'Client Review' },
  { value: 'Interview', label: 'Interview' },
  { value: 'Offer', label: 'Offer' },
  { value: 'Placed', label: 'Placed' }
];

function toDateInputValue(dateVal) {
  if (!dateVal) return '';
  const d = new Date(dateVal);
  if (isNaN(d.getTime())) return '';
  return d.toISOString().split('T')[0];
}

function resolveInitialActivationDate(position) {
  if (!position) return '';
  if (position.activationDateManuallyOverridden) {
    return toDateInputValue(position.activatedAt);
  }
  if (Array.isArray(position.submissionSets) && position.submissionSets.length > 0) {
    const sortedSets = [...position.submissionSets].sort(
      (a, b) => (Number(a.setSequence) || 0) - (Number(b.setSequence) || 0)
    );
    if (sortedSets[0]?.sentToClientAt) {
      return toDateInputValue(sortedSets[0].sentToClientAt);
    }
  }
  return toDateInputValue(position.activatedAt);
}

function buildEditStateFromPosition(position) {
  return {
    position: position?.position || '',
    client: position?.client?._id || position?.client || '',
    status: position?.status || 'Yet to Activate',
    assignee: position?.assignee?._id || position?.assignee || '',
    pLevel: position?.pLevel || 'P1',
    pipelineStage: position?.pipelineStage || 'Hunting',
    receivedDate: toDateInputValue(position?.receivedDate || position?.createdAt),
    activatedAt: resolveInitialActivationDate(position),
    activationDateManuallyOverridden: Boolean(position?.activationDateManuallyOverridden),
    activationDateTouched: false,
    helpers: (position?.parallelAssignees || []).map(ta => String(ta._id || ta)),
    expectedCloseDate: toDateInputValue(position?.expectedCloseDate),
    lsCount: position?.lsCount ?? '',
    package: null // { salary, packageRange } once changed
  };
}

// The same colours the TAs have in the tables
const TA_COLORS = {
  blue: ['#3b82f6', '#ffffff'], yellow: ['#fde047', '#78350f'], purple: ['#8b5cf6', '#ffffff'],
  darkGreen: ['#166534', '#ffffff'], lightGreen: ['#4ade80', '#14532d'], lightBlue: ['#7dd3fc', '#0c4a6e'],
  turquoise: ['#14b8a6', '#ffffff'], pink: ['#ec4899', '#ffffff'], slate: ['#64748b', '#ffffff'], maroon: ['#991b1b', '#ffffff']
};

const CloseIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

export default function PositionDetailModal({ position, onClose, onUpdate, tas = [], clients: passedClients, initialTab = 'details' }) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [editData, setEditData] = useState(() => buildEditStateFromPosition(position));
  const [prevPositionId, setPrevPositionId] = useState(position?._id);
  const [prevInitialTab, setPrevInitialTab] = useState(initialTab);
  const [prevActivatedAt, setPrevActivatedAt] = useState(resolveInitialActivationDate(position));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [fetchedClients, setFetchedClients] = useState([]);
  const [editingPackage, setEditingPackage] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (Array.isArray(passedClients) && passedClients.length > 0) return;
    let mounted = true;
    getClients()
      .then(res => {
        if (mounted && Array.isArray(res?.data)) {
          setFetchedClients(res.data);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [passedClients]);

  const clientsList = useMemo(() => {
    const base = Array.isArray(passedClients) && passedClients.length > 0 ? passedClients : fetchedClients;
    const currentClientId = position?.client?._id;
    if (currentClientId && !base.some(c => String(c._id) === String(currentClientId))) {
      return [{ _id: currentClientId, clientName: position.client.clientName || 'Client' }, ...base];
    }
    return base;
  }, [passedClients, fetchedClients, position]);

  const currentResolvedActivation = resolveInitialActivationDate(position);

  // Sync state if position or initialTab changes while modal is open
  if (position?._id !== prevPositionId || initialTab !== prevInitialTab) {
    setPrevPositionId(position?._id);
    setPrevInitialTab(initialTab);
    setPrevActivatedAt(currentResolvedActivation);
    setActiveTab(initialTab);
    setEditData(buildEditStateFromPosition(position));
    setFeedback(null);
  } else if (currentResolvedActivation !== prevActivatedAt && !editData.activationDateTouched) {
    setPrevActivatedAt(currentResolvedActivation);
    setEditData(prev => ({
      ...prev,
      activatedAt: currentResolvedActivation,
      activationDateManuallyOverridden: Boolean(position?.activationDateManuallyOverridden)
    }));
  }

  if (!position) return null;

  const handleChange = (field, value) => {
    setFeedback(null);
    setEditData(prev => ({ ...prev, [field]: value }));
  };

  const handleActivationDateChange = (value) => {
    setFeedback(null);
    setEditData(prev => ({
      ...prev,
      activatedAt: value,
      activationDateManuallyOverridden: true,
      activationDateTouched: true
    }));
  };

  const handleCancel = () => {
    setEditData(buildEditStateFromPosition(position));
    setFeedback(null);
    onClose();
  };

  const handleSave = async () => {
    if (!editData.position || !editData.position.trim()) {
      setFeedback({ type: 'error', message: 'Position name is required.' });
      return;
    }
    if (!editData.client) {
      setFeedback({ type: 'error', message: 'Client is required.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        position: editData.position.trim(),
        client: editData.client,
        status: editData.status,
        assignee: editData.assignee || null,
        pLevel: editData.pLevel,
        pipelineStage: editData.pipelineStage,
        receivedDate: editData.receivedDate || null
      };

      if (editData.activationDateTouched) {
        payload.activatedAt = editData.activatedAt || null;
        payload.activationDateManuallyOverridden = true;
      }

      // The rest is only sent when it was changed
      const before = buildEditStateFromPosition(position);
      const helpers = editData.helpers.filter(id => id !== editData.assignee);
      if (helpers.join() !== before.helpers.join()) payload.parallelAssignees = helpers;
      if (editData.expectedCloseDate !== before.expectedCloseDate) payload.expectedCloseDate = editData.expectedCloseDate || null;
      if (String(editData.lsCount) !== String(before.lsCount)) payload.lsCount = editData.lsCount === '' ? null : Number(editData.lsCount);
      if (editData.package) Object.assign(payload, editData.package);

      await updatePosition(position._id, payload);
      // Saved: the page behind is brought up to date while the card closes
      Promise.resolve(onUpdate?.()).catch(() => {});
      onClose();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err.response?.data?.error || 'Failed to save changes'
      });
    } finally {
      setSaving(false);
    }
  };

  // Someone who left is not in the TA list any more, but must still be shown here to be taken off
  const people = [...tas];
  for (const person of [position?.assignee, ...(position?.parallelAssignees || [])]) {
    if (person?._id && !people.some(ta => ta._id === person._id)) people.push({ ...person, name: `${person.name} (left)` });
  }
  const toggleHelper = (id) => handleChange('helpers', editData.helpers.includes(id)
    ? editData.helpers.filter(other => other !== id)
    : [...editData.helpers, id]);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deletePosition(position._id);
      await onUpdate?.();
      onClose();
    } catch (err) {
      setAskDelete(false);
      setFeedback({ type: 'error', message: err.response?.data?.error || 'The position was not deleted. Please try again.' });
    } finally {
      setDeleting(false);
    }
  };

  const clientName = position.client?.clientName || position.clientName || '';
  const positionTitle = position.position || '';
  const headerHeading = clientName && positionTitle
    ? `${clientName} — ${positionTitle}`
    : (positionTitle || clientName || position.jobOrderId);

  return (
    <div className="modal-overlay" onClick={e => { if (e.detail < 2) onClose(); }}>
      <div className="modal modal-lg pos-detail-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>
              {headerHeading}
              {(position.isReactivated || position.status === 'Reactivated') && (
                <span className="reactivated-tag" style={{ marginLeft: '10px', fontSize: '12px', verticalAlign: 'middle' }} title="Reactivated Requirement">↻ Reactivated</span>
              )}
            </h2>
            <div className="pos-detail-header-subtitle">{position.jobOrderId}</div>
          </div>
          <button className="modal-close-btn" onClick={onClose} aria-label="Close">
            <CloseIcon />
          </button>
        </div>
        <div className="pos-detail-tab-bar">
          <button
            type="button"
            className={`pos-detail-tab ${activeTab === 'details' ? 'pos-detail-tab--active' : ''}`}
            onClick={() => setActiveTab('details')}
          >
            Position Details
            {activeTab === 'details' && <TabPill group="position-window" line />}
          </button>
          <button
            type="button"
            className={`pos-detail-tab ${activeTab === 'jd' ? 'pos-detail-tab--active' : ''}`}
            onClick={() => setActiveTab('jd')}
          >
            JD
            {activeTab === 'jd' && <TabPill group="position-window" line />}
          </button>
          <button
            type="button"
            className={`pos-detail-tab ${activeTab === 'cvTracking' ? 'pos-detail-tab--active' : ''}`}
            onClick={() => setActiveTab('cvTracking')}
          >
            CVs & Sets
            {activeTab === 'cvTracking' && <TabPill group="position-window" line />}
          </button>
          <button
            type="button"
            className={`pos-detail-tab ${activeTab === 'interviews' ? 'pos-detail-tab--active' : ''}`}
            onClick={() => setActiveTab('interviews')}
          >
            Interviews
            {activeTab === 'interviews' && <TabPill group="position-window" line />}
          </button>
          <button
            type="button"
            className={`pos-detail-tab ${activeTab === 'workActivity' ? 'pos-detail-tab--active' : ''}`}
            onClick={() => setActiveTab('workActivity')}
          >
            History
            {activeTab === 'workActivity' && <TabPill group="position-window" line />}
          </button>
        </div>
        <div className="modal-body">
          {activeTab === 'details' ? (
            <div className="pdm-details-main">
              {feedback && (
                <div className={`pdm-feedback pdm-feedback--${feedback.type}`}>
                  <span>{feedback.message}</span>
                </div>
              )}

              <section className="pdm-card">
                <div className="pdm-grid">
                  <div className="pdm-field">
                    <label htmlFor="pdm-position-input">Position</label>
                    <input
                      id="pdm-position-input"
                      type="text"
                      value={editData.position}
                      onChange={e => handleChange('position', e.target.value)}
                    />
                  </div>
                  <div className="pdm-field">
                    <label htmlFor="pdm-client-select">Client</label>
                    <select
                      id="pdm-client-select"
                      value={editData.client}
                      onChange={e => handleChange('client', e.target.value)}
                    >
                      <option value="">Select client</option>
                      {clientsList.map(c => (
                        <option key={c._id} value={c._id}>{c.clientName}</option>
                      ))}
                    </select>
                  </div>
                  <div className="pdm-field">
                    <label htmlFor="pdm-status-select">Status</label>
                    <select
                      id="pdm-status-select"
                      value={editData.status}
                      onChange={e => handleChange('status', e.target.value)}
                    >
                      {ALL_STATUS_OPTIONS.map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                  <div className="pdm-field">
                    <label htmlFor="pdm-level-select">Level</label>
                    <select
                      id="pdm-level-select"
                      value={editData.pLevel}
                      onChange={e => handleChange('pLevel', e.target.value)}
                    >
                      {PLEVEL_OPTIONS.map(lvl => (
                        <option key={lvl} value={lvl}>{lvl}</option>
                      ))}
                    </select>
                  </div>
                  <div className="pdm-field">
                    <label htmlFor="pdm-stage-select">Stage</label>
                    <select
                      id="pdm-stage-select"
                      value={editData.pipelineStage}
                      onChange={e => handleChange('pipelineStage', e.target.value)}
                    >
                      {STAGE_OPTIONS.map(stg => (
                        <option key={stg.value} value={stg.value}>{stg.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="pdm-field">
                    <label htmlFor="pdm-assignee-select">Main TA</label>
                    <select
                      id="pdm-assignee-select"
                      value={editData.assignee}
                      onChange={e => handleChange('assignee', e.target.value)}
                    >
                      <option value="">No main TA</option>
                      {people.map(ta => (
                        <option key={ta._id} value={ta._id}>{ta.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="pdm-field pdm-field--wide" role="group" aria-label="Helping TAs">
                    <label>Helping TAs <small>click to add or remove</small></label>
                    <div className="pdm-helpers">
                      {people.filter(ta => ta._id !== editData.assignee).map(ta => {
                        const on = editData.helpers.includes(String(ta._id));
                        const [background, color] = TA_COLORS[ta.color] || ['#059669', '#ffffff'];
                        return (
                          <button key={ta._id} type="button" aria-pressed={on} style={on ? { background, color, borderColor: background } : undefined} onClick={() => toggleHelper(String(ta._id))}>
                            {ta.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="pdm-field pdm-field--wide">
                    <label>Package</label>
                    {editingPackage ? (
                      <SalaryPackagePicker
                        value={position.salary}
                        legacyText={position.packageRange}
                        onChange={(salary, packageRange) => handleChange('package', { salary, packageRange })}
                      />
                    ) : (
                      <div className="pdm-package">
                        <strong>{editData.package?.packageRange || formatSalary(position.salary, position.packageRange) || 'Not added yet'}</strong>
                        <button type="button" onClick={() => setEditingPackage(true)}>Change</button>
                      </div>
                    )}
                  </div>
                  {position.lsCount != null && (
                    <div className="pdm-field">
                      <label htmlFor="pdm-ls">LS count</label>
                      <input id="pdm-ls" type="number" min="0" value={editData.lsCount} onChange={e => handleChange('lsCount', e.target.value)} />
                    </div>
                  )}
                </div>
              </section>

              <section className="pdm-date-panel">
                <div className="pdm-date-grid">
                  <div className="pdm-field">
                    <label htmlFor="pdm-received-date">Received date</label>
                    <DateInput
                      id="pdm-received-date"
                      value={editData.receivedDate}
                      onChange={e => handleChange('receivedDate', e.target.value)}
                    />
                  </div>
                  <div className="pdm-field">
                    <label htmlFor="pdm-activation-date">Activation date</label>
                    <DateInput
                      id="pdm-activation-date"
                      value={editData.activatedAt}
                      onChange={e => handleActivationDateChange(e.target.value)}
                    />
                  </div>
                  <div className="pdm-field">
                    <label htmlFor="pdm-close-date">Expected close</label>
                    <DateInput
                      id="pdm-close-date"
                      value={editData.expectedCloseDate}
                      onChange={e => handleChange('expectedCloseDate', e.target.value)}
                    />
                  </div>
                </div>
              </section>
            </div>
          ) : activeTab === 'cvTracking' ? (
            <>
              <div className="pdm-section pdm-section--top"><TaShares positionId={position._id} tas={tas} /></div>
              <CandidateCvSection position={position} tas={tas} onUpdate={onUpdate} />
            </>
          ) : activeTab === 'jd' ? (
            <div className="pdm-section"><JobDescriptionCard positionId={position._id} canEdit /></div>
          ) : activeTab === 'interviews' ? (
            <div className="pdm-section"><PositionInterviewTrackingSection positionId={position._id} /></div>
          ) : (
            <div style={{ padding: '20px 28px' }}>
              <PositionTeam position={position} tas={tas} />
              <PositionActivityHistory positionId={position._id} jobOrderId={position.jobOrderId} />
            </div>
          )}
        </div>
        <div className="modal-footer">
          {activeTab === 'details' ? (
            <>
              <button type="button" className="pdm-btn pdm-btn--delete" onClick={() => setAskDelete(true)}>Delete position</button>
              <button type="button" className="pdm-btn" onClick={handleCancel}>Cancel</button>
              <button type="button" className="pdm-btn pdm-btn--primary" onClick={handleSave} disabled={saving}>
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </>
          ) : (
            <button type="button" className="pdm-btn" onClick={onClose}>Close</button>
          )}
        </div>
      </div>
      {askDelete && (
        <div onClick={e => e.stopPropagation()}>
          <DeleteDialog title="Delete position" busy={deleting} onConfirm={handleDelete} onCancel={() => setAskDelete(false)}>
            <strong>{position.jobOrderId}: {position.position}</strong> will be deleted for good. This cannot be undone.
          </DeleteDialog>
        </div>
      )}
    </div>
  );
}

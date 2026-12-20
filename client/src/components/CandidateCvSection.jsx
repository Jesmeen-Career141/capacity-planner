import { useState, useEffect, useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Lock,
  RotateCcw,
  AlertCircle,
  CheckCircle2,
  X,
  Loader2,
  AlertTriangle,
  Trash2,
  MoreHorizontal
} from 'lucide-react';
import {
  getAttempts,
  createAttempt,
  updateAttempt,
  getSubmissions,
  deleteSubmission,
  updateSubmissionStatus
} from '../api/cvs';
import {
  getPositionSets,
  deleteSubmissionSet
} from '../api/submissionSets';
import CandidatePipeline from './CandidatePipeline';
import HoldButton from './HoldButton';
import PositionSets from './PositionSets';
import NewSetForm from './NewSetForm';
import Skeleton from './Skeleton';
import './CandidateCvSection.css';

/**
 * CandidateCvSection
 * Main container for the CV Tracking tab inside PositionDetailModal.
 */
export default function CandidateCvSection({ position, tas = [], onUpdate }) {
  const queryClient = useQueryClient();

  const notifyParentAndRefreshCache = useCallback(() => {
    try {
      queryClient.invalidateQueries({ queryKey: ['positions'] });
      queryClient.invalidateQueries({ queryKey: ['results'] });
    } catch (_) {}
    if (typeof onUpdate === 'function') {
      onUpdate();
    }
  }, [queryClient, onUpdate]);

  // Attempt state
  const [attempts, setAttempts] = useState([]);
  const [selectedAttemptId, setSelectedAttemptId] = useState(null);
  const [loadingAttempts, setLoadingAttempts] = useState(true);
  const [attemptsError, setAttemptsError] = useState(null);

  // Submissions state
  const [submissions, setSubmissions] = useState([]);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [submissionsError, setSubmissionsError] = useState(null);

  // Uploading state
  const [uploadFeedback, setUploadFeedback] = useState(null);

  // Submission Sets state
  const [positionSets, setPositionSets] = useState([]);
  const [selectedSetId, setSelectedSetId] = useState(null);
  const menuRef = useRef(null);
  const downloadRef = useRef(null);

  // Create Submission Set modal state
  const [showCreateSetModal, setShowCreateSetModal] = useState(false);

  // Modal dialog states
  const [showTargetModal, setShowTargetModal] = useState(false);
  const [tempTargetValue, setTempTargetValue] = useState(0);
  const [savingTarget, setSavingTarget] = useState(false);

  const [showNewAttemptModal, setShowNewAttemptModal] = useState(false);
  const [newAttemptData, setNewAttemptData] = useState({
    requiredGoodCvTarget: 0,
    primaryTA: '',
    supportingTAs: [],
    reopenReason: ''
  });
  const [creatingAttempt, setCreatingAttempt] = useState(false);

  const [showEditTasModal, setShowEditTasModal] = useState(false);
  const [editTasData, setEditTasData] = useState({
    primaryTA: '',
    supportingTAs: []
  });
  const [savingTas, setSavingTas] = useState(false);

  const [deleteModalCandidate, setDeleteModalCandidate] = useState(null);
  const [deletingCandidate, setDeletingCandidate] = useState(false);

  // Delete Submission Set modal state
  const [deleteTargetSet, setDeleteTargetSet] = useState(null);
  const [deleteSetWithCvs, setDeleteSetWithCvs] = useState(true);
  const [deletingSet, setDeletingSet] = useState(false);
  const [deleteSetError, setDeleteSetError] = useState(null);

  // Safely derive array lists
  const attemptsList = Array.isArray(attempts) ? attempts : [];
  const submissionsList = Array.isArray(submissions) ? submissions : [];

  const selectedSet = positionSets.find(s => s._id === selectedSetId) || null;

  // Selected attempt derived
  const selectedAttempt = attemptsList.find(a => a?._id === selectedAttemptId) || null;
  const isReadOnly = !selectedAttempt || selectedAttempt.status !== 'Active';

  // 1. Load recruitment attempts
  const loadAttempts = useCallback(async () => {
    if (!position?._id) return;
    setLoadingAttempts(true);
    setAttemptsError(null);
    try {
      const res = await getAttempts(position._id);
      let list = [];
      let active = null;

      // Handle both { position, attempts, activeAttempt } payload and raw array payload
      if (Array.isArray(res?.data)) {
        list = res.data;
        active = list.find(a => a?.status === 'Active') || null;
      } else if (res?.data && Array.isArray(res.data.attempts)) {
        list = res.data.attempts;
        active = res.data.activeAttempt || list.find(a => a?.status === 'Active') || null;
      } else if (res?.data?.error) {
        throw new Error(res.data.error);
      } else {
        throw new Error('Unexpected response format received from recruitment attempts API.');
      }

      setAttempts(list);

      // Default to the Active attempt if present, else latest attempt
      if (active) {
        setSelectedAttemptId(active._id);
      } else if (list.length > 0) {
        setSelectedAttemptId(list[0]._id);
      } else {
        setSelectedAttemptId(null);
      }
    } catch (err) {
      console.error('Failed to load recruitment attempts:', err);
      const errMsg = err.response?.data?.error || err.message || 'Failed to load recruitment attempts.';
      setAttemptsError(errMsg);
      setAttempts([]);
      setSelectedAttemptId(null);
    } finally {
      setLoadingAttempts(false);
    }
  }, [position?._id]);

  useEffect(() => {
    loadAttempts();
  }, [loadAttempts]);

  // 2. Load candidate submissions when selected attempt changes
  const loadSubmissions = useCallback(async (quiet = false) => {
    if (!position?._id || !selectedAttemptId) {
      setSubmissions([]);
      setLoadingSubmissions(false);
      return;
    }
    if (quiet !== true) setLoadingSubmissions(true);
    setSubmissionsError(null);
    try {
      const res = await getSubmissions(position._id, selectedAttemptId);
      let list = [];
      if (Array.isArray(res?.data)) {
        list = res.data;
      } else if (res?.data && Array.isArray(res.data.submissions)) {
        list = res.data.submissions;
      } else if (res?.data?.error) {
        throw new Error(res.data.error);
      } else {
        throw new Error('Unexpected response format received from candidate submissions API.');
      }
      setSubmissions(list);
    } catch (err) {
      console.error('Failed to load candidate submissions:', err);
      const errMsg = err.response?.data?.error || err.message || 'Failed to load candidate submissions.';
      setSubmissionsError(errMsg);
      setSubmissions([]);
    } finally {
      setLoadingSubmissions(false);
    }
  }, [position?._id, selectedAttemptId]);

  useEffect(() => {
    loadSubmissions();
  }, [loadSubmissions]);

  // Load submission sets for this position
  const loadPositionSets = useCallback(async () => {
    if (!position?._id) return;
    try {
      const res = await getPositionSets(position._id);
      setPositionSets(Array.isArray(res?.data) ? res.data : []);
    } catch (err) {
      console.error('Failed to load position submission sets:', err);
    }
  }, [position?._id]);

  useEffect(() => {
    loadPositionSets();
  }, [loadPositionSets]);

  // 3. Handle Target Editing
  const handleOpenTargetModal = () => {
    if (isReadOnly || !selectedAttempt) return;
    setTempTargetValue(selectedAttempt.requiredGoodCvTarget || 0);
    setShowTargetModal(true);
  };

  const handleSaveTarget = async () => {
    const targetNum = Number(tempTargetValue);
    if (isNaN(targetNum) || targetNum < 0) {
      alert('Target must be a non-negative number.');
      return;
    }
    setSavingTarget(true);
    try {
      const res = await updateAttempt(position._id, selectedAttempt._id, {
        requiredGoodCvTarget: targetNum
      });
      // Update local attempt record safely
      const updated = res.data;
      if (updated && updated._id) {
        setAttempts(prev => (Array.isArray(prev) ? prev : []).map(a => (a._id === updated._id ? updated : a)));
        setShowTargetModal(false);
      }
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to update Required Good CV Target.');
    } finally {
      setSavingTarget(false);
    }
  };

  // 3b. Handle Editing Attempt TA Assignments
  const handleOpenEditTasModal = () => {
    if (isReadOnly || !selectedAttempt) return;
    const currentPrimary = selectedAttempt.primaryTA
      ? String(selectedAttempt.primaryTA._id || selectedAttempt.primaryTA)
      : (position?.assignee?._id ? String(position.assignee._id) : '');
    const rawSup =
      Array.isArray(selectedAttempt.supportingTAs) && selectedAttempt.supportingTAs.length > 0
        ? selectedAttempt.supportingTAs
        : (Array.isArray(position?.parallelAssignees) ? position.parallelAssignees : []);
    const currentSupporting = rawSup
      .map(t => String(t?._id || t))
      .filter(id => id && id !== currentPrimary);
    setEditTasData({
      primaryTA: currentPrimary,
      supportingTAs: currentSupporting
    });
    setShowEditTasModal(true);
  };

  const handleSaveEditTas = async () => {
    if (isReadOnly || !selectedAttempt) return;
    setSavingTas(true);
    try {
      const primaryId = editTasData.primaryTA || null;
      const cleanSupporting = (editTasData.supportingTAs || []).filter(
        id => id && id !== primaryId
      );
      const res = await updateAttempt(position._id, selectedAttempt._id, {
        primaryTA: primaryId,
        supportingTAs: cleanSupporting
      });
      const updated = res.data;
      if (updated && updated._id) {
        setAttempts(prev => (Array.isArray(prev) ? prev : []).map(a => (a._id === updated._id ? updated : a)));
        setShowEditTasModal(false);
      }
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to update TA assignments.');
    } finally {
      setSavingTas(false);
    }
  };

  // 4. Handle Starting a New Recruitment Attempt
  const handleOpenNewAttemptModal = () => {
    const hasPrevious = attemptsList.length > 0;
    setNewAttemptData({
      requiredGoodCvTarget: 0,
      primaryTA: position?.assignee?._id || '',
      supportingTAs: [],
      reopenReason: hasPrevious ? '' : ''
    });
    setShowNewAttemptModal(true);
  };

  const handleCreateAttempt = async () => {
    const targetNum = Number(newAttemptData.requiredGoodCvTarget);
    if (isNaN(targetNum) || targetNum < 0) {
      alert('Required Good CV Target must be a non-negative number.');
      return;
    }

    setCreatingAttempt(true);
    try {
      const effectivePrimary = newAttemptData.primaryTA || position?.assignee?._id || null;
      const cleanSupporting = Array.isArray(newAttemptData.supportingTAs)
        ? newAttemptData.supportingTAs.filter(id => id && String(id) !== String(effectivePrimary))
        : [];
      const payload = {
        requiredGoodCvTarget: targetNum,
        primaryTA: newAttemptData.primaryTA || null,
        supportingTAs: cleanSupporting,
        reopenReason: newAttemptData.reopenReason || ''
      };
      const res = await createAttempt(position._id, payload);
      const created = res.data;
      if (created && created._id) {
        setAttempts(prev => [created, ...(Array.isArray(prev) ? prev : [])]);
        setSelectedAttemptId(created._id);
        setShowNewAttemptModal(false);
      }
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to start recruitment attempt.');
    } finally {
      setCreatingAttempt(false);
    }
  };

  const handleSetCreated = async (data) => {
    setShowCreateSetModal(false);
    // The first set also starts the first round of recruiting
    if (attemptsList.length === 0) await loadAttempts();
    await Promise.all([loadSubmissions(true), loadPositionSets()]);
    notifyParentAndRefreshCache();
    // Only a problem needs a message: everything else is in the list
    setUploadFeedback(data?.failed?.length ? {
      successfulCount: data.successful?.length || 0,
      failedCount: data.failed.length,
      failed: data.failed,
      setNumber: data.set?.setNumber || null
    } : null);
  };

  // 7. Handle Delete
  const handleConfirmDelete = async () => {
    if (!deleteModalCandidate || isReadOnly) return;
    setDeletingCandidate(true);
    try {
      await deleteSubmission(deleteModalCandidate._id);
      setSubmissions(prev => (Array.isArray(prev) ? prev : []).filter(s => s._id !== deleteModalCandidate._id));
      setDeleteModalCandidate(null);
      await loadPositionSets();
      notifyParentAndRefreshCache();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to delete CV submission.');
    } finally {
      setDeletingCandidate(false);
    }
  };

  // 8. Handle Status Updates
  const handleUpdateStatus = async (submissionId, updates) => {
    if (isReadOnly) return;

    // Snapshot previous state for rollback
    const previous = Array.isArray(submissions) ? [...submissions] : [];

    // Optimistic update
    setSubmissions(prev =>
      (Array.isArray(prev) ? prev : []).map(s => {
        if (s._id !== submissionId) return s;
        return { ...s, ...updates };
      })
    );

    try {
      const res = await updateSubmissionStatus(submissionId, updates);
      // Synchronize with server response
      const updated = res.data;
      setSubmissions(prev =>
        (Array.isArray(prev) ? prev : []).map(s => (s._id === updated._id ? { ...updated, step: s.step } : s))
      );
      await loadPositionSets();
      notifyParentAndRefreshCache();
    } catch (err) {
      // Revert on error
      setSubmissions(previous);
      alert(err.response?.data?.error || 'Failed to update candidate status.');
    }
  };

  const handleMoved = (cvId, step) => {
    setSubmissions(prev => prev.map(s => (s._id === cvId ? { ...s, step } : s)));
    loadSubmissions(true);
    notifyParentAndRefreshCache();
  };

  if (loadingAttempts) {
    return (
      <div className="flex-items-center justify-center p-8 text-forest-600 gap-2">
        <Loader2 size={24} className="animate-spin" />
        <span>Loading recruitment attempts...</span>
      </div>
    );
  }

  if (attemptsError) {
    return (
      <div className="p-6 bg-red-50 border border-red-200 rounded-lg text-red-800 text-center my-4">
        <AlertCircle size={28} className="mx-auto mb-2 text-red-600" />
        <h4 className="font-semibold text-base mb-1">Failed to Load Recruitment Attempts</h4>
        <p className="text-sm text-red-700 mb-4">{attemptsError}</p>
        <button
          type="button"
          className="btn-secondary inline-flex items-center gap-1.5"
          onClick={loadAttempts}
        >
          <RotateCcw size={14} />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  // Everyone working on this position, on the position itself or in this round of recruiting
  const positionPeople = [...new Set(
    [position?.assignee, ...(position?.parallelAssignees || []), selectedAttempt?.primaryTA, ...(selectedAttempt?.supportingTAs || [])]
      .filter(Boolean).map(ta => String(ta._id || ta))
  )].map(id => (Array.isArray(tas) ? tas : []).find(ta => String(ta._id) === id)).filter(Boolean);

  const effectiveNewAttemptPrimaryId = String(newAttemptData.primaryTA || position?.assignee?._id || '');
  const availableSupportingTasForNew = (Array.isArray(tas) ? tas : []).filter(
    ta => String(ta._id) !== effectiveNewAttemptPrimaryId
  );

  const availableSupportingTasForEdit = (Array.isArray(tas) ? tas : []).filter(
    ta => String(ta._id) !== String(editTasData.primaryTA || '')
  );

  const toggleNewAttemptSupportingTa = (taId) => {
    const idStr = String(taId);
    if (idStr === effectiveNewAttemptPrimaryId) return;
    setNewAttemptData(prev => {
      const current = Array.isArray(prev.supportingTAs) ? prev.supportingTAs : [];
      const exists = current.includes(idStr);
      return {
        ...prev,
        supportingTAs: exists ? current.filter(id => id !== idStr) : [...current, idStr]
      };
    });
  };

  const toggleEditAttemptSupportingTa = (taId) => {
    const idStr = String(taId);
    if (idStr === String(editTasData.primaryTA || '')) return;
    setEditTasData(prev => {
      const current = Array.isArray(prev.supportingTAs) ? prev.supportingTAs : [];
      const exists = current.includes(idStr);
      return {
        ...prev,
        supportingTAs: exists ? current.filter(id => id !== idStr) : [...current, idStr]
      };
    });
  };

  return (
    <div className="cv-section-wrapper">
      {isReadOnly && selectedAttempt && (
        <div className="attempt-readonly-banner">
          <Lock size={16} />
          <div>This is an older, closed round of recruiting. You can look, but not change it.</div>
        </div>
      )}

      {/* Submissions Error Notice */}
      {submissionsError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-800 text-sm flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle size={16} className="text-red-600 flex-shrink-0" />
            <span>{submissionsError}</span>
          </div>
          <button
            type="button"
            className="text-red-800 underline hover:text-red-950 font-medium text-xs ml-4"
            onClick={loadSubmissions}
          >
            Retry
          </button>
        </div>
      )}

      {/* Upload Feedback Notice */}
      {uploadFeedback && (
        <div
          className={`p-3 rounded-md text-sm border ${
            uploadFeedback.failedCount > 0
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <div className="flex items-center justify-between mb-1 font-semibold">
            <span className="flex items-center gap-1.5">
              {uploadFeedback.failedCount > 0 ? <AlertTriangle size={15} /> : <CheckCircle2 size={15} />}
              Upload Results: {uploadFeedback.successfulCount} successful
              {uploadFeedback.setNumber ? ` in ${uploadFeedback.setNumber}` : ''}
              {uploadFeedback.failedCount > 0 ? `, ${uploadFeedback.failedCount} rejected` : ''}
            </span>
            <button
              type="button"
              className="text-gray-400 hover:text-gray-600 text-xs"
              onClick={() => setUploadFeedback(null)}
            >
              Dismiss
            </button>
          </div>
          {uploadFeedback.failed && uploadFeedback.failed.length > 0 && (
            <ul className="list-disc pl-5 text-xs space-y-1">
              {uploadFeedback.failed.map((f, i) => (
                <li key={i}>
                  <strong>{f.fileName}</strong>: {f.error}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="cv-top">
        <PositionSets
          sets={positionSets}
          tas={tas}
          selected={selectedSet}
          total={submissionsList.filter(s => s.internalShortlistStatus !== 'Rejected').length}
          canAdd={!isReadOnly || attemptsList.length === 0}
          onSelect={(set) => setSelectedSetId(set?._id || null)}
          people={positionPeople}
          onCreate={() => setShowCreateSetModal(true)}
          onChanged={async () => {
            await Promise.all([loadPositionSets(), loadSubmissions(true)]);
            notifyParentAndRefreshCache();
          }}
          onDelete={(set) => {
            setDeleteSetError(null);
            setDeleteSetWithCvs(false); // keeping the CVs is the safe choice
            setDeleteTargetSet(set);
          }}
        />
        {selectedAttempt && (
          <details className="cv-menu" ref={menuRef} onClick={e => e.target.closest('button') && e.currentTarget.removeAttribute('open')}>
            <summary aria-label="More for this position" title="More"><MoreHorizontal size={18} /></summary>
            <div>
              {attemptsList.length > 1 && (
                <label>Round of recruiting
                  <select id="attempt-select-input" value={selectedAttemptId || ''} onChange={e => setSelectedAttemptId(e.target.value)}>
                    {attemptsList.map(att => <option key={att._id} value={att._id}>{att.attemptNumber}{att.status === 'Active' ? ' (now)' : ''}</option>)}
                  </select>
                </label>
              )}
              {submissionsList.length > 0 && <button type="button" onClick={() => downloadRef.current?.downloadAll()}>Download all CVs</button>}
              {!isReadOnly && <button type="button" onClick={handleOpenTargetModal}>Good CVs wanted: {selectedAttempt.requiredGoodCvTarget || 'not set'}</button>}
              {!isReadOnly && <button type="button" onClick={handleOpenEditTasModal}>TAs for these CVs</button>}
              <button type="button" onClick={handleOpenNewAttemptModal}>Start recruiting again</button>
            </div>
          </details>
        )}
      </div>

      {selectedAttempt && (loadingSubmissions ? <Skeleton rows={6} /> : (
        <CandidatePipeline
          position={position}
          selectedAttempt={selectedAttempt}
          people={positionPeople}
          sets={positionSets}
          set={selectedSet}
          submissions={submissionsList}
          isReadOnly={isReadOnly}
          downloadRef={downloadRef}
          onUpdateStatus={handleUpdateStatus}
          onDelete={setDeleteModalCandidate}
          onMoved={handleMoved}
        />
      ))}

      {showCreateSetModal && (
        <NewSetForm
          position={position}
          people={positionPeople}
          tas={Array.isArray(tas) ? tas : []}
          nextNumber={Math.max(0, ...positionSets.map(s => s.setSequence || 0)) + 1}
          onClose={() => setShowCreateSetModal(false)}
          onCreated={handleSetCreated}
        />
      )}

      {/* ============================================================
          Sub-Modals (Target, New Attempt, Edit TAs, Decision, Delete)
          ============================================================ */}

      {/* 1. Target Edit Modal */}
      {showTargetModal && (
        <div className="cv-submodal-overlay" onClick={() => setShowTargetModal(false)}>
          <div className="cv-submodal" onClick={e => e.stopPropagation()}>
            <div className="cv-submodal-header">
              <h3>Edit Required Good CV Target</h3>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setShowTargetModal(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="cv-submodal-body">
              <p className="text-sm text-gray-600">
                Set the number of <strong>Good CVs</strong> required for Attempt #{selectedAttempt?.attemptNumber}.
                Optional candidates do not count toward this target.
              </p>
              <div className="cv-form-field">
                <label htmlFor="target-input-field">Target Number of Good CVs:</label>
                <input
                  id="target-input-field"
                  type="number"
                  min="0"
                  value={tempTargetValue}
                  onChange={e => setTempTargetValue(e.target.value)}
                  className="cv-form-input"
                  autoFocus
                />
              </div>
            </div>
            <div className="cv-submodal-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowTargetModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={handleSaveTarget}
                disabled={savingTarget}
              >
                {savingTarget ? 'Saving...' : 'Save Target'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Start New Attempt Modal */}
      {showNewAttemptModal && (
        <div className="cv-submodal-overlay" onClick={() => setShowNewAttemptModal(false)}>
          <div className="cv-submodal" onClick={e => e.stopPropagation()}>
            <div className="cv-submodal-header">
              <h3>
                {attempts.length === 0 ? 'Start Attempt 1' : `Start Attempt #${attempts.length + 1}`}
              </h3>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setShowNewAttemptModal(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="cv-submodal-body">
              <p className="text-sm text-gray-600">
                Starting a new attempt starts a clean candidate pipeline while preserving historical attempts and submissions.
              </p>
              <div className="cv-form-field">
                <label htmlFor="required-good-cv-input">Required Good CV Target:</label>
                <input
                  id="required-good-cv-input"
                  type="number"
                  min="0"
                  value={newAttemptData.requiredGoodCvTarget}
                  onChange={e =>
                    setNewAttemptData(prev => ({ ...prev, requiredGoodCvTarget: e.target.value }))
                  }
                  className="cv-form-input"
                />
              </div>
              <div className="cv-form-field">
                <label htmlFor="primary-ta-select">Primary TA Assigned:</label>
                <select
                  id="primary-ta-select"
                  value={newAttemptData.primaryTA}
                  onChange={e => {
                    const nextPrimary = e.target.value;
                    const effectivePrimary = String(nextPrimary || position?.assignee?._id || '');
                    setNewAttemptData(prev => ({
                      ...prev,
                      primaryTA: nextPrimary,
                      supportingTAs: (Array.isArray(prev.supportingTAs) ? prev.supportingTAs : []).filter(
                        id => String(id) !== effectivePrimary
                      )
                    }));
                  }}
                  className="cv-form-input"
                >
                  <option value="">
                    {position?.assignee?.name
                      ? `(Default: ${position.assignee.name})`
                      : '(None / Position Assignee)'}
                  </option>
                  {tas.map(ta => (
                    <option key={ta._id} value={ta._id}>
                      {ta.name}
                    </option>
                  ))}
                </select>
              </div>
              {availableSupportingTasForNew.length > 0 && (
                <div className="cv-form-field">
                  <label>Supporting TAs (Optional):</label>
                  <div className="cv-supporting-tas-selector" role="group" aria-label="Supporting TAs">
                    {availableSupportingTasForNew.map(ta => {
                      const isSelected = (newAttemptData.supportingTAs || []).includes(String(ta._id));
                      return (
                        <button
                          key={ta._id}
                          type="button"
                          onClick={() => toggleNewAttemptSupportingTa(ta._id)}
                          className={`cv-ta-chip ${isSelected ? 'cv-ta-chip--selected' : ''}`}
                          aria-pressed={isSelected}
                        >
                          <span>{ta.name}</span>
                          {isSelected && <span className="cv-ta-chip-check">✓</span>}
                        </button>
                      );
                    })}
                  </div>
                  <span className="cv-supporting-tas-hint">
                    {(newAttemptData.supportingTAs || []).length === 0
                      ? 'Select zero or more supporting TAs for this attempt.'
                      : `${newAttemptData.supportingTAs.length} supporting TA(s) selected.`}
                  </span>
                </div>
              )}
              {attempts.length > 0 && (
                <div className="cv-form-field">
                  <label htmlFor="reopen-reason-input">Reopen / Initiation Reason:</label>
                  <input
                    id="reopen-reason-input"
                    type="text"
                    value={newAttemptData.reopenReason}
                    onChange={e =>
                      setNewAttemptData(prev => ({ ...prev, reopenReason: e.target.value }))
                    }
                    placeholder="e.g. Candidate backed out, client expanded headcount"
                    className="cv-form-input"
                  />
                </div>
              )}
            </div>
            <div className="cv-submodal-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowNewAttemptModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={handleCreateAttempt}
                disabled={creatingAttempt}
              >
                {creatingAttempt ? 'Creating...' : 'Start Attempt'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Edit Attempt TAs Modal */}
      {showEditTasModal && (
        <div className="cv-submodal-overlay" onClick={() => setShowEditTasModal(false)}>
          <div className="cv-submodal" onClick={e => e.stopPropagation()}>
            <div className="cv-submodal-header">
              <h3>Attempt #{selectedAttempt?.attemptNumber} — TA Assignments</h3>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setShowEditTasModal(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="cv-submodal-body">
              <div className="cv-form-field">
                <label htmlFor="edit-primary-ta-select">Primary TA Assigned:</label>
                <select
                  id="edit-primary-ta-select"
                  value={editTasData.primaryTA}
                  onChange={e => {
                    const nextPrimary = e.target.value;
                    setEditTasData(prev => ({
                      ...prev,
                      primaryTA: nextPrimary,
                      supportingTAs: (Array.isArray(prev.supportingTAs) ? prev.supportingTAs : []).filter(
                        id => String(id) !== String(nextPrimary)
                      )
                    }));
                  }}
                  className="cv-form-input"
                >
                  <option value="">(None)</option>
                  {tas.map(ta => (
                    <option key={ta._id} value={ta._id}>
                      {ta.name}
                    </option>
                  ))}
                </select>
              </div>
              {availableSupportingTasForEdit.length > 0 && (
                <div className="cv-form-field">
                  <label>Supporting TAs (Optional):</label>
                  <div className="cv-supporting-tas-selector" role="group" aria-label="Supporting TAs">
                    {availableSupportingTasForEdit.map(ta => {
                      const isSelected = (editTasData.supportingTAs || []).includes(String(ta._id));
                      return (
                        <button
                          key={ta._id}
                          type="button"
                          onClick={() => toggleEditAttemptSupportingTa(ta._id)}
                          className={`cv-ta-chip ${isSelected ? 'cv-ta-chip--selected' : ''}`}
                          aria-pressed={isSelected}
                        >
                          <span>{ta.name}</span>
                          {isSelected && <span className="cv-ta-chip-check">✓</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            <div className="cv-submodal-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowEditTasModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={handleSaveEditTas}
                disabled={savingTas}
              >
                {savingTas ? 'Saving...' : 'Save TAs'}
              </button>
            </div>
          </div>
        </div>
      )}


      {/* 5. Delete Confirmation Modal */}
      {deleteModalCandidate && (
        <div className="cv-submodal-overlay" onClick={() => setDeleteModalCandidate(null)}>
          <div className="cv-submodal" onClick={e => e.stopPropagation()}>
            <div className="cv-submodal-header">
              <h3>Confirm CV Deletion</h3>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setDeleteModalCandidate(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="cv-submodal-body">
              <p className="text-sm text-gray-700">
                Are you sure you want to delete the CV for <strong>{deleteModalCandidate.unverifiedLabel}</strong> (
                {deleteModalCandidate.originalFileName})?
              </p>
              <p className="text-xs text-red-600 font-semibold">
                This will permanently delete the file from Cloudflare R2 private storage and remove the candidate submission record from the database.
              </p>
            </div>
            <div className="cv-submodal-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setDeleteModalCandidate(null)}
              >
                Cancel
              </button>
              <HoldButton onConfirm={handleConfirmDelete} disabled={deletingCandidate}>
                {deletingCandidate ? 'Deleting…' : 'Hold to delete CV'}
              </HoldButton>
            </div>
          </div>
        </div>
      )}

      {/* 7. Delete Submission Set Confirmation Modal */}
      {deleteTargetSet && (
        <div
          className="cv-submodal-overlay"
          onClick={() => !deletingSet && setDeleteTargetSet(null)}
        >
          <div className="cv-submodal" onClick={e => e.stopPropagation()}>
            <div className="cv-submodal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#991b1b' }}>
                <Trash2 size={16} style={{ color: '#dc2626' }} />
                Delete {deleteTargetSet.setNumber} ({deleteTargetSet.submissionSetId})
              </h3>
              <button
                type="button"
                className="modal-close-btn"
                disabled={deletingSet}
                onClick={() => setDeleteTargetSet(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="cv-submodal-body">
              {deleteSetError && (
                <div className="p-2 bg-red-50 border border-red-200 rounded text-xs text-red-700">
                  {deleteSetError}
                </div>
              )}

              <p className="text-sm text-gray-700">
                Are you sure you want to delete <strong>{deleteTargetSet.setNumber}</strong> for{' '}
                <strong>{position?.jobOrderId}</strong>?
              </p>

              {(deleteTargetSet.cvCount > 0) && (
                <div style={{
                  padding: '10px 12px',
                  borderRadius: '6px',
                  backgroundColor: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px'
                }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                    This set contains {deleteTargetSet.cvCount} CV{deleteTargetSet.cvCount !== 1 ? 's' : ''}:
                  </span>
                  <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '12px', color: '#1e293b', cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="cvModalDeleteSetMode"
                      checked={deleteSetWithCvs}
                      onChange={() => setDeleteSetWithCvs(true)}
                      style={{ marginTop: '2px' }}
                    />
                    <span>
                      <strong>Delete Set & all {deleteTargetSet.cvCount} CV(s)</strong>
                      <span style={{ display: 'block', fontSize: '11px', color: '#64748b' }}>
                        Removes the set and its CVs and updates Position Shortlist counts.
                      </span>
                    </span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '12px', color: '#1e293b', cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="cvModalDeleteSetMode"
                      checked={!deleteSetWithCvs}
                      onChange={() => setDeleteSetWithCvs(false)}
                      style={{ marginTop: '2px' }}
                    />
                    <span>
                      <strong>Delete Set only (keep CVs as Unassigned)</strong>
                      <span style={{ display: 'block', fontSize: '11px', color: '#64748b' }}>
                        Deletes the set batch but keeps the {deleteTargetSet.cvCount} CV(s) in the pipeline.
                      </span>
                    </span>
                  </label>
                </div>
              )}
            </div>
            <div className="cv-submodal-footer">
              <button
                type="button"
                className="btn-secondary"
                disabled={deletingSet}
                onClick={() => setDeleteTargetSet(null)}
              >
                Cancel
              </button>
              <HoldButton
                disabled={deletingSet}
                onConfirm={async () => {
                  setDeletingSet(true);
                  setDeleteSetError(null);
                  try {
                    await deleteSubmissionSet(deleteTargetSet._id, { deleteCvs: deleteSetWithCvs });
                    setSelectedSetId(null);
                    setDeleteTargetSet(null);
                    await Promise.all([loadPositionSets(), loadSubmissions()]);
                    notifyParentAndRefreshCache();
                  } catch (err) {
                    setDeleteSetError(err.response?.data?.error || err.message || 'Failed to delete submission set.');
                  } finally {
                    setDeletingSet(false);
                  }
                }}
              >
                {deletingSet
                  ? 'Deleting…'
                  : (deleteSetWithCvs && deleteTargetSet.cvCount > 0
                      ? `Hold to delete set and ${deleteTargetSet.cvCount} CV(s)`
                      : 'Hold to delete set')}
              </HoldButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { useState, useEffect, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { createPosition, getPositions } from '../api/positions';
import { getClients } from '../api/clients';
import { getActiveTAs } from '../api/tas';
import FieldProblem from '../components/FieldProblem';
import useFieldCheck from '../utils/useFieldCheck';
import SalaryPackagePicker from '../components/SalaryPackagePicker';
import DateInput from '../components/DateInput';
import './NewPosition.css';

function NewPosition() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [loading, setLoading] = useState(false);
  const [loadingId, setLoadingId] = useState(true);
  const [clients, setClients] = useState([]);
  const [tas, setTAs] = useState([]);
  const [existingPositions, setExistingPositions] = useState([]);
  const [formData, setFormData] = useState({
    jobOrderId: '',
    client: '',
    position: '',
    pLevel: 'P1',
    status: 'Yet to Activate',
    isReactivated: false,
    pipelineStage: 'Hunting',
    assignee: '',
    transferParallel: 'New',
    receivedDate: new Date().toISOString().split('T')[0],
    expectedCloseDate: '',
    packageRange: '',
    salary: null,
    lsCount: '',
    cvCount: '',
    thisWeekFocus: '',
    remarks: ''
  });
  const [error, setError] = useState('');

  const { problems, formProps, field, checkAll } = useFieldCheck({
    jobOrderId: (value) => (existingPositions.some(p => p.jobOrderId?.toLowerCase() === value.toLowerCase()) ? `${value} is already used.` : ''),
    expectedCloseDate: (value) => (value && value < formData.receivedDate ? 'This is before the received date.' : ''),
  });

  // Check for possible existing positions with matching client and similar position title
  const possibleMatches = useMemo(() => {
    if (!formData.client || !formData.position.trim()) return [];
    const clientVal = String(formData.client);
    const titleVal = formData.position.trim().toLowerCase();

    return existingPositions.filter(p => {
      const pClientId = String(p.client?._id || p.client || '');
      if (pClientId !== clientVal) return false;
      const pTitle = (p.position || '').trim().toLowerCase();
      return pTitle === titleVal || pTitle.includes(titleVal) || titleVal.includes(pTitle);
    });
  }, [formData.client, formData.position, existingPositions]);

  // Generate next Job ID
  const generateNextJobId = (positions) => {
    const ids = positions.map(p => p.jobOrderId).filter(id => id && id.startsWith('JO-'));
    const numbers = ids.map(id => parseInt(id.replace('JO-', ''), 10)).filter(n => !isNaN(n));
    const max = numbers.length ? Math.max(...numbers) : 0;
    const next = max + 1;
    return `JO-${String(next).padStart(3, '0')}`;
  };

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [clientRes, taRes, posRes] = await Promise.all([
          getClients(),
          getActiveTAs(),
          getPositions()
        ]);
        setClients(clientRes.data);
        setTAs(taRes.data);
        setExistingPositions(posRes.data || []);

        // Auto-generate Job ID from existing positions
        if (posRes.data && posRes.data.length > 0) {
          const nextId = generateNextJobId(posRes.data);
          setFormData(prev => ({ ...prev, jobOrderId: nextId }));
        } else {
          // No positions yet, start with JO-001
          setFormData(prev => ({ ...prev, jobOrderId: 'JO-001' }));
        }
      } catch {
        alert('Failed to load data for new position');
        // Fallback: allow manual entry
        setFormData(prev => ({ ...prev, jobOrderId: 'JO-001' }));
      } finally {
        setLoadingId(false);
      }
    };
    fetchData();
  }, []);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    if (type === 'checkbox') {
      setFormData(prev => ({
        ...prev,
        [name]: checked,
        status: checked && prev.status === 'Yet to Activate' ? 'Reactivated' : prev.status
      }));
    } else {
      setFormData(prev => ({
        ...prev,
        [name]: value,
        isReactivated: name === 'status' && value === 'Reactivated' ? true : prev.isReactivated
      }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!checkAll(e.currentTarget)) return;

    setLoading(true);
    try {
      const isReactivatedVal = Boolean(formData.isReactivated || formData.status === 'Reactivated');
      const payload = {
        ...formData,
        isReactivated: isReactivatedVal,
        salary: formData.salary || null,
        packageRange: formData.packageRange || '',
        lsCount: formData.lsCount ? Number(formData.lsCount) : null,
        cvCount: formData.cvCount ? Number(formData.cvCount) : null,
        receivedDate: formData.receivedDate || new Date().toISOString().split('T')[0],
        expectedCloseDate: formData.expectedCloseDate || null,
        assignee: formData.assignee || null
        // completionPercent is intentionally omitted
      };
      await createPosition(payload);
      // Every cached position list is now out of date, including the TA Board's
      queryClient.invalidateQueries({ queryKey: ['positions'] });
      navigate('/positions');
    } catch (err) {
      const msg = err.response?.data?.error || 'Failed to create position';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="new-position">
      <h1>New Position</h1>
      <form onSubmit={handleSubmit} {...formProps} className="new-position-form">
        <p className="form-note">Only the fields with * are needed. You can add the rest later.</p>
        {error && <div className="form-error">{error}</div>}

        <div className="form-row">
          <div className="form-group">
            <label>Job Order ID *</label>
            <input
              {...field('jobOrderId')}
              required
              value={formData.jobOrderId}
              onChange={handleChange}
              placeholder="e.g., JO-001"
              disabled={loadingId}
            />
            <FieldProblem problems={problems} name="jobOrderId" />
            {loadingId && <span className="field-loader">Generating ID...</span>}
          </div>
          <div className="form-group">
            <label>Client *</label>
            <select {...field('client')} required value={formData.client} onChange={handleChange}>
              <option value="">Select client...</option>
              {clients.map(c => (
                <option key={c._id} value={c._id}>{c.clientName}</option>
              ))}
            </select>
            <FieldProblem problems={problems} name="client" />
          </div>
        </div>

        <div className="form-row">
          <div className="form-group">
            <label>Position Title *</label>
            <input
              {...field('position')}
              required
              value={formData.position}
              onChange={handleChange}
              placeholder="e.g., Senior Java Developer"
            />
            <FieldProblem problems={problems} name="position" />
          </div>
          <div className="form-group">
            <label>P Level *</label>
            <select name="pLevel" value={formData.pLevel} onChange={handleChange}>
              <option value="P1">P1</option>
              <option value="P2">P2</option>
              <option value="P3">P3</option>
              <option value="P4">P4</option>
              <option value="P5">P5</option>
              <option value="P6">P6</option>
            </select>
          </div>
        </div>

        {possibleMatches.length > 0 && (
          <div className="possible-matches-callout">
            <div className="matches-callout-header">
              <strong>⚠️ Possible Existing Match Found ({possibleMatches.length})</strong>
            </div>
            <p className="matches-callout-desc">
              Found existing record(s) for this client with a similar title. Check if this is an existing role that should be reactivated instead of creating a duplicate:
            </p>
            <ul className="matches-callout-list">
              {possibleMatches.map(m => (
                <li key={m._id}>
                  <strong>{m.jobOrderId}</strong>: {m.position} — Status: <span className="matches-status-pill">{m.status}</span>
                  {['Placed', 'Lost', 'Hold'].includes(m.status) ? (
                    <Link to="/archive" className="match-view-link">View in Archive to Reactivate</Link>
                  ) : (
                    <Link to="/positions" className="match-view-link">View in Positions</Link>
                  )}
                </li>
              ))}
            </ul>
            <p className="matches-callout-foot">
              If this requirement was never recorded in the Capacity Planner, you may proceed with creating it.
            </p>
          </div>
        )}

        <div className="form-row">
          <div className="form-group">
            <label>Status</label>
            <select name="status" value={formData.status} onChange={handleChange}>
              <option value="Yet to Activate">Yet to Activate</option>
              <option value="A&P">A&P</option>
              <option value="Fence">Fence</option>
              <option value="Hold">Hold</option>
              <option value="Paused">Paused</option>
              <option value="Placed">Placed</option>
              <option value="Lost">Lost</option>
              <option value="Focus">Focus</option>
              <option value="Client Decision">Client Decision</option>
              <option value="Reactivated">Reactivated</option>
            </select>
          </div>
          <div className="form-group">
            <label>Pipeline Stage</label>
            <select name="pipelineStage" value={formData.pipelineStage} onChange={handleChange}>
              <option value="Hunting">Hunting</option>
              <option value="Shortlisted">Shortlisted</option>
              <option value="Client Review">Client Review</option>
              <option value="Interview">Interview</option>
              <option value="Offer">Offer</option>
              <option value="Placed">Placed</option>
            </select>
          </div>
        </div>

        <div className="form-row">
          <div className="form-group form-group--checkbox full-width">
            <label className="checkbox-label">
              <input
                type="checkbox"
                name="isReactivated"
                checked={Boolean(formData.isReactivated || formData.status === 'Reactivated')}
                onChange={handleChange}
              />
              <span>Mark as Reactivated Requirement (for previously handled roles returning to recruitment)</span>
            </label>
          </div>
        </div>

        <div className="form-row">
          <div className="form-group">
            <label>Assignee (TA)</label>
            <select name="assignee" value={formData.assignee} onChange={handleChange}>
              <option value="">Unassigned</option>
              {tas.map(ta => (
                <option key={ta._id} value={ta._id}>{ta.name}</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label>Transfer/Parallel</label>
            <select name="transferParallel" value={formData.transferParallel} onChange={handleChange}>
              <option value="New">New</option>
              <option value="Transfer">Transfer</option>
              <option value="Parallel">Parallel</option>
            </select>
          </div>
        </div>

        <div className="form-row">
          <div className="form-group">
            <label>Received Date</label>
            <DateInput
              name="receivedDate"
              value={formData.receivedDate}
              onChange={handleChange}
            />
          </div>
          <div className="form-group">
            <label>Expected Close Date</label>
            <DateInput
              {...field('expectedCloseDate')}
              value={formData.expectedCloseDate}
              onChange={handleChange}
            />
            <FieldProblem problems={problems} name="expectedCloseDate" />
          </div>
        </div>

        <div className="form-row">
          <div className="form-group form-group--full" style={{ width: '100%' }}>
            <label>Salary Package</label>
            <SalaryPackagePicker
              value={formData.salary}
              legacyText={formData.packageRange}
              onChange={(updatedSalary, formattedString) => {
                setFormData(prev => ({
                  ...prev,
                  salary: updatedSalary,
                  packageRange: formattedString
                }));
              }}
            />
          </div>
        </div>

        <div className="form-row">
          <div className="form-group">
            <label>LS Count</label>
            <input
              type="number"
              name="lsCount"
              value={formData.lsCount}
              onChange={handleChange}
              placeholder="e.g., 5"
              min="0"
            />
          </div>
          <div className="form-group">
            <label>CV Count</label>
            <input
              type="number"
              name="cvCount"
              value={formData.cvCount}
              onChange={handleChange}
              placeholder="e.g., 10"
              min="0"
            />
          </div>
        </div>

        <div className="form-row">
          <div className="form-group full-width">
            <label>This Week Focus</label>
            <input
              name="thisWeekFocus"
              value={formData.thisWeekFocus}
              onChange={handleChange}
              placeholder="e.g., Shortlist candidates"
            />
          </div>
        </div>

        <div className="form-row">
          <div className="form-group full-width">
            <label>Remarks</label>
            <textarea
              name="remarks"
              value={formData.remarks}
              onChange={handleChange}
              rows="3"
              placeholder="Any additional notes"
            />
          </div>
        </div>

        <div className="form-actions">
          <button type="button" className="btn-secondary" onClick={() => navigate('/positions')}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={loading || loadingId}>
            {loading ? 'Creating...' : 'Create Position'}
          </button>
        </div>
      </form>
    </div>
  );
}

export default NewPosition;
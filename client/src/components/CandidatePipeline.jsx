import { useState, useMemo, useRef, useImperativeHandle } from 'react';
import JSZip from 'jszip';
import {
  CheckCircle2,
  AlertTriangle,
  X,
  FileArchive
} from 'lucide-react';
import { getSubmissionFileBlob } from '../api/cvs';
import CandidateRow from './CandidateRow';
import CvPreview from './CvPreview';
import { opensInTab, openCv } from '../utils/openCv';
import { personName } from '../utils/interviews';
import { searchList } from '../utils/search';
import CandidateInterviewHistoryModal from './CandidateInterviewHistoryModal';

/**
 * Helper to generate candidate-identifying filename without collision
 */
function formatZipFileName(candidate, existingNamesSet) {
  const candidateName = (candidate.unverifiedLabel || '').trim();
  const original = (candidate.originalFileName || 'CV.pdf').trim();

  let base = original;
  const simplifiedCandidate = candidateName.toLowerCase().replace(/[^a-z0-9]/g, '');
  const simplifiedOriginal = original.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (candidateName && !simplifiedOriginal.includes(simplifiedCandidate)) {
    base = `${candidateName} - ${original}`;
  }

  let clean = base.replace(/[/\\?%*:|"<>]/g, '_');
  let finalName = clean;
  let counter = 1;
  const extIndex = clean.lastIndexOf('.');
  const namePart = extIndex !== -1 ? clean.slice(0, extIndex) : clean;
  const extPart = extIndex !== -1 ? clean.slice(extIndex) : '';

  while (existingNamesSet.has(finalName.toLowerCase())) {
    finalName = `${namePart} (${counter})${extPart}`;
    counter++;
  }
  existingNamesSet.add(finalName.toLowerCase());
  return finalName;
}

const GROUPS = [
  ['client', 'Waiting for client'],
  ['arrange', 'Waiting for interview slot'],
  ['noAnswer', 'Candidate not answering'],
  ['interview', 'Interview booked'],
  ['feedback', 'Waiting for feedback'],
  ['offer', 'Offered'],
  ['out', 'Out']
];
// Newest set first, and inside a set always the same order: a new status never moves anybody
const setOf = (s) => Number(/\d+/.exec(s.submissionSet?.setNumber || s.setNumber || '')?.[0] ?? Infinity);
const inSetOrder = (a, b) => {
  const [setA, setB] = [setOf(a), setOf(b)];
  if (setA !== setB) return setB > setA ? 1 : -1;
  return new Date(b.uploadedAt) - new Date(a.uploadedAt) || String(a._id).localeCompare(String(b._id));
};

/**
 * Everyone whose CV was sent, one line each, with one status.
 * The buttons above the list count the people in each step and filter the list.
 */
export default function CandidatePipeline({
  position,
  selectedAttempt,
  people = [],
  sets = [],
  set = null,
  submissions = [],
  isReadOnly = false,
  downloadRef,
  onUpdateStatus,
  onDelete,
  onMoved
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [group, setGroup] = useState('all');
  const [shownCvId, setShownCvId] = useState(null);
  const [historyCandidateId, setHistoryCandidateId] = useState(null);

  // Download All ZIP progress and status state
  const [downloadProgress, setDownloadProgress] = useState(null);
  const isCancelledRef = useRef(false);

  const shortlistedSubmissions = useMemo(() => submissions.filter(s => s.internalShortlistStatus !== 'Rejected'), [submissions]);
  const inSet = useMemo(
    () => shortlistedSubmissions.filter(s => !set || String(s.submissionSet?._id || s.submissionSet || '') === set._id || (!s.submissionSet && s.setNumber === set.setNumber)),
    [shortlistedSubmissions, set]
  );
  const counts = inSet.reduce((all, s) => ({ ...all, [s.step.group]: (all[s.step.group] || 0) + 1 }), {});
  const shownGroup = counts[group] ? group : 'all'; // the last person may have just moved on
  const rows = searchList(
    inSet.filter(s => shownGroup === 'all' || s.step.group === shownGroup),
    searchQuery,
    s => `${s.unverifiedLabel || ''} ${s.originalFileName || ''} ${s.sourcedBy?.name || ''}`
  ).items.sort(inSetOrder);

  const shownCv = submissions.find(s => s._id === shownCvId);

  /**
   * Handle Download All CVs as ZIP
   */
  const handleDownloadAllCvs = async () => {
    if (shortlistedSubmissions.length === 0) {
      alert('No internally shortlisted CVs to download.');
      return;
    }

    isCancelledRef.current = false;
    const totalCount = shortlistedSubmissions.length;
    setDownloadProgress({
      status: 'downloading',
      current: 0,
      total: totalCount,
      candidateName: shortlistedSubmissions[0]?.unverifiedLabel || '',
      failed: [],
      successfulCount: 0
    });

    const zip = new JSZip();
    const existingNamesSet = new Set();
    const failed = [];
    let successfulCount = 0;

    for (let i = 0; i < shortlistedSubmissions.length; i++) {
      if (isCancelledRef.current) {
        setDownloadProgress(null);
        return;
      }

      const candidate = shortlistedSubmissions[i];
      const displayName = candidate.unverifiedLabel || candidate.originalFileName || `Candidate ${i + 1}`;

      setDownloadProgress(prev => ({
        ...prev,
        current: i + 1,
        candidateName: displayName
      }));

      try {
        const res = await getSubmissionFileBlob(candidate._id, {
          positionId: position?._id,
          attemptId: selectedAttempt?._id
        });
        const fileName = formatZipFileName(candidate, existingNamesSet);
        zip.file(fileName, res.data);
        successfulCount++;
      } catch (err) {
        failed.push({
          candidate: candidate.unverifiedLabel || 'Unknown Candidate',
          fileName: candidate.originalFileName || 'CV file',
          error: err.response?.data?.error || err.message || 'File could not be retrieved from storage'
        });
      }
    }

    if (isCancelledRef.current) {
      setDownloadProgress(null);
      return;
    }

    // If partial failures occurred, add a download report text file into the ZIP
    if (failed.length > 0 && successfulCount > 0) {
      let report = `DOWNLOAD REPORT — ${position?.jobOrderId || 'Position'} (Attempt #${selectedAttempt?.attemptNumber || 1})\n`;
      report += `Generated: ${new Date().toISOString()}\n\n`;
      report += `Total Shortlisted CVs: ${totalCount}\n`;
      report += `Successfully Archived: ${successfulCount}\n`;
      report += `Missing / Failed: ${failed.length}\n\n`;
      report += `--- FAILED FILES ---\n`;
      failed.forEach((f, idx) => {
        report += `${idx + 1}. Candidate: ${f.candidate} | File: ${f.fileName} | Reason: ${f.error}\n`;
      });
      zip.file('_DOWNLOAD_REPORT.txt', report);
    }

    // If zero files succeeded
    if (successfulCount === 0) {
      setDownloadProgress({
        status: 'error',
        current: totalCount,
        total: totalCount,
        failed,
        successfulCount: 0
      });
      return;
    }

    // Generate ZIP
    setDownloadProgress(prev => ({
      ...prev,
      status: 'zipping',
      candidateName: 'Generating ZIP archive...'
    }));

    try {
      const zipBlob = await zip.generateAsync({
        type: 'blob',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 }
      });

      const safeJobOrderId = (position?.jobOrderId || 'Position').replace(/[^\w.-]/g, '_');
      const attemptNum = selectedAttempt?.attemptNumber || 1;
      const zipFileName = `${safeJobOrderId}_Attempt_${attemptNum}_CVs.zip`;

      const downloadUrl = URL.createObjectURL(zipBlob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = zipFileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(downloadUrl);

      setDownloadProgress({
        status: 'complete',
        current: totalCount,
        total: totalCount,
        failed,
        successfulCount
      });
    } catch (zipErr) {
      setDownloadProgress({
        status: 'error',
        current: totalCount,
        total: totalCount,
        failed: [{ candidate: 'ZIP Archive', fileName: 'All files', error: zipErr.message }],
        successfulCount: 0
      });
    }
  };

  useImperativeHandle(downloadRef, () => ({ downloadAll: handleDownloadAllCvs }));

  return (
    <section className="cands" aria-label="Candidates">
      <div className="cands-bar">
        <div className="cands-groups" role="group" aria-label="Show">
          <button type="button" aria-pressed={shownGroup === 'all'} onClick={() => setGroup('all')}>Everyone <b>{inSet.length}</b></button>
          {GROUPS.filter(([key]) => counts[key]).map(([key, label]) => (
            <button key={key} type="button" className={`is-${key}`} aria-pressed={shownGroup === key} onClick={() => setGroup(shownGroup === key ? 'all' : key)}>{label} <b>{counts[key]}</b></button>
          ))}
        </div>
        {shortlistedSubmissions.length > 6 && (
          <input type="search" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Search a name" aria-label="Search candidates" />
        )}
      </div>
      {rows.length === 0 ? (
        <p className="cands-empty">{inSet.length ? 'Nobody matches this search.' : 'No CVs here yet.'}</p>
      ) : (
        <ul className="cands-list">
          {rows.map((cv, i) => (
            <CandidateRow
              key={cv._id}
              cv={cv}
              number={i + 1}
              showSet={!set}
              set={sets.find(s => s._id === String(cv.submissionSet?._id || cv.submissionSet || '') || (!cv.submissionSet && s.setNumber === cv.setNumber))}
              people={people}
              isReadOnly={isReadOnly}
              onUpdateStatus={onUpdateStatus}
              onOpenCv={id => (opensInTab() ? openCv(id) : setShownCvId(id))}
              onDelete={onDelete}
              onHistory={setHistoryCandidateId}
              onMoved={step => onMoved(cv._id, step)}
            />
          ))}
        </ul>
      )}

      {/* Download All Progress / Status Dialog */}
      {downloadProgress && (
        <div className="cv-submodal-overlay" onClick={() => {
          if (downloadProgress.status === 'complete' || downloadProgress.status === 'error') {
            setDownloadProgress(null);
          }
        }}>
          <div className="cv-submodal cv-download-all-modal" onClick={e => e.stopPropagation()}>
            <div className="cv-submodal-header">
              <div className="flex-items-center gap-2">
                <FileArchive size={18} className="text-forest-600" />
                <h3>Download all CVs</h3>
              </div>
              {(downloadProgress.status === 'complete' || downloadProgress.status === 'error') && (
                <button
                  type="button"
                  className="modal-close-btn"
                  onClick={() => setDownloadProgress(null)}
                >
                  <X size={18} />
                </button>
              )}
            </div>

            <div className="cv-submodal-body">
              {(downloadProgress.status === 'downloading' || downloadProgress.status === 'zipping') && (
                <div className="cv-download-progress-container">
                  <div className="cv-download-progress-header">
                    <span className="font-semibold text-sm">
                      {downloadProgress.status === 'zipping'
                        ? 'Creating ZIP file...'
                        : `Downloading CV ${downloadProgress.current} of ${downloadProgress.total}`}
                    </span>
                    <span className="text-xs font-bold text-forest-700">
                      {downloadProgress.total > 0
                        ? `${Math.round((downloadProgress.current / downloadProgress.total) * 100)}%`
                        : '0%'}
                    </span>
                  </div>

                  <div className="cv-download-progress-bar-bg">
                    <div
                      className="cv-download-progress-bar-fill"
                      style={{
                        width: downloadProgress.total > 0
                          ? `${Math.min(100, Math.round((downloadProgress.current / downloadProgress.total) * 100))}%`
                          : '0%'
                      }}
                    />
                  </div>

                  <p className="cv-download-current-file text-xs text-muted truncate">
                    {downloadProgress.candidateName ? `Processing: ${downloadProgress.candidateName}` : 'Preparing...'}
                  </p>
                </div>
              )}

              {downloadProgress.status === 'complete' && (
                <div className="cv-download-complete-content">
                  {downloadProgress.failed.length === 0 ? (
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-emerald-800 text-sm flex items-center gap-2">
                      <CheckCircle2 size={18} className="text-emerald-600 flex-shrink-0" />
                      <span>
                        Successfully downloaded all <strong>{downloadProgress.successfulCount}</strong> CVs into ZIP archive.
                      </span>
                    </div>
                  ) : (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-amber-800 text-sm">
                      <div className="flex items-center gap-2 font-semibold mb-1">
                        <AlertTriangle size={18} className="text-amber-600 flex-shrink-0" />
                        <span>
                          Partial Download: {downloadProgress.successfulCount} of {downloadProgress.total} CVs retrieved.
                        </span>
                      </div>
                      <p className="text-xs text-amber-700 mb-2">
                        {downloadProgress.failed.length} file(s) could not be retrieved from storage. Details have been included in <code>_DOWNLOAD_REPORT.txt</code> inside the ZIP archive.
                      </p>
                      <ul className="list-disc pl-5 text-xs text-amber-900 space-y-1 max-h-32 overflow-y-auto">
                        {downloadProgress.failed.map((f, i) => (
                          <li key={i}>
                            <strong>{f.candidate}</strong> ({f.fileName}): {f.error}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {downloadProgress.status === 'error' && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-800 text-sm">
                  <div className="flex items-center gap-2 font-semibold mb-1">
                    <AlertTriangle size={18} className="text-red-600 flex-shrink-0" />
                    <span>Failed to retrieve CV files</span>
                  </div>
                  <p className="text-xs text-red-700 mb-2">
                    None of the requested files could be retrieved from Cloudflare R2 storage.
                  </p>
                  {downloadProgress.failed && downloadProgress.failed.length > 0 && (
                    <ul className="list-disc pl-5 text-xs text-red-900 space-y-1 max-h-32 overflow-y-auto">
                      {downloadProgress.failed.map((f, i) => (
                        <li key={i}>
                          <strong>{f.candidate}</strong>: {f.error}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <div className="cv-submodal-footer">
              {(downloadProgress.status === 'downloading' || downloadProgress.status === 'zipping') ? (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    isCancelledRef.current = true;
                    setDownloadProgress(null);
                  }}
                >
                  Cancel
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => setDownloadProgress(null)}
                >
                  Done
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {shownCv && (
        <CvPreview
          cvId={shownCvId}
          people={rows.map(cv => ({ id: cv._id, name: personName(cv.unverifiedLabel || cv.originalFileName) || 'Name not entered' }))}
          onShow={setShownCvId}
          onClose={() => setShownCvId(null)}
          good={shownCv.qualityRating === 'Good'}
          onGood={isReadOnly ? undefined : good => onUpdateStatus(shownCvId, { qualityRating: good ? 'Good' : 'Not Rated' })}
        />
      )}

      {historyCandidateId && (
        <CandidateInterviewHistoryModal
          candidateSubmissionId={historyCandidateId}
          onClose={() => setHistoryCandidateId(null)}
        />
      )}
    </section>
  );
}

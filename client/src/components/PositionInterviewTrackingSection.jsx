import { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { getPositionInterviewTracking } from '../api/interviews';
import { errorText } from '../api/planning';
import { personName, roundResult } from '../utils/interviews';
import { showDay } from '../utils/weeks';
import CandidateInterviewHistoryModal from './CandidateInterviewHistoryModal';
import CandidateName from './CandidateName';
import CandidateStep from './CandidateStep';
import Skeleton from './Skeleton';
import './InterviewTodo.css';

// Every interview of one position: the newest first, one line each
export default function PositionInterviewTrackingSection({ positionId }) {
  const [interviews, setInterviews] = useState(null);
  const [problem, setProblem] = useState('');
  const [again, setAgain] = useState(0);
  const [historyId, setHistoryId] = useState(null);

  useEffect(() => {
    let current = true;
    getPositionInterviewTracking(positionId)
      .then(res => { if (current) { setInterviews(res.interviews); setProblem(''); } })
      .catch(err => { if (current) setProblem(errorText(err, 'The interviews could not be loaded.')); });
    return () => { current = false; };
  }, [positionId, again]);

  if (problem) return <p role="alert" className="todo-empty">{problem}</p>;
  if (!interviews) return <Skeleton rows={5} />;
  if (!interviews.length) return <p className="todo-empty">No interviews yet. When the client shortlists someone, book the interview from the CVs &amp; Sets tab.</p>;

  return (
    <div className="todo-group pos-interviews">
      <ul>
        {interviews.map(inv => {
          const cvId = inv.candidateSubmission?._id || null;
          const said = inv.feedback || inv.candidateFeedback;
          return (
            <li key={inv._id}>
              <span className="todo-who"><b><CandidateName cvId={cvId}>{personName(inv.candidateName)}</CandidateName></b><small>{inv.round}</small></span>
              <span className="todo-job"><span>{showDay(inv.interviewDate, { weekday: 'short', day: 'numeric', month: 'short' })}, {inv.interviewTime}</span><small>{inv.interviewMode}</small></span>
              <span className="todo-who">
                {inv.step
                  ? <CandidateStep step={inv.step} name={personName(inv.candidateName)} cvId={cvId} interviewId={cvId ? null : inv._id} detail={false} onMoved={() => setAgain(n => n + 1)} />
                  : <small>{roundResult(inv)}</small>}
                {said && <small title={said}>{said}</small>}
              </span>
              <span className="todo-ta">{inv.sourcingTA?.name || inv.taName || ''}</span>
              <span className="todo-waited">{cvId && <button type="button" className="icon-btn" title="All interviews" aria-label={`All interviews of ${inv.candidateName}`} onClick={() => setHistoryId(cvId)}><History size={16} /></button>}</span>
            </li>
          );
        })}
      </ul>
      {historyId && <CandidateInterviewHistoryModal candidateSubmissionId={historyId} onClose={() => setHistoryId(null)} />}
    </div>
  );
}

import { useState } from 'react';
import CvPreview from './CvPreview';
import { opensInTab, openCv } from '../utils/openCv';
import './CandidateName.css';

// Everyone with a CV in the same list on the page, in the order they are shown
function peopleAround(button) {
  const list = button.closest('.modal-overlay, main, body > *');
  const people = [...list.querySelectorAll('.candidate-name[data-cv]')].map(el => ({ id: el.dataset.cv, name: el.textContent }));
  return [...new Map(people.map(p => [p.id, p])).values()];
}

// A candidate's name. A click shows the CV; someone without a CV is only a name.
export default function CandidateName({ cvId, children }) {
  const [shown, setShown] = useState(null); // { id, people }
  if (!cvId) return children;
  const open = (e) => (opensInTab() ? openCv(cvId) : setShown({ id: cvId, people: peopleAround(e.currentTarget) }));
  return (
    <>
      <button type="button" className="candidate-name" data-cv={cvId} title="See the CV" onClick={open}>{children}</button>
      {shown && <CvPreview cvId={shown.id} people={shown.people} onShow={id => setShown({ ...shown, id })} onClose={() => setShown(null)} />}
    </>
  );
}

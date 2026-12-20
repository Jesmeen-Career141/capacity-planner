import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, ExternalLink, X } from 'lucide-react';
import { getDownloadUrl } from '../api/cvs';
import GoodTick from './GoodTick';
import './CvPreview.css';

// The link to a CV works for 15 minutes, so it is asked for again after 10
const useCvLink = (cvId) => useQuery({
  queryKey: ['cv-link', cvId],
  queryFn: async () => (await getDownloadUrl(cvId)).data,
  enabled: Boolean(cvId),
  staleTime: 10 * 60 * 1000,
  gcTime: 10 * 60 * 1000,
  refetchOnWindowFocus: false,
  retry: 1
});
const isPdf = (link) => /\.pdf$/i.test(link?.fileName || '');

/**
 * A CV in a window on the same page. `people` is the list it was opened from ([{ id, name }]),
 * so the arrows go to the next person without closing it. The next link is asked for in advance.
 */
export default function CvPreview({ cvId, people, onShow, onClose, good, onGood }) {
  const windowRef = useRef(null);
  const at = people.findIndex(p => p.id === cvId);
  const person = people[at];
  const next = people[at + 1];
  const link = useCvLink(cvId);
  useCvLink(next?.id); // only its link: two CVs in the window at once block each other

  const go = (step) => {
    const to = people[at + step];
    if (!to) return;
    onShow(to.id);
    windowRef.current?.focus(); // so the arrow keys keep working after a click in the CV
  };

  useEffect(() => { windowRef.current?.focus(); }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (!['Escape', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation(); // the window behind this one stays open
      if (e.key === 'Escape') onClose();
      else go(e.key === 'ArrowRight' ? 1 : -1);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  return createPortal(
    <div className="modal-overlay cv-preview-overlay" onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
      <section className="cv-preview" role="dialog" aria-modal="true" aria-label={`CV of ${person?.name || 'candidate'}`} tabIndex={-1} ref={windowRef}>
        <header>
          <h2>{person?.name || 'CV'}</h2>
          {onGood && <GoodTick good={good} name={person?.name} onChange={onGood} label />}
          {people.length > 1 && (
            <span className="cv-preview-steps">
              <button type="button" className="icon-btn" aria-label="Previous CV" title="Previous CV (←)" disabled={at <= 0} onClick={() => go(-1)}><ChevronLeft size={18} /></button>
              {at + 1} of {people.length}
              <button type="button" className="icon-btn" aria-label="Next CV" title="Next CV (→)" disabled={!next} onClick={() => go(1)}><ChevronRight size={18} /></button>
            </span>
          )}
          {link.data?.downloadUrl && <a className="icon-btn" href={link.data.downloadUrl} target="_blank" rel="noopener noreferrer" title="Open in a new tab" aria-label="Open in a new tab"><ExternalLink size={16} /></a>}
          <button type="button" className="icon-btn" aria-label="Close" title="Close" onClick={onClose}><X size={18} /></button>
        </header>
        <div className="cv-preview-page">
          <p role="status">
            {link.isError
              ? link.error.response?.data?.error || 'The CV could not be opened. Please try again.'
              : link.data && !isPdf(link.data)
                ? 'This CV is a Word file, so it cannot be shown here. Open it in a new tab instead.'
                : 'Opening the CV…'}
          </p>
          {isPdf(link.data) && <iframe key={cvId} title={`CV of ${person?.name || 'candidate'}`} src={`${link.data.downloadUrl}#toolbar=0&navpanes=0&view=FitH`} />}
        </div>
      </section>
    </div>,
    document.body
  );
}

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, FileText, Pencil, Trash2 } from 'lucide-react';
import {
  addJobDescriptionFiles, deleteJobDescriptionFile, errorText,
  getJobDescription, getJobDescriptionFile, saveJobDescriptionText
} from '../api/planning';
import HoldButton from './HoldButton';
import './JobDescriptionCard.css';

const MAX_SIDE = 2200; // sharp enough to read handwriting, small enough to open quickly

// Phone photos are large, so shrink them before sending. PDFs go as they are.
async function shrinkPhoto(file) {
  if (!file.type.startsWith('image/')) return file;
  try {
    const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return file; // the server says what is wrong with it
  }
}

function JdFile({ positionId, file, onDelete }) {
  const [asking, setAsking] = useState(false);
  const { data: blob, isError } = useQuery({
    queryKey: ['jdFile', positionId, file._id],
    queryFn: () => getJobDescriptionFile(positionId, file._id),
    staleTime: Infinity,
  });
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!blob) return undefined;
    const next = URL.createObjectURL(blob);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address must be released again on cleanup
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  const isPhoto = file.mimeType.startsWith('image/');

  return (
    <figure className="jd-file">
      {isError && <span className="jd-file-box">Could not open this file</span>}
      {!isError && !url && <span className="jd-file-box">Opening…</span>}
      {url && (
        <a href={url} target="_blank" rel="noreferrer" title="Open full size">
          {isPhoto ? <img src={url} alt={`Job description photo: ${file.fileName}`} /> : <span className="jd-file-box"><FileText size={28} /> Open PDF</span>}
        </a>
      )}
      <figcaption>
        {asking ? (
          <>
            <HoldButton onConfirm={() => onDelete(file._id)}>Hold to delete</HoldButton>
            <button type="button" className="btn-secondary" onClick={() => setAsking(false)}>Keep</button>
          </>
        ) : (
          <>
            <span title={file.fileName}>{file.fileName}</span>
            {onDelete && (
              <button type="button" className="jd-icon" aria-label={`Delete ${file.fileName}`} onClick={() => setAsking(true)}><Trash2 size={15} /></button>
            )}
          </>
        )}
      </figcaption>
    </figure>
  );
}

export default function JobDescriptionCard({ positionId, canEdit = false }) {
  const queryClient = useQueryClient();
  const queryKey = ['jobDescription', positionId];
  const { data: jd, isLoading, error, refetch } = useQuery({ queryKey, queryFn: () => getJobDescription(positionId) });
  const [draft, setDraft] = useState(null); // null = not editing
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');

  const run = async (label, work, fallback) => {
    setBusy(label);
    setProblem('');
    try {
      queryClient.setQueryData(queryKey, await work());
      return true;
    } catch (err) {
      setProblem(errorText(err, fallback));
      return false;
    } finally {
      setBusy('');
    }
  };

  const saveText = async () => {
    if (await run('text', () => saveJobDescriptionText(positionId, draft), 'The text was not saved. Please try again.')) setDraft(null);
  };
  const addFiles = async (event) => {
    const files = [...event.target.files];
    event.target.value = '';
    if (!files.length) return;
    await run('files', async () => addJobDescriptionFiles(positionId, await Promise.all(files.map(shrinkPhoto))), 'The upload did not work. Please try again.');
  };
  const removeFile = (fileId) =>
    run('files', () => deleteJobDescriptionFile(positionId, fileId), 'The file was not deleted. Please try again.');

  const isEmpty = jd && !jd.text && !jd.files.length;

  return (
    <section className="jd-card" aria-label="Job description">
      <header>
        <h3>Job description</h3>
        {canEdit && jd && draft === null && (
          <div className="jd-actions">
            <button type="button" className="btn-secondary" onClick={() => setDraft(jd.text)}><Pencil size={14} /> {jd.text ? 'Edit text' : 'Add text'}</button>
            <label className={`btn-secondary jd-upload${busy ? ' jd-upload--busy' : ''}`}>
              <Camera size={14} /> {busy === 'files' ? 'Saving…' : 'Add photo or PDF'}
              <input type="file" multiple disabled={Boolean(busy)} accept="image/jpeg,image/png,image/webp,application/pdf" onChange={addFiles} />
            </label>
          </div>
        )}
      </header>
      {problem && <p className="jd-problem" role="alert">{problem}</p>}
      {isLoading && <p className="jd-note">Loading…</p>}
      {error && <p className="jd-note">The job description could not be loaded. <button type="button" className="btn-secondary" onClick={() => refetch()}>Try again</button></p>}
      {draft !== null && (
        <div className="jd-edit">
          <textarea autoFocus rows={10} maxLength={30000} value={draft} aria-label="Job description text"
            placeholder="Duties, must-haves, experience, location…" onChange={e => setDraft(e.target.value)} />
          <div className="jd-actions">
            <button type="button" className="btn-primary" disabled={Boolean(busy)} onClick={saveText}>{busy === 'text' ? 'Saving…' : 'Save text'}</button>
            <button type="button" className="btn-secondary" disabled={Boolean(busy)} onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </div>
      )}
      {draft === null && jd?.text && <p className="jd-text">{jd.text}</p>}
      {jd?.files.length > 0 && (
        <div className="jd-files">
          {jd.files.map(file => <JdFile key={file._id} positionId={positionId} file={file} onDelete={canEdit ? removeFile : undefined} />)}
        </div>
      )}
      {draft === null && isEmpty && <p className="jd-note">No job description added yet.</p>}
      {draft === null && canEdit && jd && !jd.text && jd.files.length > 0 && <p className="jd-note">There is a file but no text yet. Add the text so it can be read easily.</p>}
    </section>
  );
}

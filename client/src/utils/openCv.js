import { getDownloadUrl } from '../api/cvs';

// Phones cannot show a PDF inside a page, so there a CV opens in a new tab
export const opensInTab = () => navigator.pdfViewerEnabled === false;

// Shows a CV in a new tab, through a link that works for 15 minutes
export async function openCv(cvId) {
  try {
    const { data } = await getDownloadUrl(cvId);
    if (data.downloadUrl) window.open(data.downloadUrl, '_blank', 'noopener,noreferrer');
  } catch (err) {
    alert(err.response?.data?.error || 'The CV could not be opened. Please try again.');
  }
}

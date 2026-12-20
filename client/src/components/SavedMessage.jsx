import { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { SAVED_EVENT } from '../api/savedEvent';
import './SavedMessage.css';

const SHOW_MS = 1800;
const UNDO_MS = 7000;

// Small confirmation shown after any change reaches the server
export default function SavedMessage() {
  const [message, setMessage] = useState(null); // { id, text, undo }

  useEffect(() => {
    const show = (e) => setMessage({ id: Date.now(), ...e.detail });
    window.addEventListener(SAVED_EVENT, show);
    return () => window.removeEventListener(SAVED_EVENT, show);
  }, []);

  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(() => setMessage(null), message.undo ? UNDO_MS : SHOW_MS);
    return () => clearTimeout(timer);
  }, [message]);

  const undo = async () => {
    setMessage(null);
    try {
      await message.undo();
      setMessage({ id: Date.now(), text: 'Undone' });
    } catch {
      setMessage({ id: Date.now(), text: 'This could not be undone. Please refresh the page.', failed: true });
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="saved-message-area" role="status">
        <AnimatePresence>
          {message && (
            <motion.div
              className="saved-message"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              {!message.failed && <Check size={16} aria-hidden="true" />} {message.text}
              {message.undo && <button type="button" onClick={undo}>Undo</button>}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}

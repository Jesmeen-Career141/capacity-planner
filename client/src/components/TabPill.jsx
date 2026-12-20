import { motion } from 'framer-motion';

// Put inside the active tab (class "has-pill"): it slides there from the tab that was active before.
// `group` must be different for every set of tabs.
export default function TabPill({ group, line = false }) {
  return (
    <motion.span
      layoutId={`tab-${group}`}
      className={line ? 'tab-line' : 'tab-pill'}
      transition={{ type: 'spring', stiffness: 480, damping: 38 }}
      aria-hidden="true"
    />
  );
}

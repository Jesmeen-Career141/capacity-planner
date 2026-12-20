import { createContext } from 'react';

// Map of position id -> where that position stands (see /api/position-progress)
export const ProgressContext = createContext(new Map());

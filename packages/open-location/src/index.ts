import { createExpoEngine } from './expo/engine.js';
import { createLocoray } from './tracker.js';

export * from './types.js';

// Created while the bundle loads: the OS can deliver events before any screen exists.
const Locoray = createLocoray(createExpoEngine());

export default Locoray;

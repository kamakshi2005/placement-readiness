// Phase 7 (D2): all aptitude question templates. A stored question = { templateId, templateVersion, seed } plus the
// rendered text, so it can always be re-created exactly. No AI and no stored question bank.
import percentages from './percentages.js';
import profitLoss from './profit-loss.js';
import ratio from './ratio-proportion.js';
import averages from './averages.js';
import numberSystem from './number-system.js';
import interest from './simple-compound-interest.js';
import timeWork from './time-work.js';
import tsd from './time-speed-distance.js';

export const TEMPLATES = [...percentages, ...profitLoss, ...ratio, ...averages, ...numberSystem, ...interest, ...timeWork, ...tsd];
export const templateById = new Map(TEMPLATES.map((t) => [t.id, t]));
export const templatesFor = (topic, level) => TEMPLATES.filter((t) => t.topic === topic && (!level || t.level === level));

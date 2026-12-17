// Phase 8: the skill category for study assignment. Listed skills: from config/skillTaxonomy.js. Others: one lite
// call (cached forever per skill) that must pick ONE of the fixed categories; anything else counts as "other".
import { CATEGORY_IDS, listedCategory, TAXONOMY_VERSION } from '../../config/skillTaxonomy.js';
import { TEACH } from '../../config/teach.js';
import { cachedCall } from '../aiCache.js';
import { generateJSON } from '../llm.js';

export async function categoryFor(canonical) {
  const listed = listedCategory(canonical);
  if (listed) return { category: listed, how: 'list' };
  const { value } = await cachedCall({
    kind: 'skill_category',
    task: 'skill_category',
    promptVersion: `${TEACH.prompts.category}/${TAXONOMY_VERSION}`,
    input: canonical,
    fn: () =>
      generateJSON({
        task: 'skill_category',
        prompt: `Which ONE category does the technical skill "${canonical}" belong to? Choose from: ${CATEGORY_IDS.join(', ')}.
Use "other" only if none fits.`,
        schema: { type: 'OBJECT', properties: { category: { type: 'STRING', enum: CATEGORY_IDS } }, required: ['category'] },
      }),
  });
  return { category: CATEGORY_IDS.includes(value?.category) ? value.category : 'other', how: 'ai' };
}

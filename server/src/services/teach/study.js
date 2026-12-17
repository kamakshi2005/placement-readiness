// Phase 8 (for the Phase 10 study): which arm a skill is in for a student. With STUDY_ARMS off (default), and for
// demo accounts, every skill is teach-first and nothing is stored.
import crypto from 'node:crypto';
import StudyAssignment from '../../models/StudyAssignment.js';
import { studyArmsOn } from '../../config/teach.js';
import { groupOf, TAXONOMY_VERSION } from '../../config/skillTaxonomy.js';
import { categoryFor } from './taxonomy.js';
import { assignGroups } from './assignment.js';

/**
 * Make sure every skill's group has an arm (assigning new groups), and return skill -> arm.
 * @param user { _id, isDemo }
 * @param skills canonical skills
 */
export async function armsFor(user, skills) {
  const arms = new Map();
  if (!studyArmsOn() || user.isDemo) {
    skills.forEach((s) => arms.set(s, 'teach_first'));
    return arms;
  }
  const cats = new Map();
  for (const s of skills) cats.set(s, await categoryFor(s));
  const groupOfSkill = new Map(skills.map((s) => [s, groupOf(cats.get(s).category, s)]));

  let existing = await StudyAssignment.find({ user: user._id }).lean();
  const seed = existing[0]?.seed || crypto.randomBytes(8).toString('hex');
  const fresh = assignGroups({ existing, groups: [...groupOfSkill.values()], seed });
  for (const a of fresh) {
    const members = skills.filter((s) => groupOfSkill.get(s) === a.group);
    try {
      await StudyAssignment.create({
        user: user._id,
        group: a.group,
        category: cats.get(members[0]).category,
        arm: a.arm,
        seed,
        order: a.order,
        taxonomyVersion: TAXONOMY_VERSION,
        skills: members,
        categorisedBy: members.map((s) => ({ skill: s, how: cats.get(s).how })),
      });
    } catch (e) {
      if (e.code !== 11000) throw e; // assigned by a parallel request: keep that one
    }
  }
  if (fresh.length) existing = await StudyAssignment.find({ user: user._id }).lean();
  const armOf = new Map(existing.map((e) => [e.group, e]));
  // an assignment's own skills list wins (a later taxonomy edit never moves an assigned skill)
  for (const s of skills) {
    const own = existing.find((e) => e.skills?.includes(s));
    const a = own || armOf.get(groupOfSkill.get(s));
    // a new skill joining an already-assigned group is recorded on that group (keeps its arm from now on)
    if (!own && a) await StudyAssignment.updateOne({ _id: a._id }, { $addToSet: { skills: s, categorisedBy: { skill: s, how: cats.get(s).how } } });
    arms.set(s, a?.arm || 'teach_first');
  }
  return arms;
}

/** Arm of one skill WITHOUT assigning (for lesson access from the skills list): unassigned = teach-first */
export async function storedArm(user, skill) {
  if (!studyArmsOn() || user.isDemo) return 'teach_first';
  const own = await StudyAssignment.findOne({ user: user._id, skills: skill }).select('arm').lean();
  return own?.arm || 'teach_first';
}

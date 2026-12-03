import { Router } from 'express';
import mongoose from 'mongoose';
import { protect } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import Job from '../models/Job.js';
import { jobView, retryJob } from '../services/jobs/queue.js';

// Phase 6: the client polls a background job (analysis, fixed-interview questions) until it is done.
const router = Router();
router.use(protect);

async function ownJob(req) {
  if (!mongoose.isValidObjectId(req.params.id)) return null;
  const job = await Job.findById(req.params.id).select('-payload').lean();
  // same 404 for "missing" and "not yours"
  if (!job || (String(job.user) !== String(req.user._id) && req.user.role !== 'admin')) return null;
  return job;
}

// GET /api/jobs/:id
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const job = await ownJob(req);
    if (!job) return res.status(404).json({ message: 'Job not found' });
    res.json({ job: jobView(job) });
  })
);

// POST /api/jobs/:id/retry — "try again" after a failure (or to retry now instead of after the quota reset)
router.post(
  '/:id/retry',
  asyncHandler(async (req, res) => {
    const job = await ownJob(req);
    if (!job) return res.status(404).json({ message: 'Job not found' });
    const again = await retryJob(job._id);
    if (!again) return res.status(409).json({ message: 'This job is not failed or waiting' });
    res.json({ job: jobView(again.toObject()) });
  })
);

export default router;

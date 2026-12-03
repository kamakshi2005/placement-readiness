import { Router } from 'express';
import { signup, login, me, logout, demoLogin, authConfig, deleteMyData } from '../controllers/authController.js';
import { protect } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { authLimiter, demoLimiter } from '../middleware/security.js';

const router = Router();

router.get('/config', authConfig);
router.post('/signup', authLimiter, asyncHandler(signup));
router.post('/login', authLimiter, asyncHandler(login));
router.post('/demo', demoLimiter, asyncHandler(demoLogin));
router.post('/logout', logout);
router.get('/me', protect, me);
router.delete('/me/data', protect, asyncHandler(deleteMyData));

export default router;

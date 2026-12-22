import { Router } from 'express';
import {
  getMlStatus,
  getPredictions,
  predict,
  trainModel,
} from '../controllers/mlController.js';

const router = Router();

router.get('/status', getMlStatus);
router.post('/train', trainModel);
router.post('/predict', predict);
router.get('/predictions', getPredictions);

export default router;

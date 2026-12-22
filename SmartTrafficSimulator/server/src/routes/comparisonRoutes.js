import { Router } from 'express';
import {
  createComparison,
  deleteComparison,
  getComparisonById,
  listComparisons,
} from '../controllers/comparisonController.js';

const router = Router();

router.get('/', listComparisons);
router.get('/:id', getComparisonById);
router.post('/', createComparison);
router.delete('/:id', deleteComparison);

export default router;

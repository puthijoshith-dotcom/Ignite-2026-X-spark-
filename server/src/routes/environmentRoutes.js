import { Router } from 'express';
import {
  createEnvironment,
  deleteEnvironment,
  listEnvironments,
} from '../controllers/environmentController.js';

const router = Router();
router.get('/', listEnvironments);
router.post('/', createEnvironment);
router.delete('/:id', deleteEnvironment);

export default router;

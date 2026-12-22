import { Router } from 'express';
import {
  createConfig,
  deleteConfig,
  getConfigById,
  listConfigs,
  updateConfig,
} from '../controllers/configController.js';

const router = Router();

router.get('/', listConfigs);
router.get('/:id', getConfigById);
router.post('/', createConfig);
router.put('/:id', updateConfig);
router.delete('/:id', deleteConfig);

export default router;

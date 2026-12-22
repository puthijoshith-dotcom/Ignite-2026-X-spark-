import { Router } from 'express';
import {
  addSimulationMetrics,
  createSimulation,
  deleteSimulation,
  getSimulationById,
  getSimulationMetrics,
  getSimulationResult,
  listSimulations,
  saveSimulationResult,
} from '../controllers/simulationController.js';

const router = Router();

router.get('/', listSimulations);
router.get('/:id', getSimulationById);
router.post('/', createSimulation);
router.delete('/:id', deleteSimulation);

router.get('/:id/metrics', getSimulationMetrics);
router.post('/:id/metrics', addSimulationMetrics);

router.get('/:id/results', getSimulationResult);
router.post('/:id/results', saveSimulationResult);

export default router;

const API_BASE = (
  import.meta.env.PROD ? '/api' : import.meta.env.VITE_API_URL || '/api'
).replace(/\/$/, '');

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  let data = null;
  const text = await response.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!response.ok) {
    const details = Array.isArray(data?.details) ? ` (${data.details.join('; ')})` : '';
    const err = new Error(`${data?.error || `Request failed (${response.status})`}${details}`);
    err.status = response.status;
    err.details = data?.details || null;
    throw err;
  }

  return data;
}

export const api = {
  getHealth: () => request('/health'),

  // Signal timing configs
  listConfigs: () => request('/configs'),
  createConfig: (payload) =>
    request('/configs', { method: 'POST', body: JSON.stringify(payload) }),
  updateConfig: (id, payload) =>
    request(`/configs/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteConfig: (id) =>
    request(`/configs/${id}`, { method: 'DELETE' }),

  // Simulation sessions, metrics, and results
  listSimulations: ({ mode = '', scenarioId = '', limit = 50 } = {}) => {
    const params = new URLSearchParams();
    if (mode) params.set('mode', mode);
    if (scenarioId) params.set('scenarioId', scenarioId);
    if (limit) params.set('limit', String(limit));
    const qs = params.toString();
    return request(`/simulations${qs ? `?${qs}` : ''}`);
  },
  getSimulation: (id) => request(`/simulations/${id}`),
  createSimulation: (payload) =>
    request('/simulations', { method: 'POST', body: JSON.stringify(payload) }),
  deleteSimulation: (id) =>
    request(`/simulations/${id}`, { method: 'DELETE' }),
  addMetrics: (id, metrics) =>
    request(`/simulations/${id}/metrics`, {
      method: 'POST',
      body: JSON.stringify({ metrics }),
    }),
  getMetrics: (id) => request(`/simulations/${id}/metrics`),
  saveResult: (id, result) =>
    request(`/simulations/${id}/results`, {
      method: 'POST',
      body: JSON.stringify(result),
    }),

  // Fixed vs Dynamic comparisons
  listComparisons: (limit = 50) => request(`/comparisons?limit=${limit}`),
  getComparison: (id) => request(`/comparisons/${id}`),
  createComparison: (payload) =>
    request('/comparisons', { method: 'POST', body: JSON.stringify(payload) }),
  deleteComparison: (id) =>
    request(`/comparisons/${id}`, { method: 'DELETE' }),

  // ML traffic prediction (Session 3)
  getMlStatus: () => request('/ml/status'),
  trainMlModel: (options = {}) =>
    request('/ml/train', { method: 'POST', body: JSON.stringify(options) }),
  predictTraffic: (payload) =>
    request('/ml/predict', { method: 'POST', body: JSON.stringify(payload) }),
  listMlPredictions: (limit = 10) => request(`/ml/predictions?limit=${limit}`),

  // Custom environments (Feature Upgrade)
  listEnvironments: () => request('/environments'),
  saveEnvironment: (payload) =>
    request('/environments', { method: 'POST', body: JSON.stringify(payload) }),
  deleteEnvironment: (id) =>
    request(`/environments/${id}`, { method: 'DELETE' }),
};

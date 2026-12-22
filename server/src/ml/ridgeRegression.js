/**
 * Lightweight Multivariate Ridge Regression in pure JavaScript (zero dependencies).
 *
 * Fits:  y ≈ w_0 + sum(w_j * ((x_j - mean_j) / std_j))
 * Minimizes: ||y - Xw||^2 + lambda * ||w_{1..p}||^2
 *
 * Uses Gaussian elimination with partial pivoting to solve the normal equations.
 */

export function computeFeatureStats(X) {
  const n = X.length;
  const p = X[0].length;
  const means = new Array(p).fill(0);
  const stds = new Array(p).fill(0);

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < p; j++) {
      means[j] += X[i][j];
    }
  }
  for (let j = 0; j < p; j++) {
    means[j] /= n;
  }

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < p; j++) {
      const diff = X[i][j] - means[j];
      stds[j] += diff * diff;
    }
  }
  for (let j = 0; j < p; j++) {
    const s = Math.sqrt(stds[j] / n);
    stds[j] = s > 1e-8 ? s : 1;
  }

  return { means, stds };
}

function standardizeRow(row, means, stds) {
  const out = new Array(row.length + 1);
  out[0] = 1; // intercept term (not regularized)
  for (let j = 0; j < row.length; j++) {
    out[j + 1] = (row[j] - means[j]) / stds[j];
  }
  return out;
}

function solveLinearSystem(A, b) {
  const n = b.length;
  // Augmented matrix [A | b]
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    // Partial pivoting
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row][col]);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = row;
      }
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    if (Math.abs(pivot) < 1e-12) {
      M[col][col] = 1e-12;
    }

    for (let row = col + 1; row < n; row++) {
      const factor = M[row][col] / M[col][col];
      for (let k = col; k <= n; k++) {
        M[row][k] -= factor * M[col][k];
      }
    }
  }

  // Back-substitution
  const x = new Array(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = M[row][n];
    for (let col = row + 1; col < n; col++) {
      sum -= M[row][col] * x[col];
    }
    x[row] = sum / M[row][row];
  }
  return x;
}

export function trainRidgeRegression(X, y, lambda = 1.0) {
  if (!Array.isArray(X) || X.length < 5 || X.length !== y.length) {
    throw new Error('Insufficient samples to train Ridge regression model (need >= 5)');
  }

  const { means, stds } = computeFeatureStats(X);
  const p = X[0].length + 1; // +1 for intercept

  const XtX = Array.from({ length: p }, () => new Array(p).fill(0));
  const Xty = new Array(p).fill(0);

  for (let i = 0; i < X.length; i++) {
    const z = standardizeRow(X[i], means, stds);
    const target = y[i];
    for (let j = 0; j < p; j++) {
      Xty[j] += z[j] * target;
      for (let k = 0; k < p; k++) {
        XtX[j][k] += z[j] * z[k];
      }
    }
  }

  // Apply L2 regularization to feature weights only (skip intercept j=0)
  for (let j = 1; j < p; j++) {
    XtX[j][j] += lambda;
  }

  const weights = solveLinearSystem(XtX, Xty);

  return {
    means,
    stds,
    weights,
    lambda,
    featureCount: X[0].length,
  };
}

export function predictRidge(model, features, minVal = 0, maxVal = Infinity) {
  const z = standardizeRow(features, model.means, model.stds);
  let pred = 0;
  for (let j = 0; j < model.weights.length; j++) {
    pred += model.weights[j] * z[j];
  }
  if (!Number.isFinite(pred)) return minVal;
  return Math.max(minVal, Math.min(maxVal, pred));
}

export function evaluatePredictions(actual, predicted) {
  const n = actual.length;
  if (n === 0) {
    return { mae: 0, rmse: 0, r2: 0, count: 0 };
  }

  let absErrSum = 0;
  let sqErrSum = 0;
  let meanActual = 0;

  for (let i = 0; i < n; i++) {
    meanActual += actual[i];
    const err = actual[i] - predicted[i];
    absErrSum += Math.abs(err);
    sqErrSum += err * err;
  }
  meanActual /= n;

  let ssTot = 0;
  for (let i = 0; i < n; i++) {
    const diff = actual[i] - meanActual;
    ssTot += diff * diff;
  }

  const mae = absErrSum / n;
  const rmse = Math.sqrt(sqErrSum / n);
  const r2 = ssTot > 1e-9 ? 1 - sqErrSum / ssTot : 0;

  return {
    mae: Number(mae.toFixed(3)),
    rmse: Number(rmse.toFixed(3)),
    r2: Number(r2.toFixed(3)),
    count: n,
  };
}

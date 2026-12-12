"""XGBoost challenger, trained on exactly the same chronological splits as LightGBM.

Comparison only: the XGBoost model is never saved, promoted or used for
predictions. It shows whether a second gradient-boosting library would
have done better on the same untouched test rows.
"""
import numpy as np
import xgboost as xgb

# Close to the LightGBM settings: 15 leaves ~ depth 4, same learning rate,
# minimum leaf size, rounds, early stopping and thread count.
PARAMS = {"objective": "binary:logistic", "eval_metric": "logloss", "tree_method": "hist", "max_depth": 4,
          "eta": 0.05, "min_child_weight": 20, "nthread": 2, "seed": 42, "verbosity": 0}
ROUNDS, EARLY_STOP = 150, 15


def fit_predict(features, train_x, train_y, valid_x, valid_y, test_x):
    """Train with early stopping on the validation rows and return test probabilities and rounds used."""
    dtrain = xgb.DMatrix(train_x, label=train_y, feature_names=features, nthread=2)
    dvalid = xgb.DMatrix(valid_x, label=valid_y, feature_names=features, nthread=2)
    booster = xgb.train(PARAMS, dtrain, num_boost_round=ROUNDS, evals=[(dvalid, "validation")],
                        early_stopping_rounds=EARLY_STOP, verbose_eval=False)
    rounds = booster.best_iteration + 1
    p = booster.predict(xgb.DMatrix(test_x, feature_names=features, nthread=2), iteration_range=(0, rounds))
    if not np.all(np.isfinite(p)) or p.min() < 0 or p.max() > 1:
        raise ValueError("Invalid XGBoost probabilities")
    return p, rounds


def compare(lightgbm, xgboost):
    """Which library had the better (lower) score on the same test rows. Ties within 1e-9 are ties."""
    def better(key):
        a, b = lightgbm[key], xgboost[key]
        return "tie" if abs(a - b) <= 1e-9 else "lightgbm" if a < b else "xgboost"
    return {"lowerLogLoss": better("logLoss"), "lowerBrier": better("brier"),
            "logLossDifference": xgboost["logLoss"] - lightgbm["logLoss"],
            "brierDifference": xgboost["brier"] - lightgbm["brier"]}


def summary(holdout, folds):
    """Holdout result plus how many walk-forward folds each library won on log loss."""
    wins = {"lightgbm": 0, "xgboost": 0, "tie": 0}
    for fold in folds:
        wins[compare(fold["lightgbm"], fold["xgboost"])["lowerLogLoss"]] += 1
    return {"holdout": holdout, "walkForwardLogLossWins": wins, "folds": len(folds),
            "promotedLibrary": "lightgbm", "libraryVersion": xgb.__version__,
            "note": "XGBoost is a comparison only, trained on the same splits; it is never saved, promoted or used for predictions. A lower score on one holdout is not evidence of a better trading model."}

"""Validation-only sigmoid calibration. No production accuracy or execution claims."""
import math
import numpy as np
from scipy.optimize import minimize
from scipy.special import expit

def logits(probability):
    p=np.asarray(probability,dtype=float)
    if not np.isfinite(p).all() or (p<0).any() or (p>1).any():raise ValueError("Invalid raw probabilities")
    p=np.clip(p,1e-6,1-1e-6)
    return np.log(p)-np.log1p(-p)

def fit_calibration(probability,labels):
    x=logits(probability);y=np.asarray(labels,dtype=float)
    if x.ndim!=1 or x.shape!=y.shape or len(x)<30 or set(y)!={0.,1.}:raise ValueError("Calibration requires 30+ observations and both classes")
    def objective(params):
        a,b=params;z=a*x+b
        return float(np.mean(np.logaddexp(0,z)-y*z)+.001*((a-1)**2+b*b))
    result=minimize(objective,[1.,0.],method="L-BFGS-B",bounds=[(0.,10.),(-10.,10.)])
    if not result.success or not np.isfinite(result.x).all():raise ValueError("Calibration fitting failed")
    return {"method":"REGULARIZED_SIGMOID","slope":float(result.x[0]),"intercept":float(result.x[1]),"rows":len(y)}

def apply_calibration(probability,calibration):
    if not isinstance(calibration,dict) or calibration.get("method")!="REGULARIZED_SIGMOID":raise ValueError("Invalid calibration method")
    a,b=calibration.get("slope"),calibration.get("intercept")
    if type(a) not in (float,int) or type(b) not in (float,int) or not math.isfinite(a) or not math.isfinite(b) or not 0<=a<=10 or not -10<=b<=10:raise ValueError("Invalid calibration parameters")
    return expit(a*logits(probability)+b)

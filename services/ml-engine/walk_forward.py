"""Expanding-window evaluation, research only. No random split or tuning on test folds."""
import numpy as np
import lightgbm as lgb
from research import prepare,metrics,FEATURES
from xgboost_compare import fit_predict

def logistic(train_x,train_y,test_x):
    mean=train_x.mean(axis=0);scale=train_x.std(axis=0)
    scale=np.where(scale>1e-12,scale,1.)
    x=np.column_stack([np.ones(len(train_x)),np.clip((train_x-mean)/scale,-10,10)])
    t=np.column_stack([np.ones(len(test_x)),np.clip((test_x-mean)/scale,-10,10)])
    w=np.zeros(x.shape[1])
    for _ in range(300):
        p=1/(1+np.exp(-np.clip(x@w,-35,35)))
        reg=.01*w;reg[0]=0
        w-=.1*(x.T@(p-train_y)/len(x)+reg)
    return 1/(1+np.exp(-np.clip(t@w,-35,35)))

def walk_forward(rows,cost_bps):
    x,y,net=prepare(rows,cost_bps)
    n=len(y);first=int(n*.55);edges=[first,first+(n-first)//3,first+2*(n-first)//3,n]
    folds=[]
    for start,end in zip(edges[:-1],edges[1:]):
        # Test folds are disjoint; training labels terminate before the next split.
        boundary=int(start*.8);tr=slice(0,boundary-2);va=slice(boundary,start-2);te=slice(start,end)
        if min(len(y[tr]),len(y[va]),len(y[te]))<30 or len(set(y[tr]))<2 or len(set(y[va]))<2 or len(set(y[te]))<2:
            raise ValueError("Insufficient class coverage in walk-forward fold")
        params={"objective":"binary","metric":"binary_logloss","verbosity":-1,"num_threads":2,"seed":42,"deterministic":True,"force_col_wise":True,"num_leaves":15,"learning_rate":.05,"min_data_in_leaf":20}
        train=lgb.Dataset(x[tr],label=y[tr],feature_name=FEATURES)
        val=lgb.Dataset(x[va],label=y[va],reference=train)
        model=lgb.train(params,train,num_boost_round=150,valid_sets=[val],callbacks=[lgb.early_stopping(15,verbose=False)])
        p=model.predict(x[te],num_iteration=model.best_iteration,num_threads=2)
        folds.append({"trainRows":len(y[tr]),"validationRows":len(y[va]),"testRows":len(y[te]),"trainEndTimestamp":rows[20+boundary-3+2]["timestamp"],"validationLabelEndTimestamp":rows[20+start-3+2]["timestamp"],"testStartTimestamp":rows[20+start]["timestamp"],"testEndTimestamp":rows[20+end-1]["timestamp"],
                      "lightgbm":metrics(y[te],p,net[te]),"constant":metrics(y[te],np.full(len(y[te]),float(np.mean(y[tr]))),net[te]),"logistic":metrics(y[te],logistic(x[tr],y[tr],x[te]),net[te]),"xgboost":metrics(y[te],fit_predict(FEATURES,x[tr],y[tr],x[va],y[va],x[te])[0],net[te])})
    return {"folds":folds,"testRows":sum(f["testRows"] for f in folds),"scope":"WALK_FORWARD_RESEARCH","executionAllowed":False}

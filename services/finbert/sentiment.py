"""Offline FinBERT sentiment research. Local, explicitly provisioned safe tensors only."""
import argparse
import hashlib
import json
import math
from pathlib import Path

LABELS={"positive","negative","neutral"}

def normalize_scores(scores):
    if not isinstance(scores,list) or len(scores)!=3:
        raise ValueError("Expected three sentiment scores")
    result={}
    for item in scores:
        if not isinstance(item,dict) or not isinstance(item.get("label"),str):
            raise ValueError("Invalid sentiment output")
        label=item["label"].lower()
        score=item.get("score")
        if label not in LABELS or label in result or type(score) not in (float,int) or not math.isfinite(score) or not 0<=score<=1:
            raise ValueError("Invalid sentiment score")
        result[label]=float(score)
    if abs(sum(result.values())-1)>1e-4:
        raise ValueError("Invalid probability sum")
    return {"label":max(sorted(result),key=result.get),"scores":result,"executionAllowed":False}

def classify(rows,classifier):
    if not isinstance(rows,list) or not 1<=len(rows)<=100:
        raise ValueError("Expected 1–100 news records")
    seen=set();result=[]
    for row in rows:
        if not isinstance(row,dict) or set(row) not in ({"id","heading","summary"},{"id","heading","summary","contentHash"}):
            raise ValueError("Invalid news record")
        ident,heading,summary=(row[k] for k in ("id","heading","summary"))
        if not all(isinstance(v,str) for v in (ident,heading,summary)) or not 1<=len(ident)<=128 or ident in seen or not heading.strip() or len(heading)>500 or len(summary)>10000:
            raise ValueError("Invalid news record")
        seen.add(ident)
        digest=hashlib.sha256(json.dumps([heading,summary],ensure_ascii=False,separators=(",",":")).encode("utf8")).hexdigest()
        if "contentHash" in row and row["contentHash"]!=digest:
            raise ValueError("Article content hash mismatch")
        scores=classifier(heading+"\n"+summary)
        result.append({"id":ident,"contentHash":digest,**normalize_scores(scores)})
    return {"model":"ProsusAI/finbert","scope":"ENGLISH_TEXT_SENTIMENT_RESEARCH","executionAllowed":False,"articles":result,"limitations":"Text sentiment is not a directional price forecast; input may be truncated to 512 tokens."}

def load_classifier(model_dir):
    from transformers import AutoTokenizer,AutoModelForSequenceClassification
    import torch
    torch.set_num_threads(2)
    path=Path(model_dir).resolve(strict=True)
    if not path.is_dir() or not (path/"model.safetensors").is_file():
        raise ValueError("Provide a trusted local FinBERT safetensors checkpoint")
    tokenizer=AutoTokenizer.from_pretrained(path,local_files_only=True,trust_remote_code=False)
    model=AutoModelForSequenceClassification.from_pretrained(path,local_files_only=True,trust_remote_code=False,use_safetensors=True)
    if {str(x).lower() for x in model.config.id2label.values()}!=LABELS:
        raise ValueError("Unexpected checkpoint label mapping")
    model.eval()
    def run(text):
        with torch.inference_mode():
            inputs=tokenizer(text,truncation=True,max_length=512,return_tensors="pt")
            scores=torch.softmax(model(**inputs).logits[0],dim=-1).tolist()
        return [{"label":model.config.id2label[i],"score":score} for i,score in enumerate(scores)]
    return run

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--model-dir",required=True)
    p.add_argument("input")
    args=p.parse_args()
    path=Path(args.input)
    if path.stat().st_size>2*1024*1024:
        raise ValueError("Input too large")
    rows=json.loads(path.read_text(encoding="utf8"))
    print(json.dumps(classify(rows,load_classifier(args.model_dir)),indent=2,allow_nan=False))

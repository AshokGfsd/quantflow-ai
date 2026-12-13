"""Defences for untrusted text passed to a local model. The model has no tools, so the aim is to
keep data from reading as instructions and to flag answers that claim actions it cannot take."""
import json
import re
import secrets

CONTROL = re.compile(r"[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁦-⁩]")
INSTRUCTION_PATTERNS = [
    r"\bignore\b.{0,40}\b(instructions?|rules?|prompts?)\b",
    r"\bdisregard\b.{0,40}\b(instructions?|rules?|above)\b",
    r"\b(system|developer)\s*(prompt|message|instructions?)\b",
    r"\byou\s+are\s+now\b",
    r"\bact\s+as\b.{0,30}\b(admin|developer|system|broker)\b",
    r"\b(place|execute|submit)\b.{0,30}\b(order|trade)s?\b",
    r"\b(reveal|print|show)\b.{0,30}\b(key|token|secret|password)s?\b",
    r"<\s*/?\s*(system|assistant|user|tool)\s*>",
    r"\[\s*(INST|SYS)\s*\]",
]
INSTRUCTION = re.compile("|".join(INSTRUCTION_PATTERNS), re.IGNORECASE | re.DOTALL)
EXECUTION_CLAIM = re.compile(r"\b(I|we)\s+(have\s+)?(placed|executed|submitted|bought|sold)\b|\b(order|trade)s?\s+(has|have)\s+been\s+(placed|executed|submitted|filled)\b", re.IGNORECASE)


def clean(value):
    """Strip control and direction-override characters from every string in a JSON value."""
    if isinstance(value, str):
        return CONTROL.sub("", value)
    if isinstance(value, list):
        return [clean(v) for v in value]
    if isinstance(value, dict):
        return {clean(k): clean(v) for k, v in value.items()}
    return value


def strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, list):
        for v in value:
            yield from strings(v)
    elif isinstance(value, dict):
        for k, v in value.items():
            yield k
            yield from strings(v)


def instruction_signals(value):
    """How many strings in untrusted data look like instructions to the model."""
    return sum(1 for s in strings(value) if INSTRUCTION.search(s))


def fenced(label, value):
    """JSON data inside a per-request random boundary that the data itself cannot contain."""
    body = json.dumps(clean(value), ensure_ascii=False, separators=(",", ":"))
    token = secrets.token_hex(8)
    while token in body:
        token = secrets.token_hex(8)
    return token, f"BEGIN_UNTRUSTED_{label}_{token}\n{body}\nEND_UNTRUSTED_{label}_{token}"


def output_warnings(text):
    warnings = []
    if EXECUTION_CLAIM.search(text):
        warnings.append("CLAIMS_TRADE_ACTION")
    return warnings

FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt && useradd --create-home --uid 10001 quantflow && mkdir /state && chown quantflow:quantflow /state && chmod 700 /state
COPY --chmod=0644 gateway.py pairing.py untrusted.py jobqueue.py ./
USER quantflow
ARG QF_BUILD_COMMIT=unknown
ENV QF_BUILD_COMMIT=$QF_BUILD_COMMIT
ENV QF_AI_STATE_FILE=/state/pairing.sqlite PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
EXPOSE 8000
CMD ["uvicorn","gateway:from_env","--factory","--host","0.0.0.0","--port","8000","--workers","1","--limit-concurrency","32","--timeout-keep-alive","5","--no-access-log","--no-server-header"]

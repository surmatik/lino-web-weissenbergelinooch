FROM python:3.12-slim
RUN pip install --no-cache-dir ephem==4.2.1
COPY sky.py /sky.py
ENTRYPOINT ["python", "/sky.py", "/input/profile.json", "/output"]

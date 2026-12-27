FROM python:3.15-slim
RUN pip install --no-cache-dir ephem==4.2.1
COPY sky.py calendar_server.py /
ENTRYPOINT ["python", "/calendar_server.py"]

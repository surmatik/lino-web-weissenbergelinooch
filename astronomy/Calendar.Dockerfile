FROM weissenberge-sky:1
COPY sky.py /sky.py
COPY calendar_server.py /calendar_server.py
ENTRYPOINT ["python", "/calendar_server.py"]

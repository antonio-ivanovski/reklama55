# Google's Docker Official Image mirror avoids Docker Hub auth failures and shared-IP
# pull limits on ECR Public in CI.
FROM mirror.gcr.io/library/python:3.12-alpine

WORKDIR /app
COPY server.py /app/server.py

ENV PYTHONUNBUFFERED=1 \
    PORT=8080

EXPOSE 8080
CMD ["python3", "/app/server.py"]

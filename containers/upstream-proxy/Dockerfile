# Docker Official Image mirror on ECR Public avoids Docker Hub auth failures in CI.
FROM public.ecr.aws/docker/library/python:3.12-alpine

WORKDIR /app
COPY server.py /app/server.py

ENV PYTHONUNBUFFERED=1 \
    PORT=8080

EXPOSE 8080
CMD ["python3", "/app/server.py"]

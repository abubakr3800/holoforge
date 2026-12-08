# Blender converter for Railway. Root Directory of the service = workers/blender-convert.
FROM python:3.12-slim-bookworm

# Blender 4.5 LTS (supported until July 2027 according to blender.org). The tarball address follows the pattern of download.blender.org;
# if the build says 404, open https://www.blender.org/download/lts/4-5/ and put the newest 4.5.x here. Use --build-arg or the Railway variable.
ARG BLENDER_VERSION=4.5.11
ARG BLENDER_URL=https://download.blender.org/release/Blender4.5/blender-${BLENDER_VERSION}-linux-x64.tar.xz

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl xz-utils libx11-6 libxext6 libxi6 libxxf86vm1 libxfixes3 libxrender1 libxkbcommon0 libsm6 libgl1 libegl1 \
    && rm -rf /var/lib/apt/lists/*
RUN curl -fL "$BLENDER_URL" -o /tmp/blender.tar.xz \
    && mkdir /opt/blender && tar -xJf /tmp/blender.tar.xz -C /opt/blender --strip-components=1 \
    && rm /tmp/blender.tar.xz && ln -s /opt/blender/blender /usr/local/bin/blender
# Fails the build now (not the first customer) if a system library is missing.
RUN blender -b --factory-startup --python-expr "import bpy; print('BLENDER', bpy.app.version_string)"

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py convert_endpoint.py blender_glb_to_fbx.py ./
RUN useradd -m app && chown -R app /app
USER app
ENV BLENDER_BIN=/usr/local/bin/blender
# One worker (Blender is heavy); threads so a second request is answered "busy" instead of waiting.
CMD ["sh", "-c", "gunicorn -b 0.0.0.0:${PORT:-8080} --workers 1 --threads 4 --timeout 300 app:app"]

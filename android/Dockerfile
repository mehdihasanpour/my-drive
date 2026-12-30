# Android build tools from Debian's official packages.
FROM debian:bullseye-slim
# The bullseye security mirror no longer serves files, so only the main archive is used.
RUN sed -i '/security/d' /etc/apt/sources.list && apt-get update && apt-get install -y --no-install-recommends \
    openjdk-17-jdk-headless aapt apksigner zipalign dalvik-exchange android-framework-res zip

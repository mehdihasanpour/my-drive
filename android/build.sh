#!/bin/sh
# Makes dist/ganje.apk. Needs Docker. Usage: android/build.sh
set -eu
cd "$(dirname "$0")"
jar=.cache/android.jar
url=https://repo1.maven.org/maven2/org/robolectric/android-all/14-robolectric-10818077/android-all-14-robolectric-10818077.jar
if [ ! -f $jar ]; then
  mkdir -p .cache
  curl -fL "$url" -o $jar.part
  echo "$(curl -fsSL "$url.sha1")  $jar.part" | shasum -c -
  mv $jar.part $jar
fi
mkdir -p keystore
docker build -q -t ganje-android . >/dev/null
docker run --rm -e VERSION_CODE="$(date +%y%j%H)" -v "$(cd .. && pwd)":/work ganje-android sh /work/android/inside-docker.sh

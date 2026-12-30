#!/bin/sh
# Builds ganje.apk. Runs inside the container, with the project at /work.
set -eu
cd /work/android
out=/tmp/build
mkdir -p $out/classes $out/assets/web ../dist

cp ../app/*.html ../app/*.js ../app/*.css ../app/*.png ../app/*.webmanifest ../app/*.ttf ../app/*.txt $out/assets/web/
aapt2 compile --dir res -o $out/res.zip
aapt2 link -o $out/app.apk --manifest AndroidManifest.xml -I /usr/share/android-framework-res/framework-res.apk \
  --min-sdk-version 29 --target-sdk-version 34 --version-code "${VERSION_CODE:-1}" --version-name "1.${VERSION_CODE:-1}" \
  -A $out/assets $out/res.zip

javac -source 8 -target 8 -encoding utf-8 -Xlint:-options -cp .cache/android.jar -d $out/classes java/com/ganje/app/*.java
dalvik-exchange --dex --min-sdk-version=26 --output=$out/classes.dex $out/classes
(cd $out && zip -q app.apk classes.dex)
zipalign -f 4 $out/app.apk $out/aligned.apk

# The same key must sign every update, so it is created once and kept.
if [ ! -f keystore/ganje.jks ]; then
  head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' > keystore/password.txt
  keytool -genkeypair -keystore keystore/ganje.jks -alias ganje -keyalg RSA -keysize 3072 -validity 10000 \
    -dname CN=ganje -storepass:file keystore/password.txt -keypass:file keystore/password.txt
fi
apksigner sign --ks keystore/ganje.jks --ks-pass file:keystore/password.txt --out ../dist/ganje.apk $out/aligned.apk
rm -f ../dist/ganje.apk.idsig

apksigner verify --verbose --min-sdk-version 29 ../dist/ganje.apk | head -5
aapt dump badging ../dist/ganje.apk | grep -E "^(package|sdkVersion|targetSdk|uses-permission|launchable)"
aapt list ../dist/ganje.apk
aapt dump badging ../dist/ganje.apk | grep "^application-label:"

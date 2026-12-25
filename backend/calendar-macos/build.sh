#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p ../target
swiftc -parse-as-library -target "$(uname -m)-apple-macosx14.0" CalendarReader.swift \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker Info.plist \
  -o ../target/kanflow-calendar
codesign --force --sign - ../target/kanflow-calendar

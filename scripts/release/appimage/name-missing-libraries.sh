#! /usr/bin/env bash
# Sourced by the AppImage's AppRun before the app starts (build-linux in build-release-files.yml).
#
# The AppImage leaves some libraries to the computer: graphics drivers must match the host, and text
# shaping follows its fonts. Without one, the loader ends the app before its first line, so nothing in
# the app can say why, and somebody who opened it from an icon sees nothing at all. This asks the
# loader itself which files it cannot find, names them with the command that installs them, and ends
# with the loader's own code, 127. It runs before the GTK hook, whose variables would reach the dialog.

# WebKit opens this one while it runs, not through the loader, and ends the app without it.
ATLAS_OPENED_LATER=libGLESv2.so.2

atlas_missing_libraries() {
  LC_ALL=C LD_TRACE_LOADED_OBJECTS=1 LD_PRELOAD="$ATLAS_OPENED_LATER" "$1" 2>&1 | sed -n \
    -e 's/^[[:space:]]*\([^[:space:]]*\) => not found.*$/\1/p' \
    -e "s/^ERROR: ld.so: object '\([^']*\)' from LD_PRELOAD cannot be preloaded (cannot open.*\$/\1/p" | sort -u
}

atlas_debian_package() {
  case "$1" in
    libEGL.so.1) echo libegl1 ;;
    libGL.so.1) echo libgl1 ;;
    libGLESv2.so.2) echo libgles2 ;;
    libgbm.so.1) echo libgbm1 ;;
    libdrm.so.2) echo libdrm2 ;;
    libwayland-client.so.0) echo libwayland-client0 ;;
    libwayland-cursor.so.0) echo libwayland-cursor0 ;;
    libwayland-egl.so.1) echo libwayland-egl1 ;;
    libfribidi.so.0) echo libfribidi0 ;;
    libharfbuzz.so.0) echo libharfbuzz0b ;;
    libfontconfig.so.1) echo libfontconfig1 ;;
    libfreetype.so.6) echo libfreetype6 ;;
    libX11.so.6) echo libx11-6 ;;
    libX11-xcb.so.1) echo libx11-xcb1 ;;
    libxcb.so.1) echo libxcb1 ;;
    libexpat.so.1) echo libexpat1 ;;
    libgmp.so.10) echo libgmp10 ;;
    *) return 1 ;;
  esac
}

# The command that installs the files given, or nothing where it is not known for every one of them.
# An rpm system finds a package by the file it provides, so it needs no list.
atlas_install_command() {
  local family library package packages=""
  family="$(. "${ATLAS_OS_RELEASE:-/etc/os-release}" 2>/dev/null && echo " ${ID:-} ${ID_LIKE:-} ")"
  case "$family" in
    *" debian "* | *" ubuntu "*)
      for library in "$@"; do
        package="$(atlas_debian_package "$library")" || return 0
        packages="$packages $package"
      done
      echo "sudo apt install$packages" ;;
    *" fedora "* | *" rhel "* | *suse*)
      for library in "$@"; do packages="$packages '$library()(64bit)'"; done
      case "$family" in *suse*) echo "sudo zypper install$packages" ;; *) echo "sudo dnf install$packages" ;; esac ;;
  esac
}

# A terminal shows the text already; an icon leaves only a window, or else a notification.
atlas_show() {
  printf '%s\n' "$1" >&2
  [ -t 2 ] && return 0
  if command -v zenity >/dev/null 2>&1; then zenity --error --no-markup --title "Ontology Atlas" --text "$1" 2>/dev/null
  elif command -v kdialog >/dev/null 2>&1; then kdialog --title "Ontology Atlas" --error "$1" 2>/dev/null
  elif command -v xmessage >/dev/null 2>&1; then xmessage -center "$1" 2>/dev/null
  elif command -v notify-send >/dev/null 2>&1; then notify-send -u critical "Ontology Atlas" "$1" 2>/dev/null
  fi
  return 0
}

atlas_require_libraries() {
  local missing install text
  missing="$(atlas_missing_libraries "$1" || true)"
  [ -n "$missing" ] || return 0
  # shellcheck disable=SC2086 # one file name a line, and none holds a space
  install="$(atlas_install_command $missing || true)"
  text="Ontology Atlas cannot start. This computer is missing:
$missing
"
  if [ -n "$install" ]; then
    text="$text
Run this in a terminal, then open Ontology Atlas again:
$install"
  else
    text="$text
Install the packages that hold these files, then open Ontology Atlas again."
  fi
  atlas_show "$text"
  exit 127
}

atlas_require_libraries "$(dirname "$(readlink -f "$0")")/usr/bin/ontology-atlas"

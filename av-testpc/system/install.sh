#!/usr/bin/env bash
# ---- AV Testpc installeren op een Intel NUC met Debian 12 of 13 (minimaal, zonder bureaublad)
# Gebruik (als root, met internet; daarna werkt alles offline):
#   sudo ./system/install.sh
# Opnieuw uitvoeren = bijwerken naar de versie in deze map. Je instellingen en media blijven.
set -euo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"
APP=/opt/avtest
HOSTNAME_NEW="${AVTEST_HOSTNAME:-avtest}"
SSID="${AVTEST_SSID:-AV-TESTPC}"
PSK="${AVTEST_PSK:-avtest1234}"

[ "$(id -u)" = 0 ] || { echo "Voer uit als root (sudo)."; exit 1; }
say() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }

say "Pakketten installeren"
export DEBIAN_FRONTEND=noninteractive
echo "iperf3 iperf3/start_daemon boolean true" | debconf-set-selections
apt-get update
apt-get install -y --no-install-recommends \
  python3 python3-venv python3-pip rsync ca-certificates \
  mpv ffmpeg espeak-ng alsa-utils fonts-dejavu-core edid-decode \
  intel-media-va-driver i965-va-driver \
  network-manager wpasupplicant iw wireless-regdb avahi-daemon libnss-mdns \
  lldpd iperf3 arp-scan ethtool iproute2 iputils-ping traceroute dnsutils ieee-data \
  exfatprogs ntfs-3g openssh-server
# Firmware voor de Intel-wifi (8260) en de GPU; staat in 'non-free-firmware'.
apt-get install -y --no-install-recommends firmware-iwlwifi firmware-misc-nonfree firmware-intel-sound \
  || echo "LET OP: firmware niet gevonden. Voeg 'non-free-firmware' toe aan /etc/apt/sources.list en voer dit script opnieuw uit."

say "App kopiëren naar $APP"
mkdir -p "$APP"
rsync -a --delete --exclude '.dev' --exclude '__pycache__' "$SRC/backend" "$SRC/web" "$APP/"
python3 -m venv "$APP/venv"
"$APP/venv/bin/pip" install --upgrade pip -q
"$APP/venv/bin/pip" install -q -r "$APP/backend/requirements.txt"
mkdir -p /var/lib/avtest /var/cache/avtest /srv/avtest/media/video /srv/avtest/media/music /srv/avtest/media/images

say "Naam: $HOSTNAME_NEW.local"
hostnamectl set-hostname "$HOSTNAME_NEW"
grep -q "127.0.1.1" /etc/hosts && sed -i "s/^127\.0\.1\.1.*/127.0.1.1\t$HOSTNAME_NEW/" /etc/hosts || echo -e "127.0.1.1\t$HOSTNAME_NEW" >> /etc/hosts

say "Netwerk via NetworkManager"
# Debian zet de netwerkkaart standaard in /etc/network/interfaces; dan blijft NetworkManager eraf.
if [ -f /etc/network/interfaces ] && grep -qE '^(auto|allow-hotplug|iface) +[^l]' /etc/network/interfaces; then
  cp -n /etc/network/interfaces /etc/network/interfaces.voor-avtest
  printf 'auto lo\niface lo inet loopback\n' > /etc/network/interfaces
fi
mkdir -p /etc/NetworkManager/conf.d
printf '[ifupdown]\nmanaged=true\n' > /etc/NetworkManager/conf.d/10-avtest.conf
systemctl enable --now NetworkManager
sleep 3
LAN="$(nmcli -t -f DEVICE,TYPE device | awk -F: '$2=="ethernet"{print $1; exit}')"
WIFI="$(nmcli -t -f DEVICE,TYPE device | awk -F: '$2=="wifi"{print $1; exit}')"
if [ -n "$LAN" ]; then
  nmcli -t -f NAME con show | grep -qx avtest-lan || nmcli con add type ethernet ifname "$LAN" con-name avtest-lan
  nmcli con mod avtest-lan connection.autoconnect yes connection.autoconnect-retries 0 ipv4.method auto ipv4.may-fail yes ipv6.method auto
  # Geen DHCP (bv. een Dante-netwerk)? Dan valt de testpc terug op 169.254.x.x.
  nmcli con mod avtest-lan ipv4.link-local fallback 2>/dev/null || true
  # Andere automatische profielen voor dezelfde poort weghalen.
  nmcli -t -f NAME,DEVICE con show | awk -F: -v d="$LAN" '$2==d && $1!="avtest-lan"{print $1}' | while read -r c; do nmcli con delete "$c" || true; done
  nmcli con up avtest-lan || true
fi
if [ -n "$WIFI" ]; then
  nmcli -t -f NAME con show | grep -qx avtest-hotspot || nmcli con add type wifi ifname "$WIFI" con-name avtest-hotspot ssid "$SSID"
  nmcli con mod avtest-hotspot connection.autoconnect yes 802-11-wireless.mode ap 802-11-wireless.band bg 802-11-wireless.channel 6 \
    ipv4.method shared ipv4.addresses 10.42.0.1/24 ipv6.method disabled wifi-sec.key-mgmt wpa-psk wifi-sec.psk "$PSK"
  nmcli con up avtest-hotspot || echo "LET OP: hotspot start niet (wifi-firmware?)."
else
  echo "LET OP: geen wifi-kaart gevonden, geen hotspot."
fi

say "LLDP en CDP (welke switch en poort)"
echo 'DAEMON_ARGS="-c"' > /etc/default/lldpd
systemctl enable --now lldpd avahi-daemon iperf3 ssh || true
systemctl restart lldpd

say "USB-sticks automatisch aankoppelen"
install -m 644 "$SRC/system/99-avtest-usb.rules" /etc/udev/rules.d/99-avtest-usb.rules
udevadm control --reload

say "Rustig opstarten zonder tekst op het scherm"
if [ -f /etc/default/grub ]; then
  sed -i 's/^GRUB_TIMEOUT=.*/GRUB_TIMEOUT=1/' /etc/default/grub
  sed -i 's/^GRUB_CMDLINE_LINUX_DEFAULT=.*/GRUB_CMDLINE_LINUX_DEFAULT="quiet loglevel=3 vt.global_cursor_default=0 consoleblank=0"/' /etc/default/grub
  update-grub || true
fi
# Logboek van het systeem klein houden (kleine SSD, lange tijd in de rack).
mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]\nSystemMaxUse=100M\n' > /etc/systemd/journald.conf.d/avtest.conf

say "Dienst starten"
install -m 644 "$SRC/system/systemd/avtest.service" /etc/systemd/system/avtest.service
systemctl daemon-reload
systemctl enable avtest
systemctl restart avtest

say "Testvideo's maken (enkele minuten)"
(cd "$APP/backend" && "$APP/venv/bin/python" -m avtest.assets) || echo "Testvideo's later maken via Systeem in het dashboard."

IP="$(nmcli -g IP4.ADDRESS device show "${LAN:-x}" 2>/dev/null | head -1 | cut -d/ -f1 || true)"
say "Klaar"
echo "  Dashboard:  http://$HOSTNAME_NEW.local   ${IP:+of http://$IP}"
echo "  Hotspot:    $SSID  (wachtwoord: $PSK)  →  http://10.42.0.1"
echo "  Het scherm van de NUC toont deze gegevens ook, met QR-codes."

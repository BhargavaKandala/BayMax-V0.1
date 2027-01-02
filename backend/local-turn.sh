#!/bin/sh
# Isolated test helper. Never enable loopback peers on a production relay.
set -eu
umask 077
testdir=$(mktemp -d /tmp/baymax-local-turn-XXXXXX)
cd "$testdir"
read -r key
test "${#key}" -eq 64
cat >turn.conf <<EOF
listening-ip=127.0.0.1
relay-ip=127.0.0.1
listening-port=34790
min-port=49080
max-port=49100
realm=localhost
no-cli
no-tls
no-dtls
no-udp
no-tcp-relay
no-multicast-peers
allow-loopback-peers
denied-peer-ip=0.0.0.0-255.255.255.255
allowed-peer-ip=127.0.0.1
use-auth-secret
static-auth-secret=$key
total-quota=10
pidfile=$testdir/server.pid
log-file=stdout
EOF
unset key
if [ "$(id -u)" = 0 ]; then
    chown nobody:nogroup "$testdir" turn.conf
    set -- setpriv --reuid=nobody --regid=nogroup --clear-groups --no-new-privs
else
    set --
fi
if [ -n "${MS_COTURN_ROOT:-}" ]; then
    PATH="$MS_COTURN_ROOT/usr/bin:$PATH"
    export LD_LIBRARY_PATH="$MS_COTURN_ROOT/usr/lib/x86_64-linux-gnu"
fi
"$@" timeout 350 turnserver -c "$testdir/turn.conf" > turn.log 2>&1 &
process=$!
sleep 1
if ! kill -0 "$process" 2>/dev/null; then
    echo "Local coturn failed to start. Verify binary and loopback port."
    rm -f -- turn.conf server.pid turn.log
    exit 1
fi
trap 'kill "$process" 2>/dev/null || true; wait "$process" 2>/dev/null || true; rm -f -- turn.conf server.pid turn.log; cd /; rmdir "$testdir" || true' EXIT
# stdin stays open while the isolated browser test is running.
read -r done || true

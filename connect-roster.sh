#!/usr/bin/env bash
# Advanced, optional: connects Check-in to a roster database, which adds the
# "Import active members from roster database" button to the Roster page.
# Check-in works fully without this.
#
#   ./connect-roster.sh         ask for the address and token, test them, save them
#   ./connect-roster.sh --off   remove them, which hides the button again
#
# The README says what the address has to return. Start the app first.
# On Windows, run this from Git Bash or WSL.
set -euo pipefail
cd "$(dirname "$0")"
umask 077

FILE=roster.env
die() { printf '\nError: %s\nNothing was changed.\n' "$*" >&2; exit 1; }
# Replaces any saved settings with the lines given, and keeps everything else.
save() {
  { grep -vE '^ROSTER_(URL|TOKEN)=' "$FILE" 2>/dev/null || true; [ $# -eq 0 ] || printf '%s\n' "$@"; } > "$FILE.tmp"
  mv "$FILE.tmp" "$FILE"
}
restart() { echo "To finish, run ./start.sh (or start.bat) again, with the same --port if you use one."; }

case "${1:-}" in
  "") ;;
  --off) grep -q '^ROSTER_' "$FILE" 2>/dev/null || { echo "No roster database is connected."; exit 0; }
    save; echo "The roster database is disconnected. Members already imported stay."; restart; exit 0 ;;
  -h|--help) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) die "Unknown option: $1 (try --help)" ;;
esac

DOCKER=docker; docker info >/dev/null 2>&1 || DOCKER="sudo docker"
$DOCKER exec scanner true >/dev/null 2>&1 || die "The app isn't running. Run ./start.sh first."

echo "This connects Check-in to an address that lists your active members."
read -rp "Address (e.g. http://roster.internal:8090/members): " url
[[ "$url" =~ ^https?://[A-Za-z0-9._~:/?\&=%@+,-]+$ ]] || die "That isn't a usable http:// or https:// address."
if [[ "$url" =~ ^https?://(localhost|127\.) ]]; then
  die "Inside Docker, localhost means the app itself. For something on this computer, try host.docker.internal."
fi
read -rsp "Token (hidden as you type): " token; echo
[[ "$token" =~ ^[A-Za-z0-9._~+/=-]+$ ]] || die "The token is empty or has unexpected characters."

# Tried from inside the app's container, because that's where it has to work.
# The token goes in on standard input, so it never shows in the process list.
echo "Testing..."
result=$(printf '%s\n%s\n' "$url" "$token" | $DOCKER exec -i scanner node -e '
  const [url, token] = require("fs").readFileSync(0, "utf8").split("\n");
  fetch(url, { headers: { Authorization: "Bearer " + token }, redirect: "error", signal: AbortSignal.timeout(8000) })
    .then(async (r) => {
      if (!r.ok) return console.log(r.status === 401 || r.status === 403 ? "It refused the token." : "It answered with error " + r.status + ".");
      const body = await r.json().catch(() => null);
      const rows = body && body.members;
      const good = Array.isArray(rows) && rows.every((m) => m && typeof m.name === "string" && (m.id == null || typeof m.id === "string"));
      console.log(good ? "OK " + rows.length : "It answered, but not with a member list in the format the README describes.");
    }, () => console.log("The app could not reach it."));
') || die "Couldn't run the test inside the app."
[[ "$result" == "OK "* ]] || die "$result"

save "ROSTER_URL=$url" "ROSTER_TOKEN=$token"
echo "It works: ${result#OK } active members. The settings are saved in $FILE. Keep that file private."
restart

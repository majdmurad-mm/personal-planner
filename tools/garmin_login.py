"""Planner V2.8: log in to Garmin once, on your own computer, and keep only the session tokens.

Run:  python tools/garmin_login.py
It asks for your Garmin email, password and (if Garmin wants it) the 2FA code in this terminal. The password is
used for this one login and is never written anywhere. What is saved is Garmin's session token file
(~/.garminconnect/garmin_tokens.json, readable only by you). The nightly sync uses and refreshes those tokens, so it
never needs your password or a 2FA code. When the tokens expire, the planner's failure notice tells you to run this
again.

Nothing secret is printed: not the email, not the password, not the tokens.
"""
import getpass
import logging
import os
import sys
from pathlib import Path

logging.disable(logging.CRITICAL)   # the library's debug lines must never reach the terminal

try:
    from garminconnect import Garmin, GarminConnectAuthenticationError
except ImportError:
    print("Install the pinned library first:  python -m pip install -r tools/garmin/requirements.txt")
    sys.exit(1)

TOKEN_DIR = Path(os.path.expanduser("~/.garminconnect"))
TOKEN_FILE = TOKEN_DIR / "garmin_tokens.json"
REPO = "majdmurad-mm/personal-planner"
SECRETS_PAGE = "https://github.com/" + REPO + "/settings/secrets/actions"


def secret_command(windows=None) -> str:
    """The command that hands the token file to GitHub. PowerShell has no '<' redirect, so Windows gets a pipe."""
    if windows is None:
        windows = os.name == "nt"
    if windows:
        return 'Get-Content "$HOME\\.garminconnect\\garmin_tokens.json" -Raw | gh secret set GARMIN_TOKENS --repo ' + REPO
    return 'gh secret set GARMIN_TOKENS --repo ' + REPO + ' < "' + str(TOKEN_FILE) + '"'


def main() -> int:
    print("Garmin login for the planner's nightly sync.")
    print("Your password is used for this login only and is not saved.\n")
    email = input("Garmin email: ").strip()
    password = getpass.getpass("Garmin password (hidden): ")
    if not email or not password:
        print("Email and password are both needed.")
        return 1
    client = Garmin(email=email, password=password, prompt_mfa=lambda: input("2FA code from Garmin: ").strip())
    try:
        client.login()
    except GarminConnectAuthenticationError:
        print("Garmin did not accept the login. Check the email, password and 2FA code, then run this again.")
        return 1
    except Exception as e:   # no details: they can contain account data
        print("The login did not finish (" + type(e).__name__ + "). Try again in a few minutes.")
        return 1
    finally:
        password = None   # noqa: F841  (drop the reference as soon as possible)
    client.client.dump(str(TOKEN_DIR))
    print("\nLogged in. The session tokens are saved in " + str(TOKEN_FILE) + " (only your user can read it).")
    print("\nNext, give them to the sync job as a GitHub secret. In this terminal run:\n")
    print("    " + secret_command() + "\n")
    print("(gh reads the file directly, so the tokens never appear on screen.)")
    print("If you have not yet added the planner's sync key, make one in the planner under Settings > Health")
    print("(Garmin sync > Make sync key) and paste it as PLANNER_SYNC_KEY on " + SECRETS_PAGE)
    print("Then start a test run:  gh workflow run garmin-sync.yml --repo " + REPO)
    return 0


if __name__ == "__main__":
    sys.exit(main())

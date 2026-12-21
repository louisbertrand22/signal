"""Decide whether GitHub Actions must collect, or stand by for the main collector."""
import os
import sys

import database


def main():
    url = os.environ.get("SUPABASE_DB_URL", "").strip()
    if not url:
        sys.exit("::error::Configurer le secret SUPABASE_DB_URL pour publier sans redéploiement.")
    # Only scheduled runs stand by. A push or a manual run is an explicit request.
    collect = os.environ.get("GITHUB_EVENT_NAME") != "schedule" or database.needs_collection(url)
    print("Collecte à lancer." if collect else "Collecte récente déjà réussie, GitHub reste en secours.")
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
        output.write(f"collect={str(collect).lower()}\n")


if __name__ == "__main__":
    main()

"""Backend-only PostgreSQL connection for Signal's scheduled collector."""
import re
from pathlib import Path
from urllib.parse import unquote, urlsplit

import psycopg

MIGRATIONS = Path(__file__).parent / "supabase" / "migrations"


def connection_parameters(url):
    # Split credentials before parsing the host. A literal #, / or @ can be part of the password.
    match = re.fullmatch(r"(postgres(?:ql)?://)([^:/@]+):(.*)@([^@]+)", url)
    if not match:
        return url, {}
    scheme, username, password, address = match.groups()
    try:
        password = unquote(password, errors="strict")
    except UnicodeDecodeError:
        # A literal percent followed by two hex digits is not always an encoded byte.
        pass
    return scheme + address, {"user": unquote(username), "password": password}


def connect(url):
    address, credentials = connection_parameters(url)
    endpoint = urlsplit(address)
    if endpoint.scheme not in ("postgres", "postgresql") or not endpoint.hostname:
        raise ValueError("SUPABASE_DB_URL doit être une URL PostgreSQL")
    local = endpoint.hostname in {"localhost", "127.0.0.1", "::1"}
    try:
        return psycopg.connect(address, **credentials, connect_timeout=15,
                               sslmode="disable" if local else "require", prepare_threshold=None)
    except (psycopg.Error, ValueError) as error:
        # Never echo the connection string in public CI logs.
        reason = "Connexion PostgreSQL impossible. Vérifier SUPABASE_DB_URL et le Session pooler."
        if "password authentication failed" in str(error).lower():
            reason = "Mot de passe PostgreSQL refusé. Vérifier son encodage dans SUPABASE_DB_URL."
        raise psycopg.OperationalError(reason) from None


def initialize(conn):
    # Serialize first runs. Only bootstrap a fresh project or recognize the existing schema.
    conn.execute("select pg_advisory_xact_lock(719432018)")
    if conn.execute("select to_regclass('public.signal_bootstrap') is not null").fetchone()[0]:
        return
    exists = conn.execute("select to_regclass('public.signal_feed') is not null").fetchone()[0]
    if not exists:
        for name in ("20261216000100_signal.sql", "20261216000200_sources.sql"):
            conn.execute((MIGRATIONS / name).read_text(encoding="utf-8"))
    conn.execute("select id, publisher, url, pending from public.signal_feed limit 0")
    conn.execute("""
        create table if not exists public.signal_bootstrap (
          version int primary key,
          completed_at timestamptz not null default now()
        )
    """)
    conn.execute("alter table public.signal_bootstrap enable row level security")
    conn.execute("revoke all on public.signal_bootstrap from public, anon, authenticated")


def insert_cards(conn, cards, model=None):
    total = 0
    for card in cards:
        conn.execute("insert into public.sources (publisher) values (%s) on conflict do nothing",
                     (card["publisher"],))
        added = conn.execute("""
            insert into public.articles (id, publisher, url, topic, published_on, published_at)
            values (%(id)s, %(publisher)s, %(url)s, %(topic)s, %(date)s, %(published_at)s)
            on conflict do nothing returning id
        """, {"published_at": None, **card}).fetchone()
        if not added:
            continue
        conn.execute("""
            insert into public.ai_analysis
              (article_id, title, summary, impact_ceo, impact_dsi, generated, reviewed, model,
               meaning, impact_board, ai_checked, source_title)
            values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """, (card["id"], card["title"], card["summary"], card["CEO"], card["DSI"],
              card.get("generated", False), card.get("reviewed", False), model,
              card.get("meaning"), card.get("board"), card.get("ai_checked", False), card.get("source_title")))
        total += 1
    return total


def prepare_collection(url, cards, feeds, preview, since):
    with connect(url) as conn:
        if not preview:
            initialize(conn)
            if conn.execute("""
                insert into public.signal_bootstrap (version) values (2)
                on conflict do nothing returning version
            """).fetchone():
                conn.execute((MIGRATIONS / "20261216000300_live_feed.sql").read_text(encoding="utf-8"))
                # Complete the legacy cards once, preserving any editorial changes in the database.
                for card in cards:
                    if card.get("published_at"):
                        conn.execute("""
                            update public.articles set published_at = %(published_at)s
                            where id = %(id)s and url = %(url)s and published_on = %(date)s
                              and published_at is null
                        """, card)
                    if card.get("meaning") and card.get("board"):
                        conn.execute("""
                            update public.ai_analysis
                            set meaning = coalesce(meaning, %(meaning)s),
                                impact_board = coalesce(impact_board, %(board)s)
                            where article_id = %(id)s and title = %(title)s and summary = %(summary)s
                              and (meaning is null or impact_board is null)
                        """, card)
            if conn.execute("""
                insert into public.signal_bootstrap (version) values (3)
                on conflict do nothing returning version
            """).fetchone():
                conn.execute((MIGRATIONS / "20261216000400_article_duplicates.sql").read_text(encoding="utf-8"))
            if conn.execute("""
                insert into public.signal_bootstrap (version) values (4)
                on conflict do nothing returning version
            """).fetchone():
                conn.execute((MIGRATIONS / "20261217000100_source_cards.sql").read_text(encoding="utf-8"))
            first_run = conn.execute("""
                insert into public.signal_bootstrap (version) values (1)
                on conflict do nothing returning version
            """).fetchone()
            if first_run:
                print("Cartes locales importées :", insert_cards(conn, cards))
        active = dict(conn.execute("select publisher, feed_url from public.sources where enabled").fetchall())
        known = {row[0] for row in conn.execute("select rtrim(url, '/') from public.articles")}
        if conn.execute("select to_regclass('public.article_duplicates') is not null").fetchone()[0]:
            known.update(row[0] for row in conn.execute(
                "select source_url from public.article_duplicates"))
        recent = []
        missing_titles = set()
        if not preview:
            missing_titles = {row[0] for row in conn.execute("""
                select rtrim(url, '/') from public.signal_feed where pending and source_title is null
            """)}
            recent = [dict(id=id_, publisher=publisher, date=day.isoformat(), title=title, summary=summary)
                      for id_, publisher, day, title, summary in conn.execute("""
                          select id, publisher, date, title, coalesce(summary, '')
                          from public.signal_feed
                          where date >= %s::date and (not pending or source_title is not null)
                          order by date desc, id
                      """, (since,))]
    # Retain the publisher/domain allowlist and parser associated with each feed.
    sources = [source for source in feeds if active.get(source[0]) == source[2]]
    for publisher in active.keys() - {source[0] for source in sources}:
        print("Source sans connecteur compatible :", publisher)
    return sources, known, recent, missing_titles


def backfill_source_titles(url, titles):
    with connect(url) as conn, conn.cursor() as cursor:
        cursor.executemany("""
            update public.ai_analysis ai set source_title = %s
            from public.articles a
            where ai.article_id = a.id and rtrim(a.url, '/') = %s
              and ai.generated and not ai.reviewed and not ai.ai_checked and ai.source_title is null
        """, [(title, link) for link, title in titles.items()])


def publish(url, cards, duplicates):
    with connect(url) as conn:
        count = insert_cards(conn, cards, model="Qwen3-1.7B-Q8_0")
        if duplicates:
            with conn.cursor() as cursor:
                cursor.executemany("""
                    insert into public.article_duplicates (source_url, article_id)
                    select %s, id from public.articles where id = %s
                    on conflict (source_url) do nothing
                """, duplicates)
    print("Nouvelles cartes enregistrées dans Supabase :", count)

"""Backend-only PostgreSQL connection for Signal's scheduled collector."""
import re
from pathlib import Path
from urllib.parse import unquote, urlsplit

import psycopg
from psycopg.types.json import Jsonb

import briefing
import watch

MIGRATIONS = Path(__file__).parent / "supabase" / "migrations"
# The main collector succeeds every two hours. Leave it one more hour to retry before taking over.
RELAY_AFTER = "3 hours"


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
               meaning, impact_board, ai_checked, source_title, brief, image_url, coverage, importance)
            values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """, (card["id"], card["title"], card["summary"], card["CEO"], card["DSI"],
              card.get("generated", False), card.get("reviewed", False), model,
              card.get("meaning"), card.get("board"), card.get("ai_checked", False), card.get("source_title"),
              Jsonb(card["brief"]) if card.get("brief") else None, card.get("image_url"),
              Jsonb(card["coverage"]) if card.get("coverage") else None, card.get("importance", 0)))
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
            if conn.execute("""
                insert into public.signal_bootstrap (version) values (5)
                on conflict do nothing returning version
            """).fetchone():
                conn.execute((MIGRATIONS / "20261217000200_briefs.sql").read_text(encoding="utf-8"))
            if conn.execute("""
                insert into public.signal_bootstrap (version) values (6)
                on conflict do nothing returning version
            """).fetchone():
                with conn.cursor() as cursor:
                    cursor.executemany("""
                        update public.ai_analysis s set brief = s.brief || %s
                        from public.articles a where a.id = s.article_id and s.article_id = %s
                          and a.url = %s and s.brief->>'origin' = 'archive' and not (s.brief ? 'titre')
                    """, [(Jsonb({"titre": row["brief"]["titre"]}), row["id"], row["url"])
                          for row in cards + briefing.archives() if (row.get("brief") or {}).get("titre")])
            if conn.execute("""
                insert into public.signal_bootstrap (version) values (7)
                on conflict do nothing returning version
            """).fetchone():
                conn.execute((MIGRATIONS / "20261217000300_like_counts.sql").read_text(encoding="utf-8"))
            if conn.execute("""
                insert into public.signal_bootstrap (version) values (8)
                on conflict do nothing returning version
            """).fetchone():
                conn.execute((MIGRATIONS / "20261219000100_reports.sql").read_text(encoding="utf-8"))
            if conn.execute("""
                insert into public.signal_bootstrap (version) values (9)
                on conflict do nothing returning version
            """).fetchone():
                conn.execute((MIGRATIONS / "20261219000200_suggestions.sql").read_text(encoding="utf-8"))
            if conn.execute("""
                insert into public.signal_bootstrap (version) values (10)
                on conflict do nothing returning version
            """).fetchone():
                conn.execute((MIGRATIONS / "20261221000100_runs.sql").read_text(encoding="utf-8"))
            # Reconcile late arrivals and editorial corrections in one statement. Never
            # replace an existing archive entry or a human review with generated prose.
            archive = briefing.archives()
            editions = [dict(id=row["id"], url=row["url"], brief=row["brief"], image_url=row.get("image_url"))
                        for row in cards + archive if (row.get("brief") or {}).get("origin") == "archive"]
            conn.execute("""
                update public.ai_analysis s
                set brief = e.brief, image_url = coalesce(s.image_url, e.image_url)
                from public.articles a join jsonb_to_recordset(%s)
                    as e(id text, url text, brief jsonb, image_url text)
                    on a.id = e.id and a.url = e.url
                where s.article_id = a.id and (s.brief is null or
                  (s.generated and not s.reviewed and s.brief->>'origin' in ('source', 'ai')))
            """, (Jsonb(editions),))
            # Complete missing sections and links without overwriting existing archive text.
            conn.execute("""
                update public.ai_analysis s
                set brief = e.brief || jsonb_strip_nulls(s.brief) || jsonb_build_object(
                    'references', coalesce(e.brief->'references', '{}'::jsonb) || coalesce(s.brief->'references', '{}'::jsonb))
                from public.articles a join jsonb_to_recordset(%s) as e(id text, url text, brief jsonb)
                    on a.id = e.id and a.url = e.url
                where s.article_id = a.id and s.brief->>'origin' = 'archive'
                  and s.brief->>'faits' = e.brief->>'faits'
                  and exists (
                    select from jsonb_each_text(e.brief) f
                    where f.key not in ('references', 'origin') and f.value is not null
                      and s.brief->>f.key is null
                  )
            """, (Jsonb(editions),))
            # Enrol newly configured feeds once. Never re-enable a disabled source.
            with conn.cursor() as cursor:
                cursor.executemany("""
                    insert into public.sources(publisher, feed_url, enabled) values (%s, %s, true)
                    on conflict do nothing
                """, [(name, source) for name, _, source, _ in feeds])
            first_run = conn.execute("""
                insert into public.signal_bootstrap (version) values (1)
                on conflict do nothing returning version
            """).fetchone()
            if first_run:
                print("Cartes locales importées :", insert_cards(conn, cards))
            linked = [(row["id"], ref) for row in archive for ref in row.get("related", [])]
            add_references(conn, linked)
            remember_duplicates(conn, [(ref["url"].rstrip("/"), article_id) for article_id, ref in linked])
            backfill_coverage(conn)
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
                          select id, publisher, date, coalesce(source_title, title), coalesce(summary, '')
                          from public.signal_feed
                          where date >= %s::date and grouped_into is null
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


def backfill_coverage(conn):
    # Keep every saved ID and permalink when merging pre-existing coverage.
    groups = [
        ["b56d6877563cbbc3d76b", "6aa745407325e8c679d1", "65243fa546e0dd39e442"],
        ["db0dc8bb8f4891559202", "37b5fc12c111a42cd9c1"],
        ["6cb439645477d8e78a43", "dd696fedf8d0b9c2bd26"],
        ["858d9cb0c7851352832f", "3c21eefd68205009f49c", "c2b4a23540776c4389eb"],
    ]
    # A previous cycle can have published a link just before it was identified
    # as a secondary source. Resolve those collisions without deleting a card.
    groups.extend([parent, child] for parent, child in conn.execute("""
        select d.article_id, a.id from public.article_duplicates d
        join public.articles a on rtrim(a.url, '/') = d.source_url
        join public.ai_analysis s on s.article_id = a.id
        join public.ai_analysis p on p.article_id = d.article_id
        where s.grouped_into is null and p.grouped_into is null and a.id <> d.article_id
    """))
    for ids in groups:
        rows = conn.execute("""
            select id,publisher,url,date,published_at,title,coverage from public.signal_feed where id = any(%s)
        """, (ids,)).fetchall()
        if len(rows) < 2 or not any(row[0] == ids[0] for row in rows):
            continue
        refs = {}
        checks = set()
        for _, name, url, day, stamp, title, coverage in sorted(rows, key=lambda row: ids.index(row[0])):
            ref = watch.reference(dict(publisher=name, url=url, title=title, date=day.isoformat(),
                                       published_at=stamp.isoformat() if stamp else None))
            refs.setdefault(url, ref)
            if coverage:
                refs.update((row["url"], row) for row in coverage["sources"])
                checks.update(coverage.get("checks", []))
        combined = Jsonb(dict(sources=list(refs.values()), checks=sorted(checks)))
        conn.execute("""
            update public.ai_analysis set coverage = %s,
              grouped_into = case when article_id <> %s then %s end
            where article_id = any(%s) and (coverage is distinct from %s
              or (article_id <> %s and grouped_into is null))
        """, (combined, ids[0], ids[0], ids, combined, ids[0]))


def report_watch(url, reports):
    with connect(url) as conn, conn.cursor() as cursor:
        cursor.executemany("""
            insert into public.signal_watch (publisher, report) values (%s, %s)
            on conflict(publisher) do update set report=excluded.report, checked_at=now()
        """, [(r["publisher"], Jsonb(r)) for r in reports])


def add_references(conn, additions):
    for article_id, ref in additions:
        row = conn.execute("""
            select publisher,url,date,published_at,title,coverage from public.signal_feed where id = %s
        """, (article_id,)).fetchone()
        if not row:
            continue
        name, url, day, stamp, title, coverage = row
        primary = watch.reference(dict(publisher=name, url=url, date=day.isoformat(), title=title,
                                       published_at=stamp.isoformat() if stamp else None))
        coverage = coverage or dict(sources=[primary], checks=[])
        if not any(r["url"].rstrip("/") == ref["url"].rstrip("/") for r in coverage["sources"]):
            coverage["sources"].append(ref)
            conn.execute("update public.ai_analysis set coverage = %s where article_id = %s",
                         (Jsonb(coverage), article_id))


def publish(url, cards, duplicates, additions=()):
    with connect(url) as conn:
        count = insert_cards(conn, cards, model="Qwen3-1.7B-Q8_0")
        add_references(conn, additions)
        remember_duplicates(conn, duplicates)
        backfill_coverage(conn)
    print("Nouvelles cartes enregistrées dans Supabase :", count)


def record_run(url):
    with connect(url) as conn:
        conn.execute("insert into public.signal_runs default values")


def needs_collection(url):
    with connect(url) as conn:
        # The first collection after an upgrade creates the table.
        if not conn.execute("select to_regclass('public.signal_runs') is not null").fetchone()[0]:
            return True
        return conn.execute("""
            select not exists (select from public.signal_runs where completed_at > now() - %s::interval)
        """, (RELAY_AFTER,)).fetchone()[0]


def remember_duplicates(conn, duplicates):
    if duplicates:
        with conn.cursor() as cursor:
            cursor.executemany("""
                insert into public.article_duplicates (source_url, article_id)
                select %s, id from public.articles where id = %s
                on conflict (source_url) do nothing
            """, duplicates)

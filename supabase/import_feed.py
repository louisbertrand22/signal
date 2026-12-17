"""Create a transactional SQL import from feed.js without executing JavaScript."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PREFIX = "window.signalFeed = "


def literal(value):
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if not isinstance(value, str) or not value.strip() or "\0" in value:
        raise ValueError(f"Champ de carte invalide : {value!r}")
    return "'" + value.replace("'", "''") + "'"


def build_sql(cards):
    statements = ["begin;", "set local standard_conforming_strings = on;"]
    for card in cards:
        publisher = literal(card["publisher"])
        metadata = ", ".join(literal(card[key]) for key in ("id", "publisher", "url", "topic", "date"))
        metadata += ", " + literal(card.get("published_at"))
        fields = [card[key] for key in ("title", "summary", "CEO", "DSI")]
        fields.extend([card.get("generated", False), card.get("reviewed", False)])
        fields.extend([card.get("meaning"), card.get("board"), card.get("ai_checked", False)])
        source_column = ", source_title" if card.get("source_title") else ""
        if source_column:
            fields.append(card["source_title"])
        if card.get("brief"):
            source_column += ", brief, image_url"
            fields.extend([json.dumps(card["brief"], ensure_ascii=False), card.get("image_url")])
        analysis = ", ".join(map(literal, fields))
        statements.append(f"""
insert into public.sources (publisher) values ({publisher}) on conflict do nothing;
with added as (
  insert into public.articles (id, publisher, url, topic, published_on, published_at)
  values ({metadata})
  on conflict do nothing
  returning id
)
insert into public.ai_analysis (article_id, title, summary, impact_ceo, impact_dsi, generated, reviewed, meaning, impact_board, ai_checked{source_column})
select id, {analysis} from added;""")
    return "\n".join(statements) + "\ncommit;\n"


if __name__ == "__main__":
    feed = (ROOT / "feed.js").read_text(encoding="utf-8").strip()
    if not feed.startswith(PREFIX):
        raise ValueError("Format de feed.js inconnu")
    cards = json.loads(feed.removeprefix(PREFIX).removesuffix(";"))
    output = Path(__file__).with_name("import_feed.sql")
    output.write_text(build_sql(cards), encoding="utf-8")
    print(f"{output.name} : {len(cards)} cartes à importer")

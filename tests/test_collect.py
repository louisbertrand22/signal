import json
import os
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import Mock, patch

import collect
from supabase.import_feed import build_sql


class FeedTest(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 12, 16, 15, tzinfo=timezone.utc)
        self.item = dict(publisher="AWS", topic="cloud", headline="Acme launches storage",
                         excerpt="Acme provides regional storage for enterprise customers.",
                         date="2026-12-16", published_at="2026-12-16T13:00:00+00:00",
                         id="abc", url="https://aws.amazon.com/article/")
        self.output = dict(zip(collect.FIELDS, [
            "Acme ouvre un stockage régional", "Acme annonce un service de stockage régional.",
            "Les clients peuvent choisir la région de stockage.",
            "Identifier les clients soumis à des contraintes de localisation.",
            "Comparer le coût de stockage par région.", "Contrôler la région des sauvegardes."
        ]))
        self.verdict = {"pertinent": True, "fidele": True, "utile": True}

    def test_exact_time_and_domain(self):
        rss = b"""<rss><channel><item><title>Test</title><link>https://aws.amazon.com/test</link>
        <description>Details about this announcement and the product.</description>
        <pubDate>Sat, 01 Feb 2025 18:30:00 -0500</pubDate></item>
        <item><title>Test</title><link>https://fakeamazon.com/test</link>
        <description>Details about this announcement and the product.</description>
        <pubDate>Sat, 01 Feb 2025 19:30:00 -0500</pubDate></item></channel></rss>"""
        with patch("collect.urllib.request.urlopen") as mock:
            mock.return_value.__enter__.return_value.read.return_value = rss
            rows = collect.fetch(*collect.FEEDS[3])
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["published_at"], "2025-02-01T23:30:00+00:00")
        self.assertEqual(rows[0]["date"], "2025-02-02")

    def test_no_invented_time(self):
        data = b'<div data-listing-row=""><time>Dec 16, 2026</time><h3>Title</h3><a href="/news/test"></a><p>News</p></div>'
        self.assertIsNone(next(collect.entries(data, "Anthropic"))[-1].tzinfo)

    def test_recent_unique_news_only(self):
        old = dict(self.item, date="2026-12-10", published_at=None, url="https://example.org/old")
        duplicate = dict(self.item, url=self.item["url"].rstrip("/"))
        self.assertEqual(list(collect.candidates([old, self.item, duplicate], set(), self.now)), [self.item])
        self.assertGreater(collect.publication_order(self.item), collect.publication_order(dict(self.item, published_at=None)))

    def test_review_is_separate_from_human_approval(self):
        with patch("collect.ask", side_effect=[self.output, self.verdict]):
            card = collect.generate(self.item)
        self.assertTrue(card["ai_checked"])
        self.assertFalse(card["reviewed"])
        self.assertEqual(card["published_at"], self.item["published_at"])
        self.assertIn("Comparer", card["board"])

    def test_uncertain_or_invented_number_requires_review(self):
        for result, verdict in [(self.output, dict(self.verdict, fidele=False)),
                                (dict(self.output, titre_francais="Acme annonce 40 % de réduction"), self.verdict)]:
            with patch("collect.ask", side_effect=[result, verdict]):
                self.assertFalse(collect.generate(self.item)["ai_checked"])

    def test_english_copy_or_advice_to_publisher_requires_review(self):
        for result in (dict(self.output, titre_francais=self.item["headline"]),
                       dict(self.output, fait_annonce_en_francais="Une annonce de la FTC."),
                       dict(self.output, action_strategie_clients="Acme doit adapter son produit aux clients.")):
            with patch("collect.ask", side_effect=[result, self.verdict]):
                self.assertFalse(collect.generate(self.item)["ai_checked"])

    def test_dubious_translation_or_long_summary_requires_review(self):
        for text in ("Le designer agénétique est disponible.", "Un résumé " * 14):
            with patch("collect.ask", side_effect=[dict(self.output, fait_annonce_en_francais=text), self.verdict]):
                self.assertFalse(collect.generate(self.item)["ai_checked"])

    def test_off_topic(self):
        with patch("collect.ask", side_effect=[self.output, dict(self.verdict, pertinent=False)]):
            self.assertIsNone(collect.generate(self.item))

    def test_duplicate_check_uses_facts_from_other_publishers(self):
        existing = dict(id="original", publisher="Ars Technica", date=self.item["date"],
                        title="Acme lance son stockage régional", summary="Acme ouvre le service.")
        for decision, expected in (("1", ("original", False)), ("distinct", (None, False)),
                                   ("incertain", (None, True))):
            with self.subTest(decision=decision), patch("collect.ask", return_value={"decision": decision}) as ask:
                self.assertEqual(collect.check_duplicate(self.item, [existing]), expected)
                self.assertEqual(ask.call_args.args[1]["fiches"]["1"]["summary"], existing["summary"])

    def test_unrelated_articles_skip_model_comparison(self):
        existing = dict(id="other", publisher="AWS", date=self.item["date"],
                        title="Nvidia dévoile Rubin", summary="Un GPU pour les centres de données.")
        with patch("collect.ask") as ask:
            self.assertEqual(collect.check_duplicate(self.item, [existing]), (None, False))
        ask.assert_not_called()

    def test_update_links_duplicate_from_same_run_and_routes_uncertainty_to_review(self):
        today = datetime.now(collect.PARIS).date().isoformat()
        original = dict(self.item, date=today, published_at=None)
        duplicate = dict(original, id="duplicate", url="https://arstechnica.com/acme/")
        uncertain = dict(original, id="uncertain", url="https://aws.amazon.com/acme-followup/")
        card = dict(original, title="Acme ouvre le stockage", summary="Acme ouvre un service.",
                    ai_checked=True)
        database = Mock()
        database.prepare_collection.return_value = ([collect.FEEDS[3]], set(), [], set())
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "feed.js"
            path.write_text(collect.PREFIX + "[];")
            with (patch.dict(os.environ, SUPABASE_DB_URL="test"),
                  patch.dict("sys.modules", database=database),
                  patch.object(collect, "OUTPUT", path),
                  patch("collect.briefing.enrich"),
                  patch("collect.find_coverage", return_value=([], [])),
                  patch("collect.fetch", return_value=[original, duplicate, uncertain]),
                  patch("collect.prepare", return_value=Path("llama-server")),
                  patch("collect.subprocess.Popen", return_value=Mock(poll=Mock(return_value=None))),
                  patch("collect.urllib.request.urlopen"),
                  patch("collect.ask", side_effect=[{"decision": "1"}, {"decision": "incertain"}]),
                  patch("collect.generate", side_effect=[card, dict(card, id="uncertain")]) as generate):
                collect.update(8, False)
        self.assertEqual([call.args[0]["id"] for call in generate.call_args_list], ["abc", "uncertain"])
        _, cards, duplicates, additions = database.publish.call_args.args
        self.assertEqual(additions[0][1]["url"], duplicate["url"])
        self.assertEqual(duplicates, [("https://arstechnica.com/acme", "abc")])
        self.assertTrue(cards[0]["ai_checked"])
        self.assertFalse(cards[1]["ai_checked"])

        self.assertEqual(cards[1]["title"], uncertain["headline"])
        self.assertEqual(cards[1]["source_title"], uncertain["headline"])
        self.assertIsNone(cards[1]["summary"])

    def test_update_publishes_source_when_generation_fails(self):
        today = datetime.now(collect.PARIS).date().isoformat()
        article = dict(self.item, date=today, published_at=None)
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "feed.js"
            path.write_text(collect.PREFIX + "[];")
            with (patch.dict(os.environ, SUPABASE_DB_URL=""),
                  patch.object(collect, "OUTPUT", path),
                  patch.object(collect, "FEEDS", [collect.FEEDS[3]]),
                  patch("collect.briefing.enrich"),
                  patch("collect.find_coverage", return_value=([], [])),
                  patch("collect.fetch", return_value=[article]),
                  patch("collect.prepare", return_value=Path("llama-server")),
                  patch("collect.subprocess.Popen", return_value=Mock(poll=Mock(return_value=None))),
                  patch("collect.wait_for_model", return_value=True),
                  patch("collect.generate", side_effect=ValueError("Invalid generated fields"))):
                collect.update(8, False)
            cards = json.loads(path.read_text().removeprefix(collect.PREFIX).removesuffix(";"))
        self.assertEqual({k: cards[0][k] for k in collect.source_card(article)}, collect.source_card(article))
        self.assertIn("source_title", build_sql(cards))

    def test_collection_minutes_setting(self):
        with patch.dict(os.environ):
            os.environ.pop("COLLECTE_MINUTES", None)
            self.assertEqual(collect.collection_minutes(), 22)
            for value, expected in (("35", 35), (" 35 ", 35), ("", 22), ("abc", 22), ("0", 22), ("-5", 22), ("500", 22)):
                os.environ["COLLECTE_MINUTES"] = value
                self.assertEqual(collect.collection_minutes(), expected, value)

    def test_update_stops_starting_articles_after_the_configured_time(self):
        today = datetime.now(collect.PARIS).date().isoformat()
        articles = [dict(self.item, date=today, published_at=None, id=str(i), url=f"https://aws.amazon.com/{i}/")
                    for i in range(2)]
        # The first article starts right away, the second one thirty minutes later.
        for value, started in (("", 1), ("35", 2)):
            with self.subTest(value), tempfile.TemporaryDirectory() as temp:
                path = Path(temp) / "feed.js"
                path.write_text(collect.PREFIX + "[];")
                with (patch.dict(os.environ, SUPABASE_DB_URL="", COLLECTE_MINUTES=value),
                      patch.object(collect, "OUTPUT", path),
                      patch.object(collect, "FEEDS", [collect.FEEDS[3]]),
                      patch("collect.time", Mock(monotonic=Mock(side_effect=[0, 0, 30 * 60]))),
                      patch("collect.briefing.enrich"),
                      patch("collect.find_coverage", return_value=([], [])),
                      patch("collect.check_duplicate", return_value=(None, False)),
                      patch("collect.fetch", return_value=articles),
                      patch("collect.prepare", return_value=Path("llama-server")),
                      patch("collect.subprocess.Popen", return_value=Mock(poll=Mock(return_value=None))),
                      patch("collect.wait_for_model", return_value=True),
                      patch("collect.generate", side_effect=collect.source_card) as generate):
                    collect.update(8, False)
                self.assertEqual(generate.call_count, started)

    def test_import_matches_feed(self):
        cards = json.loads(collect.OUTPUT.read_text().removeprefix(collect.PREFIX).strip().removesuffix(";"))
        self.assertEqual(build_sql(cards), Path("supabase/import_feed.sql").read_text())


if __name__ == "__main__":
    unittest.main()

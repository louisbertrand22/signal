import json
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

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

    def test_import_matches_feed(self):
        cards = json.loads(collect.OUTPUT.read_text().removeprefix(collect.PREFIX).strip().removesuffix(";"))
        self.assertEqual(build_sql(cards), Path("supabase/import_feed.sql").read_text())


if __name__ == "__main__":
    unittest.main()

import json
import unittest
from datetime import datetime, timezone, timedelta
from unittest.mock import patch, Mock

import briefing
import collect
import watch


class EditorialTest(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 12, 17, 15, tzinfo=timezone.utc)
        self.apple = dict(publisher="Apple", topic="tech", url="https://www.apple.com/newsroom/x",
                          id="abc", headline="Micron and Apple expand partnership with American-made memory",
                          excerpt="Apple and Micron announced agreements to supply new memory.",
                          date="2026-12-17", published_at=self.now.isoformat())

    def test_existing_dossiers(self):
        local = json.loads(collect.OUTPUT.read_text().removeprefix(collect.PREFIX).strip().removesuffix(";"))
        analyses = set()
        for row in local + briefing.archives():
            if row.get("brief", {}).get("origin") != "archive":
                continue
            values = [row["brief"][key] for key in briefing.FIELDS]
            self.assertTrue(all(values), row["id"])
            self.assertEqual(len(values), len(set(values)), row["id"])
            analysis = row["brief"]["analyse"]
            self.assertNotIn(analysis, analyses)
            analyses.add(analysis)
            self.assertNotEqual(analysis, row["brief"]["faits"])
            self.assertGreaterEqual(analysis.count("."), 2)
            self.assertEqual(row["brief"]["references"]["faits"], row["url"])
            self.assertEqual(briefing.photo(row["url"], row["image_url"]), row["image_url"])

    def test_article_image_only(self):
        url = self.apple["url"]
        valid = "/newsroom/images/2026/partnership.jpg"
        self.assertEqual(briefing.photo(url, valid), "https://www.apple.com" + valid)
        for src in ("", "http://www.apple.com" + valid, "https://other.example/file.jpg",
                    "/newsroom/images/default/apple-logo-og.jpg", "/newsroom/images/og-image.png"):
            self.assertIsNone(briefing.photo(url, src))

    def test_unknown_numbers_and_rejected_prose(self):
        output = dict(faits="Apple et Micron annoncent un accord de fourniture de mémoire.",
                      analyse="Apple pourrait réserver la mémoire de ses appareils à l’avance. "
                              "Les volumes livrés dépendraient encore de la cadence des usines de Micron.",
                      messages="Vérifier les délais de livraison avant de modifier les commandes.",
                      si="Tester la compatibilité de 37 appareils.")
        for valid in (True, False):
            ask = Mock(side_effect=[output, {"faits_fideles": valid, "analyse_utile": True}, OSError()])
            with patch("briefing.read_page", return_value=(None, "")):
                card = collect.source_card(self.apple)
                briefing.enrich(self.apple, card, ask)
            self.assertIsNone(card["brief"]["si"])
            self.assertEqual(bool(card["brief"]["analyse"]), valid)
            self.assertEqual(card["brief"]["origin"], "ai" if valid else "source")
            self.assertTrue(card["brief"]["references"]["entreprise"].startswith("https://"))
            self.assertFalse(card["ai_checked"])

        for analysis in ("", "Un changement majeur pour les entreprises.", output["faits"] * 2,
                         output["analyse"] + " La livraison prendra 37 jours."):
            ask = Mock(return_value=dict(output, analyse=analysis))
            self.assertEqual(briefing.generate(self.apple, "", ask), {})
            self.assertEqual(ask.call_count, 1)
        for invalid in (dict(messages="L’observation précise serait que le tri pourrait être plus rapide."),
                        dict(faits="Le tri sélectionne les alertes, garantissant une correction rapide."),
                        dict(messages="Comparer le temps entre l’arrivée au cinéma et l’entrée en salle pour chaque type de billet.")):
            ask = Mock(return_value={**output, **invalid})
            self.assertEqual(briefing.generate(self.apple, "", ask), {})
            self.assertEqual(ask.call_count, 1)
        ask = Mock(side_effect=[output, {"faits_fideles": True, "analyse_utile": False}])
        self.assertEqual(briefing.generate(self.apple, "", ask), {})

    def test_sections_are_checked_independently_and_keep_sourced_context(self):
        sections = dict(technologie="La mémoire stocke les données pendant le calcul.",
                        valeur="Le client gagne 75 % sur le prix de la mémoire.",
                        critique="Le prix de vente baissera pour les clients.",
                        strategie="Apple pourrait sécuriser son approvisionnement en mémoire.")
        ask = Mock(side_effect=[sections, dict(technologie=True, critique=False, strategie=True)])
        accepted = briefing.expand(self.apple, "", {}, ask, "Apple", "chips")
        self.assertEqual(set(accepted), {"technologie", "strategie"})
        keys = set(ask.call_args_list[0].args[2])
        self.assertEqual(keys, {"objectifs", "technologie", "valeur", "si", "metiers",
                                "strategie", "critique", "synthese"})
        self.assertNotIn("valeur", ask.call_args.args[2])
        brief = briefing.compose(accepted, "Apple", "chips", self.apple["url"], "ai")
        self.assertEqual(brief["references"]["technologie"], self.apple["url"])
        self.assertEqual(brief["secteur"], briefing.CONTEXT["sectors"]["chips"][0])
        self.assertTrue(brief["references"]["historique"].startswith("https://"))

    def test_date_domain_and_tracking(self):
        data = b"""<rss version="2.0"><channel><item><title>News about a chip</title>
          <link>https://techcrunch.com/chips/?utm_source=a&amp;id=5</link>
          <pubDate>Thu, 17 Dec 2026 10:00:00 GMT</pubDate></item>
          <item><title>Misleading article</title><link>https://faketechcrunch.com/news/</link>
          <pubDate>Thu, 17 Dec 2026 10:00:00 GMT</pubDate></item>
          <item><title>Future announcement</title><link>https://techcrunch.com/new/</link>
          <pubDate>Fri, 18 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>"""
        items, _ = watch.parse("TechCrunch", data, "https://techcrunch.com/feed/", self.now)
        self.assertEqual([a["url"] for a in items], ["https://techcrunch.com/chips/?id=5"])
        updated = b'<feed xmlns="http://www.w3.org/2005/Atom"><entry><updated>2026-12-17T10:00:00Z</updated></entry></feed>'
        self.assertEqual(list(watch.rss_rows(updated, "TechCrunch")), [])

    def test_dates_and_false_translation(self):
        source = "TSMC confirmed on Wednesday that it plans to invest in Texas."
        self.assertFalse(briefing.faithful_language("TSMC a confirmé lundi son projet.", source))
        self.assertTrue(briefing.faithful_language("TSMC a confirmé mercredi son projet.", source))
        self.assertFalse(briefing.faithful_language("Des mémoires amérindes.", "American-made memory"))
        self.assertFalse(briefing.faithful_language("Le projet a été confirmé hier.", source))

    def test_priority_and_discovery(self):
        for other in (dict(self.apple, published_at=(self.now - timedelta(hours=25)).isoformat()),
                      dict(self.apple, headline="Apple Cyber Monday deals"),
                      dict(self.apple, publisher="Hacker News")):
            self.assertEqual(watch.priority(other, self.now), -1)
        self.assertGreater(watch.priority(self.apple, self.now), 0)

    def test_multilingual_syndication_does_not_confirm_a_claim(self):
        other = dict(self.apple, publisher="Next", headline="Apple achète de la mémoire américaine à Micron",
                     url="https://next.ink/123", excerpt="Accord de partenariat entre Apple et Micron.")
        unrelated = dict(other, headline="Apple présente un nouveau téléphone", url="https://next.ink/456")
        refs, checks = collect.find_coverage(self.apple, [other, other, unrelated], set(),
                                             Mock(return_value={"meme_evenement": False, "reprise": True}))
        self.assertEqual([ref["url"] for ref in refs], [other["url"]])
        self.assertEqual(checks, [])
        self.assertFalse(collect.same_event(dict(self.apple, headline="Apple and Micron supply X1.1"),
                                            dict(other, headline="Apple and Micron supply X2.1")))

    def test_separate_versions_survive_a_wrong_match(self):
        item = dict(self.apple, headline="Product Studio 2.4 arrives")
        other = dict(item, publisher="WIRED", title="Product Studio 2.3 arrives", summary="")
        with patch("collect.ask", return_value={"decision": "1"}):
            self.assertEqual(collect.check_duplicate(item, [other]), (None, False))

    def test_recognize_a_repeat_from_another_cycle(self):
        item = dict(self.apple, publisher="TechCrunch", headline="Google launches Titanium for cybersecurity")
        prior = dict(id="old", title="Google unveils Titanium cybersecurity agent", publisher="CNBC Technology",
                     summary="Google presents its new product.", date="2026-12-16")
        with patch("collect.ask", return_value={"decision": "distinct"}):
            self.assertEqual(collect.check_duplicate(item, [prior]), ("old", False))
            self.assertEqual(collect.check_duplicate(dict(item, headline="Google launches Titanium beta"), [prior]),
                             (None, False))

    def test_only_distinct_media_and_concordant_reports(self):
        a = dict(self.apple, publisher="WIRED")
        b = dict(self.apple, publisher="Ars Technica", url="https://arstechnica.com/test")
        for publisher, reprise, matched in (("Ars Technica", False, False), ("Next", True, False), ("Next", False, True)):
            model = Mock(return_value={"meme_evenement": True, "accord": True, "reprise": reprise})
            _, checks = collect.find_coverage(a, [dict(b, publisher=publisher)], set(), model)
            self.assertEqual(bool(checks), matched)

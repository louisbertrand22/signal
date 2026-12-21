import os
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import Mock, patch

import collect
import database
import relais

TEST_DB = os.getenv("SIGNAL_TEST_DB_URL", "")


class RelayTest(unittest.TestCase):
    def outputs(self, event, needed=True):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "output"
            with (patch.dict(os.environ, GITHUB_EVENT_NAME=event, GITHUB_OUTPUT=str(path), SUPABASE_DB_URL="test"),
                  patch("database.needs_collection", return_value=needed) as check):
                relais.main()
            return path.read_text(encoding="utf-8"), check

    def test_schedule_stands_by_after_a_recent_collection(self):
        self.assertEqual(self.outputs("schedule", needed=False)[0], "collect=false\n")

    def test_schedule_takes_over_without_a_recent_collection(self):
        self.assertEqual(self.outputs("schedule", needed=True)[0], "collect=true\n")

    def test_push_and_manual_runs_always_collect(self):
        for event in ("push", "workflow_dispatch"):
            with self.subTest(event=event):
                self.assertEqual(self.outputs(event, needed=False)[0], "collect=true\n")

    def test_missing_secret_fails_instead_of_skipping(self):
        with patch.dict(os.environ, GITHUB_EVENT_NAME="schedule", SUPABASE_DB_URL=" "):
            with self.assertRaisesRegex(SystemExit, "SUPABASE_DB_URL"):
                relais.main()


class RecordTest(unittest.TestCase):
    def update(self, articles, *, preview=False, archives_only=False, publish_error=None):
        database = Mock()
        database.prepare_collection.return_value = ([collect.FEEDS[3]], set(), [], set())
        database.publish.side_effect = publish_error
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "feed.js"
            path.write_text(collect.PREFIX + "[];")
            with (patch.dict(os.environ, SUPABASE_DB_URL="test"),
                  patch.dict("sys.modules", database=database),
                  patch.object(collect, "OUTPUT", path),
                  patch("collect.briefing.enrich"),
                  patch("collect.find_coverage", return_value=([], [])),
                  patch("collect.watch.harvest", return_value=[(articles, dict(
                      publisher="AWS", group="media", note="", total=1))]),
                  patch("collect.prepare", side_effect=OSError("Pas de modèle"))):
                try:
                    collect.update(8, preview, archives_only=archives_only)
                except RuntimeError:
                    pass
        return [call[0] for call in database.method_calls]

    def article(self):
        return dict(publisher="AWS", topic="cloud", headline="Acme launches storage",
                    excerpt="Acme provides regional storage for enterprise customers.",
                    date=datetime.now(collect.PARIS).date().isoformat(), published_at=None,
                    id="abc", url="https://aws.amazon.com/article/")

    def test_success_is_recorded_after_publication(self):
        self.assertEqual(self.update([self.article()])[-2:], ["publish", "record_run"])

    def test_success_is_recorded_without_new_articles(self):
        old = dict(self.article(), date="2020-01-01")
        self.assertEqual(self.update([old])[-1], "record_run")

    def test_failed_publication_is_not_recorded(self):
        self.assertNotIn("record_run", self.update([self.article()], publish_error=RuntimeError("Base indisponible")))

    def test_preview_and_archives_are_not_recorded(self):
        for options in (dict(preview=True), dict(archives_only=True)):
            with self.subTest(**options):
                self.assertNotIn("record_run", self.update([self.article()], **options))


@unittest.skipUnless(TEST_DB, "SIGNAL_TEST_DB_URL absent (base de test uniquement)")
class RunsDatabaseTest(unittest.TestCase):
    """Real PostgreSQL. The isolated database must have the anon and authenticated roles."""

    def setUp(self):
        self.execute("drop table if exists public.signal_runs")

    def execute(self, query):
        with database.connect(TEST_DB) as conn:
            return conn.execute(query)

    def migrate(self):
        self.execute((database.MIGRATIONS / "20261221000100_runs.sql").read_text(encoding="utf-8"))

    def test_collection_is_needed_before_the_migration(self):
        self.assertTrue(database.needs_collection(TEST_DB))

    def test_collection_is_needed_until_a_success_is_recorded(self):
        self.migrate()
        self.assertTrue(database.needs_collection(TEST_DB))
        database.record_run(TEST_DB)
        self.assertFalse(database.needs_collection(TEST_DB))

    def test_collection_is_needed_after_three_hours_without_success(self):
        self.migrate()
        for age, needed in (("3 hours 1 minute", True), ("2 hours 59 minutes", False)):
            with self.subTest(age=age):
                self.execute(f"insert into public.signal_runs (completed_at) values (now() - interval '{age}')")
                self.assertEqual(database.needs_collection(TEST_DB), needed)

    def test_public_roles_cannot_read_runs(self):
        self.migrate()
        with database.connect(TEST_DB) as conn:
            for role in ("anon", "authenticated"):
                self.assertFalse(conn.execute(
                    "select has_table_privilege(%s, 'public.signal_runs', 'select,insert')", (role,)).fetchone()[0])


if __name__ == "__main__":
    unittest.main()

"""Public source registry and publication dates. Discovery dates never become news dates."""
import hashlib
import html
import json
import re
import urllib.request
from email.utils import parsedate_to_datetime
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from pathlib import Path
from urllib.parse import urljoin, urlsplit, parse_qsl, urlencode, urlunsplit
from zoneinfo import ZoneInfo

import feedparser
from bs4 import BeautifulSoup

PARIS = ZoneInfo("Europe/Paris")
HANDLES = """karpathy simonw AndrewYNg ylecun fchollet emollick rasbt DrJimFan demishassabis
benthompson paulg patrickc pmarca benedictevans markgurman alexeheath kyliebytes JoannaStern
dylan522p GergelyOrosz briankrebs troyhunt geerlingguy""".split()
REGISTRY = {}
for line in Path(__file__).with_name("sources.tsv").read_text(encoding="utf-8").splitlines():
    if line and not line.startswith("#"):
        group, topic, publisher, address, adapter = line.split("\t")
        REGISTRY[publisher] = (group, topic, address, adapter)
for handle in HANDLES:
    REGISTRY["@" + handle] = ("social", "tech", "https://x.com/" + handle, "x")
EXTRA = [(name, topic, address, urlsplit(address).hostname)
         for name, (_, topic, address, _) in REGISTRY.items()]
DATE = re.compile(r"\b(?:20\d\d[-/]\d\d[-/]\d\d|[A-Z][a-z]{2,8} \d{1,2}, 20\d\d|\d{1,2} [A-Z][a-z]{2,8} 20\d\d)\b")
AGENT = "Signal/1.0 (+https://github.com/louisbertrand22/signal)"
SITES = {"Bloomberg Technology": "bloomberg.com", "AMD": "amd.com", "Intel": "intc.com",
         "DeepSeek": "github.com", "DeepMind": "deepmind.google", "arXiv": "arxiv.org",
         "Hugging Face Papers": "arxiv.org", "ESA": "esa.int", "Les Échos": "lesechos.fr",
         "xAI": "spacexsi.com", "TSMC": "tsmc.com", "Next": "next.ink",
         "Google Research": "research.google", "AWS Blogs": "aws.amazon.com"}
GROUPS = {"Ars Technica": "media", **{k: v[0] for k, v in REGISTRY.items()}}


def canonical(url):
    p = urlsplit(url)
    if p.scheme != "https" or not p.hostname or p.netloc != p.hostname or "\\" in url or any(c.isspace() for c in url):
        return ""
    args = [(k, v) for k, v in parse_qsl(p.query) if not k.startswith(("utm_", "syn-")) and k not in ("fbclid", "gclid", "mc_cid")]
    return urlunsplit(("https", p.hostname, p.path, urlencode(args), ""))


def date_only(value):
    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%B %d, %Y", "%b %d, %Y", "%d %b %Y", "%d %B %Y"):
        try:
            return datetime.strptime(value, fmt)
        except ValueError:
            continue
    return None


def clean(text):
    return " ".join(html.unescape(re.sub(r"<[^>]*>", " ", text or "")).split())


def explicit_date(url):
    # Only use a date expressly identified by the original publisher as its publication time.
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=7) as res:
        if urlsplit(res.url).hostname != urlsplit(url).hostname:
            return None
        text = res.read(450_000).decode("utf-8", "ignore")
    meta = re.search(r'"datePublished"\s*:\s*"([^"]+)"', text)
    if not meta:
        meta = re.search(r'<meta[^>]+(?:article:published_time|datePublished)[^>]+content=["\x27]([^"\x27]+)', text)
    if meta:
        dt = datetime.fromisoformat(meta[1].removesuffix("Z") if len(meta[1]) == 11 else meta[1])
        return dt if dt.tzinfo else datetime.combine(dt.date(), datetime.min.time())


def get_x(name):
    # Official public embed only. Respect a shared rate limit across all handles.
    handle = name[1:]
    endpoint = "https://syndication.twitter.com/srv/timeline-profile/screen-name/" + handle
    request = urllib.request.Request(endpoint, headers={"User-Agent": AGENT})
    with urllib.request.urlopen(request, timeout=7) as response:
        soup = BeautifulSoup(response.read(1_500_000), "html.parser")
    script = soup.find("script", id="__NEXT_DATA__")
    if not script:
        return []
    entries = json.loads(script.string)["props"]["pageProps"]["timeline"]["entries"]
    posts = []
    for entry in entries:
        tweet = entry.get("content", {}).get("tweet") or {}
        if tweet.get("user", {}).get("screen_name", "").lower() != handle.lower():
            continue
        if not str(tweet.get("id_str", "")).isdigit() or tweet.get("retweeted_status"):
            continue
        dt = parsedate_to_datetime(tweet["created_at"])
        text = clean(tweet.get("full_text") or tweet.get("text"))
        link = REGISTRY[name][2] + "/status/" + tweet["id_str"]
        if text and dt.tzinfo and dt <= datetime.now(timezone.utc):
            posts.append(dict(publisher=name, url=link, date=dt.astimezone(PARIS).date().isoformat(),
                              published_at=dt.isoformat(), headline=text[:180], excerpt=text[:800]))
    return posts


def rss_rows(data, name):
    feed = feedparser.parse(data)
    for index, entry in enumerate(feed.entries):
        # Atom updated may be an edit, while RSS 1.0 dc:date denotes the item date.
        stamp = entry.get("published_parsed")
        day = entry.get("published", "")
        if not stamp and feed.version == "rss10":
            stamp, day = entry.get("updated_parsed"), entry.get("updated", "")
        if not stamp:
            if name in ("Apple", "Les Numériques", "Nature", "Science") and index < 5:
                link = canonical(entry.get("link", ""))
                if urlsplit(link).hostname == urlsplit(REGISTRY[name][2]).hostname:
                    try:
                        dt = explicit_date(link)
                    except (OSError, ValueError):
                        continue
                    if dt:
                        yield entry.get("title", ""), link, entry.get("summary", ""), dt
            continue
        dt = datetime(*stamp[:6], tzinfo=timezone.utc)
        if DATE.fullmatch(day) or dt.hour == dt.minute == dt.second == 0 or name == "arXiv":
            dt = date_only(day[:10]) or dt.replace(tzinfo=None)
        link = entry.get("link", "")
        excerpt = entry.get("summary", "")
        if name == "Techmeme":
            match = re.search(r'href="(https://[^"]+)"', excerpt)
            if not match:
                continue
            link = html.unescape(match[1])
        if name == "arXiv" and "Announce Type: new" not in excerpt:
            continue
        yield entry.get("title", ""), link, excerpt, dt


def html_rows(data, name):
    soup = BeautifulSoup(data, "html.parser")
    probes = 0
    for link in soup.select("a[href]"):
        url = link["href"]
        if not re.search(r"/(?:news|blog|articles|press-releases|the-batch/issue-|english/news|posts)/?[^/?#]{4,}", url):
            continue
        if "/tag/" in url or "/category/" in url:
            continue
        if name in ("MIT CSAIL", "Stanford HAI", "The Batch") and probes < 5:
            source = REGISTRY[name][2]
            absolute = canonical(urljoin(source, url))
            if urlsplit(absolute).hostname == urlsplit(source).hostname and len(url) > 15:
                probes += 1
                try:
                    dt = explicit_date(absolute)
                except (OSError, ValueError):
                    dt = None
                if dt:
                    heading = link.get("aria-label") or link.get_text(" ", strip=True)
                    yield heading, absolute, link.parent.get_text(" ", strip=True), dt
                    continue
        node = link
        for _ in range(5):
            text = node.get_text(" ", strip=True)
            if len(text) > 1600 or len({a["href"] for a in node.select("a[href]") if a["href"].startswith(("/news/", "/blog/", "/articles/", "/the-batch/issue-"))}) > 1:
                break
            match = DATE.search(text)
            if match and (dt := date_only(match[0])):
                title = node.select_one("h2, h3, h4") or link
                label = title.get_text(" ", strip=True) or link.get("aria-label", "")
                if len(label) < 14:
                    label = text
                yield DATE.sub("", label).replace("()", "").strip()[:260], url, text, dt
                break
            node = node.parent
            if node is None:
                break


def rows(data, name, adapter):
    if adapter == "rss":
        yield from rss_rows(data, name)
    elif adapter == "html":
        yield from html_rows(data, name)
    elif adapter == "news":
        import xml.etree.ElementTree as ET
        for row in ET.fromstring(data).findall("{*}url"):
            headline = row.findtext(".//{*}title")
            date = row.findtext(".//{*}publication_date")
            if headline and date and "/technology/" in row.findtext("{*}loc", ""):
                yield headline, row.findtext("{*}loc"), headline, datetime.fromisoformat(date)
    elif adapter == "github":
        for repo in json.loads(data):
            if repo["fork"] or repo["archived"]:
                continue
            yield repo["full_name"], repo["html_url"], repo.get("description"), datetime.fromisoformat(repo["created_at"])
    elif adapter == "papers":
        for row in json.loads(data):
            paper = row["paper"]
            yield paper["title"], "https://arxiv.org/abs/" + paper["id"], paper["summary"], datetime.fromisoformat(paper["publishedAt"])


def parse(name, data, final, now):
    group, topic, _, adapter = REGISTRY[name]
    if adapter == "trending":
        # Stars and appearance on a chart do not date a release.
        return [], f"Découverte · {len(BeautifulSoup(data, 'html.parser').select('article.Box-row'))} dépôts sans date de publication"
    domain = SITES.get(name, urlsplit(REGISTRY[name][2]).hostname.removeprefix("www."))
    seen = set()
    items = []
    for title, link, description, dt in rows(data, name, adapter):
        title, excerpt = clean(title), clean(description)
        if len(title) < 8 or not link or not dt:
            continue
        url = canonical(urljoin(final, link))
        host = urlsplit(url).hostname or ""
        if not url or url in seen or (group != "discovery" and host != domain and not host.endswith("." + domain)):
            continue
        instant = dt.astimezone(timezone.utc) if dt.tzinfo else None
        day = instant.astimezone(PARIS).date() if instant else dt.date()
        if day > now.astimezone(PARIS).date() or (instant and instant > now):
            continue
        seen.add(url)
        items.append(dict(id=hashlib.sha256(url.encode()).hexdigest()[:20], publisher=name, topic=topic,
                          url=url, headline=title[:350], excerpt=excerpt[:1400], date=day.isoformat(),
                          published_at=instant.isoformat() if instant else None))
    return items, None


def fetch(name):
    group, _, address, adapter = REGISTRY[name]
    if adapter == "scholar":
        return [], "Pas de flux public daté configuré"
    if adapter == "x":
        return get_x(name), None
    with urllib.request.urlopen(urllib.request.Request(address, headers={"User-Agent": AGENT}), timeout=14) as r:
        final = r.geturl()
        if name == "Papers with Code" and urlsplit(final).hostname == "huggingface.co":
            return [], "Redirigé vers Hugging Face Papers, déjà suivi"
        if urlsplit(final).scheme != "https":
            return [], "Redirection non sécurisée"
        data = r.read(4_000_000)
    return parse(name, data, final, datetime.now(timezone.utc))


def harvest(sources, legacy_fetch):
    blocked = None

    def one(source):
        nonlocal blocked
        name = source[0]
        try:
            if name.startswith("@") and blocked:
                items, note = [], blocked
            else:
                items, note = fetch(name) if name in REGISTRY else (legacy_fetch(*source), None)
            if not items and not note:
                note = "Aucun article avec une date de publication vérifiable"
        except urllib.error.HTTPError as error:
            items, note = [], f"Accès refusé ou indisponible (HTTP {error.code})"
            if name.startswith("@") and error.code in (401, 403, 429):
                blocked = f"X · accès public limité (HTTP {error.code}), lecture suspendue"
        except Exception as error:
            items, note = [], "Lecture impossible · " + type(error).__name__
        items.sort(key=lambda i: (i["date"], i["published_at"] or ""), reverse=True)
        if items and items[0]["date"] < (datetime.now(PARIS).date() - timedelta(days=7)).isoformat():
            note = f"Dernière publication visible le {items[0]['date']} · fraîcheur non garantie"
        return items, dict(publisher=name, url=source[2], total=len(items), note=note,
                           latest=items[0]["date"] if items else None, group=GROUPS.get(name, "primary"))
    with ThreadPoolExecutor(max_workers=10) as pool:
        public = pool.map(one, (s for s in sources if not s[0].startswith("@")))
        handles = [s for s in sources if s[0].startswith("@")]
        # Distribute the first positions over successive runs if the public endpoint rate-limits us.
        offset = (int(datetime.now(timezone.utc).timestamp()) // 7200 * 7) % max(len(handles), 1)
        social = [one(s) for s in handles[offset:] + handles[:offset]]
        return list(public) + social

# Distinguish the editorial origin of related coverage. Two brands of the same
# newsroom, or two Google blogs, must not count as independent confirmation.
OWNERS = {
    **dict.fromkeys(("Google", "Google Blog", "DeepMind", "Google DeepMind", "Google Research"), "Google"),
    "Anthropic News": "Anthropic", "AWS Blogs": "AWS", "Microsoft Security": "Microsoft",
    "Microsoft Research": "Microsoft", "Ars Technica": "Condé Nast", "WIRED": "Condé Nast",
    "Numerama": "Humanoid", "Frandroid": "Humanoid", "Hugging Face Papers": "arXiv",
}
TOPIC = re.compile(r"\b(ai|agi|ia|intelligence artificielle|llms?|agents?|chatgpt|openai|deepmind|gemini|"
                   r"anthropic|claude|gpt|nvidia|deepseek|robot\w*|humanoid\w*|quant\w+|semi[- ]?conduct\w+|"
                   r"chips?|puces?|gpus?|asml|amd|intel|tsmc|cyber\w*|ransomware|malware|security|sécurité|"
                   r"breach|vulnerab\w+|vulnérab\w+|software|logiciel\w*|dev\w*|open source|linux|github|"
                   r"start[- ]?ups?|funding|raises|levée|apple|microsoft|google|amazon|meta|cloud|data ?cent\w+|"
                   r"spatial\w*|space\w*|rocket\w*|orbit\w*|nasa|satellite\w*|biotech\w*|drug|clinical|medic\w*|"
                   r"energy|énergie|solar|solaire|nuclear|nucléaire|batter\w+|fusion|research\w*|science|scient\w+|"
                   r"breakthrough|technology|technologie\w*|innovation\w*|discovery|découverte)\b", re.I)
SKIP = re.compile(r"\b(black friday|cyber monday|best deals?|deals of the|gift guide|coupons?|promo\w*|giveaway|soldes|bons? plans?|"
                  r"shopping|podcast|webinar|webinaire|horoscope|livestream|best of|what to watch|concours|"
                  r"you won.t believe|il faut absolument|ce que vous devez savoir|quiz|prix cassé|calendrier de l.avent)\b", re.I)
MAJOR = re.compile(r"\b(launch\w*|lanc\w*|acqui\w*|rach[èe]t\w*|antitrust|regulat\w*|regulator|régul\w*|"
                   r"breach|incident|outage|faille|critique|critical|zero.day|attaque|billion\w*|milliard\w*|"
                   r"breakthrough|phase [3i]+|approv\w*|raises?|levée|factory|fab|usine|unveil\w*|open.source|"
                   r"partnership|accord|partenariat|layoffs?|supprim\w*|shutdown|ban|interdit\w*|disruption)\b", re.I)
MINOR = re.compile(r"\b(region|regions|minor version|now available in|adds support|now supports|"
                   r"how to|tutorial|recap|roundup|weekly|newsletter|tips|guide|retour sur|hands.on)\b", re.I)
RUMOR = re.compile(r"\b(rumou?rs?|rumeurs?|reportedly|allegedly|leak(?:ed|s)?|selon nos informations|aurait|envisagerait)\b", re.I)
SPECULATION = re.compile(r"\b(might|could|may|pourrait|prediction\w*|forecast\w*|prévision\w*|spécul\w*)\b", re.I)


def nature(item):
    name, title = item["publisher"], item.get("headline") or item.get("source_title") or item["title"]
    group = GROUPS.get(name, "primary")
    if RUMOR.search(title):
        return "Rumeur"
    if group in ("analysis", "social") or re.search(r"\b(opinion|essay|tribune|editorial|commentary)\b", title, re.I):
        return "Opinion"
    if SPECULATION.search(title):
        return "Hypothèse"
    return {"media": "Information rapportée", "research": "Publication scientifique",
            "discovery": "Signal à vérifier"}.get(group, "Annonce de l’organisation")


def priority(item, now):
    name, title = item["publisher"], item["headline"]
    group = GROUPS.get(name, "primary")
    if (SKIP.search(title) or (name in REGISTRY and group in ("analysis", "media", "research")
                               and not TOPIC.search(title + " " + item["excerpt"][:140]))):
        return -1
    if group in ("discovery", "social") or (MINOR.search(title) and not MAJOR.search(title)):
        return -1
    # Lower confidence for dates without a time. Never manufacture midnight.
    stamp = item["published_at"]
    age = (now - datetime.fromisoformat(stamp)).total_seconds() if stamp else None
    if age is not None and age > 86400:
        return -1
    if not stamp and item["date"] < (now.astimezone(PARIS).date() - timedelta(days=1)).isoformat():
        return -1
    score = {"primary": 7, "media": 5, "research": 3, "analysis": 2}[group]
    score += 5 * bool(MAJOR.search(title)) + 2 * bool(TOPIC.search(title))
    score -= 3 * (nature(item) in ("Opinion", "Rumeur", "Hypothèse"))
    score -= int(not stamp)
    if name in REGISTRY and (score < 5 or len(item["excerpt"]) < 40):
        return -1
    return score


def reference(item):
    name = item["publisher"]
    return dict(publisher=name, url=item["url"], date=item["date"], published_at=item.get("published_at"),
                group=GROUPS.get(name, "primary"), nature=nature(item))


def classify(item):
    title = item["headline"]
    if re.search(r"\b(cyber\w*|ransomware|malware|breach|security|sécurité|vulnerab\w*|faille)\b", title, re.I):
        return "cyber"
    if re.search(r"\b(gpt[-‑ ]?\d|gemini \d|claude \d|new model|nouveau modèle|llm\w*)", title, re.I):
        return "models"
    if re.search(r"\b(ai|ia|intelligence artificielle|openai|deepmind|anthropic|chatgpt|deepseek)\b", title, re.I):
        return "ai"
    if re.search(r"\b(cloud|aws|azure|data ?cent\w*)\b", title, re.I):
        return "cloud"
    return item["topic"]

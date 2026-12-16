insert into public.sources (publisher, feed_url, enabled) values
  ('OpenAI', 'https://openai.com/news/rss.xml', true),
  ('Anthropic', 'https://www.anthropic.com/news/models', true),
  ('Google DeepMind', 'https://blog.google/innovation-and-ai/models-and-research/google-deepmind/rss/', true),
  ('AWS', 'https://aws.amazon.com/about-aws/whats-new/recent/feed/', true),
  ('Microsoft Security', 'https://www.microsoft.com/en-us/security/blog/feed/', true)
on conflict (publisher) do nothing;
